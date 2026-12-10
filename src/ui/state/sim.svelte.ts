/**
 * The live simulation, as reactive state: it keeps the worker's machine in step with the
 * board being edited, and turns the frames it sends back into what the UI shows (part
 * views, wire levels, packets, runtime problems, the rewind timeline).
 */
import { sfx } from '../../audio/sfx';
import {
  DEFAULT_MICROCODE,
  PART_DEFS,
  parseMicrocode,
  type BusEvent,
  type CpuRegister,
  type Diagnostic,
  type Fault,
  type MachineFrame,
  type Microcode,
  type NetState,
  type PartView,
  type Props,
  type RunnerCommand,
  type RunnerEvent,
  type RuntimeDiagnostic,
  type TimelineInfo,
} from '../../engine';
import { SyncHost, WorkerHost, type SimHost } from '../../engine/session/host';
import type { NetLevel } from '../board/render';
import { discoveries } from './discoveries.svelte';
import { doc } from './doc.svelte';
import { toast } from './toast.svelte';

const NO_TIMELINE: TimelineInfo = { count: 0, index: -1, start: 0, end: 0 };

class SimSession {
  running = $state(false);
  /** Requested speed (simulated seconds per real second; 0 = as fast as possible). */
  speed = $state(1);
  actualSpeed = $state(0);
  /** Simulated time in ticks (ns). */
  time = $state(0);
  timeline = $state.raw<TimelineInfo>(NO_TIMELINE);
  /** Live view of every part (merged from the frames). */
  views = $state.raw<Record<string, PartView>>({});
  runtime = $state.raw<RuntimeDiagnostic[]>([]);
  /** A short note about the last thing that happened ("CPU halted at 0x1A"). */
  notice = $state<string | null>(null);
  /** A keyboard part that is capturing key presses. */
  typingInto = $state<string | null>(null);
  /** Bumped on every frame (the canvas redraws). */
  frames = $state(0);
  /** True once the last step was a single step (captions show). */
  stepped = $state(false);
  /** Board version the running machine was built from. */
  machineVersion = $state(-1);
  /** Wires broken on purpose (stuck bits), as the machine reports them. */
  faults = $state.raw<Fault[]>([]);
  /** Problems with the debugger's conditions. */
  debugErrors = $state.raw<string[]>([]);
  /** Called with every frame (the logic analyzer collects its samples here). */
  readonly frameHooks = new Set<(frame: MachineFrame, full: boolean) => void>();
  /** Names an address for messages (`loop`), when the program has a label there. Set by the debugger. */
  labelAt: (addr: number) => string | null = () => null;
  /** Every problem: those found by checking the board, then those seen while running. */
  problems = $derived<Diagnostic[]>(
    this.runtime.length ? [...doc.diagnostics, ...this.runtime] : doc.diagnostics,
  );

  /** Raw net values from the last frame (read by the renderer, not reactive). */
  nets: NetState | null = null;
  /** Bus events from the last frames, for packets (drained by the canvas). */
  events: BusEvent[] = [];
  host: SimHost | null = null;

  private stopEffects: (() => void) | null = null;
  private sentVersion = -1;
  private sentLoads = -1;

  /** Connect to a simulation worker and follow the board. Safe to call twice. */
  start(): void {
    if (this.host) return;
    const onEvent = (e: RunnerEvent) => this.receive(e);
    try {
      this.host =
        typeof Worker !== 'undefined'
          ? new WorkerHost(onEvent, (msg) => this.crashed(msg))
          : new SyncHost(onEvent);
    } catch {
      this.host = new SyncHost(onEvent);
    }
    this.stopEffects = $effect.root(() => {
      $effect(() => {
        // A new compile of the board means a new version for the machine.
        const compiled = doc.compiled;
        const version = doc.compiledVersion;
        const loads = doc.loads;
        if (!compiled || version === this.sentVersion) return;
        this.sentVersion = version;
        const fresh = loads !== this.sentLoads;
        this.sentLoads = loads;
        if (fresh) this.clearLive();
        this.send({ type: 'board', board: doc.board, version, fresh });
      });
    });
  }

  stop(): void {
    this.stopEffects?.();
    this.stopEffects = null;
    this.host?.close();
    this.host = null;
    this.sentVersion = -1;
    this.sentLoads = -1;
    this.running = false;
  }

  send(cmd: RunnerCommand): void {
    this.host?.send(cmd);
  }

  // ------------------------------------------------------------ controls

  run(): void {
    this.stepped = false;
    this.notice = null;
    this.send({ type: 'run' });
    sfx.play('powerOn');
  }

  pause(): void {
    this.send({ type: 'pause' });
    sfx.play('click');
  }

  toggle(): void {
    if (this.running) this.pause();
    else this.run();
  }

  step(unit: 'micro' | 'instruction' | 'change'): void {
    this.stepped = true;
    this.notice = null;
    this.send({ type: 'step', unit });
    sfx.play('step');
    if (unit === 'micro') discoveries.discover('micro-step');
  }

  stepBack(): void {
    this.stepped = true;
    this.send({ type: 'stepBack' });
    sfx.play('undo');
    discoveries.discover('time-travel');
  }

  seek(index: number): void {
    this.send({ type: 'seek', index });
    discoveries.discover('time-travel');
  }

  reset(): void {
    this.notice = null;
    this.send({ type: 'reset' });
    sfx.play('click');
  }

  powerCycle(): void {
    this.notice = null;
    this.clearLive();
    this.send({ type: 'powerCycle' });
    sfx.play('powerOff');
    setTimeout(() => sfx.play('powerOn'), 450);
  }

  setSpeed(speed: number): void {
    this.speed = speed;
    this.send({ type: 'speed', speed });
  }

  /**
   * Flip a switch while running: applied at once, saved with the board, not an undo step.
   * `partId` is on the level being shown (inside a chip, the switch is part of its design).
   */
  live(partId: string, props: Props): void {
    const part = doc.target.parts.find((p) => p.id === partId);
    if (!part) return;
    // A power switch sounds like one.
    if (part.type === 'psu' && props.on !== undefined && props.on !== (part.props.on ?? true))
      sfx.play(props.on ? 'powerOn' : 'powerOff');
    part.props = { ...props };
    doc.touchLive();
    const id = doc.flatId(partId);
    if (id) this.send({ type: 'setProps', id, props });
  }

  /** Change a byte of RAM (or a disk) in the running machine. */
  poke(id: string, offset: number, value: number): void {
    this.send({ type: 'poke', id, offset, value: value & 0xff });
  }

  /** Change a CPU register by hand. */
  setRegister(cpu: string, reg: CpuRegister, value: number): void {
    this.send({ type: 'setRegister', cpu, reg, value: value & 0xff });
  }

  key(code: number, part?: string): void {
    this.send({ type: 'key', code, part });
  }

  button(id: string, down: boolean): void {
    this.send({ type: 'button', id, down });
  }

  pulse(id: string): void {
    this.stepped = true;
    this.send({ type: 'pulse', id });
    sfx.play('tick');
  }

  /** Start sending real key presses to a keyboard part (until {@link stopTyping}). */
  startTyping(partId: string): void {
    this.typingInto = partId;
  }

  stopTyping(): void {
    this.typingInto = null;
  }

  /** The bus events that arrived since the last call (the canvas turns them into packets). */
  takeEvents(): BusEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  /** A logic net's level in the last frame (only while it matches the board on screen). */
  level = (net: number): NetLevel | undefined => {
    const n = this.nets;
    if (!n || this.machineVersion !== doc.compiledVersion || net >= n.val.length) return undefined;
    const x = n.x[net]!;
    const z = n.z[net]!;
    return { value: n.val[net]!, known: !x && !z, floating: z !== 0 && x === 0 && (n.val[net]! & z) === 0 };
  };

  /** A byte of memory as the CPU sees it in the last frame (ROM or RAM), if any holds it. */
  peek(addr: number): number | undefined {
    for (const p of doc.board.parts) {
      if (p.type !== 'rom' && p.type !== 'ram') continue;
      const v = this.views[p.id];
      if (v?.kind !== 'memory') continue;
      const b = p.props.base ?? PART_DEFS[p.type]?.defaults.base;
      const base = typeof b === 'number' ? b : 0;
      if (addr >= base && addr < base + v.bytes.length) return v.bytes[addr - base];
    }
    return undefined;
  }

  /** The microcode a CPU runs (for disassembly, captions and the assembler). */
  microcode(cpuId: string | null): Microcode {
    const part = cpuId ? doc.compiled?.parts.find((p) => p.id === cpuId) : undefined;
    const text = part && typeof part.props.microcode === 'string' ? part.props.microcode : '';
    if (!text) return DEFAULT_MICROCODE;
    const cached = microcodeCache.get(text);
    if (cached) return cached;
    const mc = parseMicrocode(text).mc;
    if (microcodeCache.size > 8) microcodeCache.clear();
    microcodeCache.set(text, mc);
    return mc;
  }

  /** Break a wire on purpose, flip a bit, or repair. */
  fault(fault: Fault): void {
    this.send({ type: 'fault', fault });
    sfx.play(fault.kind === 'stuck' ? 'error' : 'glitch');
  }

  repair(port: string, bit: number): void {
    this.send({ type: 'repair', port, bit });
    sfx.play('connect');
  }

  repairAll(): void {
    this.send({ type: 'clearFaults' });
    sfx.play('connect');
  }

  cosmicRay(): void {
    this.send({ type: 'cosmicRay' });
    sfx.play('glitch');
  }

  // ------------------------------------------------------------ incoming

  /** `loop (0x04)` when there's a label, else `0x04`. */
  private where(addr: number): string {
    const name = this.labelAt(addr);
    return name ? `\`${name}\` (0x${hex(addr)})` : `0x${hex(addr)}`;
  }

  private receive(e: RunnerEvent): void {
    switch (e.type) {
      case 'frame':
        this.applyFrame(e.frame, e.full);
        this.running = e.status.running;
        this.speed = e.status.speed;
        this.actualSpeed = e.status.actualSpeed;
        this.timeline = e.status.timeline;
        this.machineVersion = e.status.version;
        this.frames++;
        return;
      case 'stopped':
        if (e.hit) {
          const at = this.where(e.hit.addr);
          this.notice =
            e.hit.kind === 'watch'
              ? `Stopped: something wrote to address ${at}`
              : e.hit.kind === 'opcode'
                ? `Stopped before ${e.hit.text ?? 'the instruction'} at ${at}`
                : e.hit.kind === 'condition'
                  ? `Stopped: “${e.hit.text}” became true (next instruction at ${at})`
                  : `Stopped at breakpoint ${at}`;
        } else if (e.reason === 'budget') this.notice = 'Paused: the machine was too busy to keep up.';
        sfx.play('discovery');
        if (e.hit) discoveries.discover('breakpoint');
        return;
      case 'halted':
        this.notice = `The CPU ran HLT and halted at ${this.where(e.hit.addr)}. Reset to start it again.`;
        return;
      case 'debugErrors':
        this.debugErrors = e.errors;
        return;
      case 'storage': {
        for (const [id, data] of Object.entries(e.images)) {
          const part = doc.board.parts.find((p) => p.id === id);
          if (part) part.props = { ...part.props, data };
        }
        doc.touchLive();
        return;
      }
      case 'error':
        toast(`The simulation hit a snag: ${e.message}`, 'error', 6000);
        this.running = false;
        return;
    }
  }

  private applyFrame(f: MachineFrame, full: boolean): void {
    this.views = full ? f.parts : { ...this.views, ...f.parts };
    this.nets = f.nets;
    this.time = f.time;
    if (f.diagnostics) this.runtime = f.diagnostics;
    if (f.faults.length || this.faults.length) this.faults = f.faults;
    for (const hook of this.frameHooks) hook(f, full);
    // A full frame (after loading or rewinding) repeats old events: don't animate those.
    if (full) this.events = [];
    else if (f.events.length) {
      this.events.push(...f.events);
      if (this.events.length > 64) this.events.splice(0, this.events.length - 64);
    }
  }

  private clearLive(): void {
    this.views = {};
    this.nets = null;
    this.events = [];
    this.runtime = [];
    this.notice = null;
    this.stepped = false;
    this.typingInto = null;
  }

  private crashed(message: string): void {
    toast(`The simulation stopped working (${message}). Reload the page to restart it.`, 'error', 8000);
    this.running = false;
  }
}

const hex = (v: number) => (v & 0xff).toString(16).toUpperCase().padStart(2, '0');
const microcodeCache = new Map<string, Microcode>();

export const sim = new SimSession();
