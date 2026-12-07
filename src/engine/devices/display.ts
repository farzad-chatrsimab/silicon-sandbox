/**
 * The 32×32 pixel display, driven through four registers:
 *   X (0), Y (1)  where to draw (0–31)
 *   COLOR (2)     write = plot a pixel at (X, Y); read = the colour already there
 *   CTRL (3)      write 0x80 + c = clear the screen to colour c;
 *                 write 0–0x7F = mode bits (bit 0: X moves right after each plot)
 */
import type { BusDevice } from '../bus';
import { PartRuntime, type Ctx } from '../runtime/base';
import type { Props } from '../types';
import type { DisplayView } from '../views';

export const DISPLAY_SIZE = 32;

interface DisplayState {
  pixels: Uint8Array;
  x: number;
  y: number;
  color: number;
  mode: number;
}

export class Display extends PartRuntime implements BusDevice {
  pixels = new Uint8Array(DISPLAY_SIZE * DISPLAY_SIZE);
  x = 0;
  y = 0;
  color = 0;
  mode = 0;

  constructor(id: string, name: string, ctx: Ctx, props: Props) {
    super(id, 'display', name, ctx, props);
  }

  protected override powerOn(): void {
    this.pixels.fill(0);
    this.x = this.y = this.color = this.mode = 0;
  }
  protected override powerOff(): void {
    this.pixels.fill(0);
  }
  override reset(): void {
    this.x = this.y = this.color = this.mode = 0;
    this.touch();
  }

  read(offset: number): number {
    switch (offset) {
      case 0:
        return this.x;
      case 1:
        return this.y;
      case 2:
        return this.pixels[this.y * DISPLAY_SIZE + this.x]!;
      default:
        return this.mode;
    }
  }

  write(offset: number, v: number): void {
    switch (offset) {
      case 0:
        this.x = v & 31;
        break;
      case 1:
        this.y = v & 31;
        break;
      case 2:
        this.color = v & 15;
        this.pixels[this.y * DISPLAY_SIZE + this.x] = this.color;
        if (this.mode & 1) {
          this.x = (this.x + 1) & 31;
          if (this.x === 0) this.y = (this.y + 1) & 31;
        }
        break;
      default:
        if (v & 0x80) this.pixels.fill(v & 15);
        else this.mode = v & 0x7f;
    }
    this.touch();
  }

  /** Debugger / tests: colour at (x, y). */
  pixel(x: number, y: number): number {
    return this.pixels[(y & 31) * DISPLAY_SIZE + (x & 31)]!;
  }

  getState(): DisplayState {
    return { pixels: this.pixels.slice(), x: this.x, y: this.y, color: this.color, mode: this.mode };
  }
  setState(raw: unknown): void {
    const s = raw as DisplayState;
    this.pixels.set(s.pixels);
    this.x = s.x;
    this.y = s.y;
    this.color = s.color;
    this.mode = s.mode;
    this.touch();
  }
  view(): DisplayView {
    return {
      kind: 'display',
      powered: this.powered,
      pixels: this.pixels.slice(),
      x: this.x,
      y: this.y,
      color: this.color,
      mode: this.mode,
    };
  }
}
