/**
 * An original 3×5 pixel font for on-board labels and values. Each glyph is five
 * rows of three characters (`#` = lit). Glyphs advance 4 pixels; lines are 6 pixels.
 * Lower-case letters are drawn with the upper-case shapes.
 */
const G: Record<string, string> = {
  A: '.#.|#.#|###|#.#|#.#',
  B: '##.|#.#|##.|#.#|##.',
  C: '.##|#..|#..|#..|.##',
  D: '##.|#.#|#.#|#.#|##.',
  E: '###|#..|##.|#..|###',
  F: '###|#..|##.|#..|#..',
  G: '.##|#..|#.#|#.#|.##',
  H: '#.#|#.#|###|#.#|#.#',
  I: '###|.#.|.#.|.#.|###',
  J: '..#|..#|..#|#.#|.#.',
  K: '#.#|#.#|##.|#.#|#.#',
  L: '#..|#..|#..|#..|###',
  M: '#.#|###|#.#|#.#|#.#',
  N: '##.|#.#|#.#|#.#|#.#',
  O: '.#.|#.#|#.#|#.#|.#.',
  P: '##.|#.#|##.|#..|#..',
  Q: '.#.|#.#|#.#|##.|.##',
  R: '##.|#.#|##.|#.#|#.#',
  S: '.##|#..|.#.|..#|##.',
  T: '###|.#.|.#.|.#.|.#.',
  U: '#.#|#.#|#.#|#.#|###',
  V: '#.#|#.#|#.#|#.#|.#.',
  W: '#.#|#.#|#.#|###|#.#',
  X: '#.#|#.#|.#.|#.#|#.#',
  Y: '#.#|#.#|.#.|.#.|.#.',
  Z: '###|..#|.#.|#..|###',
  '0': '###|#.#|#.#|#.#|###',
  '1': '.#.|##.|.#.|.#.|###',
  '2': '##.|..#|.#.|#..|###',
  '3': '##.|..#|.#.|..#|##.',
  '4': '#.#|#.#|###|..#|..#',
  '5': '###|#..|##.|..#|##.',
  '6': '.##|#..|###|#.#|###',
  '7': '###|..#|.#.|.#.|.#.',
  '8': '###|#.#|###|#.#|###',
  '9': '###|#.#|###|..#|##.',
  ' ': '...|...|...|...|...',
  '.': '...|...|...|...|.#.',
  ',': '...|...|...|.#.|#..',
  ':': '...|.#.|...|.#.|...',
  ';': '...|.#.|...|.#.|#..',
  '!': '.#.|.#.|.#.|...|.#.',
  '?': '##.|..#|.#.|...|.#.',
  '-': '...|...|###|...|...',
  '+': '...|.#.|###|.#.|...',
  '=': '...|###|...|###|...',
  '/': '..#|..#|.#.|#..|#..',
  '\\': '#..|#..|.#.|..#|..#',
  '(': '.#.|#..|#..|#..|.#.',
  ')': '.#.|..#|..#|..#|.#.',
  '[': '##.|#..|#..|#..|##.',
  ']': '.##|..#|..#|..#|.##',
  '{': '.##|.#.|##.|.#.|.##',
  '}': '##.|.#.|.##|.#.|##.',
  '#': '#.#|###|#.#|###|#.#',
  $: '.##|##.|.#.|.##|##.',
  '%': '#.#|..#|.#.|#..|#.#',
  '&': '.#.|#.#|.#.|#.#|.##',
  '*': '...|#.#|.#.|#.#|...',
  '<': '..#|.#.|#..|.#.|..#',
  '>': '#..|.#.|..#|.#.|#..',
  _: '...|...|...|...|###',
  "'": '.#.|.#.|...|...|...',
  '"': '#.#|#.#|...|...|...',
  '@': '###|#.#|###|#..|.##',
  '^': '.#.|#.#|...|...|...',
  '|': '.#.|.#.|.#.|.#.|.#.',
  '~': '...|##.|#.#|..#|...',
  '`': '#..|.#.|...|...|...',
  // A few symbols used on the board.
  '→': '...|..#|###|..#|...',
  '←': '...|#..|###|#..|...',
  '↑': '.#.|###|.#.|.#.|.#.',
  '↓': '.#.|.#.|.#.|###|.#.',
  '·': '...|...|.#.|...|...',
  '▮': '###|###|###|###|###',
};

export const GLYPH_W = 3;
export const GLYPH_H = 5;
export const ADVANCE = 4;
export const LINE_H = 6;

const cache = new Map<string, boolean[]>();

/** Lit pixels of a glyph as a flat 15-element array (row-major). Unknown chars render as `?`. */
export function glyph(ch: string): boolean[] {
  const key = ch.length === 1 ? ch.toUpperCase() : ch;
  let bits = cache.get(key);
  if (!bits) {
    const src = G[key] ?? G['?']!;
    bits = src
      .split('|')
      .join('')
      .split('')
      .map((c) => c === '#');
    cache.set(key, bits);
  }
  return bits;
}

export function hasGlyph(ch: string): boolean {
  return (ch.length === 1 ? ch.toUpperCase() : ch) in G;
}

/** Pixel width of a single line of text (no trailing spacing). */
export function textWidth(text: string): number {
  return text.length === 0 ? 0 : text.length * ADVANCE - 1;
}

/** Render text into rows of `#`/`.` (handy for pixel-art composition and tests). */
export function textBitmap(text: string): string[] {
  const w = textWidth(text);
  const rows = Array.from({ length: GLYPH_H }, () => Array<string>(Math.max(0, w)).fill('.'));
  [...text].forEach((ch, i) => {
    const bits = glyph(ch);
    for (let y = 0; y < GLYPH_H; y++) {
      for (let x = 0; x < GLYPH_W; x++) {
        if (bits[y * GLYPH_W + x]) rows[y]![i * ADVANCE + x] = '#';
      }
    }
  });
  return rows.map((r) => r.join(''));
}

/**
 * Draw text with `fillRect` into a 2D context at integer pixel positions.
 * `scale` is in context units per font pixel.
 */
export function drawText(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fill: string,
  scale = 1,
): void {
  ctx.fillStyle = fill;
  let cx = x;
  for (const ch of text) {
    const bits = glyph(ch);
    for (let gy = 0; gy < GLYPH_H; gy++) {
      let gx = 0;
      while (gx < GLYPH_W) {
        if (bits[gy * GLYPH_W + gx]) {
          let end = gx;
          while (end < GLYPH_W && bits[gy * GLYPH_W + end]) end++;
          ctx.fillRect(cx + gx * scale, y + gy * scale, (end - gx) * scale, scale);
          gx = end;
        } else gx++;
      }
    }
    cx += ADVANCE * scale;
  }
}
