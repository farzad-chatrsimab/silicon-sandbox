/**
 * A Svelte action that paints a part's pixel-art sprite into a `<canvas>`, scaled to fit a
 * box. Used by the parts drawer and the inspector. Repaints when the theme changes.
 */
import { BOARD_FORMAT, type ChipDef, type Props } from '../../engine';
import { SLOT } from '../../styles/palette';
import { color, onPaletteChange } from '../../styles/tokens';
import { BoardLayout } from '../board/geometry';
import { previewSprite } from '../board/sprites';

export interface PreviewOptions {
  type: string;
  props?: Props;
  chips?: ChipDef[];
  /** Largest width/height in CSS pixels. */
  box?: number;
}

export function paintPreview(canvas: HTMLCanvasElement, opts: PreviewOptions): void {
  const part = { id: 'preview', type: opts.type, x: 0, y: 0, props: opts.props ?? {} };
  const layout = new BoardLayout(
    {
      format: BOARD_FORMAT,
      version: 1,
      name: '',
      parts: [part],
      wires: [],
      notes: [],
      chips: opts.chips ?? [],
    },
    'auto',
  );
  const pl = layout.parts.get('preview');
  const sprite = pl ? previewSprite(pl) : null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const box = opts.box ?? 48;
  const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
  if (!sprite) {
    // Junctions have no sprite: draw a solder dot.
    const size = Math.round(box * dpr * 0.5);
    canvas.width = size;
    canvas.height = size;
    canvas.style.width = `${size / dpr}px`;
    canvas.style.height = `${size / dpr}px`;
    ctx.fillStyle = color(SLOT.COPPER);
    ctx.fillRect(size * 0.3, size * 0.3, size * 0.4, size * 0.4);
    ctx.fillStyle = color(SLOT.BONE);
    ctx.fillRect(size * 0.35, size * 0.35, size * 0.12, size * 0.12);
    return;
  }
  const fit = Math.min((box * dpr) / sprite.width, (box * dpr) / sprite.height);
  // Whole-number scales keep the art crisp; shrinking needs smoothing to stay readable.
  const scale = fit >= 1 ? Math.floor(fit) : fit;
  canvas.width = Math.max(1, Math.round(sprite.width * scale));
  canvas.height = Math.max(1, Math.round(sprite.height * scale));
  canvas.style.width = `${canvas.width / dpr}px`;
  canvas.style.height = `${canvas.height / dpr}px`;
  ctx.imageSmoothingEnabled = scale < 1;
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(sprite as CanvasImageSource, 0, 0, canvas.width, canvas.height);
}

export function partPreview(canvas: HTMLCanvasElement, opts: PreviewOptions) {
  let current = opts;
  paintPreview(canvas, current);
  const off = onPaletteChange(() => queueMicrotask(() => paintPreview(canvas, current)));
  return {
    update(next: PreviewOptions) {
      current = next;
      paintPreview(canvas, current);
    },
    destroy() {
      off();
    },
  };
}

/** Paint an 8×8 chip icon into a `<canvas>`, `scale` CSS pixels per icon pixel. */
export function paintIcon(canvas: HTMLCanvasElement, icon: readonly string[], scale = 3): void {
  const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
  const px = Math.round(scale * dpr);
  canvas.width = px * 8;
  canvas.height = px * 8;
  canvas.style.width = `${(px * 8) / dpr}px`;
  canvas.style.height = `${(px * 8) / dpr}px`;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const v = parseInt((icon[y] ?? '')[x] ?? '.', 16);
      if (Number.isNaN(v)) continue;
      ctx.fillStyle = color(v);
      ctx.fillRect(x * px, y * px, px, px);
    }
}

export function iconPreview(canvas: HTMLCanvasElement, icon: readonly string[]) {
  let current = icon;
  paintIcon(canvas, current);
  const off = onPaletteChange(() => queueMicrotask(() => paintIcon(canvas, current)));
  return {
    update(next: readonly string[]) {
      current = next;
      paintIcon(canvas, current);
    },
    destroy() {
      off();
    },
  };
}
