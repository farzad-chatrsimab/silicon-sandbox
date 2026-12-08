/**
 * The Machine: a running instance of a compiled board.
 *
 * It owns the logic simulation (which also keeps time), the bus fabric and one runtime
 * object per part, and offers everything the UI needs: run / step / micro-step,
 * input (keys, switches, buttons), debugging (peek, poke, registers, breakpoints),
 * faults, snapshots for rewind, and per-frame views.
 *
 * It is plain TypeScript with no DOM: the worker runs it, and tests drive it directly.
 */
import {
  BusFabric,
  createMaster,
  type BusDevice,
  type BusEvent,
  type BusMaster,
  type BusSnapshot,
  type DiagText,
} from './bus';
import type { CompiledBoard, CompiledPart } from './compiler';
import { Cpu, type CpuRegister } from './cpu/cpu';
import { compileExpr, isExprError, type CompiledExpr, type ExprEnv, type ExprRegister } from './debug/expr';
import { Cache } from './devices/cache';
import { Display } from './devices/display';
import { InterruptController, Timer } from './devices/interrupts';
import { Keyboard, Leds, SevenSeg, SoundChip, Switches, Terminal } from './devices/io';
import { Memory } from './devices/memory';
import { Storage } from './devices/storage';
import { encodeHex } from './hex';
import { BusTap, LOGIC_TYPES, LogicPart } from './logic/components';
import { Rng } from './rng';
import type { BreakInfo, Ctx, PartRuntime, SavedPart, SoundEvent } from './runtime/base';
import { Clock, PowerSupply, TRIP_RATIO } from './runtime/power';
import { EV_TIMER } from './sim/queue';
import { LogicSim, TICKS_PER_SECOND, type LogicSnapshot, type SimComponent } from './sim/logic';
import type { Diagnostic, Props, Severity } from './types';
import type { PartView } from './views';

export { TICKS_PER_SECOND };

export interface MachineOptions {
  seed?: number;
  /** Simulation time to start at (keeps the clock going across a rebuild). */
  time?: number;
  /** Part states carried over from the previous machine (hot swap). */
  carry?: MachineCarry;
}

/** Live state carried from one machine to the next when the board is edited while running. */
export interface MachineCarry {
  time: number;
  rng: number;
  parts: Record<string, SavedPart>;
  /** Logic values by `part:port`, so wires keep their levels across the rebuild. */
  nets: Record<string, [number, number, number]>;
  faults: Fault[];
  breakpoints: Record<string, number[]>;
  watches: Record<string, number[]>;
  /** Instruction and condition breakpoints per CPU. */
  debug?: Record<string, DebugSpec>;
}

export interface MachineSnapshot {
  time: number;
  rng: number;
  sim: LogicSnapshot;
  bus: BusSnapshot;
  parts: Record<string, SavedPart>;
  faults: Fault[];
}

/**
 * Something broken on purpose. `stuck`: one bit of the wire at `port` (`part:port`, as in
 * `CompiledBoard.portNet`) is forced to 0 or 1 whatever drives it, until repaired; keyed
 * by a pin rather than a net number, it survives edits to the board. `flip`: one bit of a
 * CPU register or a byte of memory (`target` = register name or offset) flips, once.
 */
export type Fault =
  | { kind: 'stuck'; port: string; bit: number; level: 0 | 1 }
  | { kind: 'flip'; part: string; target: string; bit: number };

/** Breakpoints of one CPU (see {@link Machine.setDebug}). */
export interface DebugSpec {
  /** Stop before running the instruction at these addresses. */
  pcs: number[];
  /** Stop when the CPU writes to these memory addresses. */
  writes: number[];
  /** Stop before running any instruction with one of these opcodes. */
  opcodes: number[];
  /** Stop when one of these expressions (see `debug/expr.ts`) turns true. */
  conditions: string[];
  /** Labels and constants the conditions may use. */
  symbols?: Record<string, number>;
}

export interface RuntimeDiagnostic extends Diagnostic {
  time: number;
  count: number;
}

export type StopReason = 'time' | 'budget' | 'breakpoint' | 'watch' | 'halt' | 'idle' | 'step';

export interface RunResult {
  reason: StopReason;
  /** Events processed. */
  events: number;
  /** Simulated time advanced (ticks). */
  advanced: number;
  hit?: BreakInfo;
}

export interface NetState {
  /** Logic nets: value / unknown / floating bit masks, last change time, conflicts. */
  val: Int32Array;
  x: Int32Array;
  z: Int32Array;
  changed: Float64Array;
  conflict: Int32Array;
  /** System bus nets: last value (-1 = never driven), time it moved, control lines. */
  bus: Int32Array;
  busTime: Float64Array;
  ctrl: Int32Array;
}

export interface MachineFrame {
  time: number;
  parts: Record<string, PartView>;
  nets: NetState;
  events: BusEvent[];
  diagnostics: RuntimeDiagnostic[] | null;
  sounds: SoundEvent[];
  /**
   * Logic analyzer samples since the last frame, five numbers each: channel, time, value,
   * unknown bits, floating bits (see {@link Machine.setTrace}). Null when nothing changed.
   */
  trace: Float64Array | null;
  /** Time from which samples were dropped because too many arrived at once (-1 = none). */
  traceGap: number;
  /** Which `setTrace` call the channel numbers refer to. */
  traceId: number;
  /** Wires broken on purpose and still broken. */
  faults: Fault[];
}

/** Most analyzer samples kept between two frames. */
const TRACE_MAX = 8192;

/** Debugger state of one CPU: opcodes to stop at, and conditions with their last value. */
interface CpuDebug {
  opcodes: Uint8Array;
  anyOpcode: boolean;
  conditions: { text: string; expr: CompiledExpr; was: boolean }[];
}

const MAX_DIAGNOSTICS = 120;
/** How long after power-on a loop of gates that is still "unknown" gets its nudge (ns). */
const LOOP_KICK_DELAY = 50;

/** Fires once after start-up and nudges loops of gates out of "unknown" (see `LogicSim.kick`). */
class LoopKicker implements SimComponent {
  constructor(readonly nets: number[]) {}
  evaluate(): void {}
  onTimer(sim: LogicSim): void {
    for (const n of this.nets) sim.kick(n);
  }
}
const MAX_SOUNDS = 256;

export class Machine implements Ctx {
  readonly sim = new LogicSim();
  readonly fabric: BusFabric;
  readonly rng: Rng;
  readonly parts = new Map<string, PartRuntime>();
  readonly cpus: Cpu[] = [];
  readonly clocks: Clock[] = [];
  readonly psus: PowerSupply[] = [];
  readonly masters = new Map<string, BusMaster>();
  /** Driver slot → owning part (for short-circuit diagnostics). */
  private slotOwner: string[] = [];
  private faults: Fault[] = [];
  private diags = new Map<string, RuntimeDiagnostic>();
  private diagVersion = 0;
  private sentDiagVersion = -1;
  private sounds: SoundEvent[] = [];
  private hit: BreakInfo | null = null;
  private halted: BreakInfo | null = null;
  private lastEventId = 0;
  private sentVersions = new Map<string, number>();
  private compiledById = new Map<string, CompiledPart>();
  /** Component index of the loop kicker (-1 = the board has no loops of gates). */
  private kicker = -1;
  private debugSpecs = new Map<string, DebugSpec>();
  private debugState = new Map<string, CpuDebug>();
  /** Logic analyzer: the net of each channel (-1 = not wired), and the channels on each net. */
  private traceNets: number[] = [];
  private traceOf = new Map<number, number[]>();
  private traceBuf: number[] = [];
  private traceGap = -1;
  private traceId = 0;

  constructor(
    readonly compiled: CompiledBoard,
    opts: MachineOptions = {},
  ) {
    this.rng = new Rng(opts.carry?.rng ?? opts.seed ?? 0x5eed1234);
    this.sim.initNets(compiled.nets.map((n) => (n.kind === 'logic' ? n.width : 0)));
    this.fabric = new BusFabric(compiled.nets.length, this);
    this.sim.listener = {
      onConflict: (net) => this.onShort(net),
      onOscillation: (net) => this.onOscillation(net),
    };
    this.sim.onTrace = (net) =>
      this.traceNet(net, this.sim.netVal[net]!, this.sim.netX[net]!, this.sim.netZ[net]!);
    this.fabric.onTrace = (net, value) =>
      this.traceNet(net, value < 0 ? 0 : value & 0xff, 0, value < 0 ? 0xff : 0);
    for (const p of compiled.parts) this.compiledById.set(p.id, p);
    for (const m of compiled.masters) {
      const name = this.compiledById.get(m.id)?.name ?? m.id;
      this.masters.set(m.id, createMaster(m.id, name, m.addrNet, m.dataNet, m.ctrlNet));
    }
    for (const p of compiled.parts) this.build(p);
    if (compiled.loopSeeds.length)
      this.kicker = this.sim.addComponent(new LoopKicker(compiled.loopSeeds), []);
    // A CPU knows the nominal speed of a Clock wired straight to it (overclock checks).
    for (const cpu of this.cpus) {
      const src = this.clocks.find((c) => cpu.clkNet >= 0 && this.sim.drvNet[c.slot] === cpu.clkNet);
      if (src) cpu.sourceHz = () => (src.manual ? 0 : src.hz);
    }
    for (const e of compiled.decode) {
      const master = this.masters.get(e.master);
      const dev = this.parts.get(e.device) as unknown as BusDevice | undefined;
      if (!master || !dev) continue;
      const table = e.space === 'mem' ? master.mem : master.io;
      for (let i = 0; i < e.size; i++)
        table[(e.base + i) & 0xff]!.push({ dev, offset: i, dataNet: e.dataNet });
      if (e.irq) master.irqDevices.push({ dev, offset: 0, dataNet: e.dataNet });
    }
    const t = opts.carry?.time ?? opts.time ?? 0;
    this.sim.now = t;
    this.fabric.now = t;
    this.start(opts.carry);
  }

  // ---------------------------------------------------------------- building

  net(partId: string, port: string): number {
    const n = this.compiled.portNet[`${partId}:${port}`];
    if (n === undefined) return -1;
    const kind = this.compiled.nets[n]!.kind;
    return kind === 'invalid' || kind === 'none' ? -1 : n;
  }

  private logicNet(partId: string, port: string): number {
    const n = this.net(partId, port);
    return n >= 0 && this.compiled.nets[n]!.kind === 'logic' ? n : -1;
  }

  private driver(partId: string, port: string): number {
    const slot = this.sim.addDriver(this.logicNet(partId, port));
    this.slotOwner[slot] = partId;
    return slot;
  }

  private listen(rt: PartRuntime & SimComponent, inputs: number[]): void {
    rt.comp = this.sim.addComponent(rt, inputs);
  }

  private build(p: CompiledPart): void {
    const { id, type, name } = p;
    const props: Props = p.props;
    let rt: PartRuntime;
    switch (type) {
      case 'cpu': {
        const master = this.masters.get(id)!;
        const clk = this.logicNet(id, 'CLK');
        const cpu = new Cpu(id, name, this, props, master, clk);
        cpu.maxHz = p.def.maxHz ?? cpu.maxHz;
        this.listen(cpu, [clk]);
        this.cpus.push(cpu);
        rt = cpu;
        break;
      }
      case 'clock': {
        const clock = new Clock(id, name, this, props, this.driver(id, 'CLK'));
        this.listen(clock, []);
        this.clocks.push(clock);
        rt = clock;
        break;
      }
      case 'psu': {
        const psu = new PowerSupply(id, name, this, props);
        this.psus.push(psu);
        rt = psu;
        break;
      }
      case 'rom':
      case 'ram':
        rt = new Memory(id, type, name, this, props);
        break;
      case 'leds':
        rt = new Leds(
          id,
          name,
          this,
          props,
          [0, 1, 2, 3, 4, 5, 6, 7].map((i) => this.driver(id, `Q${i}`)),
        );
        break;
      case 'sevenseg':
        rt = new SevenSeg(id, name, this, props);
        break;
      case 'terminal':
        rt = new Terminal(id, name, this, props);
        break;
      case 'display':
        rt = new Display(id, name, this, props);
        break;
      case 'keyboard':
        rt = new Keyboard(id, name, this, props, this.driver(id, 'INT'));
        break;
      case 'switches': {
        const nets = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => this.logicNet(id, `D${i}`));
        const sw = new Switches(id, name, this, props, nets);
        this.listen(sw, nets);
        rt = sw;
        break;
      }
      case 'sound':
        rt = new SoundChip(id, name, this, props);
        break;
      case 'storage':
        rt = new Storage(id, name, this, props);
        break;
      case 'timer': {
        const clk = this.logicNet(id, 'CLK');
        const timer = new Timer(id, name, this, props, clk, this.driver(id, 'INT'));
        this.listen(timer, [clk]);
        rt = timer;
        break;
      }
      case 'irq': {
        const ins = [0, 1, 2, 3].map((i) => this.logicNet(id, `IN${i}`));
        const irq = new InterruptController(id, name, this, props, ins);
        this.listen(irq, ins);
        rt = irq;
        break;
      }
      case 'cache': {
        rt = new Cache(id, name, this, props, this.masters.get(id)!);
        break;
      }
      case 'bustap': {
        const n = this.net(id, 'BUS');
        const bus =
          n >= 0 && (this.compiled.nets[n]!.kind === 'addr' || this.compiled.nets[n]!.kind === 'data')
            ? n
            : -1;
        rt = new BusTap(
          id,
          name,
          this,
          props,
          bus,
          [0, 1, 2, 3, 4, 5, 6, 7].map((i) => this.driver(id, `B${i}`)),
        );
        break;
      }
      default: {
        if (!LOGIC_TYPES.has(type)) return;
        const ins: Record<string, number> = {};
        const outs: Record<string, number> = {};
        for (const port of p.ports) {
          if (port.dir === 'in') ins[port.id] = this.logicNet(id, port.id);
          else outs[port.id] = this.driver(id, port.id);
        }
        const lp = new LogicPart(id, type, name, this, props, ins, outs);
        this.listen(lp, Object.values(ins));
        rt = lp;
      }
    }
    this.parts.set(id, rt);
  }

  /** Power up every part (fresh, or carrying state over from the previous machine). */
  private start(carry?: MachineCarry): void {
    if (carry) {
      for (const [key, n] of Object.entries(this.compiled.portNet)) {
        const v = carry.nets[key];
        if (v && this.compiled.nets[n]!.kind === 'logic') this.sim.setNet(n, v[0], v[1], v[2]);
      }
    }
    if (this.kicker >= 0) this.sim.timer(this.kicker, LOOP_KICK_DELAY, 0);
    const want = this.computePower();
    for (const [id, part] of this.parts) {
      const saved = carry?.parts[id];
      const on = want.get(id) ?? true;
      if (saved) {
        part.setState(saved.state);
        part.powered = saved.powered;
        // Still powered: pick up where it was. Otherwise power it on fresh, or let it die.
        if (saved.powered && on) part.resume();
        else part.setPowered(on);
      } else {
        part.setPowered(on);
      }
    }
    for (const part of this.parts.values()) if (part instanceof BusTap) part.start();
    if (carry) {
      // Wires broken on purpose stay broken (and explained) across edits to the board.
      this.faults = carry.faults.filter((f) => f.kind === 'stuck');
      for (const f of this.faults) {
        this.applyFault(f);
        this.explainFault(f);
      }
      for (const [id, list] of Object.entries(carry.breakpoints)) {
        const cpu = this.cpu(id);
        if (cpu) for (const a of list) cpu.breakpoints[a & 0xff] = 1;
      }
      for (const [id, list] of Object.entries(carry.watches)) {
        const cpu = this.cpu(id);
        if (cpu) for (const a of list) cpu.watches[a & 0xff] = 1;
      }
      for (const [id, spec] of Object.entries(carry.debug ?? {})) this.setDebug(id, spec);
    }
    this.sim.evaluateAll();
  }

  /** Who gets power: parts on a live supply's net (logic parts never need it). */
  private computePower(): Map<string, boolean> {
    const want = new Map<string, boolean>();
    for (const part of this.parts.values()) {
      const def = this.compiledById.get(part.id)?.def;
      if (!def?.power) want.set(part.id, part.type !== 'psu' || (part as PowerSupply).live);
    }
    for (const pn of this.compiled.power) {
      const psus = pn.psus.map((id) => this.parts.get(id) as PowerSupply);
      let capacity = psus.reduce((s, p) => s + (p.live ? p.capacity : 0), 0);
      const ratio = capacity > 0 ? pn.load / capacity : Infinity;
      if (capacity > 0 && ratio > TRIP_RATIO) {
        for (const p of psus) if (p.live) p.tripped = true;
        capacity = 0;
        this.diag(
          'psu-tripped',
          'error',
          psus.map((p) => p.id),
          () => ({
            title: 'Power supply switched itself off',
            detail: `The parts on its power line need ${pn.load} units, far more than it can give. Its overload protection tripped to stop it overheating, and everything on that line lost power.`,
            fix: 'Remove some parts or add capacity, then switch the supply off and on again.',
          }),
        );
      }
      const brown = capacity > 0 && pn.load > capacity ? pn.load / capacity - 1 : 0;
      for (const p of psus) {
        p.load = pn.load;
        p.netCapacity = capacity;
        p.touch();
      }
      for (const id of pn.consumers) {
        want.set(id, capacity > 0);
        const part = this.parts.get(id);
        if (part) part.brownout = brown;
      }
    }
    for (const part of this.parts.values()) if (!want.has(part.id)) want.set(part.id, false);
    return want;
  }

  /** Re-apply power after a supply was switched or tripped. */
  private updatePower(): void {
    const want = this.computePower();
    for (const [id, part] of this.parts) part.setPowered(want.get(id) ?? false);
  }

  // ---------------------------------------------------------------- Ctx

  diag(code: string, severity: Severity, parts: string[], text: () => DiagText, detail = ''): void {
    const key = code + '|' + parts.join(',') + (detail ? '|' + detail : '');
    const existing = this.diags.get(key);
    if (existing) {
      existing.count++;
      existing.time = this.sim.now;
      this.diagVersion++;
      return;
    }
    if (this.diags.size >= MAX_DIAGNOSTICS) {
      const oldest = [...this.diags.entries()].sort((a, b) => a[1].time - b[1].time)[0];
      if (oldest) this.diags.delete(oldest[0]);
    }
    const t = text();
    const top = [...new Set(parts.map((id) => this.compiledById.get(id)?.top ?? id))];
    this.diags.set(key, { code, severity, ...t, parts: top, time: this.sim.now, count: 1 });
    this.diagVersion++;
  }

  sound(ev: SoundEvent): void {
    if (this.sounds.length >= MAX_SOUNDS) this.sounds.shift();
    this.sounds.push(ev);
  }

  breakpoint(info: BreakInfo): void {
    if (info.kind === 'halt') this.halted = info;
    else this.hit ??= info;
  }

  private onShort(net: number): void {
    const owners = [
      ...new Set(this.sim.netDrivers[net]!.map((s) => this.slotOwner[s]).filter((x): x is string => !!x)),
    ];
    this.diag('short-circuit', 'error', owners, () => ({
      title: 'Short circuit!',
      detail: `${owners.map((id) => this.parts.get(id)?.name ?? id).join(' and ')} are driving the same wire with opposite values (one says 1, the other 0). In real hardware that's a short: a lot of current, a lot of heat. The wire reads as unknown (?).`,
      fix: 'Never wire two outputs together. Use a gate to combine them.',
    }));
  }

  private onOscillation(net: number): void {
    const owners = [
      ...new Set(this.sim.netDrivers[net]!.map((s) => this.slotOwner[s]).filter((x): x is string => !!x)),
    ];
    this.diag('oscillation', 'warning', owners, () => ({
      title: 'A wire never settles',
      detail:
        'This wire flips between 0 and 1 as fast as the gates can switch, forever: a feedback loop with no memory, like a NOT gate feeding itself. It has been frozen at unknown (?) so the rest of the board can keep running.',
      fix: 'Break the loop, or put a flip-flop in it so it changes only on clock edges.',
    }));
  }

  // ---------------------------------------------------------------- running

  get time(): number {
    return this.sim.now;
  }

  /**
   * Run for `ticks` of simulated time, or until a breakpoint / the event budget.
   * Returns why it stopped.
   */
  runFor(ticks: number, maxEvents = 2_000_000): RunResult {
    const start = this.sim.now;
    const startEvents = this.sim.events;
    const until = start + Math.max(0, ticks);
    this.hit = null;
    let reason: StopReason = 'time';
    while (this.sim.queue.peekTime() <= until) {
      if (this.sim.events - startEvents >= maxEvents) {
        reason = 'budget';
        break;
      }
      this.sim.step();
      this.fabric.now = this.sim.now;
      const hit = this.hit as BreakInfo | null;
      if (hit) {
        reason = hit.kind === 'watch' ? 'watch' : 'breakpoint';
        break;
      }
    }
    if (reason === 'time' && until > this.sim.now) this.sim.now = until;
    this.fabric.now = this.sim.now;
    const hit = this.hit ?? undefined;
    this.hit = null;
    return { reason, events: this.sim.events - startEvents, advanced: this.sim.now - start, hit };
  }

  /**
   * Advance to the next moment anything happens: a gate's output settling one gate delay
   * later, a clock edge, a slow device finishing. With nothing scheduled, manual clocks
   * get a pulse. This is the finest step there is.
   */
  stepChange(maxTicks = 60 * TICKS_PER_SECOND): RunResult {
    let next = this.sim.queue.peekTime();
    if (next === Infinity || next > this.sim.now + maxTicks) {
      if (!this.pulseManual()) return { reason: 'idle', events: 0, advanced: 0 };
      next = this.sim.queue.peekTime();
      if (next === Infinity) return { reason: 'idle', events: 0, advanced: 0 };
    }
    const r = this.runFor(Math.max(0, next - this.sim.now));
    return r.reason === 'time' ? { ...r, reason: 'step' } : r;
  }

  /** Run for a number of (simulated) seconds. */
  runSeconds(seconds: number, maxEvents?: number): RunResult {
    return this.runFor(Math.round(seconds * TICKS_PER_SECOND), maxEvents);
  }

  /**
   * Advance until something happens: a CPU micro-step (or, with no CPU, a rising clock edge).
   * Manual clocks are pulsed. Never jumps more than `maxTicks` of simulated time.
   */
  microStep(cpuId?: string, maxTicks = 60 * TICKS_PER_SECOND): RunResult {
    return this.advanceUntil(
      () => this.someCpu(cpuId)?.stepped ?? this.anyEdge(),
      cpuId,
      maxTicks,
      () => {
        for (const c of this.cpus) c.stepped = false;
        this.edgeMark = this.clockEdges();
      },
    );
  }

  /** Advance until the CPU finishes its current instruction. */
  step(cpuId?: string, maxTicks = 60 * TICKS_PER_SECOND): RunResult {
    const cpu = this.someCpu(cpuId);
    if (!cpu) return this.microStep(cpuId, maxTicks);
    if (!cpu.powered) return { reason: 'idle', events: 0, advanced: 0 };
    let guard = 0;
    let total: RunResult = { reason: 'step', events: 0, advanced: 0 };
    // A halted CPU sits still: one micro-step shows it, and an interrupt can wake it.
    do {
      const r = this.microStep(cpu.id, maxTicks);
      total = {
        reason: r.reason,
        events: total.events + r.events,
        advanced: total.advanced + r.advanced,
        hit: r.hit,
      };
      if (r.reason !== 'step') return total;
      if (cpu.halted) return { ...total, reason: 'halt' };
    } while (!cpu.atBoundary && ++guard < 512);
    return { ...total, reason: 'step' };
  }

  private edgeMark = 0;

  private clockEdges(): number {
    let n = 0;
    for (const c of this.clocks) n += c.edges;
    return n;
  }

  private anyEdge(): boolean {
    return this.clockEdges() !== this.edgeMark;
  }

  private someCpu(id?: string): Cpu | undefined {
    if (id) return this.cpu(id);
    return this.cpus.find((c) => c.powered) ?? this.cpus[0];
  }

  private advanceUntil(
    done: () => boolean,
    cpuId: string | undefined,
    maxTicks: number,
    reset: () => void,
  ): RunResult {
    reset();
    const start = this.sim.now;
    const startEvents = this.sim.events;
    const limit = start + maxTicks;
    this.hit = null;
    let pulsed = false;
    const result = (reason: StopReason): RunResult => {
      this.fabric.now = this.sim.now;
      const hit = this.hit ?? undefined;
      this.hit = null;
      return { reason, events: this.sim.events - startEvents, advanced: this.sim.now - start, hit };
    };
    for (let guard = 0; guard < 5_000_000; guard++) {
      const next = this.sim.queue.peekTime();
      if (next === Infinity || next > limit) {
        // Nothing scheduled: give manual clocks a pulse.
        if (!pulsed && this.pulseManual(cpuId)) {
          pulsed = true;
          continue;
        }
        return result('idle');
      }
      this.sim.step();
      this.fabric.now = this.sim.now;
      const hit = this.hit as BreakInfo | null;
      if (hit) return result(hit.kind === 'watch' ? 'watch' : 'breakpoint');
      if (done()) {
        this.settle(limit);
        return result(this.hit ? 'breakpoint' : 'step');
      }
    }
    return result('budget');
  }

  /**
   * Let the logic ripple settle: process signal changes until only timers (the next
   * clock edge) are left. Used after a step so the board shows the step's results.
   */
  settle(limit = Infinity, maxEvents = 100_000): void {
    const start = this.sim.events;
    while (this.sim.queue.peekKind() >= 0 && this.sim.queue.peekKind() !== EV_TIMER) {
      if (this.sim.queue.peekTime() > limit || this.sim.events - start >= maxEvents) break;
      this.sim.step();
    }
    this.fabric.now = this.sim.now;
  }

  /** Pulse the manual clocks (those feeding `cpuId` first). Returns true if any pulsed. */
  private pulseManual(cpuId?: string): boolean {
    const cpu = cpuId ? this.cpu(cpuId) : undefined;
    let any = false;
    for (const c of this.clocks) {
      if (cpu && cpu.clkNet >= 0 && this.sim.drvNet[c.slot] !== cpu.clkNet) continue;
      if (c.pulse()) any = true;
    }
    if (!any && cpu) for (const c of this.clocks) if (c.pulse()) any = true;
    return any;
  }

  /** The global RESET line: CPUs and devices restart, memory keeps its contents. */
  reset(): void {
    for (const part of this.parts.values()) if (part.powered) part.reset();
    this.halted = null;
  }

  /** The CPU halted since the last call (cleared on read). */
  takeHalt(): BreakInfo | null {
    const h = this.halted;
    this.halted = null;
    return h;
  }

  // ---------------------------------------------------------------- interaction

  part<T extends PartRuntime = PartRuntime>(id: string): T | undefined {
    return this.parts.get(id) as T | undefined;
  }

  cpu(id: string): Cpu | undefined {
    const p = this.parts.get(id);
    return p instanceof Cpu ? p : undefined;
  }

  /**
   * Apply a property edit to the running machine. Returns false if the change is
   * structural and the board must be recompiled instead.
   */
  setProps(id: string, props: Props): boolean {
    const part = this.parts.get(id);
    const compiled = this.compiledById.get(id);
    if (!part || !compiled) return false;
    const merged = { ...compiled.def.defaults, ...props };
    for (const f of compiled.def.fields) {
      if (f.structural && merged[f.key] !== compiled.props[f.key]) return false;
    }
    // Moving a device to another address or space changes the decode tables.
    if (['base', 'space', 'size'].some((k) => merged[k] !== compiled.props[k])) return false;
    if (!part.updateProps(merged)) return false;
    compiled.props = merged;
    if (part instanceof PowerSupply) this.updatePower();
    return true;
  }

  /** A key on a keyboard part (or the first keyboard). */
  pressKey(code: number, partId?: string): boolean {
    const kb = partId ? this.parts.get(partId) : [...this.parts.values()].find((p) => p instanceof Keyboard);
    if (!(kb instanceof Keyboard)) return false;
    kb.press(code);
    return true;
  }

  /** Hold or release a push button. */
  setButton(id: string, down: boolean): void {
    const p = this.parts.get(id);
    if (p instanceof LogicPart && p.type === 'button') p.press(down);
  }

  /** Pulse a manual clock by hand. */
  pulseClock(id: string): boolean {
    const c = this.parts.get(id);
    return c instanceof Clock ? c.pulse() : false;
  }

  holdClock(id: string, level: 0 | 1): void {
    const c = this.parts.get(id);
    if (c instanceof Clock) c.hold(level);
  }

  /** Read a byte of a memory-like part (RAM, ROM, storage). */
  peek(id: string, offset: number): number {
    const p = this.parts.get(id);
    if (p instanceof Memory) return p.peek(offset);
    if (p instanceof Storage) return p.data[offset & 0xff] ?? 0;
    if (p instanceof Display) return p.pixels[offset & 1023] ?? 0;
    return 0;
  }

  /** Change a byte of a memory-like part (debugger edit). */
  poke(id: string, offset: number, value: number): void {
    const p = this.parts.get(id);
    if (p instanceof Memory) p.poke(offset, value);
    else if (p instanceof Storage) {
      p.data[offset & 0xff] = value & 0xff;
      p.dirty = true;
      p.touch();
    } else if (p instanceof Display) {
      p.pixels[offset & 1023] = value & 15;
      p.touch();
    }
  }

  /** Load bytes into a RAM or ROM (e.g. a freshly assembled program). */
  loadBytes(id: string, bytes: ArrayLike<number>, offset = 0): void {
    const p = this.parts.get(id);
    if (!(p instanceof Memory)) return;
    for (let i = 0; i < bytes.length && offset + i < p.size; i++) p.poke(offset + i, bytes[i]!);
  }

  setRegister(cpuId: string, reg: CpuRegister, value: number): void {
    this.cpu(cpuId)?.setRegister(reg, value);
  }

  setBreakpoints(cpuId: string, addrs: number[]): void {
    const cpu = this.cpu(cpuId);
    if (!cpu) return;
    cpu.breakpoints.fill(0);
    for (const a of addrs) cpu.breakpoints[a & 0xff] = 1;
  }

  setWatches(cpuId: string, addrs: number[]): void {
    const cpu = this.cpu(cpuId);
    if (!cpu) return;
    cpu.watches.fill(0);
    for (const a of addrs) cpu.watches[a & 0xff] = 1;
  }

  /**
   * Every breakpoint of a CPU at once: addresses, writes, instructions and conditions.
   * Conditions stop the machine when they *turn* true (checked after every instruction),
   * so continuing doesn't stop again at once. Returns problems with the conditions.
   */
  setDebug(cpuId: string, spec: DebugSpec): string[] {
    const cpu = this.cpu(cpuId);
    if (!cpu) return [];
    this.debugSpecs.set(cpuId, spec);
    this.setBreakpoints(cpuId, spec.pcs);
    this.setWatches(cpuId, spec.writes);
    const errors: string[] = [];
    const opcodes = new Uint8Array(256);
    for (const o of spec.opcodes) opcodes[o & 0xff] = 1;
    const env = this.exprEnv(cpu);
    const conditions: CpuDebug['conditions'] = [];
    for (const text of spec.conditions) {
      const expr = compileExpr(text, spec.symbols);
      if (isExprError(expr)) {
        errors.push(`${text}: ${expr.error}`);
        continue;
      }
      conditions.push({ text, expr, was: expr.eval(env) !== 0 });
    }
    const state: CpuDebug = { opcodes, anyOpcode: spec.opcodes.length > 0, conditions };
    this.debugState.set(cpuId, state);
    cpu.onBoundary = state.anyOpcode || conditions.length ? (c) => this.checkDebug(c, state) : null;
    return errors;
  }

  /** At an instruction boundary: about to run a watched opcode? Did a condition turn true? */
  private checkDebug(cpu: Cpu, d: CpuDebug): void {
    if (d.anyOpcode) {
      const op = this.peekAddr(cpu.id, cpu.pc);
      if (d.opcodes[op]) {
        const def = cpu.mc.defs[op];
        this.breakpoint({ kind: 'opcode', part: cpu.id, addr: cpu.pc, text: def?.mnemonic ?? hx(op) });
      }
    }
    if (!d.conditions.length) return;
    const env = this.exprEnv(cpu);
    for (const c of d.conditions) {
      const now = c.expr.eval(env) !== 0;
      if (now && !c.was) this.breakpoint({ kind: 'condition', part: cpu.id, addr: cpu.pc, text: c.text });
      c.was = now;
    }
  }

  /** What debugger expressions read: a CPU's registers and memory as it sees it. */
  exprEnv(cpu: Cpu): ExprEnv {
    return {
      reg: (r: ExprRegister) =>
        r === 'z'
          ? cpu.flags & 1
          : r === 'c'
            ? (cpu.flags >> 1) & 1
            : r === 'n'
              ? (cpu.flags >> 2) & 1
              : cpu[r],
      mem: (addr) => this.peekAddr(cpu.id, addr),
    };
  }

  /**
   * The byte at a memory address as a CPU would read it, without disturbing anything (no
   * bus traffic, no side effects). Only memory chips answer; anything else reads 0xFF.
   */
  peekAddr(cpuId: string, addr: number): number {
    const m = this.masters.get(cpuId);
    if (!m) return 0xff;
    for (const r of m.mem[addr & 0xff]!) {
      if (!r.dev.isPowered()) continue;
      if (r.dev instanceof Memory) return r.dev.peek(r.offset);
      if (r.dev instanceof Cache) {
        const below = this.masters.get(r.dev.id);
        return below ? this.peekAddr(r.dev.id, addr) : 0xff;
      }
    }
    return 0xff;
  }

  // ---------------------------------------------------------------- logic analyzer

  /**
   * Record these wires (`part:port` each) for the logic analyzer. Every change of their
   * value is kept, with its exact time, and sent with the next frame.
   */
  setTrace(ports: string[], id = 0): void {
    this.traceId = id;
    for (const n of this.traceNets) if (n >= 0) this.sim.traced[n] = this.fabric.traced[n] = 0;
    this.traceOf.clear();
    this.traceNets = ports.map((key) => {
      const n = this.compiled.portNet[key];
      const kind = n === undefined ? 'none' : this.compiled.nets[n]!.kind;
      return n === undefined || kind === 'none' || kind === 'invalid' || kind === 'pwr' ? -1 : n;
    });
    this.traceBuf = [];
    this.traceGap = -1;
    this.traceNets.forEach((n, ch) => {
      if (n < 0) return;
      if (this.compiled.nets[n]!.kind === 'logic') this.sim.traced[n] = 1;
      else this.fabric.traced[n] = 1;
      const list = this.traceOf.get(n);
      if (list) list.push(ch);
      else this.traceOf.set(n, [ch]);
      // Where each channel starts.
      const [v, x, z] = this.netNow(n);
      this.pushSample(ch, v, x, z);
    });
  }

  /** A net's value right now: logic nets bit by bit, buses as the last byte seen. */
  private netNow(n: number): [number, number, number] {
    if (this.compiled.nets[n]!.kind === 'logic')
      return [this.sim.netVal[n]!, this.sim.netX[n]!, this.sim.netZ[n]!];
    if (this.compiled.nets[n]!.kind === 'ctrl') return [this.fabric.ctrlLines[n]!, 0, 0];
    const v = this.fabric.netValue[n]!;
    return v < 0 ? [0, 0, 0xff] : [v, 0, 0];
  }

  private traceNet(net: number, val: number, x: number, z: number): void {
    const chans = this.traceOf.get(net);
    if (chans) for (const ch of chans) this.pushSample(ch, val, x, z);
  }

  private pushSample(ch: number, val: number, x: number, z: number): void {
    if (this.traceBuf.length >= TRACE_MAX * 5) {
      if (this.traceGap < 0) this.traceGap = this.sim.now;
      return;
    }
    this.traceBuf.push(ch, this.sim.now, val, x, z);
  }

  /** The samples since the last call; after dropping some, each channel's current value. */
  private takeTrace(): { trace: Float64Array | null; gap: number } {
    const gap = this.traceGap;
    if (gap >= 0) {
      this.traceBuf.length = Math.min(this.traceBuf.length, (TRACE_MAX - this.traceNets.length) * 5);
      this.traceNets.forEach((n, ch) => {
        if (n < 0) return;
        const [v, x, z] = this.netNow(n);
        this.traceBuf.push(ch, this.sim.now, v, x, z);
      });
    }
    const trace = this.traceBuf.length ? Float64Array.from(this.traceBuf) : null;
    this.traceBuf = [];
    this.traceGap = -1;
    return { trace, gap };
  }

  // ---------------------------------------------------------------- faults

  /** Inject a fault: a stuck wire bit, or a one-off flipped bit in a register / memory. */
  injectFault(f: Fault): void {
    if (f.kind === 'stuck') {
      const net = this.faultNet(f);
      this.faults = this.faults.filter(
        (g) => !(g.kind === 'stuck' && this.faultNet(g) === net && g.bit === f.bit),
      );
    }
    this.applyFault(f);
    if (f.kind === 'stuck') this.faults.push(f);
    this.explainFault(f);
  }

  /** Repair one stuck bit (the other faults stay). */
  repairFault(port: string, bit: number): void {
    const net = this.net(...splitPort(port));
    const keep = this.faults.filter(
      (g) => !(g.kind === 'stuck' && this.faultNet(g) === net && g.bit === bit),
    );
    const kept = new Set(keep.map((f) => (f.kind === 'stuck' ? `${f.port}#${f.bit}` : '')));
    this.clearFaults();
    for (const f of keep) {
      this.applyFault(f);
      this.explainFault(f);
    }
    this.faults = keep;
    this.forgetDiags((d, key) => d.code === 'stuck-wire' && ![...kept].some((k) => key.endsWith('|' + k)));
  }

  private faultNet(f: Extract<Fault, { kind: 'stuck' }>): number {
    return this.net(...splitPort(f.port));
  }

  private applyFault(f: Fault): void {
    if (f.kind === 'stuck') {
      const net = this.faultNet(f);
      const n = this.compiled.nets[net];
      if (!n || net < 0) return;
      const m = 1 << f.bit;
      if (n.kind === 'logic') {
        const s0 = (this.sim.netStuck0[net]! & ~m) | (f.level ? 0 : m);
        const s1 = (this.sim.netStuck1[net]! & ~m) | (f.level ? m : 0);
        this.sim.setStuck(net, s0, s1);
      } else {
        const s0 = (this.fabric.stuck0[net]! & ~m) | (f.level ? 0 : m);
        const s1 = (this.fabric.stuck1[net]! & ~m) | (f.level ? m : 0);
        this.fabric.setStuck(net, s0, s1);
      }
      return;
    }
    const part = this.parts.get(f.part);
    if (part instanceof Cpu) {
      part.flipBit(f.target as CpuRegister, f.bit);
    } else if (part) {
      const offset = Number(f.target);
      if (Number.isInteger(offset)) this.poke(f.part, offset, this.peek(f.part, offset) ^ (1 << (f.bit & 7)));
    }
  }

  /** Repair every stuck wire. */
  clearFaults(): void {
    for (const f of this.faults) {
      if (f.kind !== 'stuck') continue;
      const net = this.faultNet(f);
      const n = this.compiled.nets[net];
      if (!n || net < 0) continue;
      if (n.kind === 'logic') this.sim.setStuck(net, 0, 0);
      else this.fabric.setStuck(net, 0, 0);
    }
    this.faults = [];
    this.forgetDiags((d) => d.code === 'stuck-wire');
  }

  private forgetDiags(match: (d: RuntimeDiagnostic, key: string) => boolean): void {
    for (const [key, d] of [...this.diags]) {
      if (!match(d, key)) continue;
      this.diags.delete(key);
      this.diagVersion++;
    }
  }

  /** Tell the diagnostics panel what was just broken, and what to expect. */
  private explainFault(f: Fault): void {
    if (f.kind === 'stuck') {
      const net = this.faultNet(f);
      const n = this.compiled.nets[net];
      if (!n) return;
      const [partId, port] = splitPort(f.port);
      const owner = this.compiledById.get(partId)?.top ?? partId;
      const bus =
        n.kind === 'addr'
          ? 'address bus'
          : n.kind === 'data'
            ? 'data bus'
            : n.kind === 'ctrl'
              ? 'control bus'
              : 'wire';
      const bitText = n.width > 1 || n.kind !== 'logic' ? `bit ${f.bit} of the ${bus}` : `the ${bus}`;
      const where = `${this.compiledById.get(partId)?.name ?? partId}'s ${port} pin`;
      const effect =
        n.kind === 'data'
          ? `Every byte on it now has bit ${f.bit} forced to ${f.level}: instructions, operands and data all arrive changed, so expect wrong opcodes and garbled numbers.`
          : n.kind === 'addr'
            ? `Every address on it has bit ${f.bit} forced to ${f.level}, so the CPU reads and writes the wrong places (${f.level ? 'high' : 'low'} half of memory).`
            : n.kind === 'ctrl'
              ? `A control line is stuck, so reads, writes or interrupts misbehave.`
              : `Whatever drives it, everything listening sees ${f.level}.`;
      const key = `${f.port}#${f.bit}`;
      this.forgetDiags((d, k) => d.code === 'stuck-wire' && k.endsWith('|' + key));
      this.diag(
        'stuck-wire',
        'warning',
        [owner],
        () => ({
          title: `Stuck at ${f.level}: ${bitText}`,
          detail: `You broke ${bitText} at ${where}: it is stuck at ${f.level}. ${effect} Real chips fail like this when a pin shorts to power (stuck at 1) or to ground (stuck at 0).`,
          fix: 'Repair it in the Problems panel (or pick the wire and choose Repair).',
        }),
        key,
      );
      return;
    }
    const name = this.parts.get(f.part)?.name ?? f.part;
    const what = /^\d+$/.test(f.target)
      ? `the byte at offset ${f.target}`
      : `register ${f.target.toUpperCase()}`;
    this.diag(
      'bit-flip',
      'info',
      [f.part],
      () => ({
        title: `Flipped bit ${f.bit} of ${name}`,
        detail: `You flipped bit ${f.bit} of ${what} in ${name}, the way a cosmic ray or a glitch would. The program carries on with the changed value: if it was code, the CPU now runs a different instruction; if it was a counter or the PC, it jumps.`,
      }),
      `${f.target}#${f.bit}`,
    );
  }

  get activeFaults(): Fault[] {
    return this.faults.slice();
  }

  /** Cosmic ray: flip one random bit somewhere in RAM or a CPU register. */
  cosmicRay(): Fault | null {
    const targets: Extract<Fault, { kind: 'flip' }>[] = [];
    for (const part of this.parts.values()) {
      if (!part.powered) continue;
      if (part instanceof Memory && !part.readOnly) {
        targets.push({
          kind: 'flip',
          part: part.id,
          target: String(this.rng.int(part.size)),
          bit: this.rng.int(8),
        });
      } else if (part instanceof Cpu) {
        const regs: CpuRegister[] = ['a', 'b', 'pc', 'sp', 'flags'];
        targets.push({
          kind: 'flip',
          part: part.id,
          target: regs[this.rng.int(regs.length)]!,
          bit: this.rng.int(8),
        });
      }
    }
    if (!targets.length) return null;
    const f = targets[this.rng.int(targets.length)]!;
    this.applyFault(f);
    const name = this.parts.get(f.part)?.name ?? f.part;
    this.diag('cosmic-ray', 'info', [f.part], () => ({
      title: 'Cosmic ray!',
      detail: `A particle from space flipped bit ${f.bit} of ${name}${/^\d+$/.test(f.target) ? ` at offset ${f.target}` : `'s register ${f.target.toUpperCase()}`}. This really happens: computers in space use error-correcting memory.`,
    }));
    return f;
  }

  // ---------------------------------------------------------------- state

  /** Everything needed to rebuild this machine's live state after the board changes. */
  carry(): MachineCarry {
    const parts: Record<string, SavedPart> = {};
    for (const [id, p] of this.parts) parts[id] = { powered: p.powered, state: p.getState() };
    const breakpoints: Record<string, number[]> = {};
    const watches: Record<string, number[]> = {};
    for (const c of this.cpus) {
      breakpoints[c.id] = [...c.breakpoints.keys()].filter((a) => c.breakpoints[a]);
      watches[c.id] = [...c.watches.keys()].filter((a) => c.watches[a]);
    }
    const nets: Record<string, [number, number, number]> = {};
    for (const [key, n] of Object.entries(this.compiled.portNet)) {
      if (this.compiled.nets[n]!.kind === 'logic')
        nets[key] = [this.sim.netVal[n]!, this.sim.netX[n]!, this.sim.netZ[n]!];
    }
    return {
      time: this.sim.now,
      rng: this.rng.state,
      parts,
      nets,
      faults: this.faults.slice(),
      breakpoints,
      watches,
      debug: Object.fromEntries(this.debugSpecs),
    };
  }

  snapshot(): MachineSnapshot {
    const parts: Record<string, SavedPart> = {};
    for (const [id, p] of this.parts) parts[id] = { powered: p.powered, state: p.getState() };
    return {
      time: this.sim.now,
      rng: this.rng.state,
      sim: this.sim.snapshot(),
      bus: this.fabric.snapshot(),
      parts,
      faults: this.faults.slice(),
    };
  }

  /** Rewind to a snapshot taken from this same machine. */
  restore(s: MachineSnapshot): void {
    this.sim.restore(s.sim);
    this.fabric.restore(s.bus);
    this.fabric.now = s.time;
    this.rng.state = s.rng;
    for (const [id, saved] of Object.entries(s.parts)) {
      const p = this.parts.get(id);
      if (!p) continue;
      p.powered = saved.powered;
      p.setState(saved.state);
    }
    this.faults = s.faults.slice();
    this.hit = null;
    this.halted = null;
    this.sounds = [];
    this.sentVersions.clear();
  }

  /** Storage contents to save into the board (hex per storage part id). */
  storageImages(onlyDirty = true): Record<string, string> {
    const out: Record<string, string> = {};
    for (const p of this.parts.values()) {
      if (p instanceof Storage && (p.dirty || !onlyDirty)) {
        out[p.id] = encodeHex(p.data);
        p.dirty = false;
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- frames

  get diagnostics(): RuntimeDiagnostic[] {
    return [...this.diags.values()].sort((a, b) => b.time - a.time);
  }

  clearDiagnostics(): void {
    this.diags.clear();
    this.diagVersion++;
  }

  /** Views of every part (or only those that changed since the last frame). */
  views(changedOnly: boolean): Record<string, PartView> {
    const out: Record<string, PartView> = {};
    for (const [id, p] of this.parts) {
      if (changedOnly && this.sentVersions.get(id) === p.version) continue;
      this.sentVersions.set(id, p.version);
      out[id] = p.view();
    }
    return out;
  }

  netState(): NetState {
    return {
      val: this.sim.netVal.slice(),
      x: this.sim.netX.slice(),
      z: this.sim.netZ.slice(),
      changed: this.sim.netChanged.slice(),
      conflict: this.sim.netConflict.slice(),
      bus: this.fabric.netValue.slice(),
      busTime: this.fabric.netTime.slice(),
      ctrl: this.fabric.ctrlLines.slice(),
    };
  }

  /** Everything the UI draws, since the previous frame. */
  frame(full = false): MachineFrame {
    if (full) this.sentVersions.clear();
    const events = this.fabric.eventsSince(
      full ? Math.max(0, this.fabric.lastEventId - 32) : this.lastEventId,
    );
    this.lastEventId = this.fabric.lastEventId;
    const diagnostics = full || this.diagVersion !== this.sentDiagVersion ? this.diagnostics : null;
    this.sentDiagVersion = this.diagVersion;
    const sounds = this.sounds;
    this.sounds = [];
    const { trace, gap } = this.takeTrace();
    return {
      time: this.sim.now,
      parts: this.views(!full),
      nets: this.netState(),
      events,
      diagnostics,
      sounds,
      trace,
      traceGap: gap,
      traceId: this.traceId,
      faults: this.faults.slice(),
    };
  }
}

const hx = (v: number) => '0x' + (v & 0xff).toString(16).toUpperCase().padStart(2, '0');

/** `chip/part:port` → [`chip/part`, `port`]. */
function splitPort(key: string): [string, string] {
  const i = key.lastIndexOf(':');
  return i < 0 ? [key, ''] : [key.slice(0, i), key.slice(i + 1)];
}
