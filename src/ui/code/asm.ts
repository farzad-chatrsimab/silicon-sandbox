/**
 * CodeMirror 6 support for SS-8 assembly: syntax highlighting, autocomplete for
 * mnemonics (read from the CPU's microcode, so new instructions appear at once),
 * directives and labels, plus three things an assembler editor needs:
 *
 *   - a machine code gutter: the address and bytes each line turns into,
 *   - a breakpoint gutter: click to stop the CPU before that line runs,
 *   - the line being executed, lit while the machine runs or steps.
 *
 * The editor itself stays dumb: the panel assembles the text and pushes results in with
 * the state effects below.
 */
import {
  autocompletion,
  closeBrackets,
  completionKeymap,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { HighlightStyle, StreamLanguage, syntaxHighlighting, type StringStream } from '@codemirror/language';
import { lintGutter, lintKeymap } from '@codemirror/lint';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { EditorState, RangeSet, StateEffect, StateField, type Extension } from '@codemirror/state';
import {
  Decoration,
  drawSelection,
  EditorView,
  gutter,
  GutterMarker,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  type DecorationSet,
} from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import type { Microcode } from '../../engine';

// ------------------------------------------------------------------ language

const DIRECTIVES = ['.org', '.byte', '.db', '.string', '.ascii', '.fill', '.equ'];
const REGISTERS = new Set(['A', 'B', 'SP', 'F', 'PC', '[B]', '[A]']);

interface AsmState {
  /** Where we are in the statement: before the mnemonic, or in its operands. */
  operands: boolean;
}

/** The tokenizer: one line at a time, like the assembler reads it. */
const asmLanguage = StreamLanguage.define<AsmState>({
  name: 'ss8asm',
  startState: () => ({ operands: false }),
  token(stream: StringStream, state: AsmState): string | null {
    if (stream.sol()) state.operands = false;
    if (stream.eatSpace()) return null;
    if (stream.peek() === ';') {
      stream.skipToEnd();
      return 'comment';
    }
    if (stream.match(/^"(?:[^"\\]|\\.)*"?/)) return 'string';
    if (stream.match(/^'(?:\\.|[^\\'])'/)) return 'string';
    if (stream.match(/^(0x[0-9a-f]+|0b[01]+|\$[0-9a-f]+|%[01]+|[0-9][0-9a-f]*h\b|[0-9]+)/i)) return 'number';
    if (stream.match(/^\[[A-Za-z]{1,2}\]/)) return 'atom';
    const word = stream.match(/^[A-Za-z_.][\w.]*/) as RegExpMatchArray | null;
    if (word) {
      const w = word[0];
      // `label:` defines a label.
      if (stream.peek() === ':') {
        stream.next();
        return 'labelName';
      }
      // `NAME = value` defines a constant.
      if (!state.operands && /^\s*=/.test(stream.string.slice(stream.pos))) {
        state.operands = true;
        return 'variableName.definition';
      }
      if (w.startsWith('.')) {
        state.operands = true;
        return 'meta';
      }
      if (!state.operands) {
        state.operands = true;
        return 'keyword';
      }
      if (REGISTERS.has(w.toUpperCase())) return 'atom';
      return 'variableName';
    }
    if (stream.match(/^(<<|>>|[#+\-*/%&|^~(),=$])/)) return 'operator';
    stream.next();
    return null;
  },
  languageData: { commentTokens: { line: ';' } },
});

/** Colours from the palette, so themes re-skin the editor too. */
const asmHighlight = HighlightStyle.define([
  { tag: t.keyword, color: 'var(--c9)', fontWeight: 'normal' },
  { tag: t.number, color: 'var(--c15)' },
  { tag: t.string, color: 'var(--c10)' },
  { tag: t.comment, color: 'var(--c4)', fontStyle: 'italic' },
  { tag: t.labelName, color: 'var(--c8)' },
  { tag: t.definition(t.variableName), color: 'var(--c8)' },
  { tag: t.meta, color: 'var(--c14)' },
  { tag: t.atom, color: 'var(--c12)' },
  { tag: t.variableName, color: 'var(--c5)' },
  { tag: t.operator, color: 'var(--c4)' },
]);

// ------------------------------------------------------------------ results pushed in

/** Line number (1-based) → machine code text ("00: 10 05"). */
export const setListing = StateEffect.define<Map<number, string>>();
/** Lines (1-based) with a breakpoint. */
export const setBreakLines = StateEffect.define<Set<number>>();
/** The line being executed (0 = none), and whether the machine is running or paused there. */
export const setPcLine = StateEffect.define<{ line: number; running: boolean }>();

const listingField = StateField.define<Map<number, string>>({
  create: () => new Map(),
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setListing)) return e.value;
    return value;
  },
});

const breakField = StateField.define<Set<number>>({
  create: () => new Set(),
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setBreakLines)) return e.value;
    return value;
  },
});

const pcLine = Decoration.line({ class: 'cm-pc-line' });
const pcLineRunning = Decoration.line({ class: 'cm-pc-line running' });

const pcField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setPcLine)) continue;
      const { line, running } = e.value;
      if (line < 1 || line > tr.state.doc.lines) return Decoration.none;
      const from = tr.state.doc.line(line).from;
      return Decoration.set([(running ? pcLineRunning : pcLine).range(from)]);
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

class TextMarker extends GutterMarker {
  constructor(readonly text: string) {
    super();
  }
  override eq(other: TextMarker): boolean {
    return other.text === this.text;
  }
  override toDOM(): Node {
    return document.createTextNode(this.text);
  }
}

class BreakMarker extends GutterMarker {
  override toDOM(): Node {
    const el = document.createElement('span');
    el.className = 'cm-bp';
    el.setAttribute('aria-label', 'Breakpoint');
    return el;
  }
}
const breakMarker = new BreakMarker();

/** Clicking the breakpoint gutter asks for this (line number, 1-based). */
export type ToggleBreak = (line: number) => void;

function breakGutter(onToggle: ToggleBreak): Extension {
  return gutter({
    class: 'cm-bp-gutter',
    markers: (view) => {
      const lines = view.state.field(breakField);
      const marks = [];
      for (const n of [...lines].sort((a, b) => a - b)) {
        if (n >= 1 && n <= view.state.doc.lines) marks.push(breakMarker.range(view.state.doc.line(n).from));
      }
      return RangeSet.of(marks);
    },
    initialSpacer: () => breakMarker,
    domEventHandlers: {
      mousedown(view, block) {
        onToggle(view.state.doc.lineAt(block.from).number);
        return true;
      },
    },
  });
}

const codeGutter = gutter({
  class: 'cm-code-gutter',
  lineMarker(view, block) {
    const text = view.state.field(listingField).get(view.state.doc.lineAt(block.from).number);
    return text ? new TextMarker(text) : null;
  },
  lineMarkerChange: (update) => update.transactions.some((tr) => tr.effects.some((e) => e.is(setListing))),
  initialSpacer: () => new TextMarker('00: 00 00'),
});

// ------------------------------------------------------------------ autocomplete

/** What autocomplete offers: read when it opens, so it follows the CPU and the program. */
export interface AsmCompletions {
  microcode: () => Microcode;
  symbols: () => { name: string; value: number; label: boolean }[];
}

function completer(src: AsmCompletions) {
  return (ctx: CompletionContext): CompletionResult | null => {
    const word = ctx.matchBefore(/[\w.]*/);
    if (!word || (word.from === word.to && !ctx.explicit)) return null;
    const line = ctx.state.doc.lineAt(ctx.pos);
    const before = line.text.slice(0, word.from - line.from);
    const code = before.replace(/;.*$/, '');
    // In a comment: nothing to offer.
    if (before.includes(';')) return null;
    // At the start of a statement (maybe after a label): mnemonics and directives.
    const atStart = /^\s*([A-Za-z_.][\w.]*:\s*)?$/.test(code);
    const options: Completion[] = [];
    if (atStart) {
      const seen = new Set<string>();
      for (const d of src.microcode().instructions) {
        const key = d.syntax.toUpperCase();
        if (seen.has(key)) continue;
        seen.add(key);
        options.push({
          label: d.mnemonic,
          displayLabel: d.syntax,
          detail: `0x${d.opcode.toString(16).toUpperCase().padStart(2, '0')}`,
          info: d.summary,
          type: 'keyword',
          apply: d.operand === 'none' ? d.mnemonic : `${d.mnemonic} `,
        });
      }
      for (const d of DIRECTIVES) options.push({ label: d, type: 'namespace', apply: `${d} ` });
    } else {
      for (const s of src.symbols())
        options.push({
          label: s.name,
          detail: `= 0x${(s.value & 0xff).toString(16).toUpperCase().padStart(2, '0')}`,
          type: s.label ? 'function' : 'constant',
        });
      for (const r of ['A', 'B', '[B]']) options.push({ label: r, type: 'variable', boost: -1 });
    }
    return { from: word.from, options, validFor: /^[\w.]*$/ };
  };
}

// ------------------------------------------------------------------ theme

const theme = EditorView.theme(
  {
    '&': {
      height: '100%',
      color: 'var(--c5)',
      backgroundColor: 'var(--c0)',
      fontSize: '18px',
    },
    '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.15' },
    '.cm-content': { caretColor: 'var(--c9)', padding: '4px 0' },
    '&.cm-focused .cm-cursor': { borderLeft: '3px solid var(--c9)' },
    '&.cm-focused': { outline: 'none' },
    '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': {
      backgroundColor: 'var(--c13) !important',
    },
    '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--c2) 45%, transparent)' },
    '.cm-gutters': {
      backgroundColor: 'var(--c1)',
      color: 'var(--c3)',
      border: 'none',
      borderRight: '2px solid var(--c2)',
    },
    '.cm-activeLineGutter': { backgroundColor: 'var(--c2)', color: 'var(--c5)' },
    '.cm-lineNumbers .cm-gutterElement': { padding: '0 6px 0 4px', minWidth: '28px' },
    '.cm-code-gutter .cm-gutterElement': {
      color: 'var(--c15)',
      padding: '0 8px 0 6px',
      whiteSpace: 'pre',
      textAlign: 'left',
    },
    '.cm-bp-gutter .cm-gutterElement': { width: '16px', cursor: 'pointer', position: 'relative' },
    '.cm-bp-gutter .cm-gutterElement:hover::after': {
      content: '""',
      position: 'absolute',
      left: '4px',
      top: 'calc(50% - 4px)',
      width: '8px',
      height: '8px',
      background: 'var(--c3)',
    },
    '.cm-bp': {
      position: 'absolute',
      left: '3px',
      top: 'calc(50% - 5px)',
      width: '10px',
      height: '10px',
      background: 'var(--c11)',
      boxShadow: '0 0 0 1px var(--c0)',
      zIndex: '1',
    },
    '.cm-pc-line': {
      backgroundColor: 'color-mix(in srgb, var(--c9) 28%, transparent) !important',
      boxShadow: 'inset 4px 0 0 var(--c9)',
    },
    '.cm-pc-line.running': {
      backgroundColor: 'color-mix(in srgb, var(--c8) 18%, transparent) !important',
      boxShadow: 'inset 4px 0 0 var(--c8)',
    },
    '.cm-tooltip': {
      backgroundColor: 'var(--c1)',
      color: 'var(--c5)',
      border: '2px solid var(--c3)',
      fontFamily: 'var(--font-body)',
      fontSize: '17px',
    },
    '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'var(--c13)', color: 'var(--c5)' },
    '.cm-completionDetail': { color: 'var(--c15)', marginLeft: '8px', fontStyle: 'normal' },
    '.cm-completionInfo': { maxWidth: '260px' },
    '.cm-diagnostic-error': { borderLeft: '4px solid var(--c11)' },
    '.cm-diagnostic-warning': { borderLeft: '4px solid var(--c10)' },
    '.cm-lintRange-error': {
      backgroundImage: 'none',
      textDecoration: 'underline wavy var(--c11)',
      textUnderlineOffset: '3px',
    },
    '.cm-lintRange-warning': {
      backgroundImage: 'none',
      textDecoration: 'underline wavy var(--c10)',
      textUnderlineOffset: '3px',
    },
    '.cm-panels': { backgroundColor: 'var(--c1)', color: 'var(--c5)' },
    '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--c9) 35%, transparent)' },
    '.cm-selectionMatch': { backgroundColor: 'color-mix(in srgb, var(--c12) 25%, transparent)' },
  },
  { dark: true },
);

// ------------------------------------------------------------------ putting it together

export interface AsmEditorOptions {
  doc: string;
  completions: AsmCompletions;
  onToggleBreak: ToggleBreak;
  onChange: (text: string) => void;
  readOnly?: boolean;
}

export function asmExtensions(opts: AsmEditorOptions): Extension[] {
  return [
    listingField,
    breakField,
    pcField,
    breakGutter(opts.onToggleBreak),
    lineNumbers(),
    codeGutter,
    lintGutter(),
    history(),
    drawSelection(),
    highlightActiveLine(),
    highlightActiveLineGutter(),
    highlightSelectionMatches(),
    closeBrackets(),
    asmLanguage,
    syntaxHighlighting(asmHighlight),
    autocompletion({ override: [completer(opts.completions)], icons: false }),
    keymap.of([
      indentWithTab,
      ...defaultKeymap,
      ...historyKeymap,
      ...completionKeymap,
      ...searchKeymap,
      ...lintKeymap,
    ]),
    EditorState.tabSize.of(8),
    EditorView.contentAttributes.of({ 'aria-label': 'Assembly program', spellcheck: 'false' }),
    EditorState.readOnly.of(opts.readOnly ?? false),
    EditorView.updateListener.of((u) => {
      if (u.docChanged) opts.onChange(u.state.doc.toString());
    }),
    theme,
  ];
}
