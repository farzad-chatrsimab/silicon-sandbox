/**
 * Pixel-art sprites for every part, drawn procedurally (original art, no image files).
 *
 * A grid cell is 8 "art pixels" (AP). Each part is painted once at that resolution into an
 * offscreen canvas, with a half-cell margin all round for its pins, then scaled up with
 * nearest-neighbour sampling by the renderer. Colours come from the active 16-colour
 * palette, so switching theme re-skins every sprite (the cache is cleared on change).
 *
 * Only the static look lives here; live state (lit LEDs, screen pixels, values) is drawn
 * on top by the renderer.
 */
import { drawText, textWidth } from '../../assets/font3x5';
import { SLOT } from '../../styles/palette';
import { color, onPaletteChange } from '../../styles/tokens';
import type { PartCategory, PartView, PortDef } from '../../engine';
import type { PartLayout } from './geometry';

/** Art pixels per grid cell. */
export const AP = 8;
/** Margin around the body for pins: half a cell. */
export const MARGIN = 4;

/** Where the pixel display's 64×64 screen sits inside its body (2 art pixels per pixel). */
const SCREEN = { x: 8, y: 6 };
/** Where the terminal's text starts inside its body. */
const TERM_TEXT = { x: 16, y: 12 };

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type Sprite = HTMLCanvasElement | OffscreenCanvas;

export function makeCanvas(w: number, h: number): { canvas: Sprite; ctx: Ctx2D } {
  const W = Math.max(1, Math.ceil(w));
  const H = Math.max(1, Math.ceil(h));
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(W, H);
    return { canvas, ctx: canvas.getContext('2d')! };
  }
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  return { canvas, ctx: canvas.getContext('2d')! };
}

const {
  VOID,
  INK,
  SLATE,
  STEEL,
  FOG,
  BONE,
  PCB,
  TRACE,
  LIME,
  AMBER,
  COPPER,
  BRICK,
  SKY,
  INDIGO,
  MAGENTA,
  TEAL,
} = SLOT;

/** Accent colour of each drawer category (the stripe on a chip's top edge). */
export const CATEGORY_COLOR: Record<PartCategory, number> = {
  core: AMBER,
  io: SKY,
  logic: LIME,
  blocks: TEAL,
  tools: FOG,
  custom: MAGENTA,
};

/** Colour of a pin or wire by signal kind. */
export function kindColor(kind: PortDef['kind']): number {
  switch (kind) {
    case 'addr':
      return SKY;
    case 'data':
      return AMBER;
    case 'ctrl':
      return MAGENTA;
    case 'pwr':
      return BRICK;
    case 'clk':
      return TEAL;
    case 'tap':
      return FOG;
    default:
      return LIME;
  }
}

/** Tiny pixel painter: everything is in whole art pixels. */
export class Painter {
  constructor(readonly ctx: Ctx2D) {}

  rect(x: number, y: number, w: number, h: number, c: number): void {
    if (w <= 0 || h <= 0) return;
    this.ctx.fillStyle = color(c);
    this.ctx.fillRect(x, y, w, h);
  }

  px(x: number, y: number, c: number): void {
    this.rect(x, y, 1, 1, c);
  }

  /** 1-pixel outline. */
  frame(x: number, y: number, w: number, h: number, c: number): void {
    this.rect(x, y, w, 1, c);
    this.rect(x, y + h - 1, w, 1, c);
    this.rect(x, y, 1, h, c);
    this.rect(x + w - 1, y, 1, h, c);
  }

  /** A raised block: fill, light top-left edge, dark bottom-right edge, dark outline. */
  bevel(
    x: number,
    y: number,
    w: number,
    h: number,
    fill: number,
    hi: number,
    lo: number,
    outline = VOID,
  ): void {
    this.rect(x, y, w, h, outline);
    this.rect(x + 1, y + 1, w - 2, h - 2, fill);
    this.rect(x + 1, y + 1, w - 2, 1, hi);
    this.rect(x + 1, y + 1, 1, h - 2, hi);
    this.rect(x + 1, y + h - 2, w - 2, 1, lo);
    this.rect(x + w - 2, y + 1, 1, h - 2, lo);
  }

  /** A sunken window (screens, displays). */
  well(x: number, y: number, w: number, h: number, fill = VOID): void {
    this.rect(x, y, w, h, SLATE);
    this.rect(x, y, w, 1, VOID);
    this.rect(x, y, 1, h, VOID);
    this.rect(x + 1, y + 1, w - 2, h - 2, fill);
  }

  text(s: string, x: number, y: number, c: number, scale = 1): void {
    drawText(this.ctx, s, x, y, color(c), scale);
  }

  /** Text centred on `cx`, cut to fit `maxW` art pixels. */
  textCentered(s: string, cx: number, y: number, c: number, maxW = Infinity, scale = 1): void {
    let t = s;
    while (t.length > 1 && textWidth(t) * scale > maxW) t = t.slice(0, -1);
    this.text(t, Math.round(cx - (textWidth(t) * scale) / 2), y, c, scale);
  }

  /** Fill every pixel of a shape; outline the pixels on its edge. */
  shape(
    x0: number,
    y0: number,
    w: number,
    h: number,
    inside: (x: number, y: number) => boolean,
    fill: number,
    outline: number,
  ): void {
    const inAt = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && inside(x + 0.5, y + 0.5);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!inAt(x, y)) continue;
        const edge = !inAt(x - 1, y) || !inAt(x + 1, y) || !inAt(x, y - 1) || !inAt(x, y + 1);
        this.px(x0 + x, y0 + y, edge ? outline : fill);
      }
    }
  }

  circle(cx: number, cy: number, r: number, fill: number, outline = fill): void {
    const size = Math.ceil(r * 2);
    const x0 = Math.round(cx - r);
    const y0 = Math.round(cy - r);
    this.shape(x0, y0, size, size, (x, y) => (x - r) ** 2 + (y - r) ** 2 <= r * r, fill, outline);
  }
}

// ------------------------------------------------------------------ pins

const pinThickness = (p: PortDef) =>
  p.width > 1 || p.kind === 'addr' || p.kind === 'data' || p.kind === 'ctrl' ? 4 : 2;

/** Pin stubs from the body edge out to the sprite edge. */
function drawPins(p: Painter, ports: PortDef[], W: number, H: number): void {
  for (const port of ports) {
    const t = pinThickness(port);
    const c = kindColor(port.kind);
    const along = port.pos * AP + AP / 2;
    switch (port.side) {
      case 'left':
        p.rect(0, MARGIN + along - t / 2, MARGIN, t, COPPER);
        p.rect(0, MARGIN + along - t / 2, 1, t, c);
        p.rect(0, MARGIN + along - t / 2, MARGIN, 1, AMBER);
        break;
      case 'right':
        p.rect(MARGIN + W, MARGIN + along - t / 2, MARGIN, t, COPPER);
        p.rect(MARGIN + W + MARGIN - 1, MARGIN + along - t / 2, 1, t, c);
        p.rect(MARGIN + W, MARGIN + along - t / 2, MARGIN, 1, AMBER);
        break;
      case 'top':
        p.rect(MARGIN + along - t / 2, 0, t, MARGIN, COPPER);
        p.rect(MARGIN + along - t / 2, 0, t, 1, c);
        p.rect(MARGIN + along - t / 2, 0, 1, MARGIN, AMBER);
        break;
      case 'bottom':
        p.rect(MARGIN + along - t / 2, MARGIN + H, t, MARGIN, COPPER);
        p.rect(MARGIN + along - t / 2, MARGIN + H + MARGIN - 1, t, 1, c);
        p.rect(MARGIN + along - t / 2, MARGIN + H, 1, MARGIN, AMBER);
        break;
    }
  }
}

/** Pin names just inside the body. */
function drawPinLabels(p: Painter, ports: PortDef[], W: number, H: number): void {
  for (const port of ports) {
    const label = port.label ?? port.id;
    if (!label) continue;
    const along = MARGIN + port.pos * AP + AP / 2;
    const tw = Math.max(0, label.length * 4 - 1);
    switch (port.side) {
      case 'left':
        p.text(label, MARGIN + 2, along - 2, FOG);
        break;
      case 'right':
        p.text(label, MARGIN + W - 2 - tw, along - 2, FOG);
        break;
      case 'top':
        p.text(label, along - Math.floor(tw / 2), MARGIN + 2, FOG);
        break;
      case 'bottom':
        p.text(label, along - Math.floor(tw / 2), MARGIN + H - 7, FOG);
        break;
    }
  }
}

// ------------------------------------------------------------------ bodies

interface Face {
  p: Painter;
  /** Body origin and size in art pixels. */
  x: number;
  y: number;
  W: number;
  H: number;
  pl: PartLayout;
  detail: boolean;
  name: string;
}

/** A chip: dark body, accent stripe on top, pin-1 dot, name plate. */
function chipBody(f: Face, accent: number, showName = true): void {
  const { p, x, y, W, H } = f;
  p.bevel(x, y, W, H, INK, SLATE, VOID);
  p.rect(x + 1, y + 1, W - 2, 2, accent);
  p.rect(x + 1, y + 3, W - 2, 1, VOID);
  p.circle(x + 4.5, y + 7.5, 1.5, VOID);
  if (showName) p.textCentered(f.name.toUpperCase(), x + W / 2, y + 6, BONE, W - 12);
}

function hexRange(base: number, size: number): string {
  const end = Math.min(255, base + Math.max(1, size) - 1);
  const h = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');
  return `${h(base)}-${h(end)}`;
}

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** A small square LED socket. */
function ledSocket(p: Painter, x: number, y: number, lit: number | null): void {
  p.rect(x, y, 6, 6, VOID);
  p.rect(x + 1, y + 1, 4, 4, lit ?? PCB);
  if (lit !== null) p.rect(x + 1, y + 1, 2, 1, BONE);
}

/** Segment patterns (bit 0 = a … bit 6 = g) for 0–F; index 16 is a minus sign. */
export const SEGMENTS = [
  0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f, 0x77, 0x7c, 0x39, 0x5e, 0x79, 0x71, 0x40,
];

/** A 7-segment digit, 9×16 art pixels. */
export function segmentDigit(p: Painter, x: number, y: number, segs: number, on: number, off: number): void {
  const s = (bit: number) => (segs & (1 << bit) ? on : off);
  p.rect(x + 2, y, 5, 2, s(0)); // a
  p.rect(x + 7, y + 2, 2, 5, s(1)); // b
  p.rect(x + 7, y + 9, 2, 5, s(2)); // c
  p.rect(x + 2, y + 14, 5, 2, s(3)); // d
  p.rect(x, y + 9, 2, 5, s(4)); // e
  p.rect(x, y + 2, 2, 5, s(5)); // f
  p.rect(x + 2, y + 7, 5, 2, s(6)); // g
}

/** How many digits a 7-segment display shows in each mode. */
export function sevenSegDigits(mode: unknown): number {
  return mode === 'dec' ? 3 : mode === 'signed' ? 4 : 2;
}

/** Left edge of digit `i` of `n` on a 7-segment display (art pixels from the body). */
function digitX(W: number, n: number, i: number): number {
  const total = n * 9 + (n - 1) * 3;
  return Math.round((W - total) / 2) + i * 12;
}

const FACES: Record<string, (f: Face) => void> = {
  cpu(f) {
    const { p, x, y, W, H } = f;
    chipBody(f, AMBER, false);
    // The die: a gold square with a grid of tiny circuits.
    const dw = 40;
    const dh = 32;
    const dx = x + Math.round((W - dw) / 2);
    const dy = y + Math.round((H - dh) / 2) + 2;
    p.rect(dx - 2, dy - 2, dw + 4, dh + 4, VOID);
    p.rect(dx - 1, dy - 1, dw + 2, dh + 2, COPPER);
    p.rect(dx, dy, dw, dh, AMBER);
    for (let i = 4; i < dw; i += 6) p.rect(dx + i, dy + 2, 1, dh - 4, COPPER);
    for (let j = 4; j < dh; j += 6) p.rect(dx + 2, dy + j, dw - 4, 1, COPPER);
    p.rect(dx + 10, dy + 9, 20, 14, VOID);
    p.textCentered('SS-8', dx + dw / 2, dy + 12, AMBER, 18);
    p.textCentered(f.name.toUpperCase(), x + W / 2, y + 7, BONE, W - 12);
  },
  clock(f) {
    const { p, x, y, W, H } = f;
    chipBody(f, TEAL, false);
    // Crystal can.
    p.rect(x + 4, y + 7, 14, 10, VOID);
    p.rect(x + 5, y + 8, 12, 8, FOG);
    p.rect(x + 6, y + 9, 10, 1, BONE);
    p.rect(x + 5, y + 15, 12, 1, STEEL);
    // Square wave.
    const wx = x + 22;
    const wy = y + 9;
    const wave = [0, 0, 1, 1, 1, 0, 0, 0, 1, 1, 1, 0];
    for (let i = 0; i < wave.length - 1 && wx + i * 2 < x + W - 4; i++) {
      p.rect(wx + i * 2, wy + (wave[i] ? 0 : 6), 2, 1, TEAL);
      if (wave[i] !== wave[i + 1]) p.rect(wx + i * 2 + 2, wy, 1, 7, TEAL);
    }
    const hz = num(f.pl.props.hz, 4);
    const label =
      hz === 0 ? 'MANUAL' : hz >= 1e6 ? `${hz / 1e6}MHZ` : hz >= 1e3 ? `${hz / 1e3}KHZ` : `${hz}HZ`;
    p.textCentered(label, x + W / 2, y + H - 9, BONE, W - 6);
  },
  psu(f) {
    const { p, x, y, W, H } = f;
    chipBody(f, BRICK, false);
    // Transformer coil.
    for (let i = 0; i < 4; i++) p.rect(x + 5, y + 7 + i * 3, 10, 2, i % 2 ? COPPER : AMBER);
    p.rect(x + 4, y + 6, 1, 12, STEEL);
    p.rect(x + 15, y + 6, 1, 12, STEEL);
    // Lightning bolt.
    const bx = x + 22;
    const by = y + 7;
    const bolt = ['...##', '..##.', '.####', '..##.', '.##..', '##...'];
    bolt.forEach((row, j) => [...row].forEach((ch, i) => ch === '#' && p.px(bx + i, by + j, AMBER)));
    p.textCentered(`${num(f.pl.props.capacity, 25)}U`, x + W / 2, y + H - 9, BONE, W - 6);
  },
  rom(f) {
    memoryFace(f, 'ROM', INDIGO);
  },
  ram(f) {
    memoryFace(f, 'RAM', SKY);
  },
  leds(f) {
    const { p, x, y, W } = f;
    chipBody(f, SKY, false);
    p.text('LEDS', x + 4, y + 6, BONE);
    for (let i = 0; i < 8; i++) ledSocket(p, x + W - 4 - (i + 1) * 8 + 1, y + 13, null);
  },
  sevenseg(f) {
    const { p, x, y, W } = f;
    chipBody(f, SKY, false);
    const n = sevenSegDigits(f.pl.props.mode);
    const left = x + digitX(W, n, 0);
    p.well(left - 4, y + 7, n * 12 + 5, 24, VOID);
    for (let i = 0; i < n; i++) segmentDigit(p, x + digitX(W, n, i), y + 11, 0, BRICK, INK);
  },
  terminal(f) {
    const { p, x, y, W, H } = f;
    p.bevel(x, y, W, H, SLATE, FOG, INK);
    p.well(x + 4, y + 4, W - 8, H - 16, VOID);
    p.rect(x + 6, y + H - 10, 10, 3, INK);
    p.text('TERM', x + W - 22, y + H - 10, INK);
    p.px(x + W - 6, y + H - 9, LIME);
  },
  display(f) {
    const { p, x, y, W, H } = f;
    p.bevel(x, y, W, H, SLATE, FOG, INK);
    p.well(x + SCREEN.x - 1, y + SCREEN.y - 1, 66, 66, VOID);
    p.text('PIX', x + 4, y + H - 9, INK);
    p.px(x + W - 6, y + H - 8, LIME);
  },
  keyboard(f) {
    const { p, x, y, W } = f;
    p.bevel(x, y, W, f.H, SLATE, FOG, INK);
    const rows = [10, 9, 8];
    rows.forEach((n, j) => {
      for (let i = 0; i < n; i++) {
        const kx = x + 4 + j * 2 + i * 7;
        if (kx + 6 > x + W - 3) break;
        p.rect(kx, y + 4 + j * 7, 6, 6, VOID);
        p.rect(kx, y + 4 + j * 7, 5, 5, BONE);
        p.rect(kx + 1, y + 8 + j * 7, 4, 1, FOG);
      }
    });
    p.rect(x + 14, y + 25, W - 28, 5, VOID);
    p.rect(x + 14, y + 25, W - 29, 4, BONE);
  },
  switches(f) {
    const { p, x, y, W } = f;
    chipBody(f, SKY, false);
    const v = num(f.pl.props.value, 0);
    for (let i = 0; i < 8; i++) {
      const sx = x + W - 4 - (i + 1) * 8 + 2;
      const on = (v >> i) & 1;
      p.rect(sx, y + 8, 5, 12, VOID);
      p.rect(sx + 1, y + (on ? 9 : 14), 3, 5, on ? LIME : FOG);
    }
  },
  sound(f) {
    const { p, x, y, W, H } = f;
    chipBody(f, MAGENTA, false);
    const cx = x + 13;
    const cy = y + H / 2 + 2;
    p.circle(cx, cy, 8, STEEL, VOID);
    p.circle(cx, cy, 5, INK, VOID);
    p.circle(cx, cy, 2, SLATE, VOID);
    // A note.
    const nx = x + W - 20;
    p.rect(nx + 4, y + 9, 1, 10, BONE);
    p.rect(nx + 4, y + 9, 5, 2, BONE);
    p.circle(nx + 2.5, y + 19.5, 2.5, BONE);
  },
  storage(f) {
    const { p, x, y, W, H } = f;
    chipBody(f, INDIGO, false);
    // A little disk.
    const dx = x + W / 2 - 9;
    const dy = y + 7;
    p.rect(dx, dy, 18, 18, VOID);
    p.rect(dx + 1, dy + 1, 16, 16, INDIGO);
    p.rect(dx + 4, dy + 1, 10, 6, FOG);
    p.rect(dx + 10, dy + 2, 2, 4, INDIGO);
    p.rect(dx + 3, dy + 10, 12, 6, BONE);
    p.textCentered('DISK', x + W / 2, y + H - 9, FOG, W);
  },
  timer(f) {
    const { p, x, y, W } = f;
    chipBody(f, AMBER, false);
    const cx = x + 12;
    const cy = y + 19;
    p.circle(cx, cy, 8, BONE, VOID);
    p.rect(cx, cy - 6, 1, 6, VOID);
    p.rect(cx, cy, 4, 1, VOID);
    p.text('TMR', x + W - 15, y + 8, BONE);
  },
  irq(f) {
    const { p, x, y, W } = f;
    chipBody(f, BRICK, false);
    p.text('IRQ', x + 4, y + 7, BONE);
    const bolt = ['...###', '..###.', '.#####', '..###.', '.###..', '###...'];
    bolt.forEach((row, j) =>
      [...row].forEach((ch, i) => ch === '#' && p.px(x + W - 12 + i, y + 7 + j, AMBER)),
    );
  },
  cache(f) {
    const { p, x, y, W } = f;
    chipBody(f, TEAL);
    for (let i = 0; i < 4; i++) {
      p.rect(x + 6, y + 14 + i * 5, W - 12, 4, VOID);
      p.rect(x + 7, y + 15 + i * 5, 6, 2, TEAL);
    }
  },
  toggle(f) {
    const { p, x, y, W, H } = f;
    p.bevel(x, y, W, H, SLATE, FOG, INK);
    const on = f.pl.props.on === true;
    p.rect(x + 4, y + 4, W - 8, H - 8, VOID);
    p.rect(x + (on ? W - 12 : 5), y + 5, 7, H - 10, on ? LIME : FOG);
  },
  button(f) {
    const { p, x, y, W, H } = f;
    p.bevel(x, y, W, H, SLATE, FOG, INK);
    p.circle(x + W / 2, y + H / 2, 5.5, BRICK, VOID);
    p.rect(x + W / 2 - 3, y + H / 2 - 3, 3, 1, BONE);
  },
  lamp(f) {
    const { p, x, y, W, H } = f;
    p.circle(x + W / 2, y + H / 2, 7.5, PCB, VOID);
    p.circle(x + W / 2, y + H / 2, 5, TRACE, TRACE);
  },
  constant(f) {
    const { p, x, y, W, H } = f;
    p.bevel(x, y, W, H, INK, SLATE, VOID);
    const v = num(f.pl.props.value, 1);
    const width = num(f.pl.props.width, 1);
    p.textCentered(
      width > 1 ? v.toString(16).toUpperCase() : String(v & 1),
      x + W / 2,
      y + H / 2 - 2,
      v ? LIME : FOG,
      W - 4,
    );
  },
  hexdigit(f) {
    const { p, x, y, W, H } = f;
    p.bevel(x, y, W, H, INK, SLATE, VOID);
    p.well(x + 4, y + 4, W - 8, H - 8, VOID);
    const n = num(f.pl.props.width, 4) > 4 ? 2 : 1;
    for (let i = 0; i < n; i++) segmentDigit(p, x + digitX(W, n, i), y + 8, 0, LIME, INK);
  },
  splitter(f) {
    const { p, x, y, W, H } = f;
    p.rect(x + W / 2 - 2, y + 2, 4, H - 4, STEEL);
    p.rect(x + W / 2 - 1, y + 2, 1, H - 4, FOG);
  },
  bustap(f) {
    const { p, x, y, W, H } = f;
    chipBody(f, FOG, false);
    p.text('TAP', x + 4, y + 6, BONE);
    p.rect(x + W / 2 - 1, y + 13, 2, H - 20, STEEL);
  },
  pin(f) {
    const { p, x, y, W, H, pl } = f;
    const dir = pl.props.dir === 'out' ? 'out' : 'in';
    p.shape(
      x,
      y,
      W,
      H,
      (px, py) => (dir === 'in' ? px < W - Math.abs(py - H / 2) * 0.8 : px > Math.abs(py - H / 2) * 0.8),
      MAGENTA,
      VOID,
    );
    p.textCentered(String(pl.props.label ?? 'PIN').toUpperCase(), x + W / 2, y + H / 2 - 2, BONE, W - 6);
  },
};

function memoryFace(f: Face, kind: string, accent: number): void {
  const { p, x, y, W, H, pl } = f;
  chipBody(f, accent, false);
  p.text(kind, x + 9, y + 6, BONE);
  const base = num(pl.props.base, 0);
  const size = num(pl.props.size, 128);
  p.textCentered(hexRange(base, size), x + W / 2, y + 14, accent, W - 4);
  for (let i = 0; i < 6; i++) p.rect(x + 8 + i * 8, y + H - 12, 6, 3, i % 2 ? SLATE : STEEL);
  if (num(pl.props.waits, 0) > 0) p.text('SLOW', x + W - 20, y + H - 7, COPPER);
}

// ------------------------------------------------------------------ gates

type GateKind = 'and' | 'or' | 'not' | 'nand' | 'nor' | 'xor';

function gateFace(f: Face, kind: GateKind): void {
  const { p, x, y, W, H } = f;
  const bubble = kind === 'not' || kind === 'nand' || kind === 'nor';
  const left = kind === 'or' || kind === 'nor' || kind === 'xor' ? 3 : 2;
  const right = W - (bubble ? 7 : 2);
  const top = 1;
  const bottom = H - 1;
  const cy = (top + bottom) / 2;
  const r = (bottom - top) / 2;
  const span = right - left;
  let inside: (px: number, py: number) => boolean;
  if (kind === 'not') {
    inside = (px, py) => px >= left && px <= right && Math.abs(py - cy) <= ((right - px) / span) * r;
  } else if (kind === 'and' || kind === 'nand') {
    const flat = left + span - r;
    inside = (px, py) =>
      py >= top && py <= bottom && px >= left && (px <= flat || (px - flat) ** 2 + (py - cy) ** 2 <= r * r);
  } else {
    inside = (px, py) => {
      const t = (py - cy) / r;
      if (Math.abs(t) > 1) return false;
      const back = left + 4 * (1 - t * t);
      const front = right - span * 0.55 * t * t;
      return px >= back && px <= front;
    };
  }
  // Input lines reach in to the gate's back edge.
  for (const port of f.pl.ports) {
    if (port.def.side !== 'left') continue;
    const py = y + port.def.pos * AP + AP / 2 - 1;
    p.rect(x, py, left + 6, 2, COPPER);
  }
  p.shape(x, y, W, H, inside, INK, BONE);
  if (kind === 'xor') {
    p.shape(
      x - 3,
      y,
      W,
      H,
      (px, py) => {
        const t = (py - cy) / r;
        if (Math.abs(t) > 1) return false;
        const back = left + 4 * (1 - t * t);
        return px >= back && px < back + 1.2;
      },
      BONE,
      BONE,
    );
  }
  if (bubble) p.circle(x + right + 3, y + cy, 2.5, INK, BONE);
  if (f.detail) p.textCentered(kind.toUpperCase(), x + left + span / 2 - 1, y + cy - 2, FOG, span - 6);
}

for (const g of ['and', 'or', 'not', 'nand', 'nor', 'xor'] as GateKind[]) FACES[g] = (f) => gateFace(f, g);

// Boxes with a symbol: flip-flops and building blocks.
function blockFace(f: Face, title: string): void {
  const { p, x, y, W } = f;
  p.bevel(x, y, W, f.H, INK, SLATE, VOID);
  p.rect(x + 1, y + 1, W - 2, 2, TEAL);
  p.textCentered(title, x + W / 2, y + 5, BONE, W - 4);
  // Clock inputs get the classic little triangle.
  for (const port of f.pl.ports) {
    if (port.def.kind !== 'clk' && port.def.id !== 'CLK') continue;
    if (port.def.side !== 'left') continue;
    const py = y + port.def.pos * AP + AP / 2;
    for (let i = 0; i < 3; i++) p.rect(x + 1, py - 3 + i, i + 1, 1, FOG);
    for (let i = 0; i < 3; i++) p.rect(x + 1, py + i, 3 - i, 1, FOG);
  }
}

const BLOCK_TITLES: Record<string, string> = {
  dff: 'D FF',
  tff: 'T FF',
  jkff: 'JK FF',
  srlatch: 'SR',
  register: 'REG',
  counter: 'COUNT',
  mux: 'MUX',
  decoder: 'DEC',
  adder: 'ADD',
};
for (const [type, title] of Object.entries(BLOCK_TITLES)) FACES[type] = (f) => blockFace(f, title);

/** True when an 8×8 chip icon has at least one pixel set. */
export function hasIcon(icon: readonly string[] | undefined): boolean {
  return !!icon?.some((row) => /[0-9a-f]/i.test(row));
}

/** Paint an 8×8 chip icon: one hex digit (a palette colour) or '.' (clear) per pixel. */
export function paintIcon(p: Painter, icon: readonly string[], x: number, y: number): void {
  for (let r = 0; r < 8; r++) {
    const row = icon[r] ?? '';
    for (let c = 0; c < 8; c++) {
      const v = parseInt(row[c] ?? '.', 16);
      if (!Number.isNaN(v)) p.rect(x + c, y + r, 1, 1, v);
    }
  }
}

/** A custom chip: its design's colour stripe, its pixel icon and its name. */
function customChipFace(f: Face): void {
  const { p, x, y, W, H, pl } = f;
  const chip = pl.def?.chip;
  chipBody(f, chip?.color ?? MAGENTA, false);
  const name = (pl.part.label || chip?.name || 'CHIP').toUpperCase();
  const icon = chip?.icon ?? [];
  if (!hasIcon(icon)) {
    p.textCentered(name, x + W / 2, y + Math.max(6, Math.round(H / 2) - 2), BONE, W - 12);
  } else if (H >= 24) {
    // Icon on top, name underneath.
    const top = y + Math.max(5, Math.round(H / 2) - 9);
    p.rect(x + Math.round(W / 2) - 5, top - 1, 10, 10, VOID);
    paintIcon(p, icon, x + Math.round(W / 2) - 4, top);
    p.textCentered(name, x + W / 2, top + 11, BONE, W - 12);
  } else {
    paintIcon(p, icon, x + 8, y + 5);
    p.textCentered(name, x + W / 2 + 6, y + 7, BONE, W - 24);
  }
}
FACES.chip = customChipFace;

// ------------------------------------------------------------------ cache

const cache = new Map<string, Sprite>();
onPaletteChange(() => cache.clear());

/** Props that change a part's static look (big blobs like ROM data don't). */
function lookKey(pl: PartLayout): string {
  const props: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(pl.props)) {
    if (k === 'data' || k === 'source' || k === 'microcode') continue;
    props[k] = v;
  }
  let key = `${pl.part.type}|${pl.part.label ?? ''}|${JSON.stringify(props)}|${pl.rect.w}x${pl.rect.h}`;
  // A custom chip looks like its design: colour, icon, name and pins.
  const chip = pl.def?.chip;
  if (chip) {
    const pins = pl.ports.map((q) => `${q.def.label ?? q.def.id}@${q.def.side}${q.def.pos}${q.def.kind}`);
    key += `|${chip.color}|${chip.icon.join('/')}|${chip.name}|${pins.join(',')}`;
  }
  return key;
}

/** The cached sprite for a part (null for junctions, which the renderer draws itself). */
export function partSprite(pl: PartLayout, detail: boolean): Sprite | null {
  if (pl.part.type === 'junction') return null;
  const key = `${lookKey(pl)}|${detail ? 1 : 0}`;
  const hit = cache.get(key);
  if (hit) return hit;
  if (cache.size > 600) cache.clear();
  const W = pl.rect.w * AP;
  const H = pl.rect.h * AP;
  const { canvas, ctx } = makeCanvas(W + MARGIN * 2, H + MARGIN * 2);
  const p = new Painter(ctx);
  const ports = pl.ports.map((q) => q.def);
  drawPins(p, ports, W, H);
  const name = pl.part.label || pl.def?.name || pl.part.type;
  const face: Face = { p, x: MARGIN, y: MARGIN, W, H, pl, detail, name };
  const draw = FACES[pl.part.type];
  if (draw) draw(face);
  else chipBody(face, CATEGORY_COLOR[pl.def?.category ?? 'tools']);
  if (detail && !NO_PIN_LABELS.has(pl.part.type))
    drawPinLabels(p, NO_TOP_LABELS.has(pl.part.type) ? ports.filter((q) => q.side !== 'top') : ports, W, H);
  cache.set(key, canvas);
  return canvas;
}

/** Parts whose art already makes the pins obvious. */
const NO_PIN_LABELS = new Set([
  'and',
  'or',
  'not',
  'nand',
  'nor',
  'xor',
  'toggle',
  'button',
  'lamp',
  'constant',
  'splitter',
  'pin',
  'hexdigit',
  'terminal',
  'display',
  'keyboard',
  'clock',
  'psu',
]);
/** Parts whose top-edge pins line up with something drawn on the face (no labels needed there). */
const NO_TOP_LABELS = new Set(['leds']);

/** A sprite for the parts drawer (a part on its own, default properties). */
export function previewSprite(pl: PartLayout): Sprite | null {
  return partSprite(pl, false);
}

// ------------------------------------------------------------------ live overlays

/**
 * Draw a part's live state on top of its sprite. `p` must be set up so that one unit is
 * one art pixel and (0, 0) is the sprite's top-left corner (including the pin margin).
 */
export function drawLive(p: Painter, pl: PartLayout, view: PartView | undefined, blink: boolean): void {
  const x = MARGIN;
  const y = MARGIN;
  const W = pl.rect.w * AP;
  const H = pl.rect.h * AP;
  const type = pl.part.type;
  if (type === 'lamp') {
    const st = view?.kind === 'logic' ? view.state : null;
    if (st === 1) {
      p.circle(x + W / 2, y + H / 2, 7.5, AMBER, VOID);
      p.circle(x + W / 2, y + H / 2, 4, BONE, BONE);
    } else if (st === -1) {
      p.text('?', x + W / 2 - 1, y + H / 2 - 2, COPPER);
    }
    return;
  }
  if (!view) return;
  if (view.kind !== 'logic' && view.kind !== 'psu' && 'powered' in view && !view.powered) return;
  switch (view.kind) {
    case 'leds':
      for (let i = 0; i < 8; i++)
        if ((view.value >> i) & 1) ledSocket(p, x + W - 4 - (i + 1) * 8 + 1, y + 13, LIME);
      break;
    case 'sevenseg': {
      const n = sevenSegDigits(pl.props.mode);
      let digits: number[];
      if (pl.props.mode === 'dec')
        digits = String(view.value)
          .padStart(3, ' ')
          .split('')
          .map((c) => (c === ' ' ? -1 : Number(c)));
      else if (pl.props.mode === 'signed') {
        const v = view.value > 127 ? view.value - 256 : view.value;
        const text = String(Math.abs(v)).padStart(3, ' ');
        digits = [v < 0 ? 16 : -1, ...text.split('').map((c) => (c === ' ' ? -1 : Number(c)))];
      } else digits = [view.value >> 4, view.value & 15];
      digits
        .slice(0, n)
        .forEach((d, i) => d >= 0 && segmentDigit(p, x + digitX(W, n, i), y + 11, SEGMENTS[d]!, BRICK, INK));
      break;
    }
    case 'display':
      for (let py = 0; py < 32; py++) {
        for (let px = 0; px < 32; px++) {
          const c = view.pixels[py * 32 + px]!;
          if (c) p.rect(x + SCREEN.x + px * 2, y + SCREEN.y + py * 2, 2, 2, c);
        }
      }
      break;
    case 'terminal': {
      for (let row = 0; row < view.rows; row++) {
        let line = '';
        for (let col = 0; col < view.cols; col++)
          line += String.fromCharCode(view.text[row * view.cols + col] || 32);
        if (line.trim()) p.text(line.toUpperCase(), x + TERM_TEXT.x, y + TERM_TEXT.y + row * 6, LIME);
      }
      if (blink) p.rect(x + TERM_TEXT.x + view.cx * 4, y + TERM_TEXT.y + view.cy * 6, 3, 5, LIME);
      break;
    }
    case 'switches':
      for (let i = 0; i < 8; i++) {
        const sx = x + W - 4 - (i + 1) * 8 + 2;
        const on = (view.value >> i) & 1;
        const wired = (view.external >> i) & 1;
        p.rect(sx, y + 8, 5, 12, VOID);
        p.rect(sx + 1, y + (on ? 9 : 14), 3, 5, wired ? SKY : on ? LIME : FOG);
      }
      break;
    case 'clock':
      p.rect(x + W - 7, y + 6, 3, 3, view.level ? TEAL : PCB);
      break;
    case 'psu':
      p.rect(x + W - 7, y + 6, 3, 3, view.tripped ? (blink ? BRICK : VOID) : view.on ? LIME : PCB);
      if (view.on && !view.tripped) {
        const frac = Math.min(1, view.load / Math.max(1, view.capacity));
        const bw = W - 8;
        p.rect(x + 4, y + H - 3, bw, 2, VOID);
        p.rect(
          x + 4,
          y + H - 3,
          Math.round(bw * frac),
          2,
          frac > 1 / 1.0001 ? BRICK : frac > 0.8 ? COPPER : LIME,
        );
      }
      break;
    case 'logic': {
      const st = view.state;
      if (type === 'hexdigit') {
        const n = num(pl.props.width, 4) > 4 ? 2 : 1;
        const vals = n === 2 ? [st >> 4, st & 15] : [st & 15];
        vals.forEach((d, i) =>
          segmentDigit(
            p,
            x + digitX(W, n, i),
            y + 8,
            st < 0 ? SEGMENTS[16]! : SEGMENTS[d & 15]!,
            st < 0 ? COPPER : LIME,
            INK,
          ),
        );
      } else if (type === 'toggle' || type === 'button') {
        if (st === 1) p.rect(x + 2, y + 2, 2, 2, LIME);
      } else if (['register', 'counter', 'dff', 'tff', 'jkff', 'srlatch'].includes(type)) {
        const text =
          st < 0
            ? '?'
            : type === 'register' || type === 'counter'
              ? st.toString(16).toUpperCase()
              : String(st);
        p.textCentered(text, x + W / 2, y + H - 9, st < 0 ? COPPER : st ? LIME : FOG, W - 4);
      }
      break;
    }
    case 'cpu':
      if (view.halted) p.textCentered('HALT', x + W / 2, y + H - 9, blink ? BRICK : COPPER, W);
      else p.rect(x + W - 7, y + 6, 3, 3, LIME);
      break;
    case 'memory':
      if (view.lastWrite >= 0 || view.lastRead >= 0)
        p.rect(x + W - 7, y + 6, 3, 3, view.lastWrite >= 0 ? AMBER : SKY);
      break;
    case 'storage':
      p.rect(x + W - 7, y + 6, 3, 3, view.busy ? (blink ? AMBER : PCB) : LIME);
      break;
    case 'sound':
      if (view.note) {
        for (let i = 0; i < 3; i++)
          p.rect(x + 23 + i * 3, y + 10 + (blink ? i : 2 - i), 2, 8 - (blink ? i : 2 - i) * 2, MAGENTA);
      }
      break;
    case 'timer':
      p.textCentered(
        view.count.toString(16).toUpperCase().padStart(2, '0'),
        x + W - 9,
        y + 16,
        view.expired ? AMBER : FOG,
        12,
      );
      break;
    case 'irq':
      for (let i = 0; i < 4; i++) {
        const lit = (view.inService >> i) & 1 ? AMBER : (view.pending >> i) & 1 ? BRICK : PCB;
        p.rect(x + 4 + i * 6, y + 16, 4, 3, lit);
      }
      break;
    case 'keyboard':
      if (view.buffer.length) p.rect(x + W - 7, y + H - 7, 3, 3, AMBER);
      break;
    case 'cache':
      if (view.lastHit !== null) p.rect(x + W - 7, y + 6, 3, 3, view.lastHit ? LIME : BRICK);
      break;
  }
}
