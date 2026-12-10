import { THEME_IDS, type ThemeId } from '../../styles/palette';

export type NumberFormat = 'hex' | 'bin' | 'dec';
export type MotionPref = 'system' | 'reduce' | 'full';

/** Everything the user can change in Settings. Persisted in localStorage. */
export interface SettingsData {
  sound: boolean;
  /** Tick along with slow clocks while the machine runs. */
  clockTicks: boolean;
  volume: number;
  crt: boolean;
  motion: MotionPref;
  numberFormat: NumberFormat;
  theme: ThemeId;
  showBoot: boolean;
  narration: boolean;
  /** Pop up a badge when you discover something new. */
  discoveries: boolean;
  minimap: boolean;
  snap: boolean;
  packets: boolean;
  wireStyle: 'auto' | 'freehand';
}

export const DEFAULT_SETTINGS: SettingsData = {
  sound: true,
  clockTicks: true,
  volume: 0.6,
  crt: true,
  motion: 'system',
  numberFormat: 'hex',
  theme: 'classic',
  showBoot: true,
  narration: false,
  discoveries: true,
  minimap: true,
  snap: true,
  packets: true,
  wireStyle: 'auto',
};

export const SETTINGS_KEY = 'silicon-sandbox:settings:v1';

/** Merge untrusted stored data over the defaults, dropping anything malformed. */
export function sanitizeSettings(raw: unknown): SettingsData {
  const out: SettingsData = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>;
  const bool = (k: keyof SettingsData) => {
    if (typeof r[k] === 'boolean') (out as unknown as Record<string, unknown>)[k] = r[k];
  };
  (
    [
      'sound',
      'clockTicks',
      'crt',
      'showBoot',
      'narration',
      'discoveries',
      'minimap',
      'snap',
      'packets',
    ] as const
  ).forEach(bool);
  if (typeof r.volume === 'number' && Number.isFinite(r.volume)) {
    out.volume = Math.min(1, Math.max(0, r.volume));
  }
  if (r.motion === 'system' || r.motion === 'reduce' || r.motion === 'full') out.motion = r.motion;
  if (r.numberFormat === 'hex' || r.numberFormat === 'bin' || r.numberFormat === 'dec') {
    out.numberFormat = r.numberFormat;
  }
  if (typeof r.theme === 'string' && (THEME_IDS as string[]).includes(r.theme))
    out.theme = r.theme as ThemeId;
  if (r.wireStyle === 'auto' || r.wireStyle === 'freehand') out.wireStyle = r.wireStyle;
  return out;
}
