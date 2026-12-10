import { describe, expect, it } from 'vitest';
import { SCENARIOS, scenario } from '../../../src/content/scenarios';
import { compileBoard, Machine, type Board, type PartView } from '../../../src/engine';

const idOf = (board: Board, label: string) => board.parts.find((p) => p.label === label)!.id;
const cpuOf = (board: Board) => board.parts.find((p) => p.type === 'cpu')!.id;

function text(v: PartView | undefined): string {
  if (!v || v.kind !== 'terminal') return '';
  return String.fromCharCode(...[...v.text].map((c) => (c < 32 ? 32 : c)));
}

function boot(id: string) {
  const board = scenario(id)!.build();
  const m = new Machine(compileBoard(board));
  return { board, m };
}

describe('starter scenarios', () => {
  it.each(SCENARIOS.map((s) => [s.id, s] as const))('%s builds and compiles', (_id, s) => {
    const board = s.build();
    expect(board.parts.length).toBeGreaterThan(3);
    expect(board.notes.length).toBeGreaterThan(0);
    expect(() => new Machine(compileBoard(board)).runSeconds(0.01)).not.toThrow();
  });

  it('the minimal computer counts on its LEDs', () => {
    const { board, m } = boot('minimal');
    m.runSeconds(2);
    const leds = m.views(false)[idOf(board, 'LEDs')];
    expect(leds?.kind === 'leds' && leds.value).toBeGreaterThanOrEqual(3);
  });

  it('the memory test passes across two RAM chips', () => {
    const { board, m } = boot('two-ram');
    const cpu = m.cpu(cpuOf(board))!;
    for (let i = 0; i < 40 && !cpu.halted; i++) m.runSeconds(0.1);
    expect(cpu.halted).toBe(true);
    expect(text(m.views(false)[idOf(board, 'Terminal')])).toContain('RAM OK!');
  });

  it('the timer interrupts the main loop', () => {
    const { board, m } = boot('interrupts');
    m.runSeconds(2);
    const ticks = m.views(false)[idOf(board, 'Ticks')];
    expect(ticks?.kind === 'sevenseg' && ticks.value).toBeGreaterThanOrEqual(5);
  });
});
