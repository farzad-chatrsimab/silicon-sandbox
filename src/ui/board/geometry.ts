/**
 * Board geometry, in grid cells: where parts and pins are, how wires are routed and what
 * is under the pointer. Pure functions over a {@link BoardLayout} snapshot, so the
 * renderer, the interaction code and the tests all agree.
 *
 * Conventions:
 * - A part at (x, y) of size w×h covers the cells [x, x+w) × [y, y+h).
 * - A pin sits on the middle of a cell along its side and sticks out half a cell; its tip
 *   (where wires attach) is therefore always on a cell centre (a `.5` coordinate).
 * - Wires run along cell centres too, so everything lines up on the grid.
 * - A junction (size 0×0) is a single dot at the centre of its cell.
 */
import {
  defOf,
  partProps,
  type Board,
  type NoteInstance,
  type PartDef,
  type PartInstance,
  type PortDef,
  type Props,
  type WireInstance,
} from '../../engine';

export interface Pt {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PortLayout {
  key: string;
  partId: string;
  def: PortDef;
  /** Pin tip: where wires attach. */
  tip: Pt;
  /** Where the pin meets the part body. */
  base: Pt;
  /** Unit vector pointing out of the part (0, 0 for junctions). */
  normal: Pt;
}

export interface PartLayout {
  part: PartInstance;
  def: PartDef | undefined;
  props: Props;
  rect: Rect;
  ports: PortLayout[];
}

export type WireStyle = 'auto' | 'freehand';

/** Everything about a board's geometry, computed once per board version. */
export class BoardLayout {
  readonly parts = new Map<string, PartLayout>();
  readonly ports = new Map<string, PortLayout>();
  /** Wires attached to each `part:port`. */
  readonly portWires = new Map<string, WireInstance[]>();
  private readonly routes = new Map<string, Pt[]>();

  constructor(
    readonly board: Board,
    readonly wireStyle: WireStyle = 'auto',
  ) {
    for (const part of board.parts) {
      const def = defOf(part, board.chips);
      const props = partProps(part, board.chips);
      const size = def ? def.size(props) : { w: 4, h: 4 };
      const rect =
        part.type === 'junction'
          ? { x: part.x + 0.5, y: part.y + 0.5, w: 0, h: 0 }
          : { x: part.x, y: part.y, ...size };
      const ports = (def ? def.ports(props) : []).map((p) => portLayout(part, p, rect));
      this.parts.set(part.id, { part, def, props, rect, ports });
      for (const p of ports) this.ports.set(p.key, p);
    }
    for (const w of board.wires) {
      for (const end of [w.a, w.b]) {
        const key = `${end.part}:${end.port}`;
        const list = this.portWires.get(key);
        if (list) list.push(w);
        else this.portWires.set(key, [w]);
      }
    }
  }

  port(partId: string, portId: string): PortLayout | undefined {
    return this.ports.get(`${partId}:${portId}`);
  }

  /** The wire's polyline, from end `a` to end `b` (null if an end is missing). */
  route(w: WireInstance): Pt[] | null {
    const cached = this.routes.get(w.id);
    if (cached) return cached;
    const a = this.port(w.a.part, w.a.port);
    const b = this.port(w.b.part, w.b.port);
    if (!a || !b) return null;
    const pts = routeWire(a, b, w.path, this.wireStyle);
    this.routes.set(w.id, pts);
    return pts;
  }

  /** Bounding box of everything on the board (null when empty). */
  bounds(): Rect | null {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    const add = (r: Rect, pad = 0) => {
      x0 = Math.min(x0, r.x - pad);
      y0 = Math.min(y0, r.y - pad);
      x1 = Math.max(x1, r.x + r.w + pad);
      y1 = Math.max(y1, r.y + r.h + pad);
    };
    for (const p of this.parts.values()) add(p.rect, 1);
    for (const n of this.board.notes) add(n);
    for (const w of this.board.wires)
      for (const pt of this.route(w) ?? []) add({ x: pt.x, y: pt.y, w: 0, h: 0 }, 0.5);
    return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
}

const NORMALS: Record<PortDef['side'], Pt> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
};

function portLayout(part: PartInstance, def: PortDef, rect: Rect): PortLayout {
  const key = `${part.id}:${def.id}`;
  if (part.type === 'junction') {
    const c = { x: rect.x, y: rect.y };
    return { key, partId: part.id, def, tip: c, base: c, normal: { x: 0, y: 0 } };
  }
  const n = NORMALS[def.side];
  let base: Pt;
  switch (def.side) {
    case 'left':
      base = { x: rect.x, y: rect.y + def.pos + 0.5 };
      break;
    case 'right':
      base = { x: rect.x + rect.w, y: rect.y + def.pos + 0.5 };
      break;
    case 'top':
      base = { x: rect.x + def.pos + 0.5, y: rect.y };
      break;
    default:
      base = { x: rect.x + def.pos + 0.5, y: rect.y + rect.h };
  }
  return {
    key,
    partId: part.id,
    def,
    base,
    tip: { x: base.x + n.x * 0.5, y: base.y + n.y * 0.5 },
    normal: n,
  };
}

// ------------------------------------------------------------------ routing

const snapHalf = (v: number) => Math.floor(v) + 0.5;

/**
 * Route a wire between two pins. With bend points, the wire visits them in order (with
 * right-angle corners in `auto` style). Without, it leaves each pin straight out for one
 * cell and joins up with an L or Z shape.
 */
export function routeWire(
  a: PortLayout,
  b: PortLayout,
  path: [number, number][] | undefined,
  style: WireStyle = 'auto',
): Pt[] {
  if (path?.length) {
    const pts: Pt[] = [a.tip, ...path.map(([x, y]) => ({ x: x + 0.5, y: y + 0.5 })), b.tip];
    return simplify(style === 'freehand' ? pts : orthogonal(pts, a.normal));
  }
  const na = a.normal;
  const nb = b.normal;
  const a1 = { x: a.tip.x + na.x, y: a.tip.y + na.y };
  const b1 = { x: b.tip.x + nb.x, y: b.tip.y + nb.y };
  const horizA = na.x !== 0;
  const vertA = na.y !== 0;
  const horizB = nb.x !== 0;
  const vertB = nb.y !== 0;
  const mid: Pt[] = [];
  if (horizA && horizB) {
    const mx = snapHalf((a1.x + b1.x) / 2);
    mid.push({ x: mx, y: a1.y }, { x: mx, y: b1.y });
  } else if (vertA && vertB) {
    let my: number;
    if (na.y === nb.y) my = na.y > 0 ? Math.max(a1.y, b1.y) : Math.min(a1.y, b1.y);
    else my = snapHalf((a1.y + b1.y) / 2);
    mid.push({ x: a1.x, y: my }, { x: b1.x, y: my });
  } else if (horizA || (!vertA && vertB)) {
    // Leave sideways, arrive vertically (or a junction on one end).
    mid.push({ x: b1.x, y: a1.y });
  } else {
    mid.push({ x: a1.x, y: b1.y });
  }
  return simplify([a.tip, a1, ...mid, b1, b.tip]);
}

/** Insert corners so every segment is horizontal or vertical. */
function orthogonal(pts: Pt[], startNormal: Pt): Pt[] {
  const out: Pt[] = [pts[0]!];
  // The direction of travel so far: a wire leaves its pin along the pin's normal.
  let horizontal = startNormal.y === 0;
  for (let i = 1; i < pts.length; i++) {
    const p = out[out.length - 1]!;
    const q = pts[i]!;
    if (p.x !== q.x && p.y !== q.y) {
      // Keep going the way we were going, then turn towards the next point.
      out.push(horizontal ? { x: q.x, y: p.y } : { x: p.x, y: q.y });
      horizontal = !horizontal;
    } else {
      horizontal = p.y === q.y;
    }
    out.push(q);
  }
  return out;
}

/** Drop repeated points and points in the middle of a straight run. */
export function simplify(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - p.x) < 1e-9 && Math.abs(last.y - p.y) < 1e-9) continue;
    out.push(p);
  }
  for (let i = out.length - 2; i > 0; i--) {
    const a = out[i - 1]!;
    const b = out[i]!;
    const c = out[i + 1]!;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    const dot = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y);
    if (Math.abs(cross) < 1e-9 && dot >= 0) out.splice(i, 1);
  }
  return out;
}

// ------------------------------------------------------------------ hit testing

export type Hit =
  | { kind: 'port'; port: PortLayout }
  | { kind: 'part'; part: PartLayout }
  | { kind: 'wire'; wire: WireInstance; at: Pt; segment: number }
  | { kind: 'note'; note: NoteInstance; resize: boolean }
  | { kind: 'none' };

export function distToSegment(p: Pt, a: Pt, b: Pt): { d: number; at: Pt } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
  const at = { x: a.x + t * dx, y: a.y + t * dy };
  return { d: Math.hypot(p.x - at.x, p.y - at.y), at };
}

export const contains = (r: Rect, p: Pt, pad = 0) =>
  p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad;

export const intersects = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/**
 * What is at point `p` (grid units). `tolerance` is in cells and should grow as the view
 * zooms out, so small things stay clickable. Pins win over parts, parts over wires,
 * wires over notes. Later parts are drawn on top, so they are tested first.
 */
export function hitTest(layout: BoardLayout, p: Pt, tolerance = 0.4, withPorts = true): Hit {
  const parts = [...layout.parts.values()];
  if (withPorts) {
    let best: PortLayout | null = null;
    let bestD = tolerance + 0.15;
    for (let i = parts.length - 1; i >= 0; i--) {
      for (const port of parts[i]!.ports) {
        const d = Math.hypot(p.x - port.tip.x, p.y - port.tip.y);
        const along = distToSegment(p, port.base, port.tip).d;
        const dd = Math.min(d, along);
        if (dd < bestD) {
          bestD = dd;
          best = port;
        }
      }
    }
    if (best) return { kind: 'port', port: best };
  }
  for (let i = parts.length - 1; i >= 0; i--) {
    const part = parts[i]!;
    if (part.part.type === 'junction') {
      if (Math.hypot(p.x - part.rect.x, p.y - part.rect.y) <= Math.max(0.35, tolerance))
        return { kind: 'part', part };
    } else if (contains(part.rect, p)) {
      return { kind: 'part', part };
    }
  }
  let wireHit: Hit | null = null;
  let wireD = Math.max(0.3, tolerance * 0.8);
  for (const w of layout.board.wires) {
    const pts = layout.route(w);
    if (!pts) continue;
    for (let i = 0; i < pts.length - 1; i++) {
      const { d, at } = distToSegment(p, pts[i]!, pts[i + 1]!);
      if (d < wireD) {
        wireD = d;
        wireHit = { kind: 'wire', wire: w, at, segment: i };
      }
    }
  }
  if (wireHit) return wireHit;
  for (let i = layout.board.notes.length - 1; i >= 0; i--) {
    const n = layout.board.notes[i]!;
    if (contains(n, p)) {
      const resize = p.x > n.x + n.w - 0.8 && p.y > n.y + n.h - 0.8;
      return { kind: 'note', note: n, resize };
    }
  }
  return { kind: 'none' };
}

/** Everything inside a selection rectangle. */
export function itemsInRect(
  layout: BoardLayout,
  r: Rect,
): { parts: string[]; wires: string[]; notes: string[] } {
  const parts: string[] = [];
  for (const p of layout.parts.values()) {
    const rect =
      p.part.type === 'junction' ? { x: p.rect.x - 0.1, y: p.rect.y - 0.1, w: 0.2, h: 0.2 } : p.rect;
    if (intersects(r, rect)) parts.push(p.part.id);
  }
  const set = new Set(parts);
  const wires = layout.board.wires.filter((w) => set.has(w.a.part) && set.has(w.b.part)).map((w) => w.id);
  const notes = layout.board.notes.filter((n) => intersects(r, n)).map((n) => n.id);
  return { parts, wires, notes };
}

/** Grid cell under a point, for placing things. */
export const cellAt = (p: Pt): Pt => ({ x: Math.floor(p.x), y: Math.floor(p.y) });
