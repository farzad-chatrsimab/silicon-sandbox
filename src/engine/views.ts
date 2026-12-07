/**
 * Live views of running parts: small, structured-clone-friendly objects the worker
 * sends to the UI every frame (only for parts that changed).
 */

export interface LastMicroStep {
  /** 0 fetch, 1 execute, 2 interrupt. */
  phase: number;
  step: number;
  /** Signal bit mask (see SIGNALS). */
  mask: number;
  alu: number;
  src: number;
  when: number;
  /** The step's condition was false, so it did nothing. */
  skipped: boolean;
  /** The CPU spent this cycle waiting for a slow device. */
  waiting: boolean;
  /** Value on the internal bus. */
  bus: number;
  /** MAR (address bus) during the step. */
  addr: number;
  /** Instruction register when the step ran. */
  ir: number;
  /** PC before the step. */
  pc: number;
}

export interface CpuView {
  kind: 'cpu';
  powered: boolean;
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
  /** Address of the instruction being executed. */
  instrAddr: number;
  cycles: number;
  instructions: number;
  /** Measured clock frequency. */
  hz: number;
  last: LastMicroStep | null;
  microcode: string;
  customMicrocode: boolean;
}

export interface MemoryView {
  kind: 'memory';
  powered: boolean;
  bytes: Uint8Array;
  readOnly: boolean;
  lastRead: number;
  lastWrite: number;
  reads: number;
  writes: number;
}

export interface DisplayView {
  kind: 'display';
  powered: boolean;
  pixels: Uint8Array;
  x: number;
  y: number;
  color: number;
  mode: number;
}

export interface LedsView {
  kind: 'leds';
  powered: boolean;
  value: number;
}

export interface SevenSegView {
  kind: 'sevenseg';
  powered: boolean;
  value: number;
}

export interface TerminalView {
  kind: 'terminal';
  powered: boolean;
  cols: number;
  rows: number;
  /** Character codes, row by row. */
  text: Uint8Array;
  cx: number;
  cy: number;
}

export interface KeyboardView {
  kind: 'keyboard';
  powered: boolean;
  buffer: number[];
  last: number;
}

export interface SwitchesView {
  kind: 'switches';
  powered: boolean;
  /** What the CPU reads. */
  value: number;
  /** The manual switch positions. */
  manual: number;
  /** Bits overridden by wires on the D pins. */
  external: number;
}

export interface SoundView {
  kind: 'sound';
  powered: boolean;
  note: number;
  ctrl: number;
}

export interface StorageView {
  kind: 'storage';
  powered: boolean;
  block: number;
  offset: number;
  busy: boolean;
  bytes: Uint8Array;
  reads: number;
  writes: number;
}

export interface TimerView {
  kind: 'timer';
  powered: boolean;
  count: number;
  reload: number;
  ctrl: number;
  expired: boolean;
}

export interface IrqView {
  kind: 'irq';
  powered: boolean;
  mask: number;
  vector: number;
  pending: number;
  inService: number;
  inputs: number;
}

export interface CacheView {
  kind: 'cache';
  powered: boolean;
  tags: number[];
  data: Uint8Array;
  lineSize: number;
  hits: number;
  misses: number;
  lastHit: boolean | null;
  lastLine: number;
}

export interface ClockView {
  kind: 'clock';
  powered: boolean;
  level: number;
  hz: number;
  running: boolean;
  edges: number;
}

export interface PsuView {
  kind: 'psu';
  on: boolean;
  tripped: boolean;
  load: number;
  capacity: number;
  /** Output voltage: 5.0 when healthy, sagging under overload. */
  voltage: number;
}

/** Gates, flip-flops and building blocks: their stored value (if any). */
export interface LogicView {
  kind: 'logic';
  powered: boolean;
  state: number;
}

export type PartView =
  | CpuView
  | MemoryView
  | DisplayView
  | LedsView
  | SevenSegView
  | TerminalView
  | KeyboardView
  | SwitchesView
  | SoundView
  | StorageView
  | TimerView
  | IrqView
  | CacheView
  | ClockView
  | PsuView
  | LogicView;
