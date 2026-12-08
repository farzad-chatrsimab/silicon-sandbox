/**
 * The runtime side of a part: its live state while the machine runs.
 * Each part type has a runtime class; the machine builds one per part on the board.
 */
import type { BusFabric, DiagnosticSink } from '../bus';
import type { Rng } from '../rng';
import type { LogicSim } from '../sim/logic';
import type { Props } from '../types';
import type { PartView } from '../views';

export interface SoundEvent {
  time: number;
  part: string;
  note: number;
  ctrl: number;
}

export interface BreakInfo {
  /**
   * `pc`: reached a breakpoint address. `watch`: wrote to a watched address. `halt`: ran
   * HLT. `opcode`: about to run a watched instruction. `condition`: a condition became true.
   */
  kind: 'pc' | 'watch' | 'halt' | 'opcode' | 'condition';
  part: string;
  addr: number;
  /** The condition that became true, or the instruction about to run. */
  text?: string;
}

/** What a part can reach while it runs. */
export interface Ctx extends DiagnosticSink {
  readonly sim: LogicSim;
  readonly fabric: BusFabric;
  readonly rng: Rng;
  /** Net index of one of this part's ports (-1 = unconnected). */
  net(partId: string, port: string): number;
  sound(ev: SoundEvent): void;
  breakpoint(info: BreakInfo): void;
}

export interface SavedPart {
  powered: boolean;
  state: unknown;
}

export abstract class PartRuntime {
  /** Bumped whenever the part's view changes, so the UI only receives what changed. */
  version = 1;
  powered = false;
  /** 0 = healthy; > 0 = how far the part's power supply is overloaded (brownout). */
  brownout = 0;
  /** Index in the logic simulation, for parts that listen to logic nets. */
  comp = -1;

  constructor(
    readonly id: string,
    readonly type: string,
    readonly name: string,
    protected ctx: Ctx,
    public props: Props,
  ) {}

  isPowered(): boolean {
    return this.powered;
  }

  touch(): void {
    this.version++;
  }

  /** Switch power on or off (running the power-on / power-off behaviour). */
  setPowered(on: boolean): void {
    if (this.powered === on) return;
    this.powered = on;
    if (on) this.powerOn();
    else this.powerOff();
    this.touch();
  }

  /** Fresh power-on: initial state (RAM garbage, registers cleared…). */
  protected powerOn(): void {}
  /** Power lost: volatile state disappears. */
  protected powerOff(): void {}
  /** The global RESET line: back to the start, but memory keeps its contents. */
  reset(): void {}

  /**
   * After the board was rebuilt (hot swap) and the saved state was put back with
   * {@link setState}: re-drive outputs and restart timers in the new simulation.
   * Not called when rewinding, because the simulation itself is restored then.
   */
  resume(): void {}

  /** Apply edited properties without rebuilding. Return false if a rebuild is needed. */
  updateProps(props: Props): boolean {
    this.props = props;
    this.touch();
    return true;
  }

  abstract getState(): unknown;
  abstract setState(state: unknown): void;
  abstract view(): PartView;
}

// ------------------------------------------------------------------ prop helpers

export function propNum(p: Props, key: string, fallback: number, min = -Infinity, max = Infinity): number {
  const v = p[key];
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function propStr(p: Props, key: string, fallback: string): string {
  const v = p[key];
  return typeof v === 'string' ? v : fallback;
}

export function propBool(p: Props, key: string, fallback: boolean): boolean {
  const v = p[key];
  return typeof v === 'boolean' ? v : fallback;
}

export const hex2 = (v: number): string => (v & 0xff).toString(16).toUpperCase().padStart(2, '0');
export const hx = (v: number): string => '0x' + hex2(v);
