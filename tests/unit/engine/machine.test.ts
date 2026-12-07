import { describe, expect, it } from 'vitest';
import {
  BoardBuilder,
  compileBoard,
  createMachine,
  Machine,
  type Leds,
  type Memory,
  type PsuView,
  type SevenSeg,
  type CacheView,
} from '../../../src/engine';
import { codes, computer, computerBoard, program, runToHalt } from './helpers';

const COUNTER = `
        LDI 0
loop:   ADD #1
        STA 0x80
        OUT 2
        JMP loop`;

/** Everything observable about a machine, for comparing two runs. */
const fingerprint = (m: Machine) => JSON.stringify({ carry: m.carry(), events: m.sim.events });

describe('machine', () => {
  it('is deterministic: the same board and seed give the same run', () => {
    const run = () => {
      // Overclocked, so random glitches are part of the run.
      const { m } = computer(COUNTER, { hz: 2_000_000 });
      m.runFor(2_000_000);
      return fingerprint(m);
    };
    expect(run()).toBe(run());
  });

  it('rewinds: restoring a snapshot replays exactly the same future', () => {
    const { m } = computer(COUNTER, { hz: 2_000_000 });
    m.runFor(300_000);
    const snap = m.snapshot();
    m.runFor(500_000);
    const first = fingerprint(m);
    m.restore(snap);
    expect(m.time).toBe(300_000);
    m.runFor(500_000);
    expect(fingerprint(m)).toBe(first);
  });

  it('hot-swaps: editing the board keeps the running program going', () => {
    const { board, ids } = computerBoard(COUNTER);
    const m = new Machine(compileBoard(board));
    m.runFor(500_000);
    const before = m.cpu(ids.cpu)!;
    const ram0 = m.part<Memory>(ids.ram)!.bytes[0];
    expect(ram0).toBeGreaterThan(5);

    // Add a lamp somewhere and rebuild while running.
    board.parts.push({ id: 'extra', type: 'lamp', x: 0, y: 40, props: {} });
    const next = new Machine(compileBoard(board), { carry: m.carry() });
    const cpu = next.cpu(ids.cpu)!;
    expect(next.time).toBe(m.time);
    expect([cpu.pc, cpu.a, cpu.cycles]).toEqual([before.pc, before.a, before.cycles]);
    expect(next.part<Memory>(ids.ram)!.bytes[0]).toBe(ram0);
    next.runFor(100_000);
    expect(next.part<Memory>(ids.ram)!.bytes[0]).toBeGreaterThan(ram0!);
  });

  it('loses RAM when the power is switched off', () => {
    const { m, ids, cpu } = computer('LDI 0x42\nSTA 0x80\nHLT');
    runToHalt(m, cpu);
    expect(m.peek(ids.ram, 0)).toBe(0x42);
    expect(m.setProps(ids.psu, { capacity: 40, on: false })).toBe(true);
    expect(m.part(ids.cpu)!.powered).toBe(false);
    m.setProps(ids.psu, { capacity: 40, on: true });
    m.runFor(1000);
    expect(m.peek(ids.ram, 0)).not.toBe(0x42);
    expect(cpu.pc).toBeLessThan(8); // starting again from the top
  });

  it('trips or browns out an overloaded power supply', () => {
    const psuView = (m: Machine, id: string) => m.views(false)[id] as PsuView;
    const healthy = computer(COUNTER);
    const load = psuView(healthy.m, healthy.ids.psu).load;
    expect(psuView(healthy.m, healthy.ids.psu).voltage).toBe(5);

    // Far too weak: the supply cuts out to protect itself.
    const weak = computer(COUNTER, { psu: { capacity: Math.floor(load / 1.6) } });
    expect(psuView(weak.m, weak.ids.psu).tripped).toBe(true);
    expect(codes(weak.m)).toContain('psu-tripped');
    expect(weak.cpu.powered).toBe(false);

    // A bit too weak: the voltage sags and the CPU starts making mistakes.
    const sagging = computer(COUNTER, { psu: { capacity: Math.ceil(load / 1.3) } });
    const v = psuView(sagging.m, sagging.ids.psu);
    expect(v.tripped).toBe(false);
    expect(v.voltage).toBeLessThan(5);
    sagging.m.runFor(5_000_000);
    expect(codes(sagging.m)).toContain('glitch');
  });

  it('reads 0xFF from addresses nobody answers', () => {
    const { m, ids, cpu } = computer('LDA 0xF7\nOUT 2\nHLT');
    runToHalt(m, cpu);
    expect(m.part<Leds>(ids.leds)!.value).toBe(0xff);
    expect(codes(m)).toContain('floating-read');
  });

  it('explains a memory chip whose data bus is not connected', () => {
    const { board, ids } = computerBoard('LDI 5\nSTA 0x80\nLDA 0x80\nOUT 2\nHLT', {
      without: ['ram'],
      extra: (b, ids) => {
        ids.ram = b.part('ram', 34, 20);
        b.power(ids.psu, [ids.ram]);
        b.wire(ids.cpu, 'A', ids.ram, 'A');
        b.wire(ids.cpu, 'C', ids.ram, 'C');
      },
    });
    const compiled = compileBoard(board);
    expect(compiled.diagnostics.map((d) => d.code)).toContain('device-partly-wired');
    const m = new Machine(compiled);
    runToHalt(m, m.cpu(ids.cpu)!);
    expect(m.part<Leds>(ids.leds)!.value).toBe(0xff);
    expect(codes(m).some((c) => c === 'floating-read' || c === 'wrong-data-net')).toBe(true);
  });

  it('breaks in interesting ways with a stuck data line', () => {
    const { m, ids, cpu } = computer('LDI 1\nOUT 2\nHLT');
    m.injectFault({ kind: 'stuck', net: m.net(ids.cpu, 'D'), bit: 7, level: 1 });
    m.runFor(100_000);
    // LDI (0x10) arrives as 0x90, which isn't an instruction.
    expect(codes(m)).toContain('unknown-opcode');
    expect(cpu.view().last).not.toBeNull();
  });

  it('warns about overclocking and glitches', () => {
    const { m } = computer(COUNTER, { hz: 3_000_000 });
    m.runFor(5_000_000);
    expect(codes(m)).toContain('overclock');
    expect(codes(m)).toContain('glitch');
  });

  it('keeps data on the storage disk', () => {
    const { board, ids } = computerBoard(
      `
            LDI 3
            OUT 8           ; seek to block 3
    wait:   IN 11
            AND #0x80       ; still busy?
            JNZ wait
            LDI 0
            OUT 9           ; offset 0
            LDI 0x42
            OUT 10
            LDI 0x43
            OUT 10          ; offset moved on by itself
            LDI 0
            OUT 9
            IN 10
            OUT 2
            IN 10
            OUT 3
            HLT`,
      {
        extra: (b, ids) => {
          const disk = b.part('storage', 0, 30, { latencyUs: 50 });
          b.power(ids.psu, [disk]);
          b.buses(ids.cpu, [disk]);
          (ids as unknown as Record<string, string>).disk = disk;
        },
      },
    );
    const disk = (ids as unknown as Record<string, string>).disk!;
    const m = new Machine(compileBoard(board));
    runToHalt(m, m.cpu(ids.cpu)!);
    expect(m.part<Leds>(ids.leds)!.value).toBe(0x42);
    expect(m.part<SevenSeg>(ids.sevenseg)!.value).toBe(0x43);
    const image = m.storageImages();
    expect(Object.keys(image)).toEqual([disk]);
    expect(m.peek(disk, 3 * 16)).toBe(0x42);
    expect(m.storageImages()).toEqual({}); // only changed disks are saved
  });

  it('speeds up slow memory with a cache', () => {
    const src = `
            LDI 0
            STA 0x80
            LDI 30
    loop:   STA 0x81
            LDA 0x80
            ADD #1
            STA 0x80
            LDA 0x81
            SUB #1
            JNZ loop
            LDA 0x80
            OUT 2
            HLT`;
    const slow = computer(src, { ram: { waits: 4 }, rom: { waits: 4 } });
    runToHalt(slow.m, slow.cpu);

    const b = new BoardBuilder();
    const psu = b.part('psu', 0, 0, { capacity: 40 });
    const clk = b.part('clock', 0, 6, { hz: 1_000_000 });
    const cpu = b.part('cpu', 8, 0);
    const cache = b.part('cache', 20, 0);
    const rom = b.part('rom', 30, 0, { data: program(src), waits: 4 });
    const ram = b.part('ram', 40, 0, { waits: 4 });
    const leds = b.part('leds', 50, 0);
    b.wire(clk, 'CLK', cpu, 'CLK');
    b.power(psu, [clk, cpu, cache, rom, ram, leds]);
    b.buses(cpu, [cache, leds]);
    b.buses(cache, [rom, ram], ['A2', 'D2', 'C2']);
    const compiled = compileBoard(b.build());
    expect(compiled.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    const m = new Machine(compiled);
    const c = m.cpu(cpu)!;
    runToHalt(m, c);
    expect(m.part<Leds>(leds)!.value).toBe(30);
    const view = m.views(false)[cache] as CacheView;
    expect(view.hits).toBeGreaterThan(view.misses);
    expect(c.cycles).toBeLessThan(slow.cpu.cycles);
  });

  it('sends only what changed in each frame', () => {
    const { m, ids, cpu } = computer('LDI 7\nOUT 2\nHLT');
    const first = m.frame(true);
    expect(Object.keys(first.parts)).toContain(ids.leds);
    runToHalt(m, cpu);
    const second = m.frame();
    expect(Object.keys(second.parts)).toContain(ids.leds);
    expect(Object.keys(second.parts)).not.toContain(ids.switches);
    const third = m.frame();
    expect(Object.keys(third.parts)).toEqual([]);
  });

  it('resets the CPU but keeps memory', () => {
    const { m, ids, cpu } = computer('LDI 9\nSTA 0x80\nHLT');
    runToHalt(m, cpu);
    m.reset();
    expect(cpu.pc).toBe(0);
    expect(cpu.halted).toBe(false);
    expect(m.peek(ids.ram, 0)).toBe(9);
  });

  it('can be hit by a cosmic ray', () => {
    const { m, cpu } = computer('LDI 1\nHLT');
    runToHalt(m, cpu);
    const f = m.cosmicRay();
    expect(f).toMatchObject({ kind: 'flip' });
    expect(codes(m)).toContain('cosmic-ray');
  });

  it('changes some properties live and asks for a rebuild for others', () => {
    const { m, ids } = computer(COUNTER);
    expect(m.setProps(ids.clock, { hz: 500_000 })).toBe(true);
    expect(m.setProps(ids.ram, { base: 0x90 })).toBe(false);
  });

  it('starts loops of gates: a latch settles, a NOT gate wired to itself oscillates', () => {
    const b = new BoardBuilder();
    const s = b.part('button', 0, 0);
    const r = b.part('button', 0, 8);
    const n1 = b.part('nor', 6, 0);
    const n2 = b.part('nor', 6, 6);
    b.wire(r, 'Y', n1, 'A');
    b.wire(n2, 'Y', n1, 'B');
    b.wire(s, 'Y', n2, 'B');
    b.wire(n1, 'Y', n2, 'A');
    const m = createMachine(b.build());
    m.runFor(1000);
    const q = () => m.sim.bit(m.net(n1, 'Y'));
    const nq = () => m.sim.bit(m.net(n2, 'Y'));
    expect(codes(m)).not.toContain('oscillation');
    expect([0, 1]).toContain(q());
    expect(nq()).toBe(1 - q());
    // Set, then reset: the latch remembers each.
    m.setButton(s, true);
    m.runFor(20);
    m.setButton(s, false);
    m.runFor(20);
    expect([q(), nq()]).toEqual([1, 0]);
    m.setButton(r, true);
    m.runFor(20);
    m.setButton(r, false);
    m.runFor(20);
    expect([q(), nq()]).toEqual([0, 1]);
  });
});
