/**
 * Event-driven logic simulation.
 *
 * The board's 1-bit and multi-bit logic wires (clocks, gate circuits, interrupt lines,
 * GPIO pins) become *nets*. Components (gates, flip-flops, the CPU's clock input…)
 * listen to nets and *drive* nets through driver slots. A change is scheduled as an
 * event some ticks in the future (the propagation delay), so a wave of changes ripples
 * through a circuit one gate delay at a time, which the UI can show in slow motion.
 *
 * Values are 4-state per bit: 0, 1, X (unknown/conflict) and Z (floating, nothing drives it).
 * Each net stores three bit-masks: `val`, `x` (unknown bits) and `z` (floating bits).
 *
 * Time is measured in integer *ticks*: 1 tick = 1 nanosecond of simulated time.
 */
import { EV_DRIVE, EV_RESOLVE, EV_TIMER, EventQueue, type SimEvent } from './queue';

export const TICKS_PER_SECOND = 1_000_000_000;
/** Default gate propagation delay in ticks. */
export const GATE_DELAY = 2;
/** Timer tag that simply re-evaluates the component. */
export const WAKE = -1;

/** Oscillation guard: more than this many changes of one net inside the window = "never settles". */
const OSC_WINDOW = 10_000;
const OSC_LIMIT = 160;

export interface SimComponent {
  /** Called when an input net changes, and once when the component starts. */
  evaluate(sim: LogicSim): void;
  /** Called for timers the component scheduled with {@link LogicSim.timer}. */
  onTimer?(sim: LogicSim, tag: number): void;
}

export interface SimListener {
  onConflict?(net: number): void;
  onOscillation?(net: number): void;
}

/** Everything needed to put the simulation back to an earlier instant (rewind). */
export interface LogicSnapshot {
  now: number;
  events: number;
  netVal: Int32Array;
  netX: Int32Array;
  netZ: Int32Array;
  netConflict: Int32Array;
  netFrozen: Uint8Array;
  netChanged: Float64Array;
  netStuck0: Int32Array;
  netStuck1: Int32Array;
  drvVal: number[];
  drvX: number[];
  drvZ: number[];
  pendVal: number[];
  pendX: number[];
  pendZ: number[];
  queue: SimEvent[];
  seq: number;
}

export class LogicSim {
  now = 0;
  readonly queue = new EventQueue();
  listener: SimListener = {};

  // ---- nets
  netCount = 0;
  netVal: Int32Array = new Int32Array(0);
  netX: Int32Array = new Int32Array(0);
  netZ: Int32Array = new Int32Array(0);
  netMask: Int32Array = new Int32Array(0);
  netConflict: Int32Array = new Int32Array(0);
  netFrozen: Uint8Array = new Uint8Array(0);
  /** Stuck-at faults: bits forced to 0 / to 1 whatever drives the net. */
  netStuck0: Int32Array = new Int32Array(0);
  netStuck1: Int32Array = new Int32Array(0);
  /** Time of the last value change (for glow / activity in the UI). */
  netChanged: Float64Array = new Float64Array(0);
  private netToggles: Int32Array = new Int32Array(0);
  private netWindow: Float64Array = new Float64Array(0);
  netDrivers: number[][] = [];
  netFanout: number[][] = [];

  // ---- driver slots
  drvNet: number[] = [];
  drvVal: number[] = [];
  drvX: number[] = [];
  drvZ: number[] = [];
  private pendVal: number[] = [];
  private pendX: number[] = [];
  private pendZ: number[] = [];

  // ---- components
  comps: SimComponent[] = [];
  private evalMark: Uint32Array = new Uint32Array(0);
  private evalList: number[] = [];
  private evalEpoch = 1;
  private timerComps: number[] = [];
  private timerTags: number[] = [];
  /** Total events processed (a rough measure of work done). */
  events = 0;
  /** Nets the logic analyzer records (1 = call {@link onTrace} when it changes). */
  traced: Uint8Array = new Uint8Array(0);
  onTrace: ((net: number) => void) | null = null;

  /** Allocate `widths.length` nets (width 0 = not a logic net, never simulated). */
  initNets(widths: number[]): void {
    const n = widths.length;
    this.netCount = n;
    this.netVal = new Int32Array(n);
    this.netX = new Int32Array(n);
    this.netZ = new Int32Array(n);
    this.netMask = new Int32Array(n);
    this.netConflict = new Int32Array(n);
    this.netFrozen = new Uint8Array(n);
    this.netStuck0 = new Int32Array(n);
    this.netStuck1 = new Int32Array(n);
    this.netChanged = new Float64Array(n).fill(-1);
    this.traced = new Uint8Array(n);
    this.netToggles = new Int32Array(n);
    this.netWindow = new Float64Array(n);
    this.netDrivers = Array.from({ length: n }, () => []);
    this.netFanout = Array.from({ length: n }, () => []);
    widths.forEach((w, i) => {
      const mask = w >= 31 ? 0x7fffffff : (1 << w) - 1;
      this.netMask[i] = mask;
      this.netZ[i] = mask; // floating until something drives it
    });
  }

  /** Create a driver slot on `net` (-1 = an unconnected output; driving it does nothing). */
  addDriver(net: number): number {
    const slot = this.drvNet.length;
    const valid = net >= 0 && net < this.netCount && this.netMask[net] !== 0;
    this.drvNet.push(valid ? net : -1);
    // A fresh driver is "not driving" (all Z) until it says otherwise.
    const z = valid ? this.netMask[net]! : 0;
    this.drvVal.push(0);
    this.drvX.push(0);
    this.drvZ.push(z);
    this.pendVal.push(0);
    this.pendX.push(0);
    this.pendZ.push(z);
    if (valid) this.netDrivers[net]!.push(slot);
    return slot;
  }

  /** Register a component listening to `inputs` (nets; -1 = unconnected). Returns its index. */
  addComponent(comp: SimComponent, inputs: number[]): number {
    const idx = this.comps.length;
    this.comps.push(comp);
    for (const net of new Set(inputs)) {
      if (net >= 0 && net < this.netCount && this.netMask[net] !== 0) this.netFanout[net]!.push(idx);
    }
    const marks = new Uint32Array(this.comps.length);
    marks.set(this.evalMark);
    this.evalMark = marks;
    return idx;
  }

  /**
   * Power-on noise. A loop of gates where nothing ever sets a value settles at "unknown";
   * a real circuit never stays there, because electrical noise tips it one way. This is
   * that nudge: the unknown bits of `net` become 0 and whatever reads the wire looks again.
   * A NOT gate wired to itself then oscillates and a latch picks a state. Returns true if
   * the wire was nudged.
   */
  kick(net: number): boolean {
    if (net < 0 || net >= this.netCount || !this.netMask[net] || this.netFrozen[net]) return false;
    const x = this.netX[net]!;
    if (!x) return false;
    this.netVal[net] = this.netVal[net]! & ~x;
    this.netX[net] = 0;
    this.netChanged[net] = this.now;
    if (this.traced[net]) this.onTrace?.(net);
    for (const c of this.netFanout[net]!) this.wake(c);
    return true;
  }

  /** Set a net's value directly, without events (carrying values over a rebuild). */
  setNet(net: number, val: number, x: number, z: number): void {
    if (net < 0 || net >= this.netCount || !this.netMask[net]) return;
    const mask = this.netMask[net]!;
    this.netVal[net] = val & mask;
    this.netX[net] = x & mask;
    this.netZ[net] = z & mask;
  }

  // ------------------------------------------------------------ reading nets

  /** 0, 1, or -1 when the bit is unknown or floating. */
  bit(net: number, bitIndex = 0): 0 | 1 | -1 {
    if (net < 0) return -1;
    const m = 1 << bitIndex;
    if ((this.netX[net]! | this.netZ[net]!) & m) return -1;
    return this.netVal[net]! & m ? 1 : 0;
  }

  /** The net value if every bit is known, otherwise -1. */
  uint(net: number): number {
    if (net < 0) return -1;
    if (this.netX[net]! | this.netZ[net]!) return -1;
    return this.netVal[net]!;
  }

  isFloating(net: number): boolean {
    return net < 0 || this.netZ[net] === this.netMask[net];
  }

  // ------------------------------------------------------------ driving nets

  /** Schedule driver `slot` to output (val, x, z) after `delay` ticks (≥ 1). */
  drive(slot: number, val: number, x = 0, z = 0, delay = GATE_DELAY): void {
    if (slot < 0) return;
    const net = this.drvNet[slot]!;
    if (net < 0) return;
    const mask = this.netMask[net]!;
    val &= mask;
    x &= mask;
    z &= mask;
    if (this.pendVal[slot] === val && this.pendX[slot] === x && this.pendZ[slot] === z) return;
    this.pendVal[slot] = val;
    this.pendX[slot] = x;
    this.pendZ[slot] = z;
    this.queue.push(this.now + Math.max(1, delay), EV_DRIVE, slot, val, x, z);
  }

  /** Drive an unknown value on every bit (e.g. an input is unconnected). */
  driveUnknown(slot: number, delay = GATE_DELAY): void {
    if (slot < 0) return;
    const net = this.drvNet[slot]!;
    if (net < 0) return;
    this.drive(slot, 0, this.netMask[net]!, 0, delay);
  }

  /** Stop driving (tri-state / high impedance). */
  release(slot: number, delay = GATE_DELAY): void {
    if (slot < 0) return;
    const net = this.drvNet[slot]!;
    if (net < 0) return;
    this.drive(slot, 0, 0, this.netMask[net]!, delay);
  }

  /** Call `comp.onTimer(tag)` after `delay` ticks. */
  timer(comp: number, delay: number, tag: number): void {
    this.queue.push(this.now + Math.max(1, delay), EV_TIMER, comp, tag);
  }

  /** Re-evaluate a component soon (after outside state changed, e.g. a switch flipped). */
  wake(comp: number, delay = 1): void {
    this.timer(comp, delay, WAKE);
  }

  /** Force bits of a net to 0 / 1 (a stuck-at fault). Pass 0, 0 to repair it. */
  setStuck(net: number, stuck0: number, stuck1: number): void {
    if (net < 0 || net >= this.netCount || this.netMask[net] === 0) return;
    const mask = this.netMask[net]!;
    this.netStuck0[net] = stuck0 & mask;
    this.netStuck1[net] = stuck1 & mask & ~stuck0;
    this.queue.push(this.now + 1, EV_RESOLVE, net);
  }

  // ------------------------------------------------------------ running

  /** Evaluate every component once (start-up / after a rebuild). */
  evaluateAll(): void {
    for (let i = 0; i < this.comps.length; i++) this.comps[i]!.evaluate(this);
  }

  /** Process the next instant that has events. Returns false when nothing is scheduled. */
  step(): boolean {
    const t = this.queue.peekTime();
    if (t === Infinity) return false;
    this.now = t;
    const epoch = ++this.evalEpoch;
    this.evalList.length = 0;
    this.timerComps.length = 0;
    this.timerTags.length = 0;

    while (this.queue.peekTime() === t) {
      const e = this.queue.pop()!;
      this.events++;
      if (e.kind === EV_DRIVE) {
        const slot = e.target;
        this.drvVal[slot] = e.a;
        this.drvX[slot] = e.x;
        this.drvZ[slot] = e.z;
        this.resolve(this.drvNet[slot]!, epoch);
      } else if (e.kind === EV_TIMER) {
        this.timerComps.push(e.target);
        this.timerTags.push(e.a);
      } else {
        this.resolve(e.target, epoch);
      }
      this.queue.recycle(e);
    }
    for (let i = 0; i < this.timerComps.length; i++) {
      const comp = this.timerComps[i]!;
      const c = this.comps[comp];
      if (!c) continue;
      const tag = this.timerTags[i]!;
      if (tag === WAKE) this.mark(comp, epoch);
      else c.onTimer?.(this, tag);
    }
    for (let i = 0; i < this.evalList.length; i++) this.comps[this.evalList[i]!]!.evaluate(this);
    return true;
  }

  /**
   * Run until simulated time `until` (inclusive), or until `maxEvents` events were
   * processed. Returns true if it reached `until`.
   */
  runUntil(until: number, maxEvents = Infinity): boolean {
    const start = this.events;
    while (this.queue.peekTime() <= until) {
      if (this.events - start >= maxEvents) return false;
      this.step();
    }
    if (until > this.now) this.now = until;
    return true;
  }

  // ------------------------------------------------------------ snapshots

  snapshot(): LogicSnapshot {
    return {
      now: this.now,
      events: this.events,
      netVal: this.netVal.slice(),
      netX: this.netX.slice(),
      netZ: this.netZ.slice(),
      netConflict: this.netConflict.slice(),
      netFrozen: this.netFrozen.slice(),
      netChanged: this.netChanged.slice(),
      netStuck0: this.netStuck0.slice(),
      netStuck1: this.netStuck1.slice(),
      drvVal: this.drvVal.slice(),
      drvX: this.drvX.slice(),
      drvZ: this.drvZ.slice(),
      pendVal: this.pendVal.slice(),
      pendX: this.pendX.slice(),
      pendZ: this.pendZ.slice(),
      queue: this.queue.toArray(),
      seq: this.queue.nextSeq,
    };
  }

  /** Restore a snapshot taken from this same simulation (same nets and components). */
  restore(s: LogicSnapshot): void {
    if (s.netVal.length !== this.netCount || s.drvVal.length !== this.drvNet.length) {
      throw new Error('Snapshot does not match this circuit');
    }
    this.now = s.now;
    this.events = s.events;
    this.netVal.set(s.netVal);
    this.netX.set(s.netX);
    this.netZ.set(s.netZ);
    this.netConflict.set(s.netConflict);
    this.netFrozen.set(s.netFrozen);
    this.netChanged.set(s.netChanged);
    this.netStuck0.set(s.netStuck0);
    this.netStuck1.set(s.netStuck1);
    this.netToggles.fill(0);
    this.netWindow.fill(0);
    this.drvVal = s.drvVal.slice();
    this.drvX = s.drvX.slice();
    this.drvZ = s.drvZ.slice();
    this.pendVal = s.pendVal.slice();
    this.pendX = s.pendX.slice();
    this.pendZ = s.pendZ.slice();
    this.queue.load(s.queue, s.seq);
  }

  // ------------------------------------------------------------ internals

  private mark(comp: number, epoch: number): void {
    if (this.evalMark[comp] !== epoch) {
      this.evalMark[comp] = epoch;
      this.evalList.push(comp);
    }
  }

  /** Recompute a net from all of its drivers and notify listeners if it changed. */
  private resolve(net: number, epoch: number): void {
    if (net < 0 || this.netFrozen[net]) return;
    const mask = this.netMask[net]!;
    let val = 0;
    let x = 0;
    let z = mask;
    let conflict = 0;
    const drivers = this.netDrivers[net]!;
    for (let i = 0; i < drivers.length; i++) {
      const d = drivers[i]!;
      const driven = ~this.drvZ[d]! & mask;
      if (!driven) continue;
      // Bits a previous driver already drives: two known, different values = short circuit.
      const overlap = driven & ~z;
      const known = overlap & ~x & ~this.drvX[d]!;
      const differ = known & (val ^ this.drvVal[d]!);
      conflict |= differ;
      const unknown = (overlap & (x | this.drvX[d]!)) | differ;
      const fresh = driven & z;
      val = (val & ~fresh) | (this.drvVal[d]! & fresh);
      x = (x & ~fresh) | (this.drvX[d]! & fresh) | unknown;
      z &= ~driven;
    }
    // Stuck-at faults win over whatever drives the wire.
    const stuck = this.netStuck0[net]! | this.netStuck1[net]!;
    if (stuck) {
      val = (val & ~stuck) | this.netStuck1[net]!;
      x &= ~stuck;
      z &= ~stuck;
    }
    if (conflict && !this.netConflict[net]) this.listener.onConflict?.(net);
    this.netConflict[net] = conflict;
    if (val === this.netVal[net] && x === this.netX[net] && z === this.netZ[net]) return;
    this.netVal[net] = val;
    this.netX[net] = x;
    this.netZ[net] = z;
    this.netChanged[net] = this.now;

    // Oscillation guard: a net flipping absurdly fast never settles (e.g. a NOT gate
    // feeding itself). Freeze it at "unknown" so the rest of the board keeps running.
    if (this.now - this.netWindow[net]! > OSC_WINDOW) {
      this.netWindow[net] = this.now;
      this.netToggles[net] = 0;
    }
    if (++this.netToggles[net]! > OSC_LIMIT) {
      this.netFrozen[net] = 1;
      this.netX[net] = mask;
      this.netZ[net] = 0;
      this.listener.onOscillation?.(net);
    }
    if (this.traced[net]) this.onTrace?.(net);

    const fan = this.netFanout[net]!;
    for (let i = 0; i < fan.length; i++) this.mark(fan[i]!, epoch);
  }
}
