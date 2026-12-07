/**
 * A tiny seeded pseudo-random generator (mulberry32). Faults, brownouts and
 * overclocking glitches all draw from it, so a run can be replayed exactly:
 * same board + same seed + same inputs = same chaos.
 */
export class Rng {
  constructor(public state = 0x5eed_1234) {}

  /** Uniform float in [0, 1). */
  next(): number {
    let t = (this.state = (this.state + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Integer in [0, n). */
  int(n: number): number {
    return Math.floor(this.next() * n);
  }

  chance(p: number): boolean {
    return p > 0 && this.next() < p;
  }
}
