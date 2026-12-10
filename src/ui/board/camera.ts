/**
 * The board camera: which part of the (infinite) board is on screen and how big a cell
 * is. Zoom snaps to a fixed ladder of sizes so pixel art stays crisp.
 */
import type { Pt, Rect } from './geometry';

/** CSS pixels per grid cell. Multiples of 2 or 4 keep art pixels whole on most screens. */
export const ZOOM_STEPS = [4, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64];
export const DEFAULT_ZOOM = 16;

/** Below this zoom parts are drawn as simple blocks (level of detail). */
export const LOD_BLOCKS = 7;
/** At or above this zoom pin names and small text appear. */
export const LOD_DETAIL = 16;

export class Camera {
  /** World (cell) coordinates of the screen's top-left corner. */
  x = 0;
  y = 0;
  /** CSS pixels per cell. */
  zoom = DEFAULT_ZOOM;

  toScreen(p: Pt): Pt {
    return { x: (p.x - this.x) * this.zoom, y: (p.y - this.y) * this.zoom };
  }

  toWorld(sx: number, sy: number): Pt {
    return { x: sx / this.zoom + this.x, y: sy / this.zoom + this.y };
  }

  /** Move the view by a screen distance (dragging the board). */
  panBy(dx: number, dy: number): void {
    this.x -= dx / this.zoom;
    this.y -= dy / this.zoom;
  }

  /** Change zoom, keeping the board point under (sx, sy) where it is. */
  zoomAt(zoom: number, sx: number, sy: number): void {
    const z = Math.min(ZOOM_STEPS[ZOOM_STEPS.length - 1]!, Math.max(ZOOM_STEPS[0]!, zoom));
    const before = this.toWorld(sx, sy);
    this.zoom = z;
    this.x = before.x - sx / z;
    this.y = before.y - sy / z;
  }

  /** One step up (+1) or down (−1) the zoom ladder. */
  step(dir: 1 | -1, sx: number, sy: number): void {
    const i = nearestStep(this.zoom);
    const next = ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, Math.max(0, i + dir))]!;
    this.zoomAt(next, sx, sy);
  }

  /** Show `bounds` in a `w`×`h` viewport, as big as possible (never above 32 px/cell). */
  fit(bounds: Rect | null, w: number, h: number, pad = 2, maxZoom = 32): void {
    if (!bounds || w <= 0 || h <= 0) {
      this.zoom = DEFAULT_ZOOM;
      this.x = -w / 2 / this.zoom;
      this.y = -h / 2 / this.zoom;
      return;
    }
    const bw = bounds.w + pad * 2;
    const bh = bounds.h + pad * 2;
    const ideal = Math.min(w / bw, h / bh, maxZoom);
    let zoom = ZOOM_STEPS[0]!;
    for (const z of ZOOM_STEPS) if (z <= ideal) zoom = z;
    this.zoom = zoom;
    this.x = bounds.x + bounds.w / 2 - w / 2 / zoom;
    this.y = bounds.y + bounds.h / 2 - h / 2 / zoom;
  }

  /** Centre the view on a board point. */
  centerOn(p: Pt, w: number, h: number): void {
    this.x = p.x - w / 2 / this.zoom;
    this.y = p.y - h / 2 / this.zoom;
  }

  /** The board area visible in a `w`×`h` viewport. */
  viewRect(w: number, h: number): Rect {
    return { x: this.x, y: this.y, w: w / this.zoom, h: h / this.zoom };
  }
}

export function nearestStep(zoom: number): number {
  let best = 0;
  for (let i = 0; i < ZOOM_STEPS.length; i++) {
    if (Math.abs(ZOOM_STEPS[i]! - zoom) < Math.abs(ZOOM_STEPS[best]! - zoom)) best = i;
  }
  return best;
}
