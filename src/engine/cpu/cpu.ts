/**
 * The SS-8 CPU at runtime.
 *
 * On every rising edge of its CLK input the CPU performs exactly one micro-step of the
 * microcode: a set of control signals that move one value across its internal bus.
 * Memory and I/O are reached over the system buses through the bus fabric, so the CPU
 * only ever sees what is actually wired to it.
 */
import type { BusMaster } from '../bus';
import { alu, FLAG_C, FLAG_N, FLAG_Z } from './alu';
import {
  compileMicrocode,
  DEFAULT_MICROCODE,
  EXTERNAL_MASK,
  parseMicrocode,
  SIG,
  SIGNALS,
  type CompiledMicrocode,
  type CStep,
} from '../isa/microcode';
import { hx, PartRuntime, propNum, propStr, type Ctx } from '../runtime/base';
import { TICKS_PER_SECOND, type LogicSim, type SimComponent } from '../sim/logic';
import type { Props } from '../types';
import type { CpuView, LastMicroStep } from '../views';

export const PHASE_FETCH = 0;
export const PHASE_EXEC = 1;
export const PHASE_INT = 2;

const M_AO = SIG.AO;
const M_BO = SIG.BO;
const M_PCO = SIG.PCO;
const M_SPO = SIG.SPO;
const M_OPO = SIG.OPO;
const M_FO = SIG.FO;
const M_ALUO = SIG.ALUO;
const M_MEMO = SIG.MEMO;
const M_IOO = SIG.IOO;
const M_VECO = SIG.VECO;
const M_AI = SIG.AI;
const M_BI = SIG.BI;
const M_PCI = SIG.PCI;
const M_SPI = SIG.SPI;
const M_OPI = SIG.OPI;
const M_II = SIG.II;
const M_FI = SIG.FI;
const M_MARI = SIG.MARI;
const M_MEMI = SIG.MEMI;
const M_IOI = SIG.IOI;
const M_PCINC = SIG['PC+'];
const M_SPINC = SIG['SP+'];
const M_SPDEC = SIG['SP-'];
const M_FU = SIG.FU;
const M_HLT = SIG.HLT;
const M_END = SIG.END;
const DRIVER_BITS = M_AO | M_BO | M_PCO | M_SPO | M_OPO | M_FO | M_ALUO | M_MEMO | M_IOO | M_VECO;

/** A CPU's registers and sequencer state (saved for rewind and hot swap). */
export interface CpuState {
  a: number;
  b: number;
  pc: number;
  sp: number;
  ir: number;
  opr: number;
  flags: number;
  mar: number;
  bus: number;
  phase: number;
  step: number;
  halted: boolean;
  stall: number;
  waited: boolean;
  cycles: number;
  instructions: number;
  instrAddr: number;
  prevClk: number;
  lastEdge: number;
  hz: number;
  marFromSp: boolean;
  last: LastMicroStep | null;
}

export type CpuRegister = 'a' | 'b' | 'pc' | 'sp' | 'ir' | 'opr' | 'flags' | 'mar';
export const CPU_REGISTERS: CpuRegister[] = ['a', 'b', 'pc', 'sp', 'ir', 'opr', 'flags', 'mar'];

export class Cpu extends PartRuntime implements SimComponent {
  a = 0;
  b = 0;
  pc = 0;
  sp = 0xf0;
  ir = 0;
  opr = 0;
  flags = 0;
  mar = 0;
  /** Value on the internal bus during the last step. */
  bus = 0xff;
  phase = PHASE_FETCH;
  step = 0;
  halted = false;
  /** Wait cycles left before the current step can complete. */
  stall = 0;
  /** The current step already waited for its slow device. */
  waited = false;
  cycles = 0;
  instructions = 0;
  instrAddr = 0;
  prevClk = -1;
  lastEdge = -1;
  hz = 0;
  marFromSp = false;

  // last micro-step (kept as fields: no allocation in the hot loop)
  private lastValid = false;
  private lastPhase = 0;
  private lastStep = 0;
  private lastMask = 0;
  private lastAlu = 0;
  private lastSrc = 0;
  private lastWhen = 0;
  private lastSkipped = false;
  private lastWaiting = false;
  private lastBus = 0;
  private lastAddr = 0;
  private lastIr = 0;
  private lastPc = 0;

  mc: CompiledMicrocode;
  microcodeErrors: string[] = [];
  readonly breakpoints = new Uint8Array(256);
  /** Break when the CPU writes these addresses. */
  readonly watches = new Uint8Array(256);
  /** Set on every executed clock cycle; the machine clears it (micro-stepping). */
  stepped = false;
  /** Set when an instruction finished; the machine clears it (instruction stepping). */
  boundary = false;
  /**
   * Called at every instruction boundary while set: the machine uses it for breakpoints on
   * instructions and conditions (it stays null when there are none, so it costs nothing).
   */
  onBoundary: ((cpu: Cpu) => void) | null = null;
  /** Highest clock this CPU is rated for. */
  maxHz = 1_000_000;
  /**
   * The nominal frequency of the Clock part wired straight to CLK (0 = manual), or
   * null when the clock comes from logic. Manual pulses are never "overclocking".
   */
  sourceHz: (() => number) | null = null;
  private overclockWarned = false;

  constructor(
    id: string,
    name: string,
    ctx: Ctx,
    props: Props,
    readonly master: BusMaster,
    readonly clkNet: number,
  ) {
    super(id, 'cpu', name, ctx, props);
    this.mc = this.loadMicrocode(props);
  }

  private loadMicrocode(props: Props): CompiledMicrocode {
    const { mc, errors } = parseMicrocode(propStr(props, 'microcode', ''));
    this.microcodeErrors = errors;
    if (errors.length) {
      this.ctx.diag('microcode-invalid', 'warning', [this.id], () => ({
        title: `${this.name}'s microcode has problems`,
        detail: errors.slice(0, 4).join(' '),
        fix: 'Open the Microcode Lab to fix it, or reset it to the default.',
      }));
    }
    return compileMicrocode(mc ?? DEFAULT_MICROCODE);
  }

  override updateProps(props: Props): boolean {
    const mcChanged = propStr(props, 'microcode', '') !== propStr(this.props, 'microcode', '');
    this.props = props;
    if (mcChanged) this.mc = this.loadMicrocode(props);
    this.touch();
    return true;
  }

  get customMicrocode(): boolean {
    return propStr(this.props, 'microcode', '') !== '';
  }

  // ---------------------------------------------------------------- lifecycle

  protected override powerOn(): void {
    this.reset();
  }

  protected override powerOff(): void {
    this.a = this.b = this.ir = this.opr = this.flags = this.mar = 0;
    this.pc = 0;
    this.sp = 0;
    this.bus = 0xff;
    this.halted = false;
    this.stall = 0;
    this.lastValid = false;
  }

  override reset(): void {
    this.a = 0;
    this.b = 0;
    this.pc = propNum(this.props, 'resetPc', 0, 0, 255);
    this.sp = propNum(this.props, 'stackTop', 0xf0, 0, 255);
    this.ir = 0;
    this.opr = 0;
    this.flags = 0;
    this.mar = 0;
    this.bus = 0xff;
    this.phase = PHASE_FETCH;
    this.step = 0;
    this.halted = false;
    this.stall = 0;
    this.waited = false;
    this.cycles = 0;
    this.instructions = 0;
    this.instrAddr = this.pc;
    this.marFromSp = false;
    this.lastValid = false;
    this.overclockWarned = false;
    if (this.ctx.fabric) this.ctx.fabric.setWait(this.master, false);
    this.touch();
  }

  // ---------------------------------------------------------------- clocking

  evaluate(sim: LogicSim): void {
    const c = sim.bit(this.clkNet);
    const rising = c === 1 && this.prevClk === 0;
    this.prevClk = c;
    if (rising && this.powered) this.tick(sim.now);
  }

  /** One rising clock edge = one micro-step (or one wait cycle). */
  tick(now: number): void {
    if (this.lastEdge >= 0 && now > this.lastEdge) this.hz = TICKS_PER_SECOND / (now - this.lastEdge);
    this.lastEdge = now;
    this.stepped = true;
    this.touch();
    const fabric = this.ctx.fabric;
    if (!this.halted) this.cycles++;

    if (this.stall > 0) {
      this.stall--;
      if (this.stall > 0) {
        this.recordIdle(true);
        return;
      }
      this.waited = true;
      fabric.setWait(this.master, false);
    }

    if (this.halted) {
      if (this.mc.interrupt.length && fabric.irq(this.master)) {
        this.halted = false;
        this.phase = PHASE_INT;
        this.step = 0;
      } else {
        this.recordIdle(false);
        return;
      }
    } else if (this.phase === PHASE_FETCH && this.step === 0 && !this.waited) {
      // Instruction boundary: is an interrupt waiting?
      if (this.mc.interrupt.length && fabric.irq(this.master)) this.phase = PHASE_INT;
      else this.instrAddr = this.pc;
    }

    const steps = this.currentSteps();
    if (this.step >= steps.length) {
      if (this.phase === PHASE_EXEC && !this.mc.ops[this.ir]) this.unknownOpcode();
      this.recordIdle(false);
      this.endInstruction();
      return;
    }
    const st = steps[this.step]!;

    if (st.when && !this.condition(st.when)) {
      this.record(st, true, false);
      this.advance(false);
      return;
    }

    if (!this.waited && st.mask & EXTERNAL_MASK) {
      const w = this.waitsFor(st);
      if (w > 0) {
        this.stall = w;
        fabric.setWait(this.master, true);
        this.record(st, false, true);
        return;
      }
    }
    this.waited = false;
    this.exec(st);
  }

  private currentSteps(): CStep[] {
    if (this.phase === PHASE_FETCH) return this.mc.fetch;
    if (this.phase === PHASE_INT) return this.mc.interrupt;
    return this.mc.ops[this.ir] ?? [];
  }

  private condition(when: number): boolean {
    const f = this.flags;
    switch (when) {
      case 1:
        return (f & FLAG_Z) !== 0;
      case 2:
        return (f & FLAG_Z) === 0;
      case 3:
        return (f & FLAG_C) !== 0;
      case 4:
        return (f & FLAG_C) === 0;
      case 5:
        return (f & FLAG_N) !== 0;
      case 6:
        return (f & FLAG_N) === 0;
      default:
        return true;
    }
  }

  private waitsFor(st: CStep): number {
    const f = this.ctx.fabric;
    let w = 0;
    if (st.mask & M_MEMO) w = Math.max(w, f.waitStates(this.master, 'mem', this.mar, false));
    if (st.mask & M_IOO) w = Math.max(w, f.waitStates(this.master, 'io', this.mar, false));
    if (st.mask & M_MEMI) w = Math.max(w, f.waitStates(this.master, 'mem', this.mar, true));
    if (st.mask & M_IOI) w = Math.max(w, f.waitStates(this.master, 'io', this.mar, true));
    return w;
  }

  private exec(st: CStep): void {
    const m = st.mask;
    const f = this.ctx.fabric;
    const marBefore = this.mar;
    const pcBefore = this.pc;
    const needAlu = (m & (M_ALUO | M_FU)) !== 0;
    const r = needAlu ? alu(st.alu, this.a, st.src ? this.opr : this.b, this.flags & FLAG_C) : null;

    // 1. Drivers put their values on the internal bus.
    let value = 0xff;
    let drivers = 0;
    if (m & DRIVER_BITS) {
      if (m & M_AO) value = put(value, drivers++, this.a);
      if (m & M_BO) value = put(value, drivers++, this.b);
      if (m & M_PCO) value = put(value, drivers++, this.pc);
      if (m & M_SPO) value = put(value, drivers++, this.sp);
      if (m & M_OPO) value = put(value, drivers++, this.opr);
      if (m & M_FO) value = put(value, drivers++, this.flags);
      if (m & M_ALUO) value = put(value, drivers++, r!.value);
      if (m & (M_MEMO | M_IOO)) f.stackAccess = this.marFromSp;
      if (m & M_MEMO) value = put(value, drivers++, f.read(this.master, 'mem', marBefore));
      if (m & M_IOO) value = put(value, drivers++, f.read(this.master, 'io', marBefore));
      if (m & M_VECO) value = put(value, drivers++, f.inta(this.master));
      f.stackAccess = false;
      if (drivers > 1) this.internalConflict(m);
      value = this.glitch(value);
    }
    this.bus = value;

    // 2. Latches capture the bus (writes go out to memory / I/O).
    if (m & M_AI) this.a = value;
    if (m & M_BI) this.b = value;
    if (m & M_PCI) this.pc = value;
    if (m & M_SPI) this.sp = value;
    if (m & M_OPI) this.opr = value;
    if (m & M_II) this.ir = value;
    if (m & M_FI) this.flags = value & 7;
    if (m & M_MARI) {
      this.mar = value;
      this.marFromSp = (m & DRIVER_BITS) === M_SPO;
      f.setAddress(this.master, value);
    }
    if (m & (M_MEMI | M_IOI)) {
      f.stackAccess = this.marFromSp;
      if (m & M_MEMI) {
        if (this.watches[marBefore]) this.ctx.breakpoint({ kind: 'watch', part: this.id, addr: marBefore });
        f.write(this.master, 'mem', marBefore, value);
      }
      if (m & M_IOI) f.write(this.master, 'io', marBefore, value);
      f.stackAccess = false;
    }

    // 3. Counters and flags.
    if (m & M_PCINC) this.pc = (this.pc + 1) & 0xff;
    if (m & M_SPINC) this.sp = (this.sp + 1) & 0xff;
    if (m & M_SPDEC) this.sp = (this.sp - 1) & 0xff;
    if (m & M_FU) this.flags = r!.flags;
    if (m & M_HLT) this.halted = true;

    this.lastValid = true;
    this.lastPhase = this.phase;
    this.lastStep = this.step;
    this.lastMask = m;
    this.lastAlu = st.alu;
    this.lastSrc = st.src;
    this.lastWhen = st.when;
    this.lastSkipped = false;
    this.lastWaiting = false;
    this.lastBus = value;
    this.lastAddr = marBefore;
    this.lastIr = this.ir;
    this.lastPc = pcBefore;

    this.advance((m & M_END) !== 0);
    if (m & M_HLT) this.ctx.breakpoint({ kind: 'halt', part: this.id, addr: this.pc });
  }

  private advance(end: boolean): void {
    if (end) {
      this.endInstruction();
      return;
    }
    this.step++;
    if (this.phase === PHASE_FETCH) {
      if (this.step >= this.mc.fetch.length) {
        this.phase = PHASE_EXEC;
        this.step = 0;
      }
    } else if (this.step >= this.currentSteps().length) {
      this.endInstruction();
    }
  }

  private endInstruction(): void {
    if (this.phase !== PHASE_INT) this.instructions++;
    this.phase = PHASE_FETCH;
    this.step = 0;
    this.boundary = true;
    if (this.halted) return;
    if (this.breakpoints[this.pc]) this.ctx.breakpoint({ kind: 'pc', part: this.id, addr: this.pc });
    this.onBoundary?.(this);
  }

  private record(st: CStep, skipped: boolean, waiting: boolean): void {
    this.lastValid = true;
    this.lastPhase = this.phase;
    this.lastStep = this.step;
    this.lastMask = skipped || waiting ? 0 : st.mask;
    this.lastAlu = st.alu;
    this.lastSrc = st.src;
    this.lastWhen = st.when;
    this.lastSkipped = skipped;
    this.lastWaiting = waiting;
    this.lastBus = this.bus;
    this.lastAddr = this.mar;
    this.lastIr = this.ir;
    this.lastPc = this.pc;
  }

  private recordIdle(waiting: boolean): void {
    this.lastValid = true;
    this.lastPhase = this.phase;
    this.lastStep = this.step;
    this.lastMask = 0;
    this.lastAlu = 0;
    this.lastSrc = 0;
    this.lastWhen = 0;
    this.lastSkipped = false;
    this.lastWaiting = waiting;
    this.lastBus = this.bus;
    this.lastAddr = this.mar;
    this.lastIr = this.ir;
    this.lastPc = this.pc;
  }

  // ---------------------------------------------------------------- failures

  /** Overclocking and brownouts make bits flip at random. */
  private glitch(value: number): number {
    let p = 0;
    const hz = this.sourceHz ? this.sourceHz() : this.hz;
    if (hz > this.maxHz * 1.001) {
      const r = hz / this.maxHz;
      p += 0.002 * (r - 1) * (r - 1) + 0.001 * (r - 1);
      if (!this.overclockWarned) {
        this.overclockWarned = true;
        this.ctx.diag('overclock', 'warning', [this.id], () => ({
          title: `${this.name} is overclocked`,
          detail: `It is running at ${fmtHz(hz)} but is only rated for ${fmtHz(this.maxHz)}. Each step needs a little time for signals to settle; rush it and bits arrive garbled at random.`,
          fix: 'Lower the clock frequency.',
        }));
      }
    }
    if (this.brownout > 0) p += 0.02 * this.brownout;
    if (p <= 0) return value;
    if (!this.ctx.rng.chance(Math.min(0.5, p))) return value;
    const bit = this.ctx.rng.int(8);
    const glitched = (value ^ (1 << bit)) & 0xff;
    const brown = this.brownout > 0;
    this.ctx.diag('glitch', 'warning', [this.id], () => ({
      title: 'A bit flipped by itself',
      detail: `The value ${hx(value)} on ${this.name}'s internal bus arrived as ${hx(glitched)} (bit ${bit} flipped) because ${
        brown
          ? 'the power supply is overloaded and its voltage is sagging (a brownout)'
          : 'the CPU is clocked faster than it can reliably go'
      }.`,
      fix: brown ? 'Add a bigger power supply or remove some parts.' : 'Lower the clock frequency.',
    }));
    return glitched;
  }

  private internalConflict(mask: number): void {
    const who = SIGNALS.filter((s, i) => mask & (1 << i) && DRIVER_BITS & (1 << i));
    this.ctx.diag('internal-conflict', 'warning', [this.id], () => ({
      title: 'Two registers drove the CPU bus at once',
      detail: `${who.join(' and ')} put values on ${this.name}'s internal bus in the same micro-step, so the bus carried a mix of both (their bits ANDed together).`,
      fix: 'Check the microcode: only one driver (…O signal) per step.',
    }));
  }

  private unknownOpcode(): void {
    const op = this.ir;
    const at = this.instrAddr;
    this.ctx.diag('unknown-opcode', 'warning', [this.id], () => ({
      title: `Unknown instruction ${hx(op)}`,
      detail: `${this.name} fetched the byte ${hx(op)} from ${hx(at)} and tried to run it, but no instruction has that opcode, so it did nothing. This usually means the CPU ran into data, or a jump landed in the middle of an instruction.`,
      fix: 'Check that the program ends with HLT or a loop, and that jumps point at instructions.',
    }));
  }

  // ---------------------------------------------------------------- debugging

  setRegister(reg: CpuRegister, value: number): void {
    const v = reg === 'flags' ? value & 7 : value & 0xff;
    this[reg] = v;
    this.touch();
  }

  /** Flip one bit of a register (a fault). */
  flipBit(reg: CpuRegister, bit: number): void {
    this.setRegister(reg, this[reg] ^ (1 << (bit & 7)));
  }

  get atBoundary(): boolean {
    return this.phase === PHASE_FETCH && this.step === 0 && this.stall === 0;
  }

  // ---------------------------------------------------------------- state

  getState(): CpuState {
    return {
      a: this.a,
      b: this.b,
      pc: this.pc,
      sp: this.sp,
      ir: this.ir,
      opr: this.opr,
      flags: this.flags,
      mar: this.mar,
      bus: this.bus,
      phase: this.phase,
      step: this.step,
      halted: this.halted,
      stall: this.stall,
      waited: this.waited,
      cycles: this.cycles,
      instructions: this.instructions,
      instrAddr: this.instrAddr,
      prevClk: this.prevClk,
      lastEdge: this.lastEdge,
      hz: this.hz,
      marFromSp: this.marFromSp,
      last: this.lastView(),
    };
  }

  setState(raw: unknown): void {
    const s = raw as CpuState;
    this.a = s.a;
    this.b = s.b;
    this.pc = s.pc;
    this.sp = s.sp;
    this.ir = s.ir;
    this.opr = s.opr;
    this.flags = s.flags;
    this.mar = s.mar;
    this.bus = s.bus;
    this.phase = s.phase;
    this.step = s.step;
    this.halted = s.halted;
    this.stall = s.stall;
    this.waited = s.waited;
    this.cycles = s.cycles;
    this.instructions = s.instructions;
    this.instrAddr = s.instrAddr;
    this.prevClk = s.prevClk;
    this.lastEdge = s.lastEdge;
    this.hz = s.hz;
    this.marFromSp = s.marFromSp;
    const l = s.last;
    this.lastValid = !!l;
    if (l) {
      this.lastPhase = l.phase;
      this.lastStep = l.step;
      this.lastMask = l.mask;
      this.lastAlu = l.alu;
      this.lastSrc = l.src;
      this.lastWhen = l.when;
      this.lastSkipped = l.skipped;
      this.lastWaiting = l.waiting;
      this.lastBus = l.bus;
      this.lastAddr = l.addr;
      this.lastIr = l.ir;
      this.lastPc = l.pc;
    }
    // A sequencer position past the end of the (possibly edited) microcode restarts the fetch.
    if (this.phase !== PHASE_FETCH && this.step >= this.currentSteps().length) {
      this.phase = PHASE_FETCH;
      this.step = 0;
    } else if (this.phase === PHASE_FETCH && this.step >= this.mc.fetch.length) {
      this.step = 0;
    }
    this.touch();
  }

  private lastView(): LastMicroStep | null {
    if (!this.lastValid) return null;
    return {
      phase: this.lastPhase,
      step: this.lastStep,
      mask: this.lastMask,
      alu: this.lastAlu,
      src: this.lastSrc,
      when: this.lastWhen,
      skipped: this.lastSkipped,
      waiting: this.lastWaiting,
      bus: this.lastBus,
      addr: this.lastAddr,
      ir: this.lastIr,
      pc: this.lastPc,
    };
  }

  view(): CpuView {
    return {
      kind: 'cpu',
      powered: this.powered,
      a: this.a,
      b: this.b,
      pc: this.pc,
      sp: this.sp,
      ir: this.ir,
      opr: this.opr,
      flags: this.flags,
      mar: this.mar,
      bus: this.bus,
      phase: this.phase,
      step: this.step,
      halted: this.halted,
      stall: this.stall,
      instrAddr: this.instrAddr,
      cycles: this.cycles,
      instructions: this.instructions,
      hz: this.hz,
      last: this.lastView(),
      microcode: this.mc.source.name,
      customMicrocode: this.customMicrocode,
    };
  }
}

function put(current: number, index: number, v: number): number {
  return index === 0 ? v & 0xff : current & v;
}

export function fmtHz(hz: number): string {
  if (hz >= 1e6) return `${+(hz / 1e6).toFixed(2)} MHz`;
  if (hz >= 1e3) return `${+(hz / 1e3).toFixed(2)} kHz`;
  return `${+hz.toFixed(2)} Hz`;
}
