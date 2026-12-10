/**
 * The assembly editor, as the code panel sees it. Everything that touches CodeMirror lives
 * behind this small class, so the panel can load CodeMirror (the biggest library in the app)
 * only when an editor is first shown.
 */
import { setDiagnostics, type Diagnostic } from '@codemirror/lint';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import type { AsmDiagnostic } from '../../engine';
import { asmExtensions, setBreakLines, setListing, setPcLine, type AsmEditorOptions } from './asm';

/** What the editor needs to know beyond the text: everything but the text itself. */
export type AsmEditorHooks = Omit<AsmEditorOptions, 'doc'>;

export class AsmEditor {
  private view: EditorView;

  constructor(
    parent: HTMLElement,
    text: string,
    private hooks: AsmEditorHooks,
  ) {
    this.view = new EditorView({ state: this.make(text), parent });
  }

  /** Show a different text (a new program, another chip), with a fresh undo history. */
  load(text: string): void {
    this.view.setState(this.make(text));
  }

  /** The assembler's results: machine code beside each line, and problems underlined. */
  showResults(listing: Map<number, string>, problems: readonly AsmDiagnostic[]): void {
    const doc = this.view.state.doc;
    const diags: Diagnostic[] = problems
      .filter((d) => d.line >= 1 && d.line <= doc.lines)
      .map((d) => {
        const line = doc.line(d.line);
        const from = d.from !== undefined ? Math.min(line.to, line.from + d.from) : line.from;
        const to = d.to !== undefined ? Math.min(line.to, line.from + d.to) : line.to;
        return { from, to: Math.max(from, to), severity: d.severity, message: d.message };
      });
    this.view.dispatch({ effects: setListing.of(listing) });
    this.view.dispatch(setDiagnostics(this.view.state, diags));
  }

  setBreakLines(lines: Set<number>): void {
    this.view.dispatch({ effects: setBreakLines.of(lines) });
  }

  /** Mark the line being executed; `follow` scrolls it into view. */
  setPcLine(line: number, running: boolean, follow: boolean): void {
    this.view.dispatch({ effects: setPcLine.of({ line, running }) });
    if (follow && line && line <= this.view.state.doc.lines) {
      this.view.dispatch({
        effects: EditorView.scrollIntoView(this.view.state.doc.line(line).from, { y: 'nearest' }),
      });
    }
  }

  focus(): void {
    this.view.focus();
  }

  destroy(): void {
    this.view.destroy();
  }

  private make(doc: string): EditorState {
    return EditorState.create({ doc, extensions: asmExtensions({ ...this.hooks, doc }) });
  }
}
