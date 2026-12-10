import { describe, expect, it } from 'vitest';
import {
  BoardBuilder,
  DEFAULT_MICROCODE,
  Keyboard,
  Machine,
  TICKS_PER_SECOND,
  compileBoard,
  type Board,
  type PartView,
} from '../../../src/engine';
import { computerBoard, type DeviceSpec } from '../../../src/boards/computer';
import { DISCOVERIES, DIAGNOSTIC_DISCOVERIES, discovery } from '../../../src/content/discoveries';
import { guideEntry } from '../../../src/content/guide';
import { Spotter, summarize } from '../../../src/ui/discover/spotter';

/** Run a board, 30 frames a second, and collect every discovery it makes. */
function spot(board: Board, seconds = 1, poke?: (m: Machine, frame: number) => void): string[] {
  const compiled = compileBoard(board);
  const m = new Machine(compiled);
  const s = new Spotter();
  const found = new Set<string>();
  const first = m.frame(true);
  let views: Record<string, PartView> = first.parts;
  for (const id of s.frame(
    views,
    first.diagnostics,
    () => false,
    () => DEFAULT_MICROCODE,
  ))
    found.add(id);
  for (let i = 1; i <= seconds * 30; i++) {
    poke?.(m, i);
    m.runFor(TICKS_PER_SECOND / 30, 500_000);
    const f = m.frame();
    views = { ...views, ...f.parts };
    for (const id of s.frame(
      views,
      f.diagnostics,
      (d) => found.has(d),
      () => DEFAULT_MICROCODE,
    ))
      found.add(id);
  }
  return [...found];
}

const ROW: DeviceSpec[] = [
  { type: 'rom' },
  { type: 'ram' },
  { type: 'keyboard', label: 'Keyboard' },
  { type: 'leds', label: 'LEDs' },
  { type: 'terminal', label: 'Terminal' },
];

const computer = (program: string, hz = 1000, row1 = ROW, psu?: Record<string, unknown>) =>
  computerBoard('Test', { hz, program, row1, ...(psu ? { psu } : {}) });

describe('discoveries', () => {
  it('are all distinct, and link to real Field Guide entries', () => {
    expect(new Set(DISCOVERIES.map((d) => d.id)).size).toBe(DISCOVERIES.length);
    for (const d of DISCOVERIES) if (d.guide) expect(guideEntry(d.guide), d.id).toBeDefined();
    for (const id of Object.values(DIAGNOSTIC_DISCOVERIES)) expect(discovery(id), id).toBeDefined();
  });
});

describe('spotting discoveries while it runs', () => {
  it('a program that ends', () => {
    const found = spot(computer('LDI 5\n OUT 2\n HLT'));
    expect(found).toContain('halted');
    expect(found).not.toContain('forever');
  });

  it('a program that never ends, and a jump to itself', () => {
    expect(spot(computer('loop: ADD #1\n OUT 2\n JMP loop', 100_000))).toContain('forever');
    const found = spot(computer('LDI 1\n OUT 2\nend: JMP end'));
    expect(found).toContain('spin');
    expect(spot(computer('loop: ADD #1\n OUT 2\n JMP loop'))).not.toContain('spin');
  });

  it('the stack, and losing it', () => {
    const calls = 'loop: CALL routine\n JMP loop\nroutine: RET';
    expect(spot(computer(calls))).toContain('stack');
    expect(spot(computer(calls, 1000, [{ type: 'rom' }, { type: 'leds' }]))).toContain('lost-stack');
  });

  it('text, keys and running off the end', () => {
    expect(spot(computer("LDI 'H'\n OUT 4\n HLT"))).toContain('hello');
    const reader = computer('wait: IN 1\n CMP #0\n JZ wait\n OUT 4\n JMP wait');
    const kb = reader.parts.find((p) => p.type === 'keyboard')!.id;
    expect(spot(reader)).not.toContain('keys');
    expect(
      spot(reader, 1, (m, i) => {
        if (i === 5) m.part<Keyboard>(kb)!.press(65);
      }),
    ).toContain('keys');
    expect(spot(computer('LDI 1\n .byte 0xEE, 0xEE'))).toContain('off-the-rails');
  });

  it('power trouble', () => {
    expect(spot(computer('loop: JMP loop', 1000, ROW, { capacity: 11 }))).toContain('brownout');
    expect(spot(computer('loop: JMP loop', 1000, ROW, { capacity: 4 }))).toContain('psu-tripped');
  });

  it('gates fighting, and gates that never settle', () => {
    const b = new BoardBuilder('Short');
    const one = b.part('constant', 2, 2, { value: 1 });
    const zero = b.part('constant', 2, 6, { value: 0 });
    const lamp = b.part('lamp', 10, 4, {});
    b.wire(one, 'Y', lamp, 'A');
    b.wire(zero, 'Y', lamp, 'A');
    expect(spot(b.build())).toContain('short-circuit');

    const o = new BoardBuilder('Ring');
    const not = o.part('not', 2, 2, {});
    o.wire(not, 'Y', not, 'A');
    expect(spot(o.build())).toContain('oscillation');
  });
});

describe('spotting discoveries in edits', () => {
  const s = new Spotter();

  it('wires added, and cut while running', () => {
    const board = computer('HLT');
    const before = summarize(board);
    const wired = { ...board, wires: [...board.wires, { ...board.wires[0]!, id: 'w-new' }] };
    expect(s.edit(before, wired, false)).toEqual(['first-wire']);
    const pasted = {
      ...wired,
      parts: [...board.parts, { ...board.parts[0]!, id: 'x1' }, { ...board.parts[0]!, id: 'x2' }],
    };
    expect(s.edit(before, pasted, false)).toEqual([]);
    const cut = { ...board, wires: board.wires.slice(1) };
    expect(s.edit(before, cut, false)).toEqual([]);
    expect(s.edit(before, cut, true)).toEqual(['live-cut']);
  });

  it('chips of your own, and chips inside them', () => {
    const board = computer('HLT');
    const before = summarize(board);
    const chip = { id: 'c1', name: 'Mine', color: 1, icon: [], w: 2, h: 2, pins: [], parts: [], wires: [] };
    expect(s.edit(before, { ...board, chips: [chip] }, false)).toEqual(['custom-chip']);
    const outer = { ...chip, id: 'c2', parts: [{ id: 'p', type: 'chip', x: 0, y: 0, props: { def: 'c1' } }] };
    expect(s.edit(before, { ...board, chips: [chip, outer] }, false)).toEqual(['custom-chip', 'nested-chip']);
  });

  it('a new program in a ROM', () => {
    const board = computer('HLT');
    const before = summarize(board);
    const rom = board.parts.find((p) => p.type === 'rom')!;
    const changed = {
      ...board,
      parts: board.parts.map((p) => (p === rom ? { ...p, props: { ...p.props, data: '10052102' } } : p)),
    };
    expect(s.edit(before, changed, false)).toEqual(['first-program']);
  });
});
