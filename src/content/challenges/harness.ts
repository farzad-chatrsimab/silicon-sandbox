/**
 * Shared machinery for the challenge checkers: find the parts a challenge needs, count
 * what its score counts, and drive the board through its tests in a headless machine
 * (the same engine the sandbox runs, so what passes here works there).
 */
import {
  compileBoard,
  defOf,
  Machine,
  PART_DEFS,
  partProps,
  TICKS_PER_SECOND,
  type Board,
  type Cpu,
  type LogicPart,
  type PartInstance,
  type WireInstance,
} from '../../engine';
import type { CheckLine, CheckPicture } from './types';

/** Thrown by a checker to report what went wrong (caught by `checkChallenge`). */
export class CheckFailed extends Error {
  constructor(
    message: string,
    readonly lines?: CheckLine[],
    readonly pictures?: CheckPicture[],
  ) {
    super(message);
  }
}

export function fail(message: string, lines?: CheckLine[], pictures?: CheckPicture[]): never {
  throw new CheckFailed(message, lines, pictures);
}

// ------------------------------------------------------------------ what's on the board

/** Wiring helpers: never counted, always allowed. */
const PLUMBING = new Set(['junction', 'pin']);

/** Every part, with the parts inside custom chips (all the way down) instead of the chips. */
export function flatParts(board: Board): PartInstance[] {
  const defs = new Map(board.chips.map((c) => [c.id, c]));
  const out: PartInstance[] = [];
  const walk = (parts: PartInstance[], stack: string[]): void => {
    for (const p of parts) {
      if (p.type !== 'chip') {
        out.push(p);
        continue;
      }
      const id = String(p.props.def ?? '');
      const def = defs.get(id);
      if (def && !stack.includes(id)) walk(def.parts, [...stack, id]);
    }
  };
  walk(board.parts, []);
  return out;
}

/** Real parts (not junctions or chip pins), counting inside chips. */
export function realParts(board: Board, types?: readonly string[]): PartInstance[] {
  return flatParts(board).filter((p) => !PLUMBING.has(p.type) && (!types || types.includes(p.type)));
}

export function partName(type: string): string {
  return PART_DEFS[type]?.name ?? type;
}

/** "A, B and C" */
export function list(items: string[]): string {
  if (items.length < 2) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** Fail if the board (chips included) uses any part type not in `allowed`. */
export function onlyParts(board: Board, allowed: readonly string[], rule: string): void {
  const bad = [...new Set(realParts(board).map((p) => p.type))].filter((t) => !allowed.includes(t));
  if (bad.length) fail(`${rule} Take out the ${list(bad.map((t) => partName(t)))} first.`);
}

export interface Need {
  label: string;
  types: readonly string[];
  /** "switch", "lamp"… */
  what: string;
}

/** The parts with these labels (case and spaces ignored), or a failure naming the first missing. */
export function needLabelled(board: Board, needs: readonly Need[]): Record<string, PartInstance> {
  const found: Record<string, PartInstance> = {};
  for (const n of needs) {
    const want = n.label.toLowerCase();
    const p = board.parts.find(
      (x) => n.types.includes(x.type) && (x.label ?? '').trim().toLowerCase() === want,
    );
    if (!p)
      fail(
        `I can't find the ${n.what} labelled “${n.label}”. The checker needs the parts the challenge started with: Restart brings them back (or label one of yours “${n.label}”).`,
      );
    found[n.label] = p;
  }
  return found;
}

/** The first part of a type (top level), or a failure. */
export function needPart(board: Board, type: string, what: string): PartInstance {
  const p = board.parts.find((x) => x.type === type);
  if (!p) fail(`This challenge needs ${what} on the board.`);
  return p;
}

// ------------------------------------------------------------------ running

/** Compile and power up a board, failing on any error the Problems tab would show. */
export function boot(board: Board): Machine {
  const compiled = compileBoard(board);
  const err = compiled.diagnostics.find((d) => d.severity === 'error');
  if (err) fail(`Fix this problem first: ${err.title}. ${err.detail}`);
  return new Machine(compiled);
}

/**
 * Let the gates settle: run until nothing more happens (a logic board without a clock comes
 * to rest within nanoseconds; a millisecond is plenty, and the event budget stops a circuit
 * that never settles).
 */
export function settle(m: Machine): void {
  m.runFor(TICKS_PER_SECOND / 1000, 400_000);
}

/** Flip a switch or hold/release a push button. */
export function setBit(m: Machine, part: PartInstance, v: number): void {
  if (part.type === 'button') m.setButton(part.id, v === 1);
  else m.setProps(part.id, { ...part.props, on: v === 1 });
}

/** What a lamp shows: 0, 1, or -1 when it can't tell (floating or fighting). */
export function lamp(m: Machine, id: string): number {
  return m.part<LogicPart>(id)?.state ?? -1;
}

export const bit = (v: number): string => (v === 1 ? '1' : v === 0 ? '0' : '?');

/** The CPU (the first one on the board), powered. */
export function needCpu(board: Board, m: Machine): Cpu {
  const p = needPart(board, 'cpu', 'a CPU');
  const cpu = m.cpu(p.id)!;
  if (!cpu.powered)
    fail('The CPU has no power. Wire its PWR pin to a power supply that is switched on and big enough.');
  return cpu;
}

export type RunEnd = 'done' | 'halted' | 'budget' | 'idle';

export interface RunOptions {
  /** Stop as soon as this is true (checked between short bursts). */
  until?: () => boolean;
  /** Called after every instruction the CPU finishes. */
  each?: (cpu: Cpu) => void;
  /** Simulation events to spend at most (the clock's speed doesn't matter, only the work). */
  maxEvents?: number;
}

const BURST = 20_000;
const LONG = 3600 * TICKS_PER_SECOND;

/** Run a computer until `until`, HLT, nothing left to do, or the budget runs out. */
export function run(m: Machine, cpu: Cpu, o: RunOptions = {}): RunEnd {
  const max = o.maxEvents ?? 3_000_000;
  let used = 0;
  cpu.onBoundary = o.each ?? null;
  try {
    for (;;) {
      if (o.until?.()) return 'done';
      if (cpu.halted) return 'halted';
      if (used >= max) return 'budget';
      const r = m.runFor(LONG, Math.min(BURST, max - used));
      used += r.events;
      if (r.events === 0) return o.until?.() ? 'done' : cpu.halted ? 'halted' : 'idle';
    }
  } finally {
    cpu.onBoundary = null;
  }
}

/** Collects the addresses of the instructions a program actually runs. */
export class InstructionLog {
  readonly seen = new Set<number>();
  readonly each = (cpu: Cpu): void => {
    this.seen.add(cpu.instrAddr);
  };
  /** HLT ends the run before its boundary: count it too. */
  finish(cpu: Cpu): number {
    if (cpu.halted) this.seen.add(cpu.instrAddr);
    return this.seen.size;
  }
}

/** Explain a CPU that never got going. */
export function whyNoRun(cpu: Cpu, end: RunEnd): string | null {
  if (cpu.instructions > 0 || cpu.halted) return null;
  if (end === 'idle')
    return 'The CPU never ran an instruction: its clock is stopped or set to manual. Set the clock to run, at any speed.';
  return 'The CPU never ran an instruction. Is the clock wired to its CLK pin, and powered?';
}

// ------------------------------------------------------------------ comparing boards

function propsKey(board: Board, p: PartInstance): string {
  const props = partProps(p, board.chips);
  return JSON.stringify(
    Object.keys(props)
      .sort()
      .map((k) => [k, props[k]]),
  );
}

function nameIn(board: Board, id: string): string {
  const p = board.parts.find((x) => x.id === id);
  if (!p) return 'a missing part';
  if (p.type === 'junction') return 'a junction';
  return p.label || defOf(p, board.chips)?.name || p.type;
}

function wireKey(w: WireInstance): string {
  return [`${w.a.part}:${w.a.port}`, `${w.b.part}:${w.b.port}`].sort().join(' ');
}

function wireText(board: Board, key: string): string {
  return key
    .split(' ')
    .map((end) => {
      const [part, port] = end.split(':') as [string, string];
      const name = nameIn(board, part);
      return name === 'a junction' ? name : `${name} ${port}`;
    })
    .join(' to ');
}

/**
 * What changed between two versions of a board: parts added, removed or re-set, and wires
 * added or removed. Moving things, labels, notes and junctions are free.
 */
export function boardChanges(before: Board, after: Board): string[] {
  const out: string[] = [];
  const parts = (b: Board) => new Map(b.parts.filter((p) => p.type !== 'junction').map((p) => [p.id, p]));
  const was = parts(before);
  const now = parts(after);
  for (const [id, p] of was) {
    const q = now.get(id);
    if (!q || q.type !== p.type) out.push(`Removed ${nameIn(before, id)}`);
    else if (propsKey(before, p) !== propsKey(after, q))
      out.push(`Changed the settings of ${nameIn(after, id)}`);
  }
  for (const [id, q] of now) {
    const p = was.get(id);
    if (!p || p.type !== q.type) out.push(`Added ${nameIn(after, id)}`);
  }
  const count = (b: Board) => {
    const m = new Map<string, number>();
    for (const w of b.wires) m.set(wireKey(w), (m.get(wireKey(w)) ?? 0) + 1);
    return m;
  };
  const wiresWas = count(before);
  const wiresNow = count(after);
  for (const [k, n] of wiresWas)
    for (let i = wiresNow.get(k) ?? 0; i < n; i++) out.push(`Removed the wire from ${wireText(before, k)}`);
  for (const [k, n] of wiresNow)
    for (let i = wiresWas.get(k) ?? 0; i < n; i++) out.push(`Added a wire from ${wireText(after, k)}`);
  return out;
}
