/**
 * Names for the wires the tinkering tools point at. Tools talk to the machine in
 * `part:port` keys of the running board (flattened inside chips); people want to read
 * "CPU DATA" or "Clock OUT".
 */
import { ctrlToString, defOf, type NetKind } from '../../engine';
import type { PartLayout } from '../board/geometry';
import { fmt } from '../format';
import { doc } from '../state/doc.svelte';
import { settings } from '../state/settings.svelte';

export interface SignalChoice {
  /** `part:port` on the running board. */
  port: string;
  name: string;
  kind: NetKind;
  width: number;
  net: number;
}

const partName = (pl: PartLayout) => pl.part.label || pl.def?.name || pl.part.type;

/** Parts that name a net best come first: the CPU's ADDR beats "RAM A". */
const RANK: Record<string, number> = { cpu: 0, clock: 1, dma: 2, pic: 3 };

/** One wired pin per net on the level being shown, for pickers. */
export function signalChoices(): SignalChoice[] {
  const compiled = doc.compiled;
  if (!compiled) return [];
  const seen = new Set<number>();
  const out: SignalChoice[] = [];
  const parts = [...doc.layout.parts.values()]
    .filter((pl) => pl.part.type !== 'junction')
    .sort((a, b) => (RANK[a.part.type] ?? 9) - (RANK[b.part.type] ?? 9));
  for (const pl of parts) {
    const flat = doc.flatId(pl.part.id);
    if (!flat) continue;
    for (const p of pl.ports) {
      const key = `${flat}:${p.def.id}`;
      const n = compiled.portNet[key];
      if (n === undefined || seen.has(n)) continue;
      const net = compiled.nets[n]!;
      if (net.kind === 'pwr' || net.kind === 'none' || net.kind === 'invalid') continue;
      seen.add(n);
      out.push({
        port: key,
        name: `${partName(pl)} ${p.def.label ?? p.def.id}`,
        kind: net.kind,
        width: net.width,
        net: n,
      });
    }
  }
  return out;
}

/** "CPU DATA" for a pin on the level being shown (`part` is a local id). */
export function pinName(part: string, port: string): string {
  const p = doc.target.parts.find((q) => q.id === part);
  if (!p) return port;
  const def = defOf(p, doc.target.chips);
  const label = def?.ports({ ...def.defaults, ...p.props }).find((q) => q.id === port)?.label ?? port;
  if (p.type === 'junction') return 'Junction';
  return `${p.label || def?.name || p.type} ${label}`;
}

/** The running board's key for a pin on the level being shown, if the machine has one. */
export function flatPort(part: string, port: string): string | null {
  const flat = doc.flatId(part);
  return flat ? `${flat}:${port}` : null;
}

/** A recorded value as text: `1`, `3F`, `RD IO`, `Z`, `?`. */
export function valueText(kind: NetKind, width: number, v: number, x: number, z: number): string {
  const mask = width >= 8 || width === 0 ? 0xff : (1 << width) - 1;
  if (kind === 'ctrl') return ctrlToString(v).toUpperCase();
  if (z && (z & mask) === mask && !x) return 'Z';
  if (x || z) return '?';
  if (width === 1) return String(v & 1);
  return fmt(v, settings.data.numberFormat, width || 8).replace(/ /g, '');
}

/** "CPU DATA" for a `part:port` key of the running board (also inside chips). */
export function portLabel(key: string): string {
  const i = key.lastIndexOf(':');
  const id = key.slice(0, i);
  const port = key.slice(i + 1);
  const p = doc.compiled?.parts.find((q) => q.id === id);
  if (!p) return key;
  const label = p.ports.find((q) => q.id === port)?.label ?? port;
  return `${p.name} ${label}`;
}

/** Control-bus lines, by bit. */
export const CTRL_BITS = ['RD', 'WR', 'IO', 'IRQ', 'INTA', 'WAIT'];

/** "bit 3", "WR", or nothing for a one-bit wire. */
export function bitName(kind: NetKind, width: number, bit: number): string {
  if (kind === 'ctrl') return CTRL_BITS[bit] ?? `bit ${bit}`;
  if (width === 1) return '';
  return `bit ${bit}`;
}

/**
 * The best name for the wire at `key`: the pin itself, unless it's a junction, in which
 * case a real part's pin on the same net ("CPU DATA" rather than "Junction").
 */
export function netLabel(key: string): string {
  const c = doc.compiled;
  const n = c?.portNet[key];
  const partOf = (k: string) => c?.parts.find((q) => q.id === k.slice(0, k.lastIndexOf(':')));
  const own = partOf(key);
  if (!c || n === undefined || (own && own.type !== 'junction')) return portLabel(key);
  let best: { key: string; rank: number } | null = null;
  for (const k of c.nets[n]!.ports) {
    const p = partOf(k);
    if (!p || p.type === 'junction') continue;
    const rank = RANK[p.type] ?? 9;
    if (!best || rank < best.rank) best = { key: k, rank };
  }
  return portLabel(best?.key ?? key);
}
