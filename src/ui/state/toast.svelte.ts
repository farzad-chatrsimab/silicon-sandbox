/** Short messages that pop up and fade away ("Saved!", "Link copied"). */

export type ToastKind = 'info' | 'ok' | 'warn' | 'error';

export interface Toast {
  id: number;
  text: string;
  kind: ToastKind;
}

class Toasts {
  list = $state<Toast[]>([]);
  private next = 1;

  show(text: string, kind: ToastKind = 'info', ms = 3500): void {
    const t = { id: this.next++, text, kind };
    this.list = [...this.list.slice(-3), t];
    setTimeout(() => this.dismiss(t.id), ms);
  }

  dismiss(id: number): void {
    this.list = this.list.filter((t) => t.id !== id);
  }
}

export const toasts = new Toasts();
export const toast = (text: string, kind: ToastKind = 'info', ms?: number) => toasts.show(text, kind, ms);
