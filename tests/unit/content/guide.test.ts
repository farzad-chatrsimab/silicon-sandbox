import { describe, expect, it } from 'vitest';
import {
  backlinks,
  CATEGORIES,
  entriesIn,
  GUIDE,
  guideEntry,
  instructionEntry,
  searchGuide,
  tryItBoard,
} from '../../../src/content/guide';
import { linksIn, parseInline, parseMarkup, type Block } from '../../../src/content/markup';
import { compileBoard, DEFAULT_MICROCODE, Machine, PART_DEFS } from '../../../src/engine';

/** Entries whose "Try it" is broken on purpose (it's the lesson). */
const BROKEN_ON_PURPOSE = new Set(['problems']);

describe('markup', () => {
  it('parses paragraphs, headings, lists, notes and code', () => {
    const blocks = parseMarkup(
      'One **bold** _it_ `code` [[cpu]] and [[ram|memory]].\n\n## Head\n- a\n- b\n\n> note\n\n```asm\n  LDI 1\n  HLT\n```',
    );
    expect(blocks.map((b) => b.t)).toEqual(['p', 'h', 'ul', 'note', 'code']);
    expect(blocks[0]).toEqual({
      t: 'p',
      body: [
        { t: 'text', text: 'One ' },
        { t: 'b', text: 'bold' },
        { t: 'text', text: ' ' },
        { t: 'i', text: 'it' },
        { t: 'text', text: ' ' },
        { t: 'code', text: 'code' },
        { t: 'text', text: ' ' },
        { t: 'link', to: 'cpu', text: 'cpu' },
        { t: 'text', text: ' and ' },
        { t: 'link', to: 'ram', text: 'memory' },
        { t: 'text', text: '.' },
      ],
    });
    expect(blocks[4]).toEqual({ t: 'code', lang: 'asm', text: 'LDI 1\nHLT' });
  });

  it('leaves underscores inside names alone', () => {
    expect(parseInline('write T_CTRL and PIC_EOI')).toEqual([
      { t: 'text', text: 'write T_CTRL and PIC_EOI' },
    ]);
  });
});

describe('Field Guide', () => {
  it('has unique ids and every category filled', () => {
    expect(new Set(GUIDE.map((e) => e.id)).size).toBe(GUIDE.length);
    for (const c of CATEGORIES) expect(entriesIn(c).length).toBeGreaterThan(5);
  });

  it('links only to entries that exist', () => {
    for (const e of GUIDE) {
      const links = [...linksIn(e.body), ...linksIn(e.analogy ?? ''), ...linksIn(e.deeper ?? '')];
      for (const to of [...links, ...(e.related ?? [])]) {
        expect(guideEntry(to), `${e.id} links to ${to}`).toBeDefined();
      }
    }
  });

  it('has no stray markup', () => {
    const texts = (blocks: Block[]): string[] =>
      blocks.flatMap((b) =>
        b.t === 'p' || b.t === 'note'
          ? b.body.map((i) => i.text)
          : b.t === 'ul'
            ? b.items.flat().map((i) => i.text)
            : b.t === 'h'
              ? [b.text]
              : [],
      );
    for (const e of GUIDE) {
      for (const text of texts(parseMarkup([e.body, e.analogy ?? '', e.deeper ?? ''].join('\n\n')))) {
        expect(text, `${e.id} has an unmatched **`).not.toMatch(/\*\*/);
        expect(text, `${e.id} has an unmatched link`).not.toMatch(/\[\[|\]\]/);
        expect(text, `${e.id} has an unmatched backtick`).not.toMatch(/`/);
      }
    }
  });

  it('covers every part, and names real parts', () => {
    for (const def of Object.values(PART_DEFS)) {
      expect(guideEntry(def.guide), `${def.type} → ${def.guide}`).toBeDefined();
    }
    for (const e of GUIDE) for (const p of e.parts ?? []) expect(PART_DEFS[p], `${e.id}: ${p}`).toBeDefined();
  });

  it('covers every instruction', () => {
    for (const ins of DEFAULT_MICROCODE.instructions) {
      expect(instructionEntry(ins.mnemonic), ins.mnemonic).toBeDefined();
    }
  });

  it.each(GUIDE.filter((e) => e.tryIt).map((e) => [e.id, e] as const))(
    '“Try it” for %s builds and runs',
    (id, e) => {
      const board = tryItBoard(e)!;
      expect(board.parts.length).toBeGreaterThan(0);
      expect(board.notes.length).toBe(1);
      const compiled = compileBoard(board);
      const errors = compiled.diagnostics.filter((d) => d.severity === 'error');
      if (BROKEN_ON_PURPOSE.has(id)) {
        expect(compiled.diagnostics.filter((d) => d.severity !== 'info').length).toBeGreaterThan(0);
      } else expect(errors.map((d) => d.title)).toEqual([]);
      expect(() => new Machine(compiled).runSeconds(0.05)).not.toThrow();
    },
  );

  it('gives nearly every entry a “Try it”', () => {
    const without = GUIDE.filter((e) => !e.tryIt).map((e) => e.id);
    expect(without).toEqual(['sharing']);
  });

  it('finds entries by title, keyword and mnemonic', () => {
    expect(searchGuide('nand')[0]?.id).toBe('gate-nand');
    expect(searchGuide('LDA')[0]?.id).toBe('op-lda');
    expect(searchGuide('stack pointer').map((e) => e.id)).toContain('cpu-registers');
    expect(searchGuide('cosmic').map((e) => e.id)).toContain('bit-flips');
    expect(searchGuide('zzzz')).toEqual([]);
  });

  it('knows what links to an entry', () => {
    expect(backlinks('stack').map((e) => e.id)).toContain('op-call');
  });
});

describe('Try it programs', () => {
  const run = (id: string, seconds: number) => {
    const board = tryItBoard(guideEntry(id)!)!;
    const m = new Machine(compileBoard(board));
    m.runSeconds(seconds);
    return {
      board,
      m,
      view: (label: string) => m.views(false)[board.parts.find((p) => p.label === label)!.id],
    };
  };

  it('ADD shows 200 + 100 wrapping to 44', () => {
    const { view } = run('op-add', 5);
    const v = view('Display');
    expect(v?.kind === 'sevenseg' && v.value).toBe(44);
  });

  it('CALL leaves 9 on the display', () => {
    const { view } = run('op-call', 30);
    const v = view('Display');
    expect(v?.kind === 'sevenseg' && v.value).toBe(9);
  });

  it('the stack demo doubles three times', () => {
    const { view } = run('stack', 30);
    const v = view('Display');
    expect(v?.kind === 'sevenseg' && v.value).toBe(8);
  });

  it('the terminal demo prints its message', () => {
    const { view } = run('terminal', 2);
    const v = view('Terminal');
    const text =
      v?.kind === 'terminal' ? String.fromCharCode(...[...v.text].map((c) => (c < 32 ? 32 : c))) : '';
    expect(text).toContain('HELLO FROM THE ROM!');
  });

  it('the cache catches most accesses', () => {
    const { board, m } = run('cache', 1);
    const v = m.views(false)[board.parts.find((p) => p.type === 'cache')!.id];
    expect(v?.kind).toBe('cache');
    if (v?.kind === 'cache') expect(v.hits).toBeGreaterThan(v.misses * 3);
  });
});
