/**
 * Semantic design tokens: *roles* mapped onto palette slots.
 *
 * Both CSS (through custom properties set by {@link applyTheme}) and the canvas renderer
 * (through {@link color}) read colours from here, so there is exactly one source of truth.
 */
import { SLOT, THEMES, type ColorIndex, type Palette, type ThemeId } from './palette';

/** UI roles used by Svelte components (exposed as `--ui-<role>` CSS variables). */
export const UI = {
  bg: SLOT.VOID,
  panel: SLOT.INK,
  panelHi: SLOT.SLATE,
  border: SLOT.STEEL,
  textDim: SLOT.FOG,
  text: SLOT.BONE,
  accent: SLOT.AMBER,
  accent2: SLOT.TEAL,
  danger: SLOT.BRICK,
  ok: SLOT.LIME,
  info: SLOT.SKY,
  warn: SLOT.COPPER,
  focus: SLOT.AMBER,
  select: SLOT.INDIGO,
  board: SLOT.PCB,
  grid: SLOT.TRACE,
} as const satisfies Record<string, ColorIndex>;

/** Wire / signal colours (canvas + legend). */
export const SIGNAL = {
  pwr: SLOT.BRICK,
  clk: SLOT.TEAL,
  addr: SLOT.SKY,
  data: SLOT.AMBER,
  ctrl: SLOT.MAGENTA,
  bitLow: SLOT.TRACE,
  bitHigh: SLOT.LIME,
  unknown: SLOT.COPPER,
  floating: SLOT.STEEL,
  conflict: SLOT.BRICK,
} as const satisfies Record<string, ColorIndex>;

let current: Palette = THEMES.classic.colors;
let currentId: ThemeId = 'classic';
const listeners = new Set<(palette: Palette) => void>();

/** The active palette's colour for a slot, as `#rrggbb`. */
export function color(index: ColorIndex | number): string {
  return current[index & 15]!;
}

export function activePalette(): Palette {
  return current;
}

export function activeThemeId(): ThemeId {
  return currentId;
}

/** Subscribe to theme changes (the canvas uses this to rebuild its sprite caches). */
export function onPaletteChange(fn: (palette: Palette) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Build the CSS custom properties for a palette: `--c0`…`--c15` plus `--ui-*` roles. */
export function cssVariables(palette: Palette): Record<string, string> {
  const vars: Record<string, string> = {};
  palette.forEach((hex, i) => (vars[`--c${i}`] = hex));
  for (const [role, slot] of Object.entries(UI)) {
    vars[`--ui-${kebab(role)}`] = `var(--c${slot})`;
  }
  for (const [role, slot] of Object.entries(SIGNAL)) {
    vars[`--sig-${kebab(role)}`] = `var(--c${slot})`;
  }
  return vars;
}

/** Activate a theme: updates CSS variables on `root` (if given) and notifies canvas listeners. */
export function applyTheme(id: ThemeId, root?: HTMLElement): void {
  const theme = THEMES[id] ?? THEMES.classic;
  current = theme.colors;
  currentId = theme.id;
  if (root) {
    for (const [name, value] of Object.entries(cssVariables(theme.colors))) {
      root.style.setProperty(name, value);
    }
    const meta = root.ownerDocument.querySelector('meta[name="theme-color"]');
    meta?.setAttribute('content', theme.colors[SLOT.VOID]!);
  }
  listeners.forEach((fn) => fn(current));
}

function kebab(s: string): string {
  return s.replace(/[A-Z0-9]/g, (c) => '-' + c.toLowerCase());
}
