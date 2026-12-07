/**
 * A binary min-heap of timed events, ordered by (time, insertion order) so events at
 * the same instant run in the order they were scheduled (deterministic).
 *
 * Event objects are recycled through a small pool: a running computer schedules
 * millions of events per second, and allocating each one would keep the garbage
 * collector busy.
 */

export const EV_DRIVE = 0;
export const EV_TIMER = 1;
/** Re-resolve a net (after a stuck-at fault was added or removed). */
export const EV_RESOLVE = 2;

export type EventKind = typeof EV_DRIVE | typeof EV_TIMER | typeof EV_RESOLVE;

export interface SimEvent {
  time: number;
  seq: number;
  kind: EventKind;
  /** Driver slot (DRIVE), component index (TIMER) or net (RESOLVE). */
  target: number;
  /** Value bits (DRIVE) or timer tag (TIMER). */
  a: number;
  /** Unknown-bit mask (DRIVE). */
  x: number;
  /** Floating-bit mask (DRIVE). */
  z: number;
}

const POOL_LIMIT = 4096;

export class EventQueue {
  private heap: SimEvent[] = [];
  private pool: SimEvent[] = [];
  private seq = 0;

  get size(): number {
    return this.heap.length;
  }

  /** Sequence number the next event will get (saved in snapshots). */
  get nextSeq(): number {
    return this.seq;
  }

  clear(): void {
    for (const e of this.heap) this.recycle(e);
    this.heap.length = 0;
  }

  peekTime(): number {
    return this.heap.length ? this.heap[0]!.time : Infinity;
  }

  /** Kind of the next event, or -1 when the queue is empty. */
  peekKind(): number {
    return this.heap.length ? this.heap[0]!.kind : -1;
  }

  push(time: number, kind: EventKind, target: number, a = 0, x = 0, z = 0): void {
    const ev = this.pool.pop() ?? { time: 0, seq: 0, kind: EV_DRIVE, target: 0, a: 0, x: 0, z: 0 };
    ev.time = time;
    ev.seq = this.seq++;
    ev.kind = kind;
    ev.target = target;
    ev.a = a;
    ev.x = x;
    ev.z = z;
    this.insert(ev);
  }

  private insert(ev: SimEvent): void {
    const h = this.heap;
    h.push(ev);
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (less(h[p]!, ev)) break;
      h[i] = h[p]!;
      i = p;
    }
    h[i] = ev;
  }

  /** Remove and return the earliest event. Hand it back with {@link recycle} when done. */
  pop(): SimEvent | undefined {
    const h = this.heap;
    if (h.length === 0) return undefined;
    const top = h[0]!;
    const last = h.pop()!;
    if (h.length > 0) {
      let i = 0;
      const n = h.length;
      while (true) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        const c = r < n && less(h[r]!, h[l]!) ? r : l;
        if (less(last, h[c]!)) break;
        h[i] = h[c]!;
        i = c;
      }
      h[i] = last;
    }
    return top;
  }

  recycle(ev: SimEvent): void {
    if (this.pool.length < POOL_LIMIT) this.pool.push(ev);
  }

  /** Remove every event matching a predicate. */
  removeWhere(pred: (e: SimEvent) => boolean): void {
    const keep = this.heap.filter((e) => !pred(e));
    this.heap = [];
    keep.sort((p, q) => p.time - q.time || p.seq - q.seq);
    for (const e of keep) this.heap.push(e);
  }

  /** Copies of all pending events in firing order (for snapshots and debugging). */
  toArray(): SimEvent[] {
    return this.heap.map((e) => ({ ...e })).sort((p, q) => p.time - q.time || p.seq - q.seq);
  }

  /** Replace the queue with saved events (snapshot restore). */
  load(events: readonly SimEvent[], nextSeq: number): void {
    this.clear();
    for (const e of events) this.insert({ ...e });
    this.seq = nextSeq;
  }
}

function less(p: SimEvent, q: SimEvent): boolean {
  return p.time < q.time || (p.time === q.time && p.seq < q.seq);
}
