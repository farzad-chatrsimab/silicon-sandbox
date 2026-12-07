import { describe, expect, it } from 'vitest';
import {
  assemble,
  PHASE_EXEC,
  PHASE_FETCH,
  type Display,
  type Keyboard,
  type Leds,
  type Memory,
  type SevenSeg,
  type SoundChip,
  type Switches,
  type Terminal,
} from '../../../src/engine';
import { codes, computer, runToHalt } from './helpers';

describe('CPU running programs', () => {
  it('adds two numbers and shows them on the LEDs', () => {
    const { m, ids, cpu } = computer('LDI 5\nADD #3\nOUT 2\nHLT');
    runToHalt(m, cpu);
    expect(m.part<Leds>(ids.leds)!.value).toBe(8);
    expect(cpu.a).toBe(8);
    expect(cpu.instructions).toBe(4);
  });

  it('loops, using RAM for variables', () => {
    const { m, ids, cpu } = computer(`
            LDI 0
            STA 0x80        ; total = 0
            LDI 10
    loop:   STA 0x81        ; counter
            LDA 0x80
            ADD #3
            STA 0x80        ; total += 3
            LDA 0x81
            SUB #1
            JNZ loop
            LDA 0x80
            OUT 3
            HLT`);
    runToHalt(m, cpu);
    expect(m.part<Memory>(ids.ram)!.bytes[0]).toBe(30);
    expect(m.part<SevenSeg>(ids.sevenseg)!.value).toBe(30);
  });

  it('calls subroutines and uses the stack', () => {
    const { m, ids, cpu } = computer(`
            LDI 7
            PUSH A
            LDI 21
            CALL double
            OUT 2           ; 42
            POP B
            LDA B
            OUT 3           ; 7
            HLT
    double: LDB A
            ADD B
            RET`);
    runToHalt(m, cpu);
    expect(m.part<Leds>(ids.leds)!.value).toBe(42);
    expect(m.part<SevenSeg>(ids.sevenseg)!.value).toBe(7);
    expect(cpu.sp).toBe(0xf0);
  });

  it('branches on flags', () => {
    const run = (a: number, b: number) => {
      const { m, ids, cpu } = computer(`
            LDI ${a}
            CMP #${b}
            JZ equal
            JC less
            LDI 3       ; greater
            JMP show
    equal:  LDI 1
            JMP show
    less:   LDI 2
    show:   OUT 2
            HLT`);
      runToHalt(m, cpu);
      return m.part<Leds>(ids.leds)!.value;
    };
    expect(run(5, 5)).toBe(1);
    expect(run(3, 5)).toBe(2);
    expect(run(9, 5)).toBe(3);
  });

  it('indexes memory through B', () => {
    const { m, ids, cpu } = computer(`
            LDB #data
            LDA [B]
            OUT 2
            LDI 0x55
            LDB #0x90
            STA [B]
            HLT
    data:   .byte 0x2A`);
    runToHalt(m, cpu);
    expect(m.part<Leds>(ids.leds)!.value).toBe(0x2a);
    expect(m.part<Memory>(ids.ram)!.bytes[0x10]).toBe(0x55);
  });

  it('reads switches and keys, writes the terminal', () => {
    const { m, ids, cpu } = computer(`
            IN 0
            OUT 2
    wait:   IN 1
            CMP #0
            JZ wait
            OUT 4
            CMP #'!'
            JNZ wait
            HLT`);
    m.part<Switches>(ids.switches)!.setManual(0x5a);
    m.runFor(100_000);
    for (const ch of 'HI!') m.pressKey(ch.charCodeAt(0));
    runToHalt(m, cpu);
    expect(m.part<Leds>(ids.leds)!.value).toBe(0x5a);
    expect(m.part<Terminal>(ids.terminal)!.lines()[0]).toBe('HI!');
    expect(m.part<Keyboard>(ids.keyboard)!.buffer).toEqual([]);
  });

  it('draws on the pixel display and reads it back', () => {
    const { m, ids, cpu } = computer(`
            LDI 3
            STA 0xF0        ; X
            LDI 4
            STA 0xF1        ; Y
            LDI 9
            STA 0xF2        ; plot
            LDI 0
            LDA 0xF2        ; read the pixel back
            OUT 2
            LDI 0x85
            STA 0xF3        ; clear to colour 5
            HLT`);
    runToHalt(m, cpu);
    const d = m.part<Display>(ids.display)!;
    expect(m.part<Leds>(ids.leds)!.value).toBe(9);
    expect(d.pixel(0, 0)).toBe(5);
    expect(d.pixel(3, 4)).toBe(5);
  });

  it('handles timer interrupts', () => {
    const { m, ids, cpu } = computer(
      `
            JMP main
            .org 0x10
    handler:
            PUSH A
            PUSH F
            LDA 0x80
            ADD #1
            STA 0x80
            LDI 3
            STA 0xF6        ; acknowledge the timer
            STA 0xFA        ; end of interrupt
            POP F
            POP A
            RET
    main:   LDI 0
            STA 0x80
            LDI 0x10
            STA 0xF9        ; vector
            LDI 1
            STA 0xF8        ; mask: IN0
            LDI 200
            STA 0xF5        ; reload
            STA 0xF4        ; count
            LDI 3
            STA 0xF6        ; start, with interrupts
    loop:   LDA 0x80
            CMP #3
            JNZ loop
            HLT`,
      {
        extra: (b, ids) => {
          b.wire(ids.clock, 'CLK', ids.timer, 'CLK');
          b.wire(ids.timer, 'INT', ids.irq, 'IN0');
        },
      },
    );
    runToHalt(m, cpu);
    expect(m.part<Memory>(ids.ram)!.bytes[0]).toBe(3);
    expect(cpu.sp).toBe(0xf0);
    expect(codes(m)).not.toContain('inta-floating');
  });

  it('wakes from HLT on an interrupt', () => {
    const { m, ids, cpu } = computer(
      `
            JMP main
    handler:
            LDI 0xAA
            OUT 2
            STA 0xFA
            RET
    main:   LDI 2
            STA 0xF9
            LDI 1
            STA 0xF8
            HLT
            LDI 0x55
            OUT 3
    stop:   JMP stop`,
      { extra: (b, ids) => b.wire(ids.keyboard, 'INT', ids.irq, 'IN0') },
    );
    runToHalt(m, cpu);
    m.pressKey(65);
    m.runFor(200_000);
    expect(m.part<Leds>(ids.leds)!.value).toBe(0xaa);
    expect(m.part<SevenSeg>(ids.sevenseg)!.value).toBe(0x55);
    expect(cpu.halted).toBe(false);
  });

  it('plays notes on the sound chip', () => {
    const { m, ids, cpu } = computer('LDI 49\nOUT 5\nLDI 1\nOUT 6\nHLT');
    runToHalt(m, cpu);
    expect(m.part<SoundChip>(ids.sound)!.note).toBe(49);
    const sounds = m.frame().sounds.filter((s) => s.part === ids.sound);
    expect(sounds.at(-1)).toMatchObject({ note: 49, ctrl: 1 });
  });

  it('runs into unknown opcodes with an explanation', () => {
    const { m, cpu } = computer('.byte 0xFF\nHLT');
    runToHalt(m, cpu);
    expect(codes(m)).toContain('unknown-opcode');
  });

  it('waits for slow memory', () => {
    const cycles = (waits: number) => {
      const { m, cpu } = computer('LDA 0x80\nLDA 0x81\nHLT', { ram: { waits } });
      runToHalt(m, cpu);
      return cpu.cycles;
    };
    expect(cycles(3) - cycles(0)).toBe(6);
  });
});

describe('stepping', () => {
  it('micro-steps through fetch and execute', () => {
    const { m, cpu } = computer('LDI 5\nHLT', { hz: 4 });
    m.microStep();
    expect(cpu.view().last).toMatchObject({ phase: PHASE_FETCH, step: 0 });
    expect(cpu.mar).toBe(0);
    m.microStep();
    expect(cpu.ir).toBe(0x10);
    expect(cpu.pc).toBe(1);
    m.microStep();
    expect(cpu.view().last).toMatchObject({ phase: PHASE_EXEC, step: 0 });
    m.microStep();
    expect(cpu.a).toBe(5);
    expect(cpu.atBoundary).toBe(true);
  });

  it('steps one instruction at a time, also with a manual clock', () => {
    const { m, cpu } = computer('LDI 1\nADD #2\nADD #3\nHLT', { hz: 0 });
    expect(m.step().reason).toBe('step');
    expect(cpu.a).toBe(1);
    m.step();
    expect(cpu.a).toBe(3);
    m.step();
    expect(cpu.a).toBe(6);
    expect(m.step().reason).toBe('halt');
  });

  it('stops at breakpoints and memory watches', () => {
    const src = 'start: LDI 0\nloop: ADD #1\nSTA 0x80\nJMP loop';
    const { m, cpu } = computer(src);
    const loop = assemble(src).symbols.LOOP!;
    m.setBreakpoints(cpu.id, [loop]);
    const r = m.runFor(1_000_000);
    expect(r.reason).toBe('breakpoint');
    expect(r.hit).toMatchObject({ kind: 'pc', addr: loop });
    expect(cpu.pc).toBe(loop);
    const again = m.runFor(1_000_000);
    expect(again.reason).toBe('breakpoint');
    expect(cpu.a).toBe(1);
    m.setBreakpoints(cpu.id, []);
    m.setWatches(cpu.id, [0x80]);
    const w = m.runFor(1_000_000);
    expect(w.reason).toBe('watch');
    expect(w.hit).toMatchObject({ kind: 'watch', addr: 0x80 });
  });
});
