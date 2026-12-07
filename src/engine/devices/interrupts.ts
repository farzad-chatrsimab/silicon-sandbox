/** The timer and the interrupt controller. */
import type { BusDevice } from '../bus';
import { PartRuntime, type Ctx } from '../runtime/base';
import type { LogicSim, SimComponent } from '../sim/logic';
import type { Props } from '../types';
import type { IrqView, TimerView } from '../views';

// ------------------------------------------------------------------ timer

interface TimerState {
  count: number;
  reload: number;
  ctrl: number;
  expired: boolean;
  prevClk: number;
}

/**
 * Counts rising edges on its CLK pin downwards.
 *   COUNT (0)   current count; when it reaches 0 it reloads and EXPIRES
 *   RELOAD (1)  the value it starts over from
 *   CTRL (2)    bit 0 = counting, bit 1 = raise INT on expiry; reading also shows
 *               bit 7 = expired. Any write to CTRL acknowledges (clears) the expiry.
 */
export class Timer extends PartRuntime implements BusDevice, SimComponent {
  count = 0;
  reload = 0;
  ctrl = 0;
  expired = false;
  prevClk = -1;

  constructor(
    id: string,
    name: string,
    ctx: Ctx,
    props: Props,
    readonly clkNet: number,
    private readonly intSlot: number,
  ) {
    super(id, 'timer', name, ctx, props);
  }

  protected override powerOn(): void {
    this.count = this.reload = this.ctrl = 0;
    this.expired = false;
    this.driveInt();
  }
  protected override powerOff(): void {
    this.ctx.sim.release(this.intSlot, 1);
  }
  override reset(): void {
    this.count = this.reload = this.ctrl = 0;
    this.expired = false;
    this.driveInt();
    this.touch();
  }

  private driveInt(): void {
    this.ctx.sim.drive(this.intSlot, this.expired && this.ctrl & 2 ? 1 : 0, 0, 0, 1);
  }

  evaluate(sim: LogicSim): void {
    const c = sim.bit(this.clkNet);
    const rising = c === 1 && this.prevClk === 0;
    this.prevClk = c;
    if (!rising || !this.powered || !(this.ctrl & 1)) return;
    this.count = (this.count - 1) & 0xff;
    if (this.count === 0) {
      this.expired = true;
      this.count = this.reload;
      this.driveInt();
    }
    this.touch();
  }

  read(offset: number): number {
    if (offset === 0) return this.count;
    if (offset === 1) return this.reload;
    return (this.ctrl & 3) | (this.expired ? 0x80 : 0);
  }

  write(offset: number, v: number): void {
    if (offset === 0) this.count = v & 0xff;
    else if (offset === 1) this.reload = v & 0xff;
    else {
      this.ctrl = v & 3;
      this.expired = false;
      this.driveInt();
    }
    this.touch();
  }

  getState(): TimerState {
    return {
      count: this.count,
      reload: this.reload,
      ctrl: this.ctrl,
      expired: this.expired,
      prevClk: this.prevClk,
    };
  }
  setState(raw: unknown): void {
    const s = raw as TimerState;
    this.count = s.count;
    this.reload = s.reload;
    this.ctrl = s.ctrl;
    this.expired = s.expired;
    this.prevClk = s.prevClk;
    this.touch();
  }
  override resume(): void {
    if (this.powered) this.driveInt();
  }
  view(): TimerView {
    return {
      kind: 'timer',
      powered: this.powered,
      count: this.count,
      reload: this.reload,
      ctrl: this.ctrl,
      expired: this.expired,
    };
  }
}

// ------------------------------------------------------------------ interrupt controller

interface IrqState {
  mask: number;
  vector: number;
  pending: number;
  inService: number;
  prev: number[];
}

/**
 * Collects rising edges on IN0–IN3 and interrupts the CPU.
 *   MASK (0)    which inputs may interrupt (bit n = INn)
 *   VECTOR (1)  handler table address: input n jumps to VECTOR + 2·n
 *   STATUS (2)  read: bits 0–3 pending, bits 4–7 being handled;
 *               write anything = End Of Interrupt (allows the next one)
 */
export class InterruptController extends PartRuntime implements BusDevice, SimComponent {
  mask = 0;
  vector = 0;
  pending = 0;
  inService = 0;
  prev = [-1, -1, -1, -1];

  constructor(
    id: string,
    name: string,
    ctx: Ctx,
    props: Props,
    readonly inNets: number[],
  ) {
    super(id, 'irq', name, ctx, props);
  }

  protected override powerOn(): void {
    this.mask = this.vector = this.pending = this.inService = 0;
  }
  override reset(): void {
    this.mask = this.vector = this.pending = this.inService = 0;
    this.touch();
  }

  evaluate(sim: LogicSim): void {
    for (let i = 0; i < 4; i++) {
      const b = sim.bit(this.inNets[i] ?? -1);
      if (b === 1 && this.prev[i] === 0 && this.powered) {
        this.pending |= 1 << i;
        this.touch();
      }
      this.prev[i] = b;
    }
  }

  get inputs(): number {
    let v = 0;
    for (let i = 0; i < 4; i++) if (this.ctx.sim.bit(this.inNets[i] ?? -1) === 1) v |= 1 << i;
    return v;
  }

  irqAsserted(): boolean {
    return (this.pending & this.mask) !== 0 && this.inService === 0;
  }

  acknowledge(): number {
    const ready = this.pending & this.mask;
    let line = 0;
    while (line < 3 && !(ready & (1 << line))) line++;
    this.pending &= ~(1 << line);
    this.inService |= 1 << line;
    this.touch();
    return (this.vector + 2 * line) & 0xff;
  }

  read(offset: number): number {
    if (offset === 0) return this.mask;
    if (offset === 1) return this.vector;
    return (this.pending & 15) | ((this.inService & 15) << 4);
  }

  write(offset: number, v: number): void {
    if (offset === 0) this.mask = v & 15;
    else if (offset === 1) this.vector = v & 0xff;
    else this.inService = 0;
    this.touch();
  }

  getState(): IrqState {
    return {
      mask: this.mask,
      vector: this.vector,
      pending: this.pending,
      inService: this.inService,
      prev: this.prev.slice(),
    };
  }
  setState(raw: unknown): void {
    const s = raw as IrqState;
    this.mask = s.mask;
    this.vector = s.vector;
    this.pending = s.pending;
    this.inService = s.inService;
    this.prev = s.prev.slice();
    this.touch();
  }
  view(): IrqView {
    return {
      kind: 'irq',
      powered: this.powered,
      mask: this.mask,
      vector: this.vector,
      pending: this.pending,
      inService: this.inService,
      inputs: this.inputs,
    };
  }
}
