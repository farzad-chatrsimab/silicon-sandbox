/**
 * The tool dock under the board: the code editor, the logic analyzer, the debugger and
 * the problems list. Which tab is open and how tall it is are remembered.
 */
export type DockTab = 'code' | 'analyzer' | 'debug' | 'problems';

const KEY = 'silicon-sandbox:dock';
const TABS: DockTab[] = ['code', 'analyzer', 'debug', 'problems'];

interface Saved {
  open: boolean;
  tab: DockTab;
  height: number;
}

function load(): Saved {
  const fallback: Saved = { open: false, tab: 'code', height: 300 };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null;
    if (!raw) return fallback;
    return {
      open: raw.open === true,
      tab: TABS.includes(raw.tab as DockTab) ? (raw.tab as DockTab) : 'code',
      height: typeof raw.height === 'number' ? Math.max(160, Math.min(900, raw.height)) : 300,
    };
  } catch {
    return fallback;
  }
}

class Dock {
  open = $state(false);
  tab = $state<DockTab>('code');
  height = $state(300);

  constructor() {
    const s = typeof localStorage !== 'undefined' ? load() : null;
    if (s) {
      this.open = s.open;
      this.tab = s.tab;
      this.height = s.height;
    }
  }

  /** Open the dock on a tab (or close it if that tab is already showing). */
  toggle(tab: DockTab = this.tab): void {
    if (this.open && this.tab === tab) this.open = false;
    else this.show(tab);
    this.save();
  }

  show(tab: DockTab): void {
    this.tab = tab;
    this.open = true;
    this.save();
  }

  close(): void {
    this.open = false;
    this.save();
  }

  resize(height: number): void {
    this.height = Math.max(160, Math.min(900, Math.round(height)));
    this.save();
  }

  private save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify({ open: this.open, tab: this.tab, height: this.height }));
    } catch {
      // Private mode: the dock just forgets.
    }
  }
}

export const dock = new Dock();
