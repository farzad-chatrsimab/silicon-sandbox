/**
 * The debugger: breakpoints and watch expressions for one CPU, and probes pinned to
 * wires. Everything here belongs to the board being edited and is forgotten when another
 * board is opened. Breakpoints live in the machine (sent with a `debug` command); watch
 * expressions and probes are read from the frames the machine sends anyway.
 */
import {
  compileExpr,
  ctrlToString,
  isExprError,
  type CpuView,
  type ExprEnv,
  type ExprRegister,
  type NetKind,
} from '../../engine';
import { untrack } from 'svelte';
import { fmt } from '../format';
import { doc } from './doc.svelte';
import { settings } from './settings.svelte';
import { sim } from './sim.svelte';

export interface Condition {
  id: string;
  text: string;
  on: boolean;
}

export interface Watch {
  id: string;
  text: string;
}

/** A live readout pinned to a wire. */
export interface Probe {
  id: string;
  /** `part:port` on the running board (flattened inside chips). */
  port: string;
  /** Where it is pinned, in cells, on the level it was pinned on. */
  x: number;
  y: number;
  /** Which level: the chip path (`''` = the board itself). */
  scope: string;
  color: number;
}

/** What a wire carries right now, as text, with its kind and width. */
export interface NetReading {
  text: string;
  /** The number, when every bit is known. */
  value: number | null;
  kind: NetKind;
  width: number;
}

const PROBE_COLORS = [9, 12, 13, 11, 15, 10, 14];
let nextId = 1;
const uid = (p: string) => `${p}${nextId++}`;

/** The chip path of the level being edited, as a key. */
export function scopeKey(): string {
  return doc.scope.map((s) => s.instance ?? s.chip).join('>');
}

class Debugger {
  /** The CPU chosen in the debugger (flattened id); null = the first CPU on the board. */
  chosen = $state<string | null>(null);
  /** Stop before running the instruction at these addresses. */
  pcs = $state.raw<number[]>([]);
  /** Stop when the CPU writes these addresses. */
  writes = $state.raw<number[]>([]);
  /** Stop before running these opcodes. */
  opcodes = $state.raw<number[]>([]);
  conditions = $state.raw<Condition[]>([]);
  watches = $state.raw<Watch[]>([]);
  probes = $state.raw<Probe[]>([]);
  /** Labels and constants of the program in the code editor (for expressions). */
  symbols = $state.raw<Record<string, number>>({});
  /** That program's labels, for naming addresses. */
  labels = $state.raw<{ name: string; addr: number }[]>([]);

  /** Every CPU on the running board, by flattened id. */
  cpus = $derived(
    (doc.compiled?.parts ?? []).filter((p) => p.type === 'cpu').map((p) => ({ id: p.id, name: p.name })),
  );
  cpu = $derived.by((): string | null => {
    const list = this.cpus;
    if (this.chosen && list.some((c) => c.id === this.chosen)) return this.chosen;
    return list[0]?.id ?? null;
  });

  /** How many breakpoints of any kind are set (the Debug tab shows it). */
  count = $derived(
    this.pcs.length + this.writes.length + this.opcodes.length + this.conditions.filter((c) => c.on).length,
  );

  private stopEffects: (() => void) | null = null;
  private sentTo: string | null = null;

  /** Keep the machine's breakpoints in step with this state. Safe to call twice. */
  start(): void {
    if (this.stopEffects) return;
    this.stopEffects = $effect.root(() => {
      $effect(() => {
        const cpu = this.cpu;
        const spec = {
          pcs: this.pcs,
          writes: this.writes,
          opcodes: this.opcodes,
          conditions: this.conditions.filter((c) => c.on && c.text.trim()).map((c) => c.text),
          symbols: this.symbols,
        };
        void sim.machineVersion;
        // Moving to another CPU: the old one forgets its breakpoints.
        if (this.sentTo && this.sentTo !== cpu)
          sim.send({
            type: 'debug',
            cpu: this.sentTo,
            spec: { pcs: [], writes: [], opcodes: [], conditions: [] },
          });
        this.sentTo = cpu;
        if (cpu) sim.send({ type: 'debug', cpu, spec });
      });
      // Another board: its breakpoints and probes start empty.
      $effect(() => {
        void doc.loads;
        untrack(() => this.forget());
      });
    });
  }

  forget(): void {
    this.pcs = [];
    this.writes = [];
    this.opcodes = [];
    this.conditions = [];
    this.probes = [];
    this.chosen = null;
  }

  // ------------------------------------------------------------ breakpoints

  togglePc(addr: number): void {
    const a = addr & 0xff;
    this.pcs = this.pcs.includes(a)
      ? this.pcs.filter((x) => x !== a)
      : [...this.pcs, a].sort((x, y) => x - y);
  }

  toggleWrite(addr: number): void {
    const a = addr & 0xff;
    this.writes = this.writes.includes(a)
      ? this.writes.filter((x) => x !== a)
      : [...this.writes, a].sort((x, y) => x - y);
  }

  toggleOpcode(op: number): void {
    const o = op & 0xff;
    this.opcodes = this.opcodes.includes(o) ? this.opcodes.filter((x) => x !== o) : [...this.opcodes, o];
  }

  addCondition(text: string): void {
    this.conditions = [...this.conditions, { id: uid('c'), text, on: true }];
  }

  updateCondition(id: string, patch: Partial<Condition>): void {
    this.conditions = this.conditions.map((c) => (c.id === id ? { ...c, ...patch } : c));
  }

  removeCondition(id: string): void {
    this.conditions = this.conditions.filter((c) => c.id !== id);
  }

  clearBreakpoints(): void {
    this.pcs = [];
    this.writes = [];
    this.opcodes = [];
    this.conditions = [];
  }

  /** The label at an address, if the program in the editor has one. */
  labelAt(addr: number): string | null {
    return this.labels.find((l) => l.addr === (addr & 0xff))?.name ?? null;
  }

  /** An address typed by a person: a number, a label, or a sum like `loop+2`. */
  address(text: string): number | { error: string } {
    const c = compileExpr(text.trim(), this.symbols);
    if (isExprError(c)) return { error: c.error };
    return c.eval({ reg: () => 0, mem: () => 0 }) & 0xff;
  }

  // ------------------------------------------------------------ watches

  addWatch(text: string): void {
    if (!text.trim()) return;
    this.watches = [...this.watches, { id: uid('w'), text: text.trim() }];
  }

  updateWatch(id: string, text: string): void {
    this.watches = this.watches.map((w) => (w.id === id ? { ...w, text } : w));
  }

  removeWatch(id: string): void {
    this.watches = this.watches.filter((w) => w.id !== id);
  }

  /** Expressions read the debugged CPU's registers from its latest view. */
  env(view: CpuView | undefined): ExprEnv {
    return {
      reg: (r: ExprRegister) => {
        if (!view) return 0;
        if (r === 'z') return view.flags & 1;
        if (r === 'c') return (view.flags >> 1) & 1;
        if (r === 'n') return (view.flags >> 2) & 1;
        return view[r];
      },
      mem: (addr) => sim.peek(addr) ?? 0xff,
    };
  }

  /** A watch expression's value right now, or what's wrong with it. */
  evaluate(text: string): { value: number } | { error: string } {
    const c = compileExpr(text, this.symbols);
    if (isExprError(c)) return { error: c.error };
    const view = this.cpu ? sim.views[this.cpu] : undefined;
    return { value: c.eval(this.env(view?.kind === 'cpu' ? view : undefined)) };
  }

  // ------------------------------------------------------------ probes

  /** Pin a probe to the wire at `port`, drawn at (x, y) on the current level. */
  addProbe(port: string, x: number, y: number): Probe {
    const scope = scopeKey();
    const existing = this.probes.find((p) => p.port === port && p.scope === scope);
    if (existing) {
      this.probes = this.probes.map((p) => (p === existing ? { ...p, x, y } : p));
      return existing;
    }
    const probe: Probe = {
      id: uid('probe'),
      port,
      x,
      y,
      scope,
      color: PROBE_COLORS[this.probes.length % PROBE_COLORS.length]!,
    };
    this.probes = [...this.probes, probe];
    return probe;
  }

  removeProbe(id: string): void {
    this.probes = this.probes.filter((p) => p.id !== id);
  }

  /** The net index of a `part:port` on the running machine (only while it matches the board). */
  netOf(port: string): number | null {
    const compiled = doc.compiled;
    if (!compiled || sim.machineVersion !== doc.compiledVersion) return null;
    const n = compiled.portNet[port];
    return n === undefined ? null : n;
  }

  /** What the wire at `port` carries right now. */
  read(port: string): NetReading | null {
    const compiled = doc.compiled;
    const n = compiled?.portNet[port];
    if (!compiled || n === undefined) return null;
    const net = compiled.nets[n]!;
    const nf = settings.data.numberFormat;
    const live = this.netOf(port) !== null && sim.nets;
    const out = (text: string, value: number | null): NetReading => ({
      text,
      value,
      kind: net.kind,
      width: net.width,
    });
    if (!live) return out('—', null);
    const nets = sim.nets!;
    switch (net.kind) {
      case 'logic': {
        const lv = sim.level(n);
        if (!lv) return out('—', null);
        if (lv.floating) return out('Z', null);
        if (!lv.known) return out('?', null);
        return out(net.width === 1 ? String(lv.value & 1) : fmt(lv.value, nf, net.width), lv.value);
      }
      case 'addr':
      case 'data': {
        const v = nets.bus[n] ?? -1;
        return v < 0 ? out('Z', null) : out(fmt(v, nf), v);
      }
      case 'ctrl': {
        const v = nets.ctrl[n] ?? 0;
        return out(ctrlToString(v).toUpperCase(), v);
      }
      case 'pwr':
        return out('PWR', null);
      default:
        return out('—', null);
    }
  }
}

export const debug = new Debugger();
// Stop messages name the program's labels.
sim.labelAt = (addr) => debug.labelAt(addr);
