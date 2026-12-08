/**
 * The typed protocol between the UI and the simulation runner. The runner normally
 * lives in a Web Worker (`worker.ts`), but the same messages drive it synchronously in
 * tests and as a fallback when workers are unavailable (`host.ts`).
 *
 * Everything here is plain, structured-clone-friendly data.
 */
import type { BreakInfo, SoundEvent } from '../runtime/base';
import type { DebugSpec, Fault, MachineFrame, RuntimeDiagnostic, StopReason } from '../machine';
import type { CpuRegister } from '../cpu/cpu';
import type { Board, Props } from '../types';

/** How often hosts advance the simulation (real milliseconds). */
export const TICK_MS = 16;

/**
 * Simulation speed: simulated seconds per real second. `0` means "as fast as possible".
 * The slowest, 1e-8, makes one gate delay (2 ns) last a fifth of a second: slow enough to
 * watch a change ripple through a circuit gate by gate.
 */
export const SPEEDS = [1e-8, 0.01, 0.1, 0.25, 0.5, 1, 2, 4, 10, 0] as const;

/** UI → runner. */
export type RunnerCommand =
  /** The board changed (or was opened). `version` is echoed in frames. */
  | { type: 'board'; board: Board; version: number; fresh?: boolean }
  | { type: 'run' }
  | { type: 'pause' }
  /**
   * Advance one whole instruction, one micro-step (one clock cycle of the CPU), or to the
   * next moment anything changes at all ('change': one gate delay, a clock edge…).
   */
  | { type: 'step'; unit: 'micro' | 'instruction' | 'change'; cpu?: string }
  /** Go back to the previous snapshot on the timeline. */
  | { type: 'stepBack' }
  /** Jump to a snapshot on the timeline (rewind). */
  | { type: 'seek'; index: number }
  /** Pulse the RESET line: CPUs restart, memory keeps its contents. */
  | { type: 'reset' }
  /** Switch everything off and on again: a brand-new machine, RAM lost. */
  | { type: 'powerCycle' }
  | { type: 'speed'; speed: number }
  /** A live change that needs no recompile (a switch flipped while running). */
  | { type: 'setProps'; id: string; props: Props }
  | { type: 'key'; code: number; part?: string }
  | { type: 'button'; id: string; down: boolean }
  | { type: 'pulse'; id: string }
  | { type: 'breakpoints'; cpu: string; addrs: number[] }
  | { type: 'watches'; cpu: string; addrs: number[] }
  /** Every breakpoint of a CPU: addresses, writes, instructions and conditions. */
  | { type: 'debug'; cpu: string; spec: DebugSpec }
  /** Wires to record for the logic analyzer (`part:port` each; [] stops recording). */
  | { type: 'trace'; ports: string[]; id?: number }
  | { type: 'poke'; id: string; offset: number; value: number }
  /** Change a CPU register by hand (from the CPU close-up). */
  | { type: 'setRegister'; cpu: string; reg: CpuRegister; value: number }
  | { type: 'fault'; fault: Fault }
  /** Repair one stuck bit of a wire. */
  | { type: 'repair'; port: string; bit: number }
  | { type: 'clearFaults' }
  | { type: 'cosmicRay' }
  /** Ask for a complete frame (after the UI reconnects or re-renders everything). */
  | { type: 'refresh' };

export interface TimelineInfo {
  /** Number of snapshots kept. */
  count: number;
  /** Snapshot we are sitting on after a rewind (-1 = live, at the newest state). */
  index: number;
  /** Simulated time of the oldest and newest snapshot (ticks). */
  start: number;
  end: number;
}

export interface RunnerStatus {
  running: boolean;
  /** Requested speed (see {@link SPEEDS}). */
  speed: number;
  /** Measured: simulated seconds per real second over the last moment. */
  actualSpeed: number;
  /** Board version the machine was built from. */
  version: number;
  timeline: TimelineInfo;
}

/** Runner → UI. */
export type RunnerEvent =
  | { type: 'frame'; frame: MachineFrame; status: RunnerStatus; full: boolean }
  /** Running stopped by itself: breakpoint, watchpoint, or the event budget. */
  | { type: 'stopped'; reason: StopReason; hit?: BreakInfo }
  /** A CPU executed HLT. */
  | { type: 'halted'; hit: BreakInfo }
  /** Problems with the conditions of a `debug` command (empty = all fine). */
  | { type: 'debugErrors'; cpu: string; errors: string[] }
  /** Disk contents changed: save them into the board (hex per storage part id). */
  | { type: 'storage'; images: Record<string, string> }
  | { type: 'error'; message: string };

export type { BreakInfo, DebugSpec, Fault, MachineFrame, RuntimeDiagnostic, SoundEvent };
