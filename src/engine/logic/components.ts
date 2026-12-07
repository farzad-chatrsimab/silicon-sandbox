/**
 * Gate-level parts: gates, inputs and outputs, flip-flops and building blocks.
 * Each one listens to its input nets and drives its output nets after a small delay,
 * so changes visibly ripple through a circuit.
 */
import { PartRuntime, propBool, propNum, type Ctx } from '../runtime/base';
import { GATE_DELAY, type LogicSim, type SimComponent } from '../sim/logic';
import type { Props } from '../types';
import type { LogicView } from '../views';

export const FF_DELAY = 3;
export const BLOCK_DELAY = 4;
export const WIRE_DELAY = 1;

/** Part types handled by {@link LogicPart}. */
export const LOGIC_TYPES = new Set([
  'and',
  'or',
  'not',
  'nand',
  'nor',
  'xor',
  'toggle',
  'button',
  'lamp',
  'constant',
  'hexdigit',
  'dff',
  'tff',
  'jkff',
  'srlatch',
  'register',
  'mux',
  'decoder',
  'adder',
  'counter',
  'splitter',
]);

interface LogicState {
  q: number;
  qx: boolean;
  prev: number;
  pressed: boolean;
}

export class LogicPart extends PartRuntime implements SimComponent {
  /** Stored value: flip-flop Q, register/counter contents, button state… */
  q = 0;
  /** The stored value is unknown (e.g. it latched a floating input). */
  qx = false;
  /** Previous clock level (edge detection). */
  prev = -1;
  pressed = false;
  /** Value shown by outputs-only parts (lamp, hex digit): -1 = unknown. */
  shown = -1;

  constructor(
    id: string,
    type: string,
    name: string,
    ctx: Ctx,
    props: Props,
    /** Input port → net (-1 = not wired). */
    readonly ins: Record<string, number>,
    /** Output port → driver slot (-1 = not wired). */
    readonly outs: Record<string, number>,
  ) {
    super(id, type, name, ctx, props);
    // Logic parts need no power supply.
    this.powered = true;
  }

  private get width(): number {
    return propNum(this.props, 'width', 1, 1, 8);
  }

  private get mask(): number {
    return (1 << this.width) - 1;
  }

  override setPowered(): void {
    // Always powered.
  }

  override reset(): void {
    if (this.type === 'counter' || this.type === 'register') {
      this.q = 0;
      this.qx = false;
      this.ctx.sim.wake(this.comp);
      this.touch();
    }
  }

  override updateProps(props: Props): boolean {
    this.props = props;
    this.ctx.sim.wake(this.comp);
    this.touch();
    return true;
  }

  /** Push buttons: held down or released. */
  press(down: boolean): void {
    this.pressed = down;
    this.ctx.sim.wake(this.comp);
    this.touch();
  }

  /** An input that may be left unwired: unwired reads as `fallback`. */
  private opt(sim: LogicSim, port: string, fallback: 0 | 1): 0 | 1 | -1 {
    const net = this.ins[port] ?? -1;
    if (net < 0 || sim.isFloating(net)) return fallback;
    return sim.bit(net);
  }

  private bit(sim: LogicSim, port: string): 0 | 1 | -1 {
    return sim.bit(this.ins[port] ?? -1);
  }

  private out(port: string, v: number, x = 0, delay = GATE_DELAY): void {
    this.ctx.sim.drive(this.outs[port] ?? -1, v, x, 0, delay);
  }

  /** Clock edge detection on the CLK input. */
  private rising(sim: LogicSim): boolean {
    const c = this.bit(sim, 'CLK');
    const r = c === 1 && this.prev === 0;
    this.prev = c;
    return r;
  }

  private setShown(v: number): void {
    if (v !== this.shown) {
      this.shown = v;
      this.touch();
    }
  }

  evaluate(sim: LogicSim): void {
    switch (this.type) {
      case 'and':
      case 'or':
      case 'nand':
      case 'nor':
      case 'xor':
        return this.gate(sim);
      case 'not': {
        const a = this.bit(sim, 'A');
        return a < 0 ? this.out('Y', 0, 1) : this.out('Y', a ^ 1);
      }
      case 'toggle':
        return this.out('Y', propBool(this.props, 'on', false) ? 1 : 0, 0, WIRE_DELAY);
      case 'button':
        return this.out('Y', this.pressed ? 1 : 0, 0, WIRE_DELAY);
      case 'constant':
        return this.out('Y', propNum(this.props, 'value', 1) & this.mask, 0, WIRE_DELAY);
      case 'lamp':
        return this.setShown(this.bit(sim, 'A'));
      case 'hexdigit':
        return this.setShown(sim.uint(this.ins.A ?? -1));
      case 'dff':
      case 'tff':
      case 'jkff':
        return this.flipFlop(sim);
      case 'srlatch':
        return this.srLatch(sim);
      case 'register':
        return this.register(sim);
      case 'counter':
        return this.counter(sim);
      case 'mux':
        return this.mux(sim);
      case 'decoder':
        return this.decoder(sim);
      case 'adder':
        return this.adder(sim);
      case 'splitter':
        return this.splitter(sim);
    }
  }

  private gate(sim: LogicSim): void {
    const n = this.type === 'not' ? 1 : propNum(this.props, 'inputs', 2, 2, 4);
    let any0 = false;
    let any1 = false;
    let anyX = false;
    let parity = 0;
    for (let i = 0; i < n; i++) {
      const b = this.bit(sim, String.fromCharCode(65 + i));
      if (b === 0) any0 = true;
      else if (b === 1) {
        any1 = true;
        parity ^= 1;
      } else anyX = true;
    }
    let v: number;
    let x: number;
    switch (this.type) {
      case 'and':
      case 'nand':
        v = any0 ? 0 : 1;
        x = !any0 && anyX ? 1 : 0;
        break;
      case 'or':
      case 'nor':
        v = any1 ? 1 : 0;
        x = !any1 && anyX ? 1 : 0;
        break;
      default:
        v = parity;
        x = anyX ? 1 : 0;
    }
    if (this.type === 'nand' || this.type === 'nor') v ^= 1;
    this.out('Y', v, x);
  }

  private driveQ(): void {
    if (this.qx) {
      this.out('Q', 0, 1, FF_DELAY);
      this.out('NQ', 0, 1, FF_DELAY);
    } else {
      this.out('Q', this.q, 0, FF_DELAY);
      this.out('NQ', this.q ^ 1, 0, FF_DELAY);
    }
  }

  private flipFlop(sim: LogicSim): void {
    const edge = this.rising(sim);
    const before = this.q + (this.qx ? 2 : 0);
    if (this.type !== 'jkff' && this.opt(sim, 'CLR', 0) === 1) {
      this.q = 0;
      this.qx = false;
    } else if (edge) {
      if (this.type === 'dff') {
        const d = this.bit(sim, 'D');
        this.qx = d < 0;
        if (d >= 0) this.q = d;
      } else if (this.type === 'tff') {
        const t = this.bit(sim, 'T');
        if (t < 0) this.qx = true;
        else if (t === 1) this.q ^= 1;
      } else {
        const j = this.bit(sim, 'J');
        const k = this.bit(sim, 'K');
        if (j < 0 || k < 0) this.qx = true;
        else if (j && k) this.q ^= 1;
        else if (j) {
          this.q = 1;
          this.qx = false;
        } else if (k) {
          this.q = 0;
          this.qx = false;
        }
      }
    }
    if (before !== this.q + (this.qx ? 2 : 0)) this.touch();
    this.driveQ();
  }

  private srLatch(sim: LogicSim): void {
    const s = this.bit(sim, 'S');
    const r = this.bit(sim, 'R');
    const before = this.q;
    if (s === 1 && r === 1) {
      this.ctx.diag('sr-forbidden', 'info', [this.id], () => ({
        title: 'SR latch told to set and reset at once',
        detail: `S and R of ${this.name} are both 1. That is the "forbidden" input: Q and Q̄ are both forced to 0, and what happens when both are released is a race.`,
        fix: 'Make sure S and R are never 1 at the same time.',
      }));
      this.q = 0;
      this.qx = false;
      this.out('Q', 0, 0, FF_DELAY);
      this.out('NQ', 0, 0, FF_DELAY);
      if (before !== this.q) this.touch();
      return;
    }
    if (s === 1) {
      this.q = 1;
      this.qx = false;
    } else if (r === 1) {
      this.q = 0;
      this.qx = false;
    }
    if (before !== this.q) this.touch();
    this.driveQ();
  }

  private register(sim: LogicSim): void {
    const edge = this.rising(sim);
    if (this.opt(sim, 'CLR', 0) === 1) {
      this.q = 0;
      this.qx = false;
      this.touch();
    } else if (edge) {
      const ld = this.opt(sim, 'LD', 1);
      if (ld === 1) {
        const d = sim.uint(this.ins.D ?? -1);
        this.qx = d < 0;
        if (d >= 0) this.q = d & this.mask;
        this.touch();
      } else if (ld < 0) {
        this.qx = true;
        this.touch();
      }
    }
    this.out('Q', this.q, this.qx ? this.mask : 0, FF_DELAY);
  }

  private counter(sim: LogicSim): void {
    const edge = this.rising(sim);
    if (this.opt(sim, 'CLR', 0) === 1) {
      if (this.q !== 0) this.touch();
      this.q = 0;
      this.qx = false;
    } else if (edge) {
      const en = this.opt(sim, 'EN', 1);
      if (en === 1) {
        this.q = (this.q + 1) & this.mask;
        this.touch();
      } else if (en < 0) {
        this.qx = true;
        this.touch();
      }
    }
    if (this.qx) {
      this.out('Q', 0, this.mask, FF_DELAY);
      this.out('CO', 0, 1, FF_DELAY);
    } else {
      this.out('Q', this.q, 0, FF_DELAY);
      this.out('CO', this.q === this.mask ? 1 : 0, 0, FF_DELAY);
    }
  }

  private mux(sim: LogicSim): void {
    const n = propNum(this.props, 'inputs', 2) === 4 ? 4 : 2;
    const sel = sim.uint(this.ins.SEL ?? -1);
    if (sel < 0 || sel >= n) return this.out('Y', 0, this.mask, BLOCK_DELAY);
    const net = this.ins[`D${sel}`] ?? -1;
    if (net < 0) return this.out('Y', 0, this.mask, BLOCK_DELAY);
    this.out('Y', sim.netVal[net]!, sim.netX[net]! | sim.netZ[net]!, BLOCK_DELAY);
  }

  private decoder(sim: LogicSim): void {
    const bits = propNum(this.props, 'bits', 2, 1, 3);
    const a = sim.uint(this.ins.A ?? -1);
    const en = this.opt(sim, 'EN', 1);
    for (let i = 0; i < 1 << bits; i++) {
      if (en === 0) this.out(`Y${i}`, 0, 0, BLOCK_DELAY);
      else if (en < 0 || a < 0) this.out(`Y${i}`, 0, 1, BLOCK_DELAY);
      else this.out(`Y${i}`, i === a ? 1 : 0, 0, BLOCK_DELAY);
    }
  }

  private adder(sim: LogicSim): void {
    const a = sim.uint(this.ins.A ?? -1);
    const b = sim.uint(this.ins.B ?? -1);
    const ci = this.opt(sim, 'CI', 0);
    if (a < 0 || b < 0 || ci < 0) {
      this.out('S', 0, this.mask, BLOCK_DELAY);
      this.out('CO', 0, 1, BLOCK_DELAY);
      return;
    }
    const sum = a + b + ci;
    this.out('S', sum & this.mask, 0, BLOCK_DELAY);
    this.out('CO', (sum >> this.width) & 1, 0, BLOCK_DELAY);
  }

  private splitter(sim: LogicSim): void {
    const w = propNum(this.props, 'width', 4, 2, 8);
    if (this.props.mode === 'join') {
      let v = 0;
      let x = 0;
      let z = 0;
      for (let i = 0; i < w; i++) {
        const net = this.ins[`B${i}`] ?? -1;
        if (net < 0 || sim.isFloating(net)) z |= 1 << i;
        else if (sim.netX[net]! & 1) x |= 1 << i;
        else if (sim.netVal[net]! & 1) v |= 1 << i;
      }
      this.ctx.sim.drive(this.outs.BUS ?? -1, v, x, z, WIRE_DELAY);
      return;
    }
    const net = this.ins.BUS ?? -1;
    for (let i = 0; i < w; i++) {
      const slot = this.outs[`B${i}`] ?? -1;
      if (net < 0) {
        this.ctx.sim.release(slot, WIRE_DELAY);
        continue;
      }
      const m = 1 << i;
      const z = sim.netZ[net]! & m ? 1 : 0;
      const x = sim.netX[net]! & m ? 1 : 0;
      this.ctx.sim.drive(slot, sim.netVal[net]! & m ? 1 : 0, x, z, WIRE_DELAY);
    }
  }

  /** What the part shows / stores, for its view. */
  get state(): number {
    switch (this.type) {
      case 'toggle':
        return propBool(this.props, 'on', false) ? 1 : 0;
      case 'button':
        return this.pressed ? 1 : 0;
      case 'constant':
        return propNum(this.props, 'value', 1) & this.mask;
      case 'lamp':
      case 'hexdigit':
        return this.shown;
      case 'dff':
      case 'tff':
      case 'jkff':
      case 'srlatch':
      case 'register':
      case 'counter':
        return this.qx ? -1 : this.q;
      default:
        return 0;
    }
  }

  getState(): LogicState {
    return { q: this.q, qx: this.qx, prev: this.prev, pressed: this.pressed };
  }
  setState(raw: unknown): void {
    const s = raw as LogicState;
    this.q = s.q;
    this.qx = s.qx;
    this.prev = s.prev;
    this.pressed = s.pressed;
    this.touch();
  }
  view(): LogicView {
    return { kind: 'logic', powered: true, state: this.state };
  }
}

/** Bus Tap: copies the last value seen on an address/data bus onto 8 logic bits. */
export class BusTap extends PartRuntime {
  value = -1;
  constructor(
    id: string,
    name: string,
    ctx: Ctx,
    props: Props,
    readonly busNet: number,
    /** Driver slots for B0..B7. */
    readonly slots: number[],
  ) {
    super(id, 'bustap', name, ctx, props);
    this.powered = true;
    ctx.fabric.watch(busNet, (v) => this.show(v));
  }

  override setPowered(): void {}

  private show(v: number): void {
    if (v === this.value) return;
    this.value = v;
    this.drive();
    this.touch();
  }

  private drive(): void {
    this.slots.forEach((slot, i) => {
      if (this.value < 0) this.ctx.sim.driveUnknown(slot, WIRE_DELAY);
      else this.ctx.sim.drive(slot, (this.value >> i) & 1, 0, 0, WIRE_DELAY);
    });
  }

  /** Start-up: show whatever the bus carries. */
  start(): void {
    this.value = this.busNet >= 0 ? this.ctx.fabric.netValue[this.busNet]! : -1;
    this.drive();
  }

  override resume(): void {
    this.drive();
  }

  getState(): number {
    return this.value;
  }
  setState(s: unknown): void {
    this.value = s as number;
    this.touch();
  }
  view(): LogicView {
    return { kind: 'logic', powered: true, state: this.value };
  }
}
