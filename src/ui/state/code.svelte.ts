/**
 * The code editor's state outside the editor itself: which memory chip it edits, and
 * unsaved text for each one, so switching chips (or closing the dock) loses nothing.
 */
import { dock } from './dock.svelte';
import { scopeKey } from './debug.svelte';

class CodeState {
  /** The memory part asked for (id on the level being edited). */
  wanted = $state<string | null>(null);
  /** Text not loaded into its chip yet, by level and part. */
  private drafts = new Map<string, string>();

  /** Open the editor on a ROM or RAM. */
  edit(partId: string): void {
    this.wanted = partId;
    dock.show('code');
  }

  draft(partId: string): string | undefined {
    return this.drafts.get(`${scopeKey()}:${partId}`);
  }

  keep(partId: string, text: string | null): void {
    const key = `${scopeKey()}:${partId}`;
    if (text === null) this.drafts.delete(key);
    else this.drafts.set(key, text);
  }

  forget(): void {
    this.drafts.clear();
    this.wanted = null;
  }
}

export const code = new CodeState();
