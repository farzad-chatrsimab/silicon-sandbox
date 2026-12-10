/** Short messages that pop up and fade away ("Saved!", "Link copied"). */
import type { IconName } from '../../assets/icons';

export type ToastKind = 'info' | 'ok' | 'warn' | 'error' | 'discovery';

/** A button on a toast, like "Undo". */
export interface ToastAction {
  label: string;
  run: () => void;
}

export interface Toast {
  id: number;
  text: string;
  kind: ToastKind;
  action?: ToastAction;
  /** A heading over the text (discoveries). */
  title?: string;
  icon?: IconName;
}

/** Extras for a toast: a heading and an icon of its own. */
export interface ToastLook {
  title?: string;
  icon?: IconName;
}

class Toasts {
  list = $state<Toast[]>([]);
  private next = 1;

  show(text: string, kind: ToastKind = 'info', ms = 3500, action?: ToastAction, look?: ToastLook): void {
    const t: Toast = { id: this.next++, text, kind, ...(action ? { action } : {}), ...look };
    this.list = [...this.list.slice(-3), t];
    setTimeout(() => this.dismiss(t.id), ms);
  }

  dismiss(id: number): void {
    this.list = this.list.filter((t) => t.id !== id);
  }
}

export const toasts = new Toasts();
export const toast = (text: string, kind: ToastKind = 'info', ms?: number, action?: ToastAction) =>
  toasts.show(text, kind, ms, action);
