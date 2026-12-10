import { describe, expect, it } from 'vitest';
import {
  BoardBuilder,
  DEFAULT_MICROCODE,
  Machine,
  TICKS_PER_SECOND,
  compileBoard,
  type Board,
  type PartView,
} from '../../../src/engine';
import { computerBoard, type DeviceSpec } from '../../../src/boards/computer';
import { Narrator, aboutRate } from '../../../src/ui/narrate/narrator';

/** Run a board for `seconds`, 30 frames a second, and return what the narrator says. */
function watch(board: Board, seconds = 2, poke?: (m: Machine, frame: number) => void): string {
  const compiled = compileBoard(board);
  const m = new Machine(compiled);
  const n = new Narrator();
  n.setContext({ board, decode: compiled.decode, microcode: () => DEFAULT_MICROCODE });
  let views: Record<string, PartView> = m.frame(true).parts;
  n.observe(views, 0);
  const frames = Math.round(seconds * 30);
  for (let i = 1; i <= frames; i++) {
    poke?.(m, i);
    m.runFor(TICKS_PER_SECOND / 30, 500_000);
    views = { ...views, ...m.frame().parts };
    n.observe(views, (i * 1000) / 30);
  }
  return n.tell((frames * 1000) / 30).join(' ');
}

const DEVICES: DeviceSpec[] = [
  { type: 'rom' },
  { type: 'ram' },
  { type: 'keyboard', label: 'Keyboard' },
  { type: 'leds', label: 'LEDs' },
];

const computer = (program: string, hz = 1000, psu?: Record<string, unknown>) =>
  computerBoard('Test', { hz, program, row1: DEVICES, ...(psu ? { psu } : {}) });

describe('the narrator', () => {
  it('follows a counting loop, in words', () => {
    const text = watch(
      computer(`
LEDS = 2
        LDI 0
loop:   ADD #1
        OUT LEDS
        JMP loop`),
    );
    expect(text).toContain('going round and round `loop`');
    expect(text).toContain('Each time round it adds 1 to A, sends A to the LEDs and jumps back to `loop`.');
    expect(text).toMatch(/The LEDs (are changing too fast to follow|changed \d+ times)/);
  });

  it('says when the program has halted', () => {
    const text = watch(
      computer(`
        LDI 5
        OUT 2
end:    HLT`),
    );
    expect(text).toContain('ran HLT at `end` (0x04) and stopped');
    expect(text).toContain('Press Reset');
  });

  it('notices a program waiting for a key', () => {
    const text = watch(
      computer(`
wait:   IN 1
        CMP #0
        JZ wait
        OUT 2
        JMP wait`),
    );
    expect(text).toContain('waiting for a key');
  });

  it('spots a jump to itself', () => {
    const text = watch(
      computer(`
        LDI 1
        OUT 2
end:    JMP end`),
    );
    expect(text).toContain('spinning on a jump to itself at `end` (0x04)');
  });

  it('explains a stopped clock', () => {
    const board = computer('loop: JMP loop');
    const clock = board.parts.find((p) => p.type === 'clock')!;
    clock.props = { ...clock.props, running: false };
    expect(watch(board)).toContain('frozen, because the clock is stopped');
  });

  it('watches a slow clock one step at a time', () => {
    expect(watch(computer('loop: ADD #1\n JMP loop', 1), 1)).toContain('one clock tick at a time');
  });

  it('warns about a brownout, and a tripped supply', () => {
    expect(watch(computer('loop: JMP loop', 1000, { capacity: 9 }))).toMatch(
      /overloaded \(\d+ of 9 units\).*brownout/,
    );
    expect(watch(computer('loop: JMP loop', 1000, { capacity: 4 }))).toContain('The power supply tripped');
  });

  it('tells you what lamps did', () => {
    const b = new BoardBuilder('Lamp');
    const t = b.part('toggle', 2, 2, {}, 'A');
    const l = b.part('lamp', 10, 2, {}, 'Y');
    b.wire(t, 'Y', l, 'A');
    const board = b.build();
    expect(watch(board)).toContain('Nothing is changing');
    const text = watch(board, 2, (m, i) => {
      if (i === 10) m.setProps(t, { on: true });
    });
    expect(text).toContain('Lamp “Y” turned on.');
  });

  it('rounds rates the way people say them', () => {
    expect(aboutRate(0.4)).toBe('0.4');
    expect(aboutRate(123.4)).toBe('123');
    expect(aboutRate(3456)).toBe('3,500');
    expect(aboutRate(1_234_567)).toBe('1.2 million');
  });
});
