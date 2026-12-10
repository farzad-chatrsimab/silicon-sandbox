/**
 * The Silicon Sandbox palette.
 *
 * Every theme is exactly 16 colours in fixed *semantic slots*, in the spirit of classic
 * 8-bit home computers that had a fixed 16-colour hardware palette. Because the slots are
 * semantic (slot 12 is always "address bus blue", slot 9 is always "data bus amber"...),
 * swapping a theme re-skins both the Svelte UI (CSS variables) and the canvas renderer
 * without touching any drawing code.
 *
 * This module is pure data + tiny helpers so the engine, renderer, UI and tests can share it.
 */

export const SLOT = {
  VOID: 0, // deepest background
  INK: 1, // panels
  SLATE: 2, // raised panels, inactive borders
  STEEL: 3, // muted lines, disabled
  FOG: 4, // secondary text
  BONE: 5, // primary text, highlights
  PCB: 6, // motherboard
  TRACE: 7, // board grid, logic 0
  LIME: 8, // logic 1, LEDs, success
  AMBER: 9, // data bus, accent
  COPPER: 10, // pins, warnings
  BRICK: 11, // power, errors, conflicts
  SKY: 12, // address bus, info
  INDIGO: 13, // deep blue, selection fill
  MAGENTA: 14, // control bus
  TEAL: 15, // clock
} as const;

export type SlotName = keyof typeof SLOT;
export type ColorIndex = (typeof SLOT)[SlotName];

/** Exactly 16 `#rrggbb` strings, indexed by {@link SLOT}. */
export type Palette = readonly string[];

export type ThemeId = 'classic' | 'amber' | 'phosphor' | 'ice' | 'contrast';

export interface Theme {
  id: ThemeId;
  name: string;
  description: string;
  colors: Palette;
}

export const THEMES: Record<ThemeId, Theme> = {
  classic: {
    id: 'classic',
    name: 'SS-16 Classic',
    description: 'The default 16-colour palette: green motherboard, colour-coded buses.',
    colors: [
      '#0e0c16', // VOID
      '#1c1830', // INK
      '#36305a', // SLATE
      '#6a6690', // STEEL
      '#aeabc6', // FOG
      '#f4efe1', // BONE
      '#0f3b2c', // PCB
      '#23704a', // TRACE
      '#8fe04a', // LIME
      '#ffb52e', // AMBER
      '#d4782f', // COPPER
      '#f0484e', // BRICK
      '#44a8f2', // SKY
      '#3446b0', // INDIGO
      '#d24bd0', // MAGENTA
      '#35d6c0', // TEAL
    ],
  },
  amber: {
    id: 'amber',
    name: 'Amber Monitor',
    description: 'Warm monochrome, like an old amber terminal.',
    colors: [
      '#0b0702',
      '#1a1104',
      '#35230a',
      '#6e4a14',
      '#b98226',
      '#ffdc96',
      '#140d03',
      '#4a3110',
      '#ffc857',
      '#ffb000',
      '#d98a1c',
      '#ff6b2c',
      '#ffd27a',
      '#7d5512',
      '#f0a848',
      '#ffe6b3',
    ],
  },
  phosphor: {
    id: 'phosphor',
    name: 'Green Phosphor',
    description: 'Monochrome green, like a 1980s workstation screen.',
    colors: [
      '#020a04',
      '#06160b',
      '#0e2e17',
      '#1f5c2f',
      '#4fa35f',
      '#c8ffc8',
      '#041309',
      '#165a2a',
      '#7dff8a',
      '#b6ff4d',
      '#5fd16e',
      '#e4ff5c',
      '#3dffb0',
      '#1d7a3f',
      '#9cff6b',
      '#48f5d0',
    ],
  },
  ice: {
    id: 'ice',
    name: 'Ice Lab',
    description: 'Cool blues and cyans with a dark slate board.',
    colors: [
      '#070b14',
      '#111a2c',
      '#22314f',
      '#4c6188',
      '#93a7c9',
      '#eef4ff',
      '#0d2233',
      '#1f4c6b',
      '#7cf0ff',
      '#ffd166',
      '#f4a259',
      '#ff5d73',
      '#5fa8ff',
      '#2f4bd1',
      '#c77dff',
      '#3ee6c4',
    ],
  },
  contrast: {
    id: 'contrast',
    name: 'High Contrast',
    description: 'Maximum contrast: pure black, pure white and bold signal colours.',
    colors: [
      '#000000',
      '#000000',
      '#1f1f1f',
      '#8a8a8a',
      '#d9d9d9',
      '#ffffff',
      '#001a0d',
      '#2e7d32',
      '#00ff44',
      '#ffd400',
      '#ff8c00',
      '#ff2a2a',
      '#29b6ff',
      '#3d5afe',
      '#ff4dff',
      '#00ffe1',
    ],
  },
};

export const THEME_IDS = Object.keys(THEMES) as ThemeId[];

/** Parse `#rrggbb` into `[r, g, b]` (0–255). */
export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`Not a #rrggbb colour: ${hex}`);
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

/** WCAG relative luminance of a `#rrggbb` colour. */
export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colours (1–21). */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** `rgba()` string for a palette colour with alpha, handy for canvas glows. */
export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
