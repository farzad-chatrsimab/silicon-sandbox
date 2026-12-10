/**
 * The Field Guide window inside the sandbox: which entry it shows, and the trail of
 * entries visited (for its Back button). The guide page at `#/guide` uses the router
 * instead.
 */
class FieldGuideWindow {
  isOpen = $state(false);
  /** The entry on show, or null for the guide's front page. */
  id = $state<string | null>(null);
  trail = $state<(string | null)[]>([]);

  /** Open the guide, at an entry or at its front page. */
  open(id: string | null = null): void {
    if (this.isOpen && this.id !== id) this.trail = [...this.trail, this.id];
    else if (!this.isOpen) this.trail = [];
    this.id = id;
    this.isOpen = true;
  }

  /** Follow a link inside the guide. */
  go(id: string | null): void {
    if (id === this.id) return;
    this.trail = [...this.trail, this.id];
    this.id = id;
  }

  back(): void {
    if (!this.trail.length) return;
    this.id = this.trail[this.trail.length - 1] ?? null;
    this.trail = this.trail.slice(0, -1);
  }

  close(): void {
    this.isOpen = false;
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open(this.id);
  }
}

export const fieldGuide = new FieldGuideWindow();
