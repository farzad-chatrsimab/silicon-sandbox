/**
 * Silicon Sandbox engine: pure TypeScript, no DOM. Runs in a Web Worker in the app and
 * directly (synchronously) in tests.
 */
import { compileBoard } from './compiler';
import { Machine, type MachineOptions } from './machine';
import type { Board } from './types';

export * from './types';
export * from './views';
export * from './compiler';
export * from './machine';
export * from './bus';
export * from './board';
export * from './builder';
export * from './hex';
export * from './rng';
export { alu, flagsToString, FLAG_C, FLAG_N, FLAG_Z } from './cpu/alu';
export {
  Cpu,
  CPU_REGISTERS,
  PHASE_EXEC,
  PHASE_FETCH,
  PHASE_INT,
  fmtHz,
  type CpuRegister,
  type CpuState,
} from './cpu/cpu';
export * from './isa/microcode';
export * from './asm/assembler';
export * from './asm/disasm';
export * from './cpu/caption';
export * from './debug/expr';
export * from './session/protocol';
export { Runner, sameWiring, changedProps, type RunnerOptions } from './session/runner';
export * from './parts/defs';
export { TICKS_PER_SECOND, GATE_DELAY, LogicSim } from './sim/logic';
export {
  KEY_CODES,
  TERM_COLS,
  TERM_ROWS,
  noteHz,
  Keyboard,
  Leds,
  SevenSeg,
  SoundChip,
  Switches,
  Terminal,
} from './devices/io';
export { DISPLAY_SIZE, Display } from './devices/display';
export { Memory } from './devices/memory';
export { STORAGE_BYTES, Storage } from './devices/storage';
export { Cache } from './devices/cache';
export { Timer, InterruptController } from './devices/interrupts';
export { LogicPart, LOGIC_TYPES } from './logic/components';
export { Clock, PowerSupply, MAX_CLOCK_HZ, PULSE_WIDTH, TRIP_RATIO, VOLTS, clockHz } from './runtime/power';
export { PartRuntime, type BreakInfo, type SoundEvent, type SavedPart } from './runtime/base';

/** Compile a board and power it on. */
export function createMachine(board: Board, opts?: MachineOptions): Machine {
  return new Machine(compileBoard(board), opts);
}
