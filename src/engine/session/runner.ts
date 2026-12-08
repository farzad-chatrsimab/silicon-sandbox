/**
 * The simulation runner: owns the {@link Machine}, keeps it in step with the board being
 * edited (hot-swapping live state across edits), advances simulated time against the
 * real clock, records a rewind timeline and produces frames for the UI.
 *
 * It is pure TypeScript with no DOM or timers of its own: a host calls {@link tick} with
 * how much real time passed. That keeps it deterministic and testable.
 */
import { compileBoard } from '../compiler';
import { Machine, TICKS_PER_SECOND, type DebugSpec, type MachineSnapshot, type StopReason } from '../machine';
import type { BreakInfo } from '../runtime/base';
import type { Board, Props } from '../types';
import type { RunnerCommand, RunnerEvent, RunnerStatus, TimelineInfo } from './protocol';

export interface RunnerOptions {
  /** Take a rewind snapshot this often while running (real milliseconds). */
  snapshotEveryMs?: number;
  /** Most snapshots kept (older ones are dropped). */
  maxSnapshots?: number;
  /** Most real milliseconds spent simulating per tick (keeps the host responsive). */
  sliceMs?: number;
  /** Send a frame at most this often while running (real milliseconds). */
  frameEveryMs?: number;
  /** Save disk contents this often while running (real milliseconds). */
  storageEveryMs?: number;
  /** A clock for measuring real time (performance.now in hosts, fake in tests). */
  now?: () => number;
  seed?: number;
}

interface Snap {
  time: number;
  snap: MachineSnapshot;
}

/** Events processed between checks of the real-time budget. */
const CHUNK_EVENTS = 20_000;

export class Runner {
  machine: Machine | null = null;
  private board: Board | null = null;
  private version = 0;
  private running = false;
  private speed = 1;
  private actualSpeed = 0;
  private timeline: Snap[] = [];
  /** Index of the snapshot we rewound to (-1 = live). */
  private cursor = -1;
  private sinceSnapshot = 0;
  private sinceFrame = 0;
  private sinceStorage = 0;
  /** Wires the logic analyzer records: kept here so every new machine records them too. */
  private tracePorts: string[] = [];
  private traceId = 0;
  /** Breakpoints per CPU, also kept here so a power cycle doesn't forget them. */
  private debugSpecs = new Map<string, DebugSpec>();
  private readonly opts: Required<Omit<RunnerOptions, 'seed'>> & { seed?: number };

  constructor(
    private readonly emit: (e: RunnerEvent) => void,
    options: RunnerOptions = {},
  ) {
    this.opts = {
      snapshotEveryMs: options.snapshotEveryMs ?? 250,
      maxSnapshots: options.maxSnapshots ?? 240,
      sliceMs: options.sliceMs ?? 12,
      frameEveryMs: options.frameEveryMs ?? 33,
      storageEveryMs: options.storageEveryMs ?? 2000,
      now: options.now ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now())),
      seed: options.seed,
    };
  }

  get isRunning(): boolean {
    return this.running;
  }

  // ---------------------------------------------------------------- commands

  handle(cmd: RunnerCommand): void {
    try {
      this.dispatch(cmd);
    } catch (err) {
      this.running = false;
      this.emit({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  }

  private dispatch(cmd: RunnerCommand): void {
    const m = this.machine;
    switch (cmd.type) {
      case 'board':
        this.load(cmd.board, cmd.version, cmd.fresh ?? false);
        this.frame(true);
        return;
      case 'run':
        if (!m) return;
        this.leaveRewind();
        this.running = true;
        this.snapshot(true);
        this.sinceFrame = Infinity;
        this.frame(false);
        return;
      case 'pause':
        if (!this.running) return;
        this.running = false;
        this.snapshot(true);
        this.saveStorage();
        this.frame(false);
        return;
      case 'step': {
        if (!m) return;
        this.running = false;
        this.leaveRewind();
        this.snapshot(true);
        const r =
          cmd.unit === 'micro'
            ? m.microStep(cmd.cpu)
            : cmd.unit === 'change'
              ? m.stepChange()
              : m.step(cmd.cpu);
        this.afterRun(r.reason, r.hit);
        this.snapshot(true);
        this.saveStorage();
        this.frame(false);
        return;
      }
      case 'stepBack':
        this.stepBack();
        return;
      case 'seek':
        this.seek(cmd.index);
        return;
      case 'reset':
        if (!m) return;
        this.leaveRewind();
        m.reset();
        this.snapshot(true);
        this.frame(false);
        return;
      case 'powerCycle':
        if (!this.board) return;
        this.load(this.board, this.version, true);
        this.frame(true);
        return;
      case 'speed':
        this.speed = Math.max(0, cmd.speed);
        this.frame(false);
        return;
      case 'setProps':
        if (!m) return;
        if (!m.setProps(cmd.id, cmd.props) && this.board) {
          // Structural after all: patch our copy of the board and rebuild with the live state.
          const part = this.board.parts.find((p) => p.id === cmd.id);
          if (part) part.props = { ...cmd.props };
          this.rebuild(this.board);
        } else if (this.board) {
          const part = this.board.parts.find((p) => p.id === cmd.id);
          if (part) part.props = { ...cmd.props };
        }
        this.frame(false);
        return;
      case 'key':
        m?.pressKey(cmd.code, cmd.part);
        this.frame(false);
        return;
      case 'button':
        m?.setButton(cmd.id, cmd.down);
        if (m && !this.running) m.settle();
        this.frame(false);
        return;
      case 'pulse':
        if (!m) return;
        this.leaveRewind();
        m.pulseClock(cmd.id);
        // A pulse is short: let it play out so you see its effect at once.
        if (!this.running) m.runFor(TICKS_PER_SECOND / 1000);
        this.snapshot(true);
        this.frame(false);
        return;
      case 'breakpoints':
        m?.setBreakpoints(cmd.cpu, cmd.addrs);
        return;
      case 'watches':
        m?.setWatches(cmd.cpu, cmd.addrs);
        return;
      case 'debug': {
        this.debugSpecs.set(cmd.cpu, cmd.spec);
        if (!m) return;
        const errors = m.setDebug(cmd.cpu, cmd.spec);
        this.emit({ type: 'debugErrors', cpu: cmd.cpu, errors });
        return;
      }
      case 'trace':
        this.tracePorts = cmd.ports.slice();
        this.traceId = cmd.id ?? 0;
        m?.setTrace(this.tracePorts, this.traceId);
        this.frame(false);
        return;
      case 'poke':
        m?.poke(cmd.id, cmd.offset, cmd.value);
        this.frame(false);
        return;
      case 'setRegister':
        m?.setRegister(cmd.cpu, cmd.reg, cmd.value);
        this.frame(false);
        return;
      case 'fault':
        m?.injectFault(cmd.fault);
        this.frame(false);
        return;
      case 'repair':
        m?.repairFault(cmd.port, cmd.bit);
        this.frame(false);
        return;
      case 'clearFaults':
        m?.clearFaults();
        this.frame(false);
        return;
      case 'cosmicRay':
        m?.cosmicRay();
        this.frame(false);
        return;
      case 'refresh':
        this.frame(true);
        return;
    }
  }

  // ---------------------------------------------------------------- board changes

  /**
   * Take a new version of the board. Moving things around changes nothing electrical;
   * property tweaks are applied live; anything else rebuilds the machine and carries the
   * running state across (hot swap), so editing never forces a restart.
   */
  private load(board: Board, version: number, fresh: boolean): void {
    const before = this.board;
    this.version = version;
    this.board = structuredCloneBoard(board);
    if (!this.machine || fresh || !before) {
      this.machine = new Machine(compileBoard(this.board), { seed: this.opts.seed });
      this.reapply(this.machine);
      this.resetTimeline();
      if (fresh) this.running = false;
      return;
    }
    if (sameWiring(before, board)) {
      const changed = changedProps(before, board);
      let ok = true;
      for (const [id, props] of changed) if (!this.machine.setProps(id, props)) ok = false;
      if (ok) return;
    }
    this.rebuild(this.board);
  }

  private rebuild(board: Board): void {
    const carry = this.machine?.carry();
    this.machine = new Machine(compileBoard(board), { carry, seed: this.opts.seed });
    this.reapply(this.machine);
    // Snapshots belong to the old machine: the history starts again from here.
    this.resetTimeline();
  }

  /** A new machine records the same wires and stops at the same breakpoints. */
  private reapply(m: Machine): void {
    if (this.tracePorts.length) m.setTrace(this.tracePorts, this.traceId);
    for (const [cpu, spec] of this.debugSpecs) m.setDebug(cpu, spec);
  }

  // ---------------------------------------------------------------- time

  /** Let `wallMs` of real time pass. */
  tick(wallMs: number): void {
    const m = this.machine;
    if (!m || !this.running) return;
    const start = this.opts.now();
    const want = this.speed === 0 ? Infinity : Math.round((wallMs / 1000) * TICKS_PER_SECOND * this.speed);
    const t0 = m.time;
    let left = want;
    while (left > 0) {
      const chunk = Math.min(left, this.speed === 0 ? TICKS_PER_SECOND : left);
      const r = m.runFor(chunk, CHUNK_EVENTS);
      left -= r.advanced;
      if (r.reason === 'breakpoint' || r.reason === 'watch') {
        this.afterRun(r.reason, r.hit);
        break;
      }
      if (r.reason === 'time' && r.advanced < chunk) break;
      if (this.opts.now() - start >= this.opts.sliceMs) break;
    }
    const halt = m.takeHalt();
    if (halt) this.emit({ type: 'halted', hit: halt });
    const advanced = m.time - t0;
    const instant = wallMs > 0 ? advanced / TICKS_PER_SECOND / (wallMs / 1000) : 0;
    this.actualSpeed = this.actualSpeed ? this.actualSpeed * 0.8 + instant * 0.2 : instant;

    this.sinceSnapshot += wallMs;
    if (this.sinceSnapshot >= this.opts.snapshotEveryMs) this.snapshot(false);
    this.sinceStorage += wallMs;
    if (this.sinceStorage >= this.opts.storageEveryMs) this.saveStorage();
    this.sinceFrame += wallMs;
    if (this.sinceFrame >= this.opts.frameEveryMs || !this.running) this.frame(false);
  }

  private afterRun(reason: StopReason, hit?: BreakInfo): void {
    const m = this.machine;
    if (!m) return;
    if (reason === 'breakpoint' || reason === 'watch' || reason === 'budget') {
      this.running = false;
      this.emit({ type: 'stopped', reason, hit });
    }
    const halt = m.takeHalt();
    if (halt) this.emit({ type: 'halted', hit: halt });
  }

  // ---------------------------------------------------------------- timeline

  private resetTimeline(): void {
    this.timeline = [];
    this.cursor = -1;
    this.sinceSnapshot = 0;
    this.snapshot(true);
  }

  /** Record the current state (unless it was just recorded). */
  private snapshot(force: boolean): void {
    const m = this.machine;
    if (!m) return;
    this.sinceSnapshot = 0;
    const last = this.timeline[this.timeline.length - 1];
    if (last && last.time === m.time && !force) return;
    if (last && last.time === m.time) {
      last.snap = m.snapshot();
      return;
    }
    this.timeline.push({ time: m.time, snap: m.snapshot() });
    if (this.timeline.length > this.opts.maxSnapshots) this.timeline.shift();
  }

  /** Continuing from a rewound point forgets the old future. */
  private leaveRewind(): void {
    if (this.cursor < 0) return;
    this.timeline.length = this.cursor + 1;
    this.cursor = -1;
  }

  private seek(index: number): void {
    const m = this.machine;
    if (!m || !this.timeline.length) return;
    const i = Math.max(0, Math.min(this.timeline.length - 1, Math.round(index)));
    this.running = false;
    m.restore(this.timeline[i]!.snap);
    this.cursor = i === this.timeline.length - 1 ? -1 : i;
    this.frame(true);
  }

  private stepBack(): void {
    const m = this.machine;
    if (!m || !this.timeline.length) return;
    this.running = false;
    const at = this.cursor >= 0 ? this.cursor : this.timeline.length - 1;
    // The newest snapshot may be exactly where we are: then go one further back.
    const target = this.timeline[at]!.time < m.time ? at : at - 1;
    if (target < 0) return;
    this.seek(target);
  }

  private timelineInfo(): TimelineInfo {
    return {
      count: this.timeline.length,
      index: this.cursor,
      start: this.timeline[0]?.time ?? 0,
      end: this.timeline[this.timeline.length - 1]?.time ?? 0,
    };
  }

  // ---------------------------------------------------------------- output

  status(): RunnerStatus {
    return {
      running: this.running,
      speed: this.speed,
      actualSpeed: this.running ? this.actualSpeed : 0,
      version: this.version,
      timeline: this.timelineInfo(),
    };
  }

  private frame(full: boolean): void {
    const m = this.machine;
    if (!m) return;
    this.sinceFrame = 0;
    this.emit({ type: 'frame', frame: m.frame(full), status: this.status(), full });
  }

  private saveStorage(): void {
    this.sinceStorage = 0;
    const images = this.machine?.storageImages(true);
    if (images && Object.keys(images).length) {
      // Keep our board copy in step so the next board update doesn't look like a change.
      for (const [id, hex] of Object.entries(images)) {
        const part = this.board?.parts.find((p) => p.id === id);
        if (part) part.props = { ...part.props, data: hex };
      }
      this.emit({ type: 'storage', images });
    }
  }
}

// ------------------------------------------------------------------ diffing

function structuredCloneBoard(board: Board): Board {
  return JSON.parse(JSON.stringify(board)) as Board;
}

/** Same parts (ids and types), same wires and same chip designs: only props may differ. */
export function sameWiring(a: Board, b: Board): boolean {
  if (a.parts.length !== b.parts.length || a.wires.length !== b.wires.length) return false;
  for (let i = 0; i < a.parts.length; i++) {
    const p = a.parts[i]!;
    const q = b.parts[i]!;
    if (p.id !== q.id || p.type !== q.type) return false;
  }
  const key = (w: Board['wires'][number]) => `${w.a.part}:${w.a.port}|${w.b.part}:${w.b.port}`;
  const wa = a.wires.map(key).sort();
  const wb = b.wires.map(key).sort();
  if (wa.some((k, i) => k !== wb[i])) return false;
  return JSON.stringify(a.chips) === JSON.stringify(b.chips);
}

/** Parts whose properties changed between two boards with the same wiring. */
export function changedProps(a: Board, b: Board): [string, Props][] {
  const out: [string, Props][] = [];
  for (let i = 0; i < b.parts.length; i++) {
    const before = a.parts[i]!;
    const after = b.parts[i]!;
    if (JSON.stringify(before.props) !== JSON.stringify(after.props))
      out.push([after.id, { ...after.props }]);
  }
  return out;
}
