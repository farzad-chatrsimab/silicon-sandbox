/**
 * Core types shared by the engine, the board editor and the worker protocol.
 * Everything here is plain data (JSON-friendly) so boards can be saved, shared and diffed.
 */

/** Grid cell size in board pixels. Parts, ports and wire bends all sit on this grid. */
export const GRID = 8;

/**
 * What kind of signal a port carries.
 * - `pwr`  power from a power supply
 * - `clk`  a 1-bit clock signal (interchangeable with `bit`)
 * - `bit`  a 1-bit logic signal
 * - `bus`  a multi-bit logic bundle (gate-level building blocks), `width` 2–8
 * - `addr` the 8-bit system address bus
 * - `data` the 8-bit system data bus
 * - `ctrl` the system control bus bundle (RD, WR, IO, IRQ, INTA, WAIT)
 * - `tap`  a read-only probe that can sit on an address or data bus
 * - `any`  a junction: takes the kind of whatever it is wired to
 */
export type PortKind = 'pwr' | 'clk' | 'bit' | 'bus' | 'addr' | 'data' | 'ctrl' | 'tap' | 'any';

export type PortDir = 'in' | 'out' | 'io';
export type Side = 'left' | 'right' | 'top' | 'bottom';

export interface PortDef {
  /** Unique within its part, e.g. `ADDR`, `D0`, `CLK`. */
  id: string;
  /** Short label drawn next to the pin (defaults to `id`). */
  label?: string;
  kind: PortKind;
  /** Bit width: 8 for addr/data, 1 for bit/clk, n for bus, 0 for pwr/ctrl. */
  width: number;
  dir: PortDir;
  side: Side;
  /** Offset along the side, in grid cells from the top/left corner. */
  pos: number;
  /** One-line explanation for tooltips and the inspector. */
  doc?: string;
}

export type PropValue = string | number | boolean;
export type Props = Record<string, PropValue>;

export type PartCategory = 'core' | 'io' | 'logic' | 'blocks' | 'tools' | 'custom';

export interface PropField {
  key: string;
  label: string;
  type: 'number' | 'hex' | 'select' | 'bool' | 'text' | 'textarea';
  help?: string;
  min?: number;
  max?: number;
  step?: number;
  options?: { value: string | number; label: string }[];
  /** Changing it reshapes the part (size/ports), so it needs a full recompile. */
  structural?: boolean;
  /** Hidden behind "More" in the inspector. */
  advanced?: boolean;
}

// ------------------------------------------------------------------ board document

export interface PartInstance {
  id: string;
  type: string;
  /** Top-left corner, in grid cells. */
  x: number;
  y: number;
  label?: string;
  props: Props;
}

export interface WireEnd {
  part: string;
  port: string;
}

export interface WireInstance {
  id: string;
  a: WireEnd;
  b: WireEnd;
  /** Optional bend points (grid cells). Without them the wire is auto-routed. */
  path?: [number, number][];
  /** Palette slot override for the wire colour. */
  color?: number;
}

export interface NoteInstance {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  color: number;
}

export interface ChipPinDef {
  /** Port id on the chip's outline. */
  id: string;
  label: string;
  kind: PortKind;
  width: number;
  dir: PortDir;
  side: Side;
  pos: number;
  /** The `pin` part inside the chip that this outside pin connects to. */
  inner: string;
}

/** A user-made custom chip: a packaged sub-board with named pins. */
export interface ChipDef {
  id: string;
  name: string;
  description?: string;
  /** Palette slot for the chip body. */
  color: number;
  /** 8×8 pixel icon, rows of palette hex digits (`.` = transparent). */
  icon: string[];
  w: number;
  h: number;
  pins: ChipPinDef[];
  parts: PartInstance[];
  wires: WireInstance[];
  /** Notes written inside the chip's design (only shown when you look inside). */
  notes?: NoteInstance[];
}

export const BOARD_FORMAT = 'silicon-sandbox/board';

export interface Board {
  format: typeof BOARD_FORMAT;
  version: 1;
  name: string;
  parts: PartInstance[];
  wires: WireInstance[];
  notes: NoteInstance[];
  /** Custom chip definitions used by this board (embedded so shared links are self-contained). */
  chips: ChipDef[];
}

// ------------------------------------------------------------------ diagnostics

export type Severity = 'error' | 'warning' | 'info';

export interface Diagnostic {
  code: string;
  severity: Severity;
  /** Short headline, e.g. "CPU has no clock". */
  title: string;
  /** Plain-language explanation of what is wrong and why it matters. */
  detail: string;
  /** Suggested fix, if there is an obvious one. */
  fix?: string;
  parts?: string[];
  wires?: string[];
  /** Simulation time (ticks) for runtime events. */
  time?: number;
  /** How many times this runtime event repeated. */
  count?: number;
}
