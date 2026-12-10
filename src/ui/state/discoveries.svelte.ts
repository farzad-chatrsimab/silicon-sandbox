/**
 * Discoveries you have made (see `content/discoveries.ts`), kept in localStorage. Finding
 * one pops up a badge (unless that's switched off in Settings) and plays a little sound;
 * nothing ever waits on them.
 */
import { sfx } from '../../audio/sfx';
import { DISCOVERIES, discovery } from '../../content/discoveries';
import { fieldGuide } from './fieldGuide.svelte';
import { settings } from './settings.svelte';
import { toasts } from './toast.svelte';

export const DISCOVERIES_KEY = 'silicon-sandbox:discoveries';

/** Stored discoveries: known ids with the time they were found, anything else dropped. */
export function sanitizeFound(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, at] of Object.entries(raw as Record<string, unknown>))
    if (discovery(id) && typeof at === 'number' && Number.isFinite(at)) out[id] = at;
  return out;
}

function load(): Record<string, number> {
  try {
    return sanitizeFound(JSON.parse(localStorage.getItem(DISCOVERIES_KEY) ?? '{}'));
  } catch {
    return {};
  }
}

class Discoveries {
  /** Discovery id → when it was found (ms since 1970). */
  found = $state<Record<string, number>>(typeof localStorage === 'undefined' ? {} : load());

  readonly total = DISCOVERIES.length;

  get count(): number {
    return Object.keys(this.found).length;
  }

  has(id: string): boolean {
    return this.found[id] !== undefined;
  }

  /** Record a discovery (once) and tell the user about it. */
  discover(id: string): void {
    if (this.has(id)) return;
    const d = discovery(id);
    if (!d) return;
    this.found = { ...this.found, [id]: Date.now() };
    this.save();
    if (!settings.data.discoveries) return;
    sfx.play('discovery');
    const guide = d.guide;
    toasts.show(
      d.text,
      'discovery',
      8000,
      guide ? { label: 'Read up', run: () => fieldGuide.open(guide) } : undefined,
      { title: `Discovery: ${d.title}`, icon: d.icon },
    );
  }

  /** Start collecting again from nothing. */
  forget(): void {
    this.found = {};
    this.save();
  }

  private save(): void {
    try {
      localStorage.setItem(DISCOVERIES_KEY, JSON.stringify(this.found));
    } catch {
      // Private mode or a full disk: discoveries simply don't last.
    }
  }
}

export const discoveries = new Discoveries();
