/**
 * Draws the board on a 2D canvas: the PCB and its grid, notes, wires (coloured by what
 * they carry), parts, junction dots, selection, problem badges and the interaction
 * overlays (rubber band, wire being drawn, part being placed), plus a minimap.
 *
 * Everything is computed from plain data each frame; the canvas component decides when
 * a frame is needed.
 */
import type { CompiledBoard, PartView } from '../../engine';
import { drawText } from '../../assets/font3x5';
import { SLOT } from '../../styles/palette';
import { color } from '../../styles/tokens';
import type { Selection } from '../state/doc.svelte';
import { LOD_BLOCKS, LOD_DETAIL, type Camera } from './camera';
import {
  intersects,
  type BoardLayout,
  type PartLayout,
  type PortLayout,
  type Pt,
  type Rect,
} from './geometry';
import {
  AP,
  CATEGORY_COLOR,
  drawLive,
  makeCanvas,
  MARGIN,
  Painter,
  partSprite,
  type Sprite,
} from './sprites';

const { VOID, INK, STEEL, FOG, BONE, PCB, TRACE, LIME, AMBER, COPPER, BRICK, SKY, INDIGO, MAGENTA, TEAL } =
  SLOT;

/** How a wire looks, from the kind of net it belongs to. */
export type WireLook = 'addr' | 'data' | 'ctrl' | 'pwr' | 'clk' | 'bit' | 'bus' | 'invalid' | 'unknown';

export interface NetLooks {
  byWire: Map<string, WireLook>;
  /** Look of the net at a `part:port` key (junction dots, pin highlights). */
  byPort: Map<string, WireLook>;
  /** Net index of each wire (for live values). */
  netOfWire: Map<string, number>;
  netOfPort: Map<string, number>;
}

/**
 * Work out each wire's look from the compiled board (null = not compiled yet). `prefix`
 * shows the inside of a custom chip: the compiled board names its parts `chip/part`, so
 * looking inside chip `p5` means taking the nets of everything named `p5/…`.
 */
export function netLooks(compiled: CompiledBoard | null, layout: BoardLayout, prefix = ''): NetLooks {
  const looks: NetLooks = {
    byWire: new Map(),
    byPort: new Map(),
    netOfWire: new Map(),
    netOfPort: new Map(),
  };
  if (!compiled) return looks;
  const local = (key: string) => (prefix ? (key.startsWith(prefix) ? key.slice(prefix.length) : null) : key);
  const perNet: WireLook[] = compiled.nets.map((net) => {
    switch (net.kind) {
      case 'addr':
      case 'data':
      case 'ctrl':
      case 'pwr':
      case 'invalid':
        return net.kind;
      case 'logic': {
        const clk = net.ports.some((key) => {
          const k = local(key);
          return k !== null && layout.ports.get(k)?.def.kind === 'clk';
        });
        if (clk) return 'clk';
        return net.width > 1 ? 'bus' : 'bit';
      }
      default:
        return 'unknown';
    }
  });
  for (const [wire, n] of Object.entries(compiled.wireNet)) {
    const w = local(wire);
    if (w === null) continue;
    looks.byWire.set(w, perNet[n] ?? 'unknown');
    looks.netOfWire.set(w, n);
  }
  for (const [key, n] of Object.entries(compiled.portNet)) {
    const k = local(key);
    if (k === null) continue;
    looks.byPort.set(k, perNet[n] ?? 'unknown');
    looks.netOfPort.set(k, n);
  }
  return looks;
}

/** A logic net's live level: 0, 1, -1 unknown, -2 floating, or a bus value. */
export interface NetLevel {
  value: number;
  /** All bits known. */
  known: boolean;
  floating: boolean;
}

export function lookColor(look: WireLook, level?: NetLevel): number {
  switch (look) {
    case 'addr':
      return SKY;
    case 'data':
      return AMBER;
    case 'ctrl':
      return MAGENTA;
    case 'pwr':
      return BRICK;
    case 'clk':
      if (level && level.known) return level.value ? TEAL : TRACE;
      return TEAL;
    case 'bit':
    case 'bus':
      if (!level) return FOG;
      if (level.floating) return STEEL;
      if (!level.known) return COPPER;
      return level.value ? LIME : TRACE;
    case 'invalid':
      return BRICK;
    default:
      return FOG;
  }
}

function lookWidth(look: WireLook, z: number): number {
  const base = look === 'addr' || look === 'data' || look === 'bus' ? 0.42 : look === 'ctrl' ? 0.34 : 0.22;
  return Math.max(look === 'addr' || look === 'data' || look === 'bus' ? 3 : 2, Math.round(z * base));
}

export interface Overlay {
  rubber?: Rect | null;
  /** A wire being drawn: its points so far and the cursor. */
  wire?: { points: Pt[]; look: WireLook; ok: boolean } | null;
  /** A part being placed from the drawer. */
  ghost?: { pl: PartLayout; ok: boolean } | null;
  hoverPort?: PortLayout | null;
  /** The first pin of a wire being made from the keyboard. */
  anchorPort?: PortLayout | null;
  hoverPart?: string | null;
  hoverWire?: string | null;
  hoverNote?: string | null;
  /** Parts to flash (after clicking a problem), until this time (ms). */
  flash?: { ids: ReadonlySet<string>; until: number } | null;
  /** Bus packets travelling along wires: their path, progress 0–1, colour and value. */
  packets?: { points: Pt[]; t: number; color: number; label?: string }[];
}

export interface ProbeMark {
  x: number;
  y: number;
  text: string;
  color: number;
}

export interface RenderInput {
  layout: BoardLayout;
  camera: Camera;
  /** Canvas size in CSS pixels. */
  width: number;
  height: number;
  dpr: number;
  selection: Selection;
  looks: NetLooks;
  badges: ReadonlyMap<string, 'error' | 'warning'>;
  views: Readonly<Record<string, PartView>>;
  /** Live logic levels by net index (when running). */
  levels?: (net: number) => NetLevel | undefined;
  overlay: Overlay;
  /** Milliseconds, for blinking and flashing. */
  time: number;
  minimap: boolean;
  /** Probes pinned to wires: where (cells), the live value as text, and a colour. */
  probes?: readonly ProbeMark[];
}

// ------------------------------------------------------------------ grid

const gridCache = new Map<string, Sprite>();

function gridPattern(ctx: CanvasRenderingContext2D, z: number): CanvasPattern | null {
  const key = `${z}|${color(PCB)}|${color(TRACE)}`;
  let tile = gridCache.get(key);
  if (!tile) {
    if (gridCache.size > 12) gridCache.clear();
    const size = Math.round(z * 8);
    const { canvas, ctx: g } = makeCanvas(size, size);
    g.fillStyle = color(PCB);
    g.fillRect(0, 0, size, size);
    const dot = z >= 24 ? 2 : 1;
    g.fillStyle = color(TRACE);
    for (let j = 0; j < 8; j++) {
      for (let i = 0; i < 8; i++) {
        if (z < 10 && (i % 2 || j % 2)) continue;
        g.fillRect(Math.round(i * z), Math.round(j * z), dot, dot);
      }
    }
    // A brighter cross every 8 cells helps with counting.
    g.fillRect(0, 0, dot * 3, dot);
    g.fillRect(0, 0, dot, dot * 3);
    g.fillRect(size - dot * 2, 0, dot * 2, dot);
    g.fillRect(0, size - dot * 2, dot, dot * 2);
    tile = canvas;
    gridCache.set(key, tile);
  }
  return ctx.createPattern(tile as CanvasImageSource, 'repeat');
}

// ------------------------------------------------------------------ minimap

const MINI_W = 168;
const MINI_H = 108;

/** Where the minimap sits (CSS pixels). */
export function minimapRect(width: number, height: number): Rect {
  return { x: width - MINI_W - 12, y: height - MINI_H - 12, w: MINI_W, h: MINI_H };
}

/** The board area the minimap shows and its scale. */
export function minimapFrame(
  layout: BoardLayout,
  camera: Camera,
  width: number,
  height: number,
): { world: Rect; scale: number; rect: Rect } | null {
  const b = layout.bounds();
  if (!b) return null;
  const view = camera.viewRect(width, height);
  const x0 = Math.min(b.x, view.x);
  const y0 = Math.min(b.y, view.y);
  const x1 = Math.max(b.x + b.w, view.x + view.w);
  const y1 = Math.max(b.y + b.h, view.y + view.h);
  const rect = minimapRect(width, height);
  const scale = Math.min((rect.w - 8) / (x1 - x0), (rect.h - 8) / (y1 - y0));
  return { world: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, scale, rect };
}

// ------------------------------------------------------------------ main

export function render(ctx: CanvasRenderingContext2D, st: RenderInput): void {
  const { camera: cam, dpr, layout, overlay } = st;
  const W = Math.round(st.width * dpr);
  const H = Math.round(st.height * dpr);
  const z = cam.zoom * dpr;
  const ox = Math.round(-cam.x * z);
  const oy = Math.round(-cam.y * z);
  const sx = (x: number) => Math.round(ox + x * z);
  const sy = (y: number) => Math.round(oy + y * z);
  const view = cam.viewRect(st.width, st.height);
  const visible = (r: Rect, pad = 1) =>
    intersects({ x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2 }, view);
  const blink = Math.floor(st.time / 500) % 2 === 0;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);

  // ---- board and grid
  ctx.fillStyle = color(PCB);
  ctx.fillRect(0, 0, W, H);
  if (cam.zoom >= 6) {
    const pat = gridPattern(ctx, z);
    if (pat) {
      const tile = Math.round(z * 8);
      pat.setTransform(new DOMMatrix([1, 0, 0, 1, ((ox % tile) + tile) % tile, ((oy % tile) + tile) % tile]));
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, W, H);
    }
  }

  // ---- notes
  for (const n of layout.board.notes) {
    if (!visible(n)) continue;
    const x = sx(n.x);
    const y = sy(n.y);
    const w = Math.round(n.w * z);
    const h = Math.round(n.h * z);
    ctx.fillStyle = color(VOID);
    ctx.globalAlpha = 0.35;
    ctx.fillRect(x + Math.max(2, z / 4), y + Math.max(2, z / 4), w, h);
    ctx.globalAlpha = 1;
    ctx.fillStyle = color(INK);
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = color(n.color);
    ctx.fillRect(x, y, w, Math.max(2, Math.round(z / 4)));
    const selected = st.selection.notes.has(n.id);
    if (selected || overlay.hoverNote === n.id) {
      ctx.strokeStyle = color(selected ? BONE : AMBER);
      ctx.lineWidth = selected ? 2 * dpr : dpr;
      ctx.strokeRect(x - ctx.lineWidth / 2, y - ctx.lineWidth / 2, w + ctx.lineWidth, h + ctx.lineWidth);
    }
    if (cam.zoom >= 8) drawNoteText(ctx, n.text, x, y, w, h, z, dpr);
    // Resize grip.
    if (selected) {
      ctx.fillStyle = color(FOG);
      const g = Math.max(3, Math.round(z / 4));
      ctx.fillRect(x + w - g * 2, y + h - g, g * 2, g);
      ctx.fillRect(x + w - g, y + h - g * 2, g, g * 2);
    }
  }

  // ---- wires
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';
  for (const w of layout.board.wires) {
    const pts = layout.route(w);
    if (!pts || pts.length < 2) continue;
    if (!visible(bbox(pts))) continue;
    const look = st.looks.byWire.get(w.id) ?? 'unknown';
    const net = st.looks.netOfWire.get(w.id);
    const level = net !== undefined ? st.levels?.(net) : undefined;
    const c = w.color ?? lookColor(look, level);
    const lw = lookWidth(look, z);
    const selected = st.selection.wires.has(w.id);
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(sx(pts[0]!.x), sy(pts[0]!.y));
      for (let i = 1; i < pts.length; i++) ctx.lineTo(sx(pts[i]!.x), sy(pts[i]!.y));
    };
    if (selected || overlay.hoverWire === w.id) {
      path();
      ctx.strokeStyle = color(selected ? BONE : AMBER);
      ctx.lineWidth = lw + (selected ? 4 : 2) * dpr;
      ctx.stroke();
    }
    path();
    ctx.strokeStyle = color(VOID);
    ctx.lineWidth = lw + 2 * dpr;
    ctx.globalAlpha = 0.45;
    ctx.stroke();
    ctx.globalAlpha = 1;
    if (look === 'invalid') ctx.setLineDash([Math.max(4, z * 0.5), Math.max(3, z * 0.3)]);
    ctx.strokeStyle = color(c);
    ctx.lineWidth = lw;
    ctx.stroke();
    ctx.setLineDash([]);
    if ((look === 'addr' || look === 'data' || look === 'bus') && lw >= 5) {
      ctx.strokeStyle = color(VOID);
      ctx.globalAlpha = 0.3;
      ctx.lineWidth = Math.max(1, Math.round(lw / 4));
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  // ---- packets (data moving along bus wires)
  if (overlay.packets) {
    const labels = cam.zoom >= LOD_DETAIL;
    for (const pk of overlay.packets) {
      if (pk.points.length < 2) continue;
      const at = pointAlong(pk.points, pk.t);
      const s = Math.max(4, Math.round(z * 0.55));
      const px = Math.round(sx(at.x) - s / 2);
      const py = Math.round(sy(at.y) - s / 2);
      ctx.fillStyle = color(VOID);
      ctx.fillRect(px - dpr, py - dpr, s + 2 * dpr, s + 2 * dpr);
      ctx.fillStyle = color(pk.color);
      ctx.fillRect(px, py, s, s);
      ctx.fillStyle = color(BONE);
      ctx.fillRect(px, py, Math.max(1, Math.round(s / 3)), Math.max(1, Math.round(s / 3)));
      if (labels && pk.label) {
        const scale = Math.max(1, Math.round(dpr * (z >= 32 * dpr ? 3 : 2)));
        const tw = (pk.label.length * 4 - 1) * scale;
        const lx = px + s + 2 * dpr;
        const ly = py - Math.round(scale * 2);
        ctx.fillStyle = color(VOID);
        ctx.fillRect(lx - scale, ly - scale, tw + scale * 2, 5 * scale + scale * 2);
        drawText(ctx, pk.label, lx, ly, color(pk.color), scale);
      }
    }
  }

  // ---- junction dots
  for (const pl of layout.parts.values()) {
    if (pl.part.type !== 'junction') continue;
    const p = { x: pl.rect.x, y: pl.rect.y };
    if (p.x < view.x - 1 || p.y < view.y - 1 || p.x > view.x + view.w + 1 || p.y > view.y + view.h + 1)
      continue;
    const look = st.looks.byPort.get(`${pl.part.id}:J`) ?? 'unknown';
    const net = st.looks.netOfPort.get(`${pl.part.id}:J`);
    const level = net !== undefined ? st.levels?.(net) : undefined;
    const s = Math.max(4, Math.round(z * 0.5));
    const x = sx(p.x) - Math.floor(s / 2);
    const y = sy(p.y) - Math.floor(s / 2);
    const selected = st.selection.parts.has(pl.part.id);
    ctx.fillStyle = color(selected ? BONE : VOID);
    const o = selected ? 2 * dpr : dpr;
    ctx.fillRect(x - o, y - o, s + o * 2, s + o * 2);
    ctx.fillStyle = color(lookColor(look, level));
    ctx.fillRect(x, y, s, s);
  }

  // ---- parts
  const detail = cam.zoom >= LOD_DETAIL;
  const blocks = cam.zoom < LOD_BLOCKS;
  const s = z / AP;
  for (const pl of layout.parts.values()) {
    if (pl.part.type === 'junction' || !visible(pl.rect)) continue;
    drawPart(ctx, pl, sx(pl.rect.x), sy(pl.rect.y), z, s, blocks, detail, st, blink);
  }

  // ---- selection, hover, flash, badges
  const flashing = overlay.flash && st.time < overlay.flash.until ? overlay.flash : null;
  for (const pl of layout.parts.values()) {
    if (pl.part.type === 'junction') continue;
    const id = pl.part.id;
    const selected = st.selection.parts.has(id);
    const hovered = overlay.hoverPart === id;
    const flash = flashing?.ids.has(id) && Math.floor(st.time / 150) % 2 === 0;
    const badge = st.badges.get(id);
    if (!selected && !hovered && !flash && !badge) continue;
    if (!visible(pl.rect)) continue;
    const x = sx(pl.rect.x);
    const y = sy(pl.rect.y);
    const w = Math.round(pl.rect.w * z);
    const h = Math.round(pl.rect.h * z);
    if (selected || hovered || flash) {
      const pad = Math.round(Math.max(3, z / 4));
      ctx.lineWidth = (selected || flash ? 2 : 1) * dpr;
      ctx.strokeStyle = color(VOID);
      ctx.strokeRect(x - pad - dpr, y - pad - dpr, w + pad * 2 + dpr * 2, h + pad * 2 + dpr * 2);
      ctx.strokeStyle = color(flash ? BRICK : selected ? BONE : AMBER);
      ctx.strokeRect(x - pad, y - pad, w + pad * 2, h + pad * 2);
      if (selected) {
        // Chunky corner brackets.
        const c = Math.max(4, Math.round(z / 2));
        ctx.fillStyle = color(BONE);
        for (const [cx, cy, dx, dy] of [
          [x - pad, y - pad, 1, 1],
          [x + w + pad, y - pad, -1, 1],
          [x - pad, y + h + pad, 1, -1],
          [x + w + pad, y + h + pad, -1, -1],
        ] as const) {
          ctx.fillRect(dx > 0 ? cx - dpr : cx - c + dpr, dy > 0 ? cy - dpr : cy - 2 * dpr, c, 3 * dpr);
          ctx.fillRect(dx > 0 ? cx - dpr : cx - 2 * dpr, dy > 0 ? cy - dpr : cy - c + dpr, 3 * dpr, c);
        }
      }
    }
    if (badge && cam.zoom >= 6) {
      const bs = Math.max(10 * dpr, Math.round(z * 0.75));
      const bx = x + w - Math.round(bs / 2);
      const by = y - Math.round(bs / 2);
      ctx.fillStyle = color(VOID);
      ctx.fillRect(bx - dpr, by - dpr, bs + 2 * dpr, bs + 2 * dpr);
      ctx.fillStyle = color(badge === 'error' ? BRICK : COPPER);
      ctx.fillRect(bx, by, bs, bs);
      const u = Math.max(1, Math.floor(bs / 8));
      ctx.fillStyle = color(BONE);
      ctx.fillRect(bx + Math.round(bs / 2 - u / 2), by + u * 2, u, u * 3);
      ctx.fillRect(bx + Math.round(bs / 2 - u / 2), by + u * 6, u, u);
    }
  }

  // ---- probes: a pin on the wire and a flag with the live value
  if (st.probes?.length) {
    const scale = Math.max(1, Math.round(dpr * (z >= 24 * dpr ? 3 : 2)));
    for (const pr of st.probes) {
      const px = sx(pr.x);
      const py = sy(pr.y);
      const m = Math.max(3 * dpr, Math.round(z * 0.3));
      ctx.fillStyle = color(VOID);
      ctx.fillRect(px - m - dpr, py - m - dpr, m * 2 + 2 * dpr, m * 2 + 2 * dpr);
      ctx.fillStyle = color(pr.color);
      ctx.fillRect(px - m, py - m, m * 2, m * 2);
      // The stem and the flag, up and to the right of the pin.
      const stem = Math.max(6 * dpr, Math.round(z * 0.9));
      ctx.fillStyle = color(VOID);
      ctx.fillRect(px - dpr, py - m - stem - dpr, 3 * dpr, stem + dpr);
      ctx.fillStyle = color(pr.color);
      ctx.fillRect(px, py - m - stem, dpr, stem);
      const text = pr.text.toUpperCase();
      const tw = (text.length * 4 - 1) * scale;
      const fh = 5 * scale + scale * 4;
      const fx = px;
      const fy = py - m - stem - fh;
      ctx.fillStyle = color(VOID);
      ctx.fillRect(fx - dpr, fy - dpr, tw + scale * 4 + 2 * dpr, fh + 2 * dpr);
      ctx.fillStyle = color(pr.color);
      ctx.fillRect(fx, fy, tw + scale * 4, fh);
      ctx.fillStyle = color(VOID);
      ctx.fillRect(fx + scale, fy + scale, tw + scale * 2, fh - scale * 2);
      drawText(ctx, text, fx + scale * 2, fy + scale * 2, color(pr.color), scale);
    }
  }

  // ---- pin under the cursor
  if (overlay.hoverPort) {
    const t = overlay.hoverPort.tip;
    const r = Math.max(5 * dpr, z * 0.45);
    ctx.lineWidth = 2 * dpr;
    ctx.strokeStyle = color(VOID);
    ctx.strokeRect(sx(t.x) - r - dpr, sy(t.y) - r - dpr, r * 2 + 2 * dpr, r * 2 + 2 * dpr);
    ctx.strokeStyle = color(AMBER);
    ctx.strokeRect(sx(t.x) - r, sy(t.y) - r, r * 2, r * 2);
  }

  // ---- the first pin of a keyboard wire: a double ring, so it reads apart from the hover box
  if (overlay.anchorPort) {
    const t = overlay.anchorPort.tip;
    const r = Math.max(6 * dpr, z * 0.6);
    ctx.lineWidth = 2 * dpr;
    for (const [grow, c] of [
      [dpr, VOID],
      [0, LIME],
      [-3 * dpr, VOID],
      [-4 * dpr, LIME],
    ] as const) {
      ctx.strokeStyle = color(c);
      ctx.strokeRect(sx(t.x) - r - grow, sy(t.y) - r - grow, (r + grow) * 2, (r + grow) * 2);
    }
  }

  // ---- wire being drawn
  if (overlay.wire && overlay.wire.points.length >= 2) {
    const pts = overlay.wire.points;
    ctx.beginPath();
    ctx.moveTo(sx(pts[0]!.x), sy(pts[0]!.y));
    for (let i = 1; i < pts.length; i++) ctx.lineTo(sx(pts[i]!.x), sy(pts[i]!.y));
    ctx.lineWidth = lookWidth(overlay.wire.look, z) + 2 * dpr;
    ctx.strokeStyle = color(VOID);
    ctx.stroke();
    ctx.setLineDash(overlay.wire.ok ? [] : [Math.max(4, z / 2), Math.max(3, z / 3)]);
    ctx.lineWidth = lookWidth(overlay.wire.look, z);
    ctx.strokeStyle = color(overlay.wire.ok ? lookColor(overlay.wire.look) : FOG);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // ---- part being placed
  if (overlay.ghost) {
    const pl = overlay.ghost.pl;
    ctx.globalAlpha = 0.65;
    drawPart(ctx, pl, sx(pl.rect.x), sy(pl.rect.y), z, s, blocks, detail, st, blink);
    ctx.globalAlpha = 1;
    if (!overlay.ghost.ok) {
      ctx.fillStyle = color(BRICK);
      ctx.globalAlpha = 0.25;
      ctx.fillRect(sx(pl.rect.x), sy(pl.rect.y), Math.round(pl.rect.w * z), Math.round(pl.rect.h * z));
      ctx.globalAlpha = 1;
    }
  }

  // ---- rubber band
  if (overlay.rubber) {
    const r = overlay.rubber;
    const x = sx(r.x);
    const y = sy(r.y);
    const w = Math.round(r.w * z);
    const h = Math.round(r.h * z);
    ctx.fillStyle = color(INDIGO);
    ctx.globalAlpha = 0.18;
    ctx.fillRect(x, y, w, h);
    ctx.globalAlpha = 1;
    ctx.setLineDash([4 * dpr, 3 * dpr]);
    ctx.lineWidth = dpr;
    ctx.strokeStyle = color(SKY);
    ctx.strokeRect(x + 0.5, y + 0.5, w, h);
    ctx.setLineDash([]);
  }

  if (st.minimap) drawMinimap(ctx, st);
}

function drawPart(
  ctx: CanvasRenderingContext2D,
  pl: PartLayout,
  x: number,
  y: number,
  z: number,
  s: number,
  blocks: boolean,
  detail: boolean,
  st: RenderInput,
  blink: boolean,
): void {
  const w = Math.round(pl.rect.w * z);
  const h = Math.round(pl.rect.h * z);
  if (blocks) {
    ctx.fillStyle = color(VOID);
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = color(INK);
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = color(CATEGORY_COLOR[pl.def?.category ?? 'tools']);
    ctx.fillRect(x, y, w, Math.max(1, Math.round(z / 4)));
    return;
  }
  const sprite = partSprite(pl, detail);
  if (!sprite) return;
  const dx = Math.round(x - MARGIN * s);
  const dy = Math.round(y - MARGIN * s);
  ctx.drawImage(
    sprite as CanvasImageSource,
    dx,
    dy,
    Math.round(sprite.width * s),
    Math.round(sprite.height * s),
  );
  const viewState = st.views[pl.part.id];
  if (viewState || pl.part.type === 'lamp') {
    ctx.save();
    ctx.setTransform(s, 0, 0, s, dx, dy);
    drawLive(new Painter(ctx), pl, viewState, blink);
    ctx.restore();
  }
}

function bbox(pts: Pt[]): Rect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** The point a fraction `t` of the way along a polyline. */
export function pointAlong(pts: Pt[], t: number): Pt {
  let total = 0;
  for (let i = 1; i < pts.length; i++)
    total += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
  let d = Math.max(0, Math.min(1, t)) * total;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (d <= len || i === pts.length - 1) {
      const f = len ? Math.min(1, d / len) : 0;
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    }
    d -= len;
  }
  return pts[pts.length - 1]!;
}

const noteCache = new Map<string, string[]>();

function drawNoteText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  w: number,
  h: number,
  z: number,
  dpr: number,
): void {
  const size = Math.max(10 * dpr, Math.round(z * 0.95));
  ctx.font = `${size}px VT323, ui-monospace, monospace`;
  ctx.textBaseline = 'top';
  ctx.fillStyle = color(BONE);
  const pad = Math.round(z * 0.4);
  const maxW = w - pad * 2;
  const key = `${text}|${maxW}|${size}`;
  let lines = noteCache.get(key);
  if (!lines) {
    lines = [];
    for (const para of text.split('\n')) {
      let line = '';
      for (const word of para.split(' ')) {
        const next = line ? `${line} ${word}` : word;
        if (ctx.measureText(next).width > maxW && line) {
          lines.push(line);
          line = word;
        } else line = next;
      }
      lines.push(line);
    }
    if (noteCache.size > 200) noteCache.clear();
    noteCache.set(key, lines);
  }
  const lineH = Math.round(size * 0.95);
  const top = y + Math.max(3, Math.round(z / 4)) + pad / 2;
  for (let i = 0; i < lines.length; i++) {
    const ly = top + i * lineH;
    if (ly + lineH > y + h) break;
    ctx.fillText(lines[i]!, x + pad, ly);
  }
}

function drawMinimap(ctx: CanvasRenderingContext2D, st: RenderInput): void {
  const frame = minimapFrame(st.layout, st.camera, st.width, st.height);
  if (!frame) return;
  const { dpr } = st;
  const { rect, world, scale } = frame;
  const X = (v: number) => Math.round((rect.x + 4 + (v - world.x) * scale) * dpr);
  const Y = (v: number) => Math.round((rect.y + 4 + (v - world.y) * scale) * dpr);
  ctx.fillStyle = color(VOID);
  ctx.globalAlpha = 0.85;
  ctx.fillRect(rect.x * dpr, rect.y * dpr, rect.w * dpr, rect.h * dpr);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = color(STEEL);
  ctx.lineWidth = dpr;
  ctx.strokeRect(rect.x * dpr + 0.5, rect.y * dpr + 0.5, rect.w * dpr - 1, rect.h * dpr - 1);
  for (const pl of st.layout.parts.values()) {
    if (pl.part.type === 'junction') continue;
    ctx.fillStyle = color(CATEGORY_COLOR[pl.def?.category ?? 'tools']);
    ctx.fillRect(
      X(pl.rect.x),
      Y(pl.rect.y),
      Math.max(dpr, Math.round(pl.rect.w * scale * dpr)),
      Math.max(dpr, Math.round(pl.rect.h * scale * dpr)),
    );
  }
  const v = st.camera.viewRect(st.width, st.height);
  ctx.strokeStyle = color(BONE);
  ctx.strokeRect(X(v.x) + 0.5, Y(v.y) + 0.5, Math.round(v.w * scale * dpr), Math.round(v.h * scale * dpr));
}
