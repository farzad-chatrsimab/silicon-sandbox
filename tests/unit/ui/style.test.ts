import { describe, expect, it } from 'vitest';
import { ADVANCE, glyph, textBitmap, textWidth } from '../../../src/assets/font3x5';
import { ICONS, bitmapToPath } from '../../../src/assets/icons';
import { SLOT, THEMES, THEME_IDS, contrastRatio, hexToRgb } from '../../../src/styles/palette';
import { cssVariables } from '../../../src/styles/tokens';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../../../src/ui/state/settings-data';
import { fmt, fmtHz, fmtPrefixed } from '../../../src/ui/format';

describe('palette', () => {
  it('every theme has exactly 16 valid colours', () => {
    for (const id of THEME_IDS) {
      expect(THEMES[id].colors).toHaveLength(16);
      THEMES[id].colors.forEach((c) => expect(() => hexToRgb(c)).not.toThrow());
    }
  });

  it('keeps body text readable on panels in every theme (WCAG AA)', () => {
    for (const id of THEME_IDS) {
      const c = THEMES[id].colors;
      expect(contrastRatio(c[SLOT.BONE]!, c[SLOT.INK]!)).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(c[SLOT.FOG]!, c[SLOT.INK]!)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c[SLOT.AMBER]!, c[SLOT.INK]!)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps coloured messages readable on the background and panels in every theme', () => {
    // Errors, warnings, info and success text, and the accent colour, on both backdrops.
    const ink = [SLOT.BONE, SLOT.FOG, SLOT.AMBER, SLOT.LIME, SLOT.BRICK, SLOT.SKY, SLOT.COPPER];
    for (const id of THEME_IDS) {
      const c = THEMES[id].colors;
      for (const fg of ink)
        for (const bg of [SLOT.VOID, SLOT.INK])
          expect(contrastRatio(c[fg]!, c[bg]!), `${id}: c${fg} on c${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps dark button text readable on every coloured button', () => {
    for (const id of THEME_IDS) {
      const c = THEMES[id].colors;
      for (const fill of [SLOT.AMBER, SLOT.LIME, SLOT.BRICK, SLOT.SKY, SLOT.FOG])
        expect(contrastRatio(c[SLOT.VOID]!, c[fill]!), `${id}: c0 on c${fill}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('exposes CSS variables for slots, UI roles and signals', () => {
    const vars = cssVariables(THEMES.classic.colors);
    expect(vars['--c0']).toBe(THEMES.classic.colors[0]);
    expect(vars['--ui-text']).toBe(`var(--c${SLOT.BONE})`);
    expect(vars['--ui-panel-hi']).toBe(`var(--c${SLOT.SLATE})`);
    expect(vars['--sig-addr']).toBe(`var(--c${SLOT.SKY})`);
  });
});

describe('pixel assets', () => {
  it('icons are 12x12', () => {
    for (const [name, rows] of Object.entries(ICONS)) {
      expect(rows, name).toHaveLength(12);
      rows.forEach((r) => expect(r.length, name).toBe(12));
    }
  });

  it('turns bitmaps into run-length rectangles', () => {
    expect(bitmapToPath(['.##.', '#..#'])).toBe('M1 0h2v1h-2zM0 1h1v1h-1zM3 1h1v1h-1z');
  });

  it('renders the 3x5 font', () => {
    expect(glyph('a')).toEqual(glyph('A'));
    expect(textWidth('AB')).toBe(ADVANCE * 2 - 1);
    expect(textBitmap('1')).toEqual(['.#.', '##.', '.#.', '.#.', '###']);
  });
});

describe('settings', () => {
  it('falls back to defaults for junk', () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings('nope')).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps valid values and clamps volume', () => {
    const s = sanitizeSettings({ sound: false, volume: 7, theme: 'amber', numberFormat: 'bin', motion: 'x' });
    expect(s.sound).toBe(false);
    expect(s.volume).toBe(1);
    expect(s.theme).toBe('amber');
    expect(s.numberFormat).toBe('bin');
    expect(s.motion).toBe(DEFAULT_SETTINGS.motion);
  });
});

describe('number formatting', () => {
  it('formats bytes in hex, binary and decimal', () => {
    expect(fmt(42, 'hex')).toBe('2A');
    expect(fmt(42, 'bin')).toBe('0010 1010');
    expect(fmt(42, 'dec')).toBe('42');
    expect(fmt(0x1ff, 'hex')).toBe('FF');
    expect(fmtPrefixed(5, 'hex')).toBe('0x05');
    expect(fmtPrefixed(5, 'bin')).toBe('0b00000101');
  });

  it('formats frequencies', () => {
    expect(fmtHz(1)).toBe('1 Hz');
    expect(fmtHz(2500)).toBe('2.5 kHz');
    expect(fmtHz(1_000_000)).toBe('1 MHz');
    expect(fmtHz(Infinity)).toBe('turbo');
  });
});
