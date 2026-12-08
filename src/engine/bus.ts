/**
 * The system bus fabric: how a CPU (or a cache) talks to memory and devices.
 *
 * A *master* drives an address onto its address net and raises RD or WR on its control
 * net. Every device whose ADDR and CTRL pins sit on those same nets checks whether the
 * address is in its range; if so it answers by driving (or latching) **its own** data
 * net. The master then samples its data net:
 *
 *   - exactly one answer on the master's data net → the byte
 *   - nobody answers → the bus *floats* and reads as 0xFF
 *   - two or more answer → a *bus conflict*: they fight and the master reads garbage
 *   - a device answers on a different wire → the master never sees it
 *
 * None of these are special cases: they fall out of what is wired to what.
 * Decode tables are precomputed by the compiler, so a bus access is a single lookup.
 */
import type { Severity } from './types';

export type Space = 'mem' | 'io';

/** Control bus lines (bit flags shown on the CTRL wire). */
export const CTRL_RD = 1;
export const CTRL_WR = 2;
export const CTRL_IO = 4;
export const CTRL_IRQ = 8;
export const CTRL_INTA = 16;
export const CTRL_WAIT = 32;

export function ctrlToString(v: number): string {
  const parts: string[] = [];
  if (v & CTRL_RD) parts.push('RD');
  if (v & CTRL_WR) parts.push('WR');
  if (v & CTRL_IO) parts.push('IO');
  if (v & CTRL_INTA) parts.push('INTA');
  if (v & CTRL_IRQ) parts.push('IRQ');
  if (v & CTRL_WAIT) parts.push('WAIT');
  return parts.join(' ') || 'idle';
}

export interface BusDevice {
  readonly id: string;
  readonly name: string;
  isPowered(): boolean;
  read(offset: number, space: Space): number;
  write(offset: number, value: number, space: Space): void;
  /** Extra wait cycles for an access (slow memory, cache misses). */
  waitStates?(offset: number, write: boolean): number;
  /** Interrupt controllers: is IRQ asserted, and the vector to answer INTA with. */
  irqAsserted?(): boolean;
  acknowledge?(): number;
}

export interface Responder {
  dev: BusDevice;
  offset: number;
  /** The data net this device answers on (may differ from the master's!). */
  dataNet: number;
}

export interface BusMaster {
  id: string;
  name: string;
  addrNet: number;
  dataNet: number;
  ctrlNet: number;
  mem: Responder[][];
  io: Responder[][];
  /** Interrupt controllers that share this master's control bus. */
  irqDevices: Responder[];
}

export function createMaster(
  id: string,
  name: string,
  addrNet: number,
  dataNet: number,
  ctrlNet: number,
): BusMaster {
  return {
    id,
    name,
    addrNet,
    dataNet,
    ctrlNet,
    mem: Array.from({ length: 256 }, () => []),
    io: Array.from({ length: 256 }, () => []),
    irqDevices: [],
  };
}

export type BusEventKind = 'addr' | 'data' | 'ctrl';

/** A value that moved along a bus net (drawn as a packet on the wire). */
export interface BusEvent {
  net: number;
  value: number;
  kind: BusEventKind;
  /** Part that drove the value ('' = floating bus). */
  from: string;
  /** Part that received it ('' = everyone listening). */
  to: string;
  time: number;
  /** Monotonic counter so the UI can tell new events from old. */
  id: number;
}

export interface DiagText {
  title: string;
  detail: string;
  fix?: string;
}

/** Where the bus reports problems. The text is built lazily: repeats are cheap. */
export interface DiagnosticSink {
  /** Repeats of the same code, parts and `detail` key are counted, not listed again. */
  diag(code: string, severity: Severity, parts: string[], text: () => DiagText, detail?: string): void;
}

export interface BusSnapshot {
  netValue: Int32Array;
  netTime: Float64Array;
  stuck0: Int32Array;
  stuck1: Int32Array;
  ctrlLines: Int32Array;
}

const hex = (v: number) => '0x' + (v & 0xff).toString(16).toUpperCase().padStart(2, '0');
const EVENT_RING = 128;

export class BusFabric {
  /** Last value seen on each net (-1 = never driven / floating). */
  netValue: Int32Array;
  /** Last time a value moved on each net (ticks). */
  netTime: Float64Array;
  /** Stuck-at faults: bits forced to 0 / to 1 on a net. */
  stuck0: Int32Array;
  stuck1: Int32Array;
  /** Current control-line flags on each control net (RD, WR, IO, INTA, WAIT…). */
  ctrlLines: Int32Array;
  now = 0;
  /** Hint from the CPU: the current access is a stack operation (better diagnostics). */
  stackAccess = false;

  /** Ring buffer of recent bus events (no allocation per access). */
  private ring: BusEvent[] = Array.from({ length: EVENT_RING }, () => ({
    net: -1,
    value: 0,
    kind: 'addr' as BusEventKind,
    from: '',
    to: '',
    time: 0,
    id: 0,
  }));
  private eventCount = 0;
  /** Listeners for value changes on particular nets (bus taps). */
  private watchers: (((value: number) => void)[] | undefined)[] = [];
  /** Nets the logic analyzer records (1 = call {@link onTrace} when a value moves). */
  traced: Uint8Array;
  onTrace: ((net: number, value: number) => void) | null = null;

  constructor(
    netCount: number,
    private sink: DiagnosticSink,
  ) {
    this.netValue = new Int32Array(netCount).fill(-1);
    this.netTime = new Float64Array(netCount).fill(-1);
    this.stuck0 = new Int32Array(netCount);
    this.stuck1 = new Int32Array(netCount);
    this.ctrlLines = new Int32Array(netCount);
    this.traced = new Uint8Array(netCount);
  }

  /** Call `fn` whenever a value moves on `net`. */
  watch(net: number, fn: (value: number) => void): void {
    if (net < 0) return;
    (this.watchers[net] ??= []).push(fn);
  }

  /** Apply stuck-at faults to a value travelling on a net. */
  fault(net: number, v: number): number {
    if (net < 0) return v & 0xff;
    return ((v & ~this.stuck0[net]!) | this.stuck1[net]!) & 0xff;
  }

  setStuck(net: number, s0: number, s1: number): void {
    if (net < 0 || net >= this.stuck0.length) return;
    this.stuck0[net] = s0 & 0xff;
    this.stuck1[net] = s1 & 0xff & ~s0;
  }

  /** Events recorded since `afterId` (at most the ring size). */
  eventsSince(afterId: number): BusEvent[] {
    const out: BusEvent[] = [];
    const first = Math.max(afterId + 1, this.eventCount - EVENT_RING + 1, 1);
    for (let id = first; id <= this.eventCount; id++) out.push({ ...this.ring[(id - 1) % EVENT_RING]! });
    return out;
  }

  get lastEventId(): number {
    return this.eventCount;
  }

  private mark(net: number, value: number, kind: BusEventKind, from: string, to: string): void {
    if (net < 0) return;
    this.netValue[net] = value;
    this.netTime[net] = this.now;
    const e = this.ring[this.eventCount % EVENT_RING]!;
    this.eventCount++;
    e.net = net;
    e.value = value;
    e.kind = kind;
    e.from = from;
    e.to = to;
    e.time = this.now;
    e.id = this.eventCount;
    if (this.traced[net]) this.onTrace?.(net, value);
    const w = this.watchers[net];
    if (w) for (const fn of w) fn(value);
  }

  private strobe(m: BusMaster, flags: number, to = ''): void {
    if (m.ctrlNet < 0) return;
    this.ctrlLines[m.ctrlNet] = flags;
    this.mark(m.ctrlNet, flags, 'ctrl', m.id, to);
  }

  /** The device that decodes an address (the first powered one), for showing where it went. */
  private selected(list: readonly Responder[]): string {
    for (const r of list) if (r.dev.isPowered()) return r.dev.id;
    return '';
  }

  /** The master's MAR drives the address bus. */
  setAddress(m: BusMaster, value: number): void {
    this.mark(m.addrNet, this.fault(m.addrNet, value), 'addr', m.id, '');
  }

  /** The master is waiting for a slow device (WAIT line). */
  setWait(m: BusMaster, waiting: boolean): void {
    if (m.ctrlNet < 0) return;
    const v = waiting ? this.ctrlLines[m.ctrlNet]! | CTRL_WAIT : this.ctrlLines[m.ctrlNet]! & ~CTRL_WAIT;
    this.setCtrl(m.ctrlNet, v);
  }

  private setCtrl(net: number, v: number): void {
    if (this.ctrlLines[net] === v) return;
    this.ctrlLines[net] = v;
    if (this.traced[net]) this.onTrace?.(net, v);
  }

  waitStates(m: BusMaster, space: Space, addr: number, write: boolean): number {
    if (m.addrNet < 0 || m.ctrlNet < 0) return 0;
    const a = this.fault(m.addrNet, addr);
    let w = 0;
    for (const r of (space === 'mem' ? m.mem : m.io)[a]!) {
      if (r.dev.isPowered() && r.dev.waitStates) w = Math.max(w, r.dev.waitStates(r.offset, write));
    }
    return w;
  }

  read(m: BusMaster, space: Space, addr: number): number {
    if (m.ctrlNet < 0 || m.addrNet < 0) {
      this.unplugged(m, space, addr, false);
      return 0xff;
    }
    const a = this.fault(m.addrNet, addr);
    const list = (space === 'mem' ? m.mem : m.io)[a]!;
    const target = this.selected(list);
    this.mark(m.addrNet, a, 'addr', m.id, target);
    this.strobe(m, CTRL_RD | (space === 'io' ? CTRL_IO : 0), target);

    // Fast path: exactly one powered device answers on the right wire.
    if (list.length === 1) {
      const r = list[0]!;
      if (r.dataNet >= 0 && r.dataNet === m.dataNet && r.dev.isPowered()) {
        const v = this.fault(m.dataNet, r.dev.read(r.offset, space) & 0xff);
        this.mark(m.dataNet, v, 'data', r.dev.id, m.id);
        return v;
      }
    }

    let value = 0xff;
    let drivers = 0;
    let lost = 0;
    let first = '';
    for (const r of list) {
      if (!r.dev.isPowered()) continue;
      const v = r.dev.read(r.offset, space) & 0xff;
      if (r.dataNet >= 0 && r.dataNet === m.dataNet) {
        value = drivers === 0 ? v : value & v;
        if (drivers === 0) first = r.dev.id;
        drivers++;
      } else {
        lost++;
        this.wrongWire(m, r, space, a);
      }
    }
    if (drivers === 0 && lost === 0) {
      this.floating(m, space, a);
    } else if (drivers > 1) {
      const answered = list.filter((r) => r.dev.isPowered() && r.dataNet === m.dataNet);
      this.sink.diag('bus-conflict', 'error', [...answered.map((r) => r.dev.id), m.id], () => ({
        title: `Bus conflict at ${what(space)} ${hex(a)}`,
        detail: `${names(answered)} all answered ${what(space)} ${hex(a)} at the same moment. They fought over the data bus, and ${m.name} read a mix of their bytes. Real chips can be damaged by this!`,
        fix: 'Give each device its own address range.',
      }));
    }
    value = this.fault(m.dataNet, value);
    this.mark(m.dataNet, value, 'data', first, m.id);
    return value;
  }

  write(m: BusMaster, space: Space, addr: number, value: number): void {
    if (m.ctrlNet < 0 || m.addrNet < 0) {
      this.unplugged(m, space, addr, true);
      return;
    }
    const a = this.fault(m.addrNet, addr);
    const v = this.fault(m.dataNet, value);
    const list = (space === 'mem' ? m.mem : m.io)[a]!;
    const target = this.selected(list);
    this.mark(m.addrNet, a, 'addr', m.id, target);
    this.strobe(m, CTRL_WR | (space === 'io' ? CTRL_IO : 0), target);
    let to = '';
    let receivers = 0;
    for (const r of list) {
      if (!r.dev.isPowered()) continue;
      const onWire = r.dataNet >= 0 && r.dataNet === m.dataNet;
      if (!onWire) {
        this.sink.diag('wrong-data-net', 'warning', [r.dev.id, m.id], () => ({
          title: `${r.dev.name} stored garbage`,
          detail: `${m.name} wrote ${hex(v)} to ${what(space)} ${hex(a)}. ${r.dev.name} was selected, but ${
            r.dataNet < 0
              ? 'its DATA pin is not connected'
              : `its DATA pin is on a different wire from ${m.name}'s data bus`
          }, so it latched a floating 0xFF instead.`,
          fix: `Wire ${r.dev.name}'s D pin to the same data bus as ${m.name}.`,
        }));
      }
      r.dev.write(r.offset, onWire ? v : 0xff, space);
      if (!to) to = r.dev.id;
      receivers++;
    }
    this.mark(m.dataNet, v, 'data', m.id, to);
    if (receivers === 0) {
      if (this.stackAccess && space === 'mem') {
        this.sink.diag('stack-lost', 'error', [m.id], () => ({
          title: `The stack points at empty space (${hex(a)})`,
          detail: `${m.name} pushed ${hex(v)} onto the stack at ${hex(a)}, but no RAM answers there, so the value vanished. When it is popped later the CPU will read 0xFF instead.`,
          fix: 'Put RAM under the stack, or change the CPU\'s "Stack top" property.',
        }));
      } else {
        this.sink.diag('write-nowhere', 'info', [m.id], () => ({
          title: `Write to ${what(space)} ${hex(a)} went nowhere`,
          detail: `${m.name} wrote ${hex(v)} to ${what(space)} ${hex(a)}, but no powered device lives there, so the byte was lost.`,
          fix:
            space === 'io'
              ? 'Check the port number, or add a device on that port.'
              : 'Check the address, or add RAM there.',
        }));
      }
    }
  }

  /** Is any interrupt controller on this master's control bus requesting an interrupt? */
  irq(m: BusMaster): boolean {
    let on = false;
    for (const r of m.irqDevices) {
      if (r.dev.isPowered() && r.dev.irqAsserted?.()) {
        on = true;
        break;
      }
    }
    if (m.ctrlNet >= 0) {
      const cur = this.ctrlLines[m.ctrlNet]!;
      this.setCtrl(m.ctrlNet, on ? cur | CTRL_IRQ : cur & ~CTRL_IRQ);
    }
    return on;
  }

  /** Interrupt-acknowledge cycle: the requesting controller puts its vector on the data bus. */
  inta(m: BusMaster): number {
    this.strobe(m, CTRL_INTA);
    let value = 0xff;
    let drivers = 0;
    let from = '';
    for (const r of m.irqDevices) {
      if (!r.dev.isPowered() || !r.dev.irqAsserted?.()) continue;
      const v = r.dev.acknowledge!() & 0xff;
      if (r.dataNet >= 0 && r.dataNet === m.dataNet) {
        value = drivers === 0 ? v : value & v;
        if (drivers === 0) from = r.dev.id;
        drivers++;
      }
    }
    if (drivers === 0) {
      this.sink.diag('inta-floating', 'error', [m.id], () => ({
        title: 'Nobody answered the interrupt',
        detail: `${m.name} acknowledged an interrupt and asked for the handler address, but no interrupt controller answered on its data bus. It jumped to 0xFF, which is probably not code.`,
        fix: 'Make sure the Interrupt Controller is on the same address, data and control buses as the CPU.',
      }));
    }
    value = this.fault(m.dataNet, value);
    this.mark(m.dataNet, value, 'data', from, m.id);
    return value;
  }

  snapshot(): BusSnapshot {
    return {
      netValue: this.netValue.slice(),
      netTime: this.netTime.slice(),
      stuck0: this.stuck0.slice(),
      stuck1: this.stuck1.slice(),
      ctrlLines: this.ctrlLines.slice(),
    };
  }

  restore(s: BusSnapshot): void {
    this.netValue.set(s.netValue);
    this.netTime.set(s.netTime);
    this.stuck0.set(s.stuck0);
    this.stuck1.set(s.stuck1);
    this.ctrlLines.set(s.ctrlLines);
  }

  // ------------------------------------------------------------------ diagnostics

  private unplugged(m: BusMaster, space: Space, addr: number, write: boolean): void {
    const pin = m.addrNet < 0 ? 'ADDR' : 'CTRL';
    this.sink.diag('bus-unplugged', 'warning', [m.id], () => ({
      title: `${m.name} can't reach any device`,
      detail: `${m.name} tried to ${write ? 'write to' : 'read'} ${what(space)} ${hex(addr)}, but its ${pin} pin isn't connected to anything, so nobody can hear the request.${write ? ' The byte went nowhere.' : ' It read a floating 0xFF.'}`,
      fix: `Wire ${m.name}'s ${pin} pin to the devices' ${pin === 'ADDR' ? 'A' : 'C'} pins.`,
    }));
  }

  private floating(m: BusMaster, space: Space, a: number): void {
    if (this.stackAccess && space === 'mem') {
      this.sink.diag('stack-lost', 'error', [m.id], () => ({
        title: `Popped from empty space (${hex(a)})`,
        detail: `${m.name} popped a value off the stack at ${hex(a)}, but no RAM answers there, so it read a floating 0xFF.`,
        fix: 'Put RAM under the stack, or change the CPU\'s "Stack top" property.',
      }));
      return;
    }
    this.sink.diag('floating-read', 'warning', [m.id], () => ({
      title: `Nothing answered at ${what(space)} ${hex(a)}`,
      detail: `${m.name} read ${what(space)} ${hex(a)}, but no powered device is connected there. With nobody driving it, the data bus "floats" and reads as 0xFF (all ones).`,
      fix: `Add a device at ${space === 'io' ? 'port' : 'address'} ${hex(a)}, or check the program's addresses.`,
    }));
  }

  private wrongWire(m: BusMaster, r: Responder, space: Space, a: number): void {
    this.sink.diag('wrong-data-net', 'warning', [r.dev.id, m.id], () => ({
      title: `${r.dev.name} answered on the wrong wire`,
      detail: `${r.dev.name} recognised ${what(space)} ${hex(a)} and put its byte on its DATA pin, but ${
        r.dataNet < 0
          ? 'that pin is not connected'
          : `that pin is on a different wire from ${m.name}'s data bus`
      }, so the answer never arrived.`,
      fix: `Connect ${r.dev.name}'s D pin to the same data bus as ${m.name}.`,
    }));
  }
}

function what(space: Space): string {
  return space === 'io' ? 'port' : 'address';
}

function names(list: Responder[]): string {
  const n = list.map((r) => r.dev.name);
  return n.length <= 2 ? n.join(' and ') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
}
