/**
 * The logic analyzer's recording: which wires it listens to (channels) and every change
 * of their values, with exact simulated times, as the machine reports them. The panel
 * draws these as waveforms; rewinding the machine rewinds the recording too.
 */
import { untrack } from 'svelte';
import type { MachineFrame } from '../../engine';
import { doc } from './doc.svelte';
import { sim } from './sim.svelte';

export interface Channel {
  id: string;
  /** `part:port` on the running board (flattened inside chips). */
  port: string;
  name: string;
  /** Palette index. */
  color: number;
}

/** The changes of one channel: parallel arrays, oldest first. */
export interface Track {
  t: number[];
  v: number[];
  /** Unknown bits. */
  x: number[];
  /** Floating bits. */
  z: number[];
}

/** Most changes kept per channel; older ones are dropped in halves. */
const MAX_POINTS = 20_000;
const COLORS = [12, 9, 11, 13, 15, 10, 14, 7];
export const MAX_CHANNELS = 8;

let nextId = 1;

class Analyzer {
  channels = $state.raw<Channel[]>([]);
  /** Recording (false = paused: what was recorded stays, nothing new arrives). */
  recording = $state(true);
  /** Bumped whenever new samples arrive (the panel redraws). */
  version = $state(0);
  /** Time span the recording covers (ticks). */
  from = $state(0);
  to = $state(0);

  /** One track per channel (same order). Not reactive: read it when `version` changes. */
  tracks: Track[] = [];
  /** Spans where too much happened to record it all: [from, to]. */
  gaps: [number, number][] = [];
  private traceId = 0;
  private stopEffects: (() => void) | null = null;

  /** Collect samples from the machine's frames. Safe to call twice. */
  start(): void {
    if (this.stopEffects) return;
    sim.frameHooks.add((f, full) => this.ingest(f, full));
    this.stopEffects = $effect.root(() => {
      // Another board: start over (untracked: clearing reads what it writes).
      $effect(() => {
        void doc.loads;
        untrack(() => {
          this.channels = [];
          this.clear();
          this.send();
        });
      });
    });
  }

  has(port: string): boolean {
    return this.channels.some((c) => c.port === port);
  }

  add(port: string, name: string): boolean {
    if (this.has(port)) return true;
    if (this.channels.length >= MAX_CHANNELS) return false;
    const used = new Set(this.channels.map((c) => c.color));
    const color = COLORS.find((c) => !used.has(c)) ?? COLORS[this.channels.length % COLORS.length]!;
    this.channels = [...this.channels, { id: `ch${nextId++}`, port, name, color }];
    this.tracks.push(emptyTrack());
    this.send();
    return true;
  }

  remove(id: string): void {
    const i = this.channels.findIndex((c) => c.id === id);
    if (i < 0) return;
    this.channels = this.channels.filter((c) => c.id !== id);
    this.tracks.splice(i, 1);
    this.send();
    this.version++;
  }

  rename(id: string, name: string): void {
    this.channels = this.channels.map((c) => (c.id === id ? { ...c, name } : c));
  }

  move(id: string, by: -1 | 1): void {
    const i = this.channels.findIndex((c) => c.id === id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= this.channels.length) return;
    const list = this.channels.slice();
    [list[i], list[j]] = [list[j]!, list[i]!];
    [this.tracks[i], this.tracks[j]] = [this.tracks[j]!, this.tracks[i]!];
    this.channels = list;
    this.send();
    this.version++;
  }

  setRecording(on: boolean): void {
    this.recording = on;
    this.send();
  }

  /** Forget everything recorded (the channels stay). */
  clear(): void {
    this.tracks = this.channels.map(() => emptyTrack());
    this.gaps = [];
    this.from = sim.time;
    this.to = sim.time;
    this.version++;
    // Ask again for where every channel is now.
    if (this.channels.length && this.recording) this.send();
  }

  /** Tell the machine what to record. Each request gets a new id, so old samples are ignored. */
  private send(): void {
    this.traceId++;
    const ports = this.recording ? this.channels.map((c) => c.port) : [];
    sim.send({ type: 'trace', ports, id: this.traceId });
  }

  private ingest(f: MachineFrame, full: boolean): void {
    // Rewound (or powered off and on): the recording after that moment never happened.
    if (f.time < this.to) this.cut(f.time);
    if (full && !f.trace) {
      this.to = Math.max(this.to, f.time);
      return;
    }
    if (!this.recording || f.traceId !== this.traceId) return;
    const tr = f.trace;
    if (tr) {
      for (let i = 0; i < tr.length; i += 5) {
        const track = this.tracks[tr[i]!];
        if (!track) continue;
        const t = tr[i + 1]!;
        const n = track.t.length;
        // Same time as the last change: it replaces it (only the settled value counts).
        if (n && track.t[n - 1] === t) {
          track.v[n - 1] = tr[i + 2]!;
          track.x[n - 1] = tr[i + 3]!;
          track.z[n - 1] = tr[i + 4]!;
          continue;
        }
        // Nothing changed after all.
        if (n && track.v[n - 1] === tr[i + 2] && track.x[n - 1] === tr[i + 3] && track.z[n - 1] === tr[i + 4])
          continue;
        track.t.push(t);
        track.v.push(tr[i + 2]!);
        track.x.push(tr[i + 3]!);
        track.z.push(tr[i + 4]!);
        if (track.t.length > MAX_POINTS) trim(track, MAX_POINTS / 2);
      }
      if (!this.tracks.some((t) => t.t.length)) this.from = f.time;
      else this.from = Math.min(...this.tracks.filter((t) => t.t.length).map((t) => t.t[0]!));
    }
    if (f.traceGap >= 0) this.gaps.push([f.traceGap, f.time]);
    if (this.gaps.length > 64) this.gaps.splice(0, this.gaps.length - 64);
    this.to = Math.max(this.to, f.time);
    this.version++;
  }

  /** Forget everything recorded after `time`. */
  private cut(time: number): void {
    for (const track of this.tracks) {
      let n = track.t.length;
      while (n > 0 && track.t[n - 1]! > time) n--;
      track.t.length = track.v.length = track.x.length = track.z.length = n;
    }
    this.gaps = this.gaps.filter(([a]) => a <= time).map(([a, b]) => [a, Math.min(b, time)]);
    this.to = time;
    if (this.from > time) this.from = time;
    this.version++;
  }

  /** A channel's value at a moment: the last change at or before it. */
  valueAt(index: number, time: number): { v: number; x: number; z: number } | null {
    const track = this.tracks[index];
    if (!track || !track.t.length || track.t[0]! > time) return null;
    let lo = 0;
    let hi = track.t.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (track.t[mid]! <= time) lo = mid;
      else hi = mid - 1;
    }
    return { v: track.v[lo]!, x: track.x[lo]!, z: track.z[lo]! };
  }
}

function emptyTrack(): Track {
  return { t: [], v: [], x: [], z: [] };
}

function trim(track: Track, keep: number): void {
  const drop = track.t.length - keep;
  track.t.splice(0, drop);
  track.v.splice(0, drop);
  track.x.splice(0, drop);
  track.z.splice(0, drop);
}

export const analyzer = new Analyzer();
