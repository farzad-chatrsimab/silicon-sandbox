/**
 * Bus packets: little squares that carry each address and data value along the wires,
 * from the part that drove it to the part that received it. They are what makes a
 * running computer *visible*.
 *
 * A packet's path is found by walking the wires of the bus net from one part's pin to the
 * other's (through any junctions), then animated over a fraction of a second.
 */
import type { BusEvent, CompiledBoard } from '../../engine';
import { SLOT } from '../../styles/palette';
import type { BoardLayout, Pt } from './geometry';
import type { Overlay } from './render';

interface Live {
  points: Pt[];
  start: number;
  duration: number;
  color: number;
  label?: string;
}

const COLORS = { addr: SLOT.SKY, data: SLOT.AMBER, ctrl: SLOT.MAGENTA } as const;
/** Most packets on screen at once. */
const MAX_LIVE = 24;
/** Most new packets taken from one frame (fast clocks send thousands). */
const MAX_PER_FRAME = 8;

export class PacketAnimator {
  private live: Live[] = [];
  private paths = new Map<string, Pt[] | null>();
  private pathsFor: { layout: BoardLayout | null; compiled: CompiledBoard | null } = {
    layout: null,
    compiled: null,
  };

  /** Start packets for new bus events. `busy` (many events per second) makes them quicker. */
  push(
    events: readonly BusEvent[],
    layout: BoardLayout,
    compiled: CompiledBoard,
    now: number,
    busy: boolean,
  ): void {
    if (this.pathsFor.layout !== layout || this.pathsFor.compiled !== compiled) {
      this.paths.clear();
      this.pathsFor = { layout, compiled };
    }
    // Only traffic that goes from one part to another can travel (an address put on the
    // bus before anyone answers has nowhere to go yet).
    const moving = events.filter((e) => e.from && e.to && e.from !== e.to);
    const recent = moving.length > MAX_PER_FRAME ? moving.slice(-MAX_PER_FRAME) : moving;
    let n = 0;
    for (const e of recent) {
      const points = this.path(e, layout, compiled);
      if (!points) continue;
      this.live.push({
        points,
        // Stagger packets from one frame so they don't all overlap.
        start: now + n++ * (busy ? 20 : 60),
        duration: busy ? 260 : 520,
        color: COLORS[e.kind],
        label: e.kind === 'ctrl' ? undefined : (e.value & 0xff).toString(16).toUpperCase().padStart(2, '0'),
      });
    }
    if (this.live.length > MAX_LIVE) this.live.splice(0, this.live.length - MAX_LIVE);
  }

  /** Packets to draw at time `now` (drops finished ones). */
  frame(now: number): NonNullable<Overlay['packets']> {
    this.live = this.live.filter((p) => now < p.start + p.duration);
    const out: NonNullable<Overlay['packets']> = [];
    for (const p of this.live) {
      if (now < p.start) continue;
      const t = (now - p.start) / p.duration;
      out.push({ points: p.points, t: easeInOut(t), color: p.color, label: p.label });
    }
    return out;
  }

  get active(): boolean {
    return this.live.length > 0;
  }

  clear(): void {
    this.live = [];
  }

  private path(e: BusEvent, layout: BoardLayout, compiled: CompiledBoard): Pt[] | null {
    const key = `${e.net}|${e.from}|${e.to}`;
    if (this.paths.has(key)) return this.paths.get(key)!;
    const found = findPath(e.net, e.from, e.to, layout, compiled);
    this.paths.set(key, found);
    return found;
  }
}

/** The polyline along the net's wires from a pin of part `from` to a pin of part `to`. */
export function findPath(
  net: number,
  from: string,
  to: string,
  layout: BoardLayout,
  compiled: CompiledBoard,
): Pt[] | null {
  const n = compiled.nets[net];
  if (!n) return null;
  const onNet = new Set(n.ports);
  const starts = n.ports.filter((k) => k.startsWith(from + ':'));
  const goals = new Set(n.ports.filter((k) => k.startsWith(to + ':')));
  if (!starts.length || !goals.size) return null;

  // Wires of this net, as edges between pin keys.
  const edges = new Map<string, { other: string; wire: string; forward: boolean }[]>();
  for (const w of layout.board.wires) {
    const a = `${w.a.part}:${w.a.port}`;
    const b = `${w.b.part}:${w.b.port}`;
    if (!onNet.has(a) || !onNet.has(b)) continue;
    (edges.get(a) ?? edges.set(a, []).get(a)!).push({ other: b, wire: w.id, forward: true });
    (edges.get(b) ?? edges.set(b, []).get(b)!).push({ other: a, wire: w.id, forward: false });
  }

  // Breadth-first search: the fewest wires between the two parts.
  const prev = new Map<string, { from: string; wire: string; forward: boolean } | null>();
  const queue: string[] = [];
  for (const s of starts) {
    prev.set(s, null);
    queue.push(s);
  }
  let end: string | null = null;
  while (queue.length) {
    const k = queue.shift()!;
    if (goals.has(k)) {
      end = k;
      break;
    }
    for (const e of edges.get(k) ?? []) {
      if (prev.has(e.other)) continue;
      prev.set(e.other, { from: k, wire: e.wire, forward: e.forward });
      queue.push(e.other);
    }
  }
  if (!end) return null;

  const steps: { wire: string; forward: boolean }[] = [];
  for (let k: string | null = end; k;) {
    const p = prev.get(k);
    if (!p) break;
    steps.unshift({ wire: p.wire, forward: p.forward });
    k = p.from;
  }
  const points: Pt[] = [];
  for (const s of steps) {
    const w = layout.board.wires.find((x) => x.id === s.wire);
    const route = w ? layout.route(w) : null;
    if (!route) return null;
    const pts = s.forward ? route : [...route].reverse();
    for (const p of pts) {
      const last = points[points.length - 1];
      if (!last || last.x !== p.x || last.y !== p.y) points.push(p);
    }
  }
  return points.length >= 2 ? points : null;
}

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
