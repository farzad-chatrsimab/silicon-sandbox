/**
 * Every example program assembles, fits in the prebuilt computer's ROM, and does what its
 * comment says when it runs on the standard SS-8 computer.
 */
import { describe, expect, it } from 'vitest';
import {
  assemble,
  cloneMicrocode,
  DEFAULT_MICROCODE,
  encodeHex,
  parseMicrocode,
  parseSteps,
  serializeMicrocode,
  TERM_COLS,
  validateMicrocode,
  type Display,
  type Leds,
  type Machine,
  type SevenSeg,
  type Terminal,
} from '../../../src/engine';
import { EXAMPLES, example } from '../../../src/programs';
import { computer, runToHalt } from './helpers';

const source = (id: string) => {
  const e = example(id);
  if (!e) throw new Error(`no example ${id}`);
  return e.source;
};

/** The terminal's text, row by row, without trailing spaces. */
function screen(m: Machine, id: string): string {
  const t = m.part<Terminal>(id)!;
  const rows: string[] = [];
  for (let r = 0; r * TERM_COLS < t.text.length; r++)
    rows.push(String.fromCharCode(...t.text.slice(r * TERM_COLS, (r + 1) * TERM_COLS)).trimEnd());
  return rows.join('\n');
}

const seconds = (m: Machine, s: number) => m.runFor(Math.round(s * 1e9));

describe('example programs', () => {
  it('all assemble cleanly and fit in the 128-byte ROM', () => {
    expect(EXAMPLES.length).toBeGreaterThanOrEqual(10);
    for (const e of EXAMPLES) {
      const r = assemble(e.source);
      expect(
        r.diagnostics.filter((d) => d.severity === 'error'),
        e.id,
      ).toEqual([]);
      expect(r.end, `${e.id} is ${r.end} bytes`).toBeLessThanOrEqual(128);
      expect(e.title.length, e.id).toBeGreaterThan(2);
      expect(e.summary.length, e.id).toBeGreaterThan(20);
    }
  });

  it('LED counter counts up', () => {
    const { m, ids } = computer(source('led-counter'), { hz: 100_000 });
    seconds(m, 0.05);
    const first = m.part<Leds>(ids.leds)!.value;
    seconds(m, 0.05);
    expect(m.part<Leds>(ids.leds)!.value).toBeGreaterThan(first);
  });

  it('adder adds the two halves of the switches', () => {
    const { m, ids } = computer(source('adder'), { hz: 100_000 });
    m.setProps(ids.switches, { value: 0x35 });
    seconds(m, 0.01);
    expect(m.part<SevenSeg>(ids.sevenseg)!.value).toBe(8);
    expect(m.part<Leds>(ids.leds)!.value).toBe(8);
  });

  it('multiply finds 6 x 7', () => {
    const { m, ids, cpu } = computer(source('multiply'), { hz: 100_000 });
    runToHalt(m, cpu);
    expect(m.peekAddr(ids.cpu, 0x80)).toBe(42);
    expect(m.part<SevenSeg>(ids.sevenseg)!.value).toBe(42);
  });

  it('keyboard echo prints what you type', () => {
    const { m, ids } = computer(source('keyboard-echo'), { hz: 100_000 });
    seconds(m, 0.02);
    for (const ch of 'HI') {
      m.pressKey(ch.charCodeAt(0));
      seconds(m, 0.005);
    }
    expect(screen(m, ids.terminal)).toContain('TYPE SOMETHING!\nHI');
    expect(m.part<Leds>(ids.leds)!.value).toBe('I'.charCodeAt(0));
  });

  it('fibonacci prints and keeps the sequence up to 233', () => {
    const { m, ids, cpu } = computer(source('fibonacci'), { hz: 1_000_000 });
    runToHalt(m, cpu);
    const fib = [1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233];
    expect(fib.map((_, i) => m.peekAddr(ids.cpu, 0x90 + i))).toEqual(fib);
    expect(screen(m, ids.terminal).replace(/\n/g, '')).toContain(fib.join(' '));
  });

  it('sprite draws a smiley', () => {
    const { m, ids, cpu } = computer(source('sprite'), { hz: 1_000_000 });
    runToHalt(m, cpu);
    const d = m.part<Display>(ids.display)!;
    // Row 0 is 00111100: pixels 2-5 of the sprite are lit.
    expect([12, 13, 14, 15, 16, 17, 18, 19].map((x) => d.pixel(x, 12))).toEqual([0, 0, 9, 9, 9, 9, 0, 0]);
    // The eyes on row 2 (10100101).
    expect(d.pixel(12, 14)).toBe(9);
    expect(d.pixel(13, 14)).toBe(0);
  });

  it('bouncing pixel keeps exactly one pixel lit, and moves it', () => {
    const { m, ids } = computer(source('bouncing-pixel'), { hz: 100_000 });
    const lit = () => {
      const d = m.part<Display>(ids.display)!;
      const out: number[] = [];
      for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) if (d.pixel(x, y)) out.push(y * 32 + x);
      return out;
    };
    // Sample it now and then: never more than one pixel, and it gets around.
    const seen = new Set<number>();
    for (let i = 0; i < 40; i++) {
      seconds(m, 0.007);
      const now = lit();
      expect(now.length).toBeLessThanOrEqual(1);
      if (now.length) seen.add(now[0]!);
    }
    expect(seen.size).toBeGreaterThan(5);
  });

  it('melody plays notes on the sound chip', () => {
    const { m } = computer(source('melody'), { hz: 100_000 });
    const notes = new Set<number>();
    for (let i = 0; i < 10; i++) {
      seconds(m, 0.02);
      for (const s of m.frame().sounds) notes.add(s.note);
    }
    expect(notes.has(49)).toBe(true);
    expect(notes.has(53)).toBe(true);
  });

  it('catch moves the paddle with the arrow keys and keeps score', () => {
    const { m, ids } = computer(source('catch'), { hz: 1_000_000 });
    seconds(m, 0.001);
    expect(m.peekAddr(ids.cpu, 0x82)).toBe(16);
    m.pressKey(0x14); // right
    seconds(m, 0.003);
    expect(m.peekAddr(ids.cpu, 0x82)).toBe(17);
    m.pressKey(0x13); // left
    m.pressKey(0x13);
    seconds(m, 0.006);
    expect(m.peekAddr(ids.cpu, 0x82)).toBe(15);
    // The paddle is drawn on the bottom row.
    const d = m.part<Display>(ids.display)!;
    expect([14, 15, 16].map((x) => d.pixel(x, 31))).toEqual([12, 12, 12]);
    // The first pixel falls in column 16, right above the paddle at 15: a catch.
    let best = 0;
    for (let i = 0; i < 30; i++) {
      seconds(m, 0.001);
      best = Math.max(best, m.part<SevenSeg>(ids.sevenseg)!.value);
    }
    expect(best).toBe(1);
  });
});

describe('Microcode Lab round trip', () => {
  it('an invented instruction assembles and runs on the CPU that has it', () => {
    // What the Lab does: copy the microcode, add an instruction, store it on the CPU.
    const mc = cloneMicrocode(DEFAULT_MICROCODE);
    mc.instructions.push({
      opcode: 0x70,
      mnemonic: 'INC',
      syntax: 'INC',
      operand: 'none',
      summary: 'A = A + 1.',
      steps: parseSteps('ALU=INC ALUO AI FU END').value,
    });
    expect(validateMicrocode(mc)).toEqual([]);
    const text = serializeMicrocode(mc);
    // The code editor assembles with the CPU's own microcode, read back from the property.
    const source = 'LDI 5\nINC\nINC\nOUT 3\nHLT';
    expect(assemble(source).ok).toBe(false);
    const r = assemble(source, parseMicrocode(text).mc);
    expect(r.ok).toBe(true);
    const { m, ids, cpu } = computer('', { cpu: { microcode: text }, rom: { data: encodeHex(r.image) } });
    runToHalt(m, cpu);
    expect(cpu.a).toBe(7);
    expect(m.part<SevenSeg>(ids.sevenseg)!.value).toBe(7);
  });

  it('breaking an instruction breaks programs in the way you would expect', () => {
    // LDI without PC+: the CPU runs its operand as the next instruction.
    const mc = cloneMicrocode(DEFAULT_MICROCODE);
    const ldi = mc.instructions.find((d) => d.mnemonic === 'LDI')!;
    ldi.steps = parseSteps('PCO MARI | MEMO AI END').value;
    expect(validateMicrocode(mc).some((i) => i.severity === 'warning' && i.opcode === 0x10)).toBe(true);
    // LDI 1 then the operand 0x01 runs as HLT: the CPU stops right there with A = 1.
    const r = assemble('LDI 1\nLDI 9\nHLT', mc);
    const { m, cpu } = computer('', {
      cpu: { microcode: serializeMicrocode(mc) },
      rom: { data: encodeHex(r.image) },
    });
    runToHalt(m, cpu);
    expect(cpu.a).toBe(1);
    expect(cpu.pc).toBe(2);
  });
});
