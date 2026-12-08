/**
 * Board documents: creating, validating (imports and share links come from strangers)
 * and small helpers for ids.
 */
import { PART_DEFS } from './parts/defs';
import {
  BOARD_FORMAT,
  type Board,
  type ChipDef,
  type ChipPinDef,
  type NoteInstance,
  type PartInstance,
  type PortKind,
  type Props,
  type WireInstance,
} from './types';

export function emptyBoard(name = 'Untitled board'): Board {
  return { format: BOARD_FORMAT, version: 1, name, parts: [], wires: [], notes: [], chips: [] };
}

/** Next free id like `p12` for a prefix, looking at everything already on the board. */
export function nextId(taken: Iterable<string>, prefix: string): string {
  let max = 0;
  const re = new RegExp(`^${prefix}(\\d+)$`);
  for (const id of taken) {
    const m = id.match(re);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}${max + 1}`;
}

export function boardIds(board: Board): string[] {
  return [...board.parts.map((p) => p.id), ...board.wires.map((w) => w.id), ...board.notes.map((n) => n.id)];
}

const ID_RE = /^[\w.-]{1,40}$/;
const PORT_KINDS: PortKind[] = ['pwr', 'clk', 'bit', 'bus', 'addr', 'data', 'ctrl', 'tap', 'any'];
const MAX_PARTS = 2000;
const MAX_WIRES = 6000;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown, d: number, lo = -1e6, hi = 1e6): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d;
const str = (v: unknown, d: string, max = 200): string => (typeof v === 'string' ? v.slice(0, max) : d);

function cleanProps(raw: unknown): Props {
  const out: Props = {};
  if (!isObj(raw)) return out;
  for (const [k, v] of Object.entries(raw).slice(0, 40)) {
    if (!/^[\w]{1,32}$/.test(k)) continue;
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'string') out[k] = v.slice(0, 20_000);
  }
  return out;
}

function cleanParts(raw: unknown, problems: string[], chipIds: Set<string>): PartInstance[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: PartInstance[] = [];
  for (const p of raw.slice(0, MAX_PARTS)) {
    if (!isObj(p)) continue;
    const id = str(p.id, '');
    const type = str(p.type, '');
    if (!ID_RE.test(id) || seen.has(id)) {
      problems.push(`A part with a missing or duplicate id was skipped.`);
      continue;
    }
    if (type !== 'chip' && !PART_DEFS[type]) {
      problems.push(`Unknown part type "${type}" was skipped.`);
      continue;
    }
    const props = cleanProps(p.props);
    if (type === 'chip' && !chipIds.has(String(props.def ?? ''))) {
      problems.push(`A custom chip without its design was skipped.`);
      continue;
    }
    seen.add(id);
    const part: PartInstance = { id, type, x: num(p.x, 0, -5000, 5000), y: num(p.y, 0, -5000, 5000), props };
    if (typeof p.label === 'string' && p.label.trim()) part.label = p.label.slice(0, 40);
    out.push(part);
  }
  return out;
}

function cleanWires(raw: unknown, partIds: Set<string>): WireInstance[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: WireInstance[] = [];
  const end = (e: unknown) =>
    isObj(e) && typeof e.part === 'string' && typeof e.port === 'string'
      ? { part: e.part, port: e.port.slice(0, 20) }
      : null;
  for (const w of raw.slice(0, MAX_WIRES)) {
    if (!isObj(w)) continue;
    const id = str(w.id, '');
    const a = end(w.a);
    const b = end(w.b);
    if (!ID_RE.test(id) || seen.has(id) || !a || !b || !partIds.has(a.part) || !partIds.has(b.part)) continue;
    seen.add(id);
    const wire: WireInstance = { id, a, b };
    if (Array.isArray(w.path)) {
      const path = w.path
        .filter(
          (pt): pt is [number, number] =>
            Array.isArray(pt) && pt.length === 2 && pt.every((n) => typeof n === 'number'),
        )
        .slice(0, 64)
        .map(([x, y]) => [num(x, 0, -5000, 5000), num(y, 0, -5000, 5000)] as [number, number]);
      if (path.length) wire.path = path;
    }
    if (typeof w.color === 'number') wire.color = num(w.color, 0, 0, 15);
    out.push(wire);
  }
  return out;
}

function cleanNotes(raw: unknown): NoteInstance[] {
  if (!Array.isArray(raw)) return [];
  const out: NoteInstance[] = [];
  const seen = new Set<string>();
  for (const n of raw.slice(0, 200)) {
    if (!isObj(n)) continue;
    const id = str(n.id, '');
    if (!ID_RE.test(id) || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      x: num(n.x, 0, -5000, 5000),
      y: num(n.y, 0, -5000, 5000),
      w: num(n.w, 12, 2, 200),
      h: num(n.h, 4, 1, 200),
      text: str(n.text, '', 2000),
      color: num(n.color, 9, 0, 15),
    });
  }
  return out;
}

function cleanChip(raw: unknown, problems: string[], chipIds: Set<string>): ChipDef | null {
  if (!isObj(raw)) return null;
  const id = str(raw.id, '');
  if (!ID_RE.test(id)) return null;
  const parts = cleanParts(raw.parts, problems, chipIds);
  const ids = new Set(parts.map((p) => p.id));
  const pins: ChipPinDef[] = [];
  if (Array.isArray(raw.pins)) {
    for (const p of raw.pins.slice(0, 64)) {
      if (!isObj(p)) continue;
      const kind = PORT_KINDS.includes(p.kind as PortKind) ? (p.kind as PortKind) : 'bit';
      const inner = str(p.inner, '');
      if (!ids.has(inner)) continue;
      pins.push({
        id: str(p.id, `P${pins.length}`, 20),
        label: str(p.label, '', 12),
        kind,
        width: num(p.width, 1, 0, 8),
        dir: p.dir === 'out' ? 'out' : p.dir === 'io' ? 'io' : 'in',
        side:
          p.side === 'right' ? 'right' : p.side === 'top' ? 'top' : p.side === 'bottom' ? 'bottom' : 'left',
        pos: num(p.pos, 1, 0, 64),
        inner,
      });
    }
  }
  const icon = Array.isArray(raw.icon)
    ? raw.icon
        .filter((r): r is string => typeof r === 'string')
        .slice(0, 8)
        .map((r) => r.slice(0, 8))
    : [];
  const notes = cleanNotes(raw.notes);
  return {
    id,
    name: str(raw.name, 'Custom chip', 40),
    description: typeof raw.description === 'string' ? raw.description.slice(0, 400) : undefined,
    color: num(raw.color, 13, 0, 15),
    icon,
    w: num(raw.w, 4, 2, 64),
    h: num(raw.h, 4, 2, 64),
    pins,
    parts,
    wires: cleanWires(raw.wires, ids),
    ...(notes.length ? { notes } : {}),
  };
}

/**
 * Turn untrusted JSON (a file import or share link) into a valid board, dropping
 * anything malformed. `problems` explains what was dropped.
 */
export function normalizeBoard(raw: unknown): { board: Board; problems: string[] } {
  const problems: string[] = [];
  if (!isObj(raw)) return { board: emptyBoard(), problems: ['This is not a Silicon Sandbox board.'] };
  if (raw.format !== BOARD_FORMAT)
    problems.push('The file does not say it is a Silicon Sandbox board; trying anyway.');
  const chipIds = new Set<string>();
  const chips: ChipDef[] = [];
  if (Array.isArray(raw.chips)) {
    // Collect ids first so chips may contain each other in any order.
    for (const c of raw.chips)
      if (isObj(c) && typeof c.id === 'string' && ID_RE.test(c.id)) chipIds.add(c.id);
    for (const c of raw.chips.slice(0, 100)) {
      const chip = cleanChip(c, problems, chipIds);
      if (chip && !chips.some((x) => x.id === chip.id)) chips.push(chip);
    }
  }
  const parts = cleanParts(raw.parts, problems, chipIds);
  const ids = new Set(parts.map((p) => p.id));
  const board: Board = {
    format: BOARD_FORMAT,
    version: 1,
    name: str(raw.name, 'Imported board', 60) || 'Imported board',
    parts,
    wires: cleanWires(raw.wires, ids),
    notes: cleanNotes(raw.notes),
    chips,
  };
  return { board, problems: [...new Set(problems)] };
}

/** Deep copy of a board (boards are plain JSON). */
export function cloneBoard(board: Board): Board {
  return JSON.parse(JSON.stringify(board)) as Board;
}
