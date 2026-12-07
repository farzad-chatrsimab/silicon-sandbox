/**
 * A direct-mapped, write-through cache. It sits on the CPU's bus like a memory chip
 * (answering its address range) and is itself a bus master on a second, slower bus
 * (A2 / D2 / C2) where the real memory lives.
 *
 * A hit is answered at once. A miss costs wait states while the whole line is fetched
 * from slow memory. Writes go straight through to memory (and update the line if cached).
 */
import type { BusDevice, BusFabric, BusMaster } from '../bus';
import { PartRuntime, propNum, type Ctx } from '../runtime/base';
import type { Props } from '../types';
import type { CacheView } from '../views';

interface CacheState {
  tags: number[];
  data: Uint8Array;
  hits: number;
  misses: number;
  lastHit: boolean | null;
  lastLine: number;
}

export class Cache extends PartRuntime implements BusDevice {
  readonly lines: number;
  readonly lineSize: number;
  readonly base: number;
  tags: number[];
  data: Uint8Array;
  hits = 0;
  misses = 0;
  lastHit: boolean | null = null;
  lastLine = -1;

  constructor(
    id: string,
    name: string,
    ctx: Ctx,
    props: Props,
    /** The cache's own master port on the slow bus. */
    readonly master: BusMaster,
  ) {
    super(id, 'cache', name, ctx, props);
    this.lines = pick(propNum(props, 'lines', 8), [2, 4, 8, 16], 8);
    this.lineSize = pick(propNum(props, 'lineSize', 4), [1, 2, 4, 8], 4);
    this.base = propNum(props, 'base', 0, 0, 255);
    this.tags = new Array<number>(this.lines).fill(-1);
    this.data = new Uint8Array(this.lines * this.lineSize);
  }

  private get fabric(): BusFabric {
    return this.ctx.fabric;
  }

  protected override powerOn(): void {
    this.flush();
    this.hits = this.misses = 0;
  }
  protected override powerOff(): void {
    this.flush();
  }
  override reset(): void {
    this.flush();
    this.touch();
  }

  flush(): void {
    this.tags.fill(-1);
    this.data.fill(0);
    this.lastHit = null;
    this.lastLine = -1;
  }

  override updateProps(props: Props): boolean {
    if (
      propNum(props, 'lines', 8) !== propNum(this.props, 'lines', 8) ||
      propNum(props, 'lineSize', 4) !== propNum(this.props, 'lineSize', 4) ||
      propNum(props, 'base', 0) !== propNum(this.props, 'base', 0)
    ) {
      return false;
    }
    this.props = props;
    this.touch();
    return true;
  }

  private locate(offset: number): { addr: number; tag: number; line: number } {
    const addr = (this.base + offset) & 0xff;
    const tag = Math.floor(addr / this.lineSize);
    return { addr, tag, line: tag % this.lines };
  }

  isHit(offset: number): boolean {
    const { tag, line } = this.locate(offset);
    return this.tags[line] === tag;
  }

  waitStates(offset: number, write: boolean): number {
    const { addr } = this.locate(offset);
    if (write) return this.fabric.waitStates(this.master, 'mem', addr, true);
    if (this.isHit(offset)) return 0;
    const start = addr - (addr % this.lineSize);
    let w = 0;
    for (let k = 0; k < this.lineSize; k++)
      w += 1 + this.fabric.waitStates(this.master, 'mem', (start + k) & 0xff, false);
    return w;
  }

  read(offset: number): number {
    const { addr, tag, line } = this.locate(offset);
    this.lastLine = line;
    if (this.tags[line] === tag) {
      this.hits++;
      this.lastHit = true;
    } else {
      this.misses++;
      this.lastHit = false;
      const start = addr - (addr % this.lineSize);
      for (let k = 0; k < this.lineSize; k++) {
        this.data[line * this.lineSize + k] = this.fabric.read(this.master, 'mem', (start + k) & 0xff);
      }
      this.tags[line] = tag;
    }
    this.touch();
    return this.data[line * this.lineSize + (addr % this.lineSize)]!;
  }

  write(offset: number, v: number): void {
    const { addr, tag, line } = this.locate(offset);
    if (this.tags[line] === tag) this.data[line * this.lineSize + (addr % this.lineSize)] = v & 0xff;
    this.fabric.write(this.master, 'mem', addr, v);
    this.touch();
  }

  getState(): CacheState {
    return {
      tags: this.tags.slice(),
      data: this.data.slice(),
      hits: this.hits,
      misses: this.misses,
      lastHit: this.lastHit,
      lastLine: this.lastLine,
    };
  }
  setState(raw: unknown): void {
    const s = raw as CacheState;
    if (s.tags.length === this.tags.length && s.data.length === this.data.length) {
      this.tags = s.tags.slice();
      this.data.set(s.data);
    } else {
      this.flush();
    }
    this.hits = s.hits;
    this.misses = s.misses;
    this.lastHit = s.lastHit;
    this.lastLine = s.lastLine;
    this.touch();
  }
  view(): CacheView {
    return {
      kind: 'cache',
      powered: this.powered,
      tags: this.tags.slice(),
      data: this.data.slice(),
      lineSize: this.lineSize,
      hits: this.hits,
      misses: this.misses,
      lastHit: this.lastHit,
      lastLine: this.lastLine,
    };
  }
}

function pick(v: number, allowed: number[], fallback: number): number {
  return allowed.includes(v) ? v : fallback;
}
