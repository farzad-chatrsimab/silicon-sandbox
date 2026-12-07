/** Clocks and power supplies. */
import { PartRuntime, propBool, propNum, type Ctx } from './base';
import type { LogicSim, SimComponent } from '../sim/logic';
import type { Props } from '../types';
import type { ClockView, PsuView } from '../views';

// ------------------------------------------------------------------ clock

/** Timer tag for the end of a manual pulse (periodic edges use the generation number). */
const PULSE_END = -2;
/** How long a manual pulse stays high (ticks). */
export const PULSE_WIDTH = 16;
export const MAX_CLOCK_HZ = 4_000_000;

interface ClockState {
  level: number;
  nextAt: number;
  edges: number;
  gen: number;
  pulseEnd: number;
}

export function clockHz(props: Props): number {
  const v = props.hz;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(MAX_CLOCK_HZ, Math.max(0, n)) : 4;
}

/** A square-wave oscillator. At 0 Hz it only ticks when pulsed by hand. */
export class Clock extends PartRuntime implements SimComponent {
  level = 0;
  /** Simulation time of the next scheduled edge (-1 = none). */
  nextAt = -1;
  edges = 0;
  /** Generation of the periodic timer; older timers are ignored after a change. */
  gen = 0;
  pulseEnd = -1;

  constructor(
    id: string,
    name: string,
    ctx: Ctx,
    props: Props,
    readonly slot: number,
  ) {
    super(id, 'clock', name, ctx, props);
  }

  get hz(): number {
    return clockHz(this.props);
  }

  get running(): boolean {
    return propBool(this.props, 'running', true);
  }

  get halfPeriod(): number {
    return Math.max(1, Math.round(500_000_000 / this.hz));
  }

  private get sim(): LogicSim {
    return this.ctx.sim;
  }

  evaluate(): void {
    // A clock has no inputs.
  }

  protected override powerOn(): void {
    this.level = 0;
    this.edges = 0;
    this.sim.drive(this.slot, 0, 0, 0, 1);
    this.schedule();
  }

  protected override powerOff(): void {
    this.gen++;
    this.nextAt = -1;
    this.level = 0;
    this.sim.drive(this.slot, 0, 0, 0, 1);
  }

  /** (Re)start the periodic timer from now. */
  schedule(): void {
    this.gen++;
    this.nextAt = -1;
    if (!this.powered || !this.running || this.hz <= 0) return;
    const h = this.halfPeriod;
    this.nextAt = this.sim.now + h;
    this.sim.timer(this.comp, h, this.gen);
  }

  onTimer(sim: LogicSim, tag: number): void {
    if (tag === PULSE_END) {
      if (this.pulseEnd >= 0 && sim.now >= this.pulseEnd) {
        this.pulseEnd = -1;
        this.setLevel(0);
      }
      return;
    }
    if (tag !== this.gen || !this.powered) return;
    this.setLevel(this.level ^ 1);
    const h = this.halfPeriod;
    this.nextAt = sim.now + h;
    sim.timer(this.comp, h, this.gen);
  }

  private setLevel(level: number): void {
    this.level = level;
    if (level) this.edges++;
    this.sim.drive(this.slot, level, 0, 0, 1);
    this.touch();
  }

  get manual(): boolean {
    return this.hz <= 0 || !this.running;
  }

  /** One manual tick: rising edge now, falling edge a moment later. */
  pulse(): boolean {
    if (!this.powered || !this.manual) return false;
    if (this.level === 1) this.setLevel(0);
    this.setLevel(1);
    this.pulseEnd = this.sim.now + PULSE_WIDTH;
    this.sim.timer(this.comp, PULSE_WIDTH, PULSE_END);
    return true;
  }

  /** Hold the clock line high or low by hand (manual mode). */
  hold(level: 0 | 1): void {
    if (!this.powered || !this.manual) return;
    this.pulseEnd = -1;
    if (this.level !== level) this.setLevel(level);
  }

  override updateProps(props: Props): boolean {
    const changed = clockHz(props) !== this.hz || propBool(props, 'running', true) !== this.running;
    this.props = props;
    if (changed) this.schedule();
    this.touch();
    return true;
  }

  override reset(): void {
    this.touch();
  }

  /** After a rebuild: drive the saved level and pick up the rhythm where it was. */
  override resume(): void {
    this.sim.drive(this.slot, this.level, 0, 0, 1);
    if (!this.powered || !this.running || this.hz <= 0) {
      this.nextAt = -1;
      return;
    }
    this.gen++;
    const delay = this.nextAt > this.sim.now ? this.nextAt - this.sim.now : 1;
    this.nextAt = this.sim.now + delay;
    this.sim.timer(this.comp, delay, this.gen);
  }

  getState(): ClockState {
    return {
      level: this.level,
      nextAt: this.nextAt,
      edges: this.edges,
      gen: this.gen,
      pulseEnd: this.pulseEnd,
    };
  }
  setState(raw: unknown): void {
    const s = raw as ClockState;
    this.level = s.level;
    this.nextAt = s.nextAt;
    this.edges = s.edges;
    this.gen = s.gen;
    this.pulseEnd = s.pulseEnd;
    this.touch();
  }
  view(): ClockView {
    return {
      kind: 'clock',
      powered: this.powered,
      level: this.level,
      hz: this.hz,
      running: this.running,
      edges: this.edges,
    };
  }
}

// ------------------------------------------------------------------ power supply

/** Above this load ratio the supply's overload protection trips. */
export const TRIP_RATIO = 1.5;
export const VOLTS = 5;

export class PowerSupply extends PartRuntime {
  tripped = false;
  /** Load and capacity of the whole power net this supply feeds (set by the machine). */
  load = 0;
  netCapacity = 0;

  constructor(id: string, name: string, ctx: Ctx, props: Props) {
    super(id, 'psu', name, ctx, props);
  }

  get on(): boolean {
    return propBool(this.props, 'on', true);
  }

  get capacity(): number {
    return propNum(this.props, 'capacity', 25, 1, 1000);
  }

  /** Delivering power right now. */
  get live(): boolean {
    return this.on && !this.tripped;
  }

  get voltage(): number {
    if (!this.live || this.netCapacity <= 0) return 0;
    const r = this.load / this.netCapacity;
    return r <= 1 ? VOLTS : Math.round((VOLTS / Math.sqrt(r)) * 100) / 100;
  }

  override updateProps(props: Props): boolean {
    const wasOn = this.on;
    this.props = props;
    // Switching off and on again resets the overload trip.
    if (!this.on || !wasOn) this.tripped = false;
    this.touch();
    return true;
  }

  getState(): { tripped: boolean } {
    return { tripped: this.tripped };
  }
  setState(raw: unknown): void {
    this.tripped = (raw as { tripped: boolean }).tripped;
    this.touch();
  }
  view(): PsuView {
    return {
      kind: 'psu',
      on: this.on,
      tripped: this.tripped,
      load: this.load,
      capacity: this.netCapacity,
      voltage: this.voltage,
    };
  }
}
