/**
 * Storage: a slow "disk" of 16 blocks × 16 bytes that keeps its contents with the
 * power off (they are saved with the board).
 *
 *   BLOCK (0)   choose a block 0–15; the disk then needs time to seek
 *   OFFSET (1)  byte within the block 0–15
 *   DATA (2)    read / write the byte at BLOCK:OFFSET, then OFFSET moves on by one
 *   STATUS (3)  0x80 while seeking (busy), 0x01 when ready
 */
import type { BusDevice } from '../bus';
import { decodeHex } from '../hex';
import { hx, PartRuntime, propNum, propStr, type Ctx } from '../runtime/base';
import type { Props } from '../types';
import type { StorageView } from '../views';

export const STORAGE_BYTES = 256;

interface StorageState {
  data: Uint8Array;
  block: number;
  offset: number;
  readyAt: number;
  reads: number;
  writes: number;
}

export class Storage extends PartRuntime implements BusDevice {
  data = new Uint8Array(STORAGE_BYTES);
  block = 0;
  offset = 0;
  readyAt = 0;
  reads = 0;
  writes = 0;
  /** Contents changed since the board last saved them. */
  dirty = false;

  constructor(id: string, name: string, ctx: Ctx, props: Props) {
    super(id, 'storage', name, ctx, props);
    this.data.set(decodeHex(propStr(props, 'data', ''), STORAGE_BYTES));
  }

  private get latencyTicks(): number {
    return propNum(this.props, 'latencyUs', 5000, 0, 1_000_000) * 1000;
  }

  get busy(): boolean {
    return this.ctx.sim.now < this.readyAt;
  }

  protected override powerOn(): void {
    this.block = 0;
    this.offset = 0;
    this.readyAt = this.ctx.sim.now + this.latencyTicks;
  }

  override reset(): void {
    this.block = 0;
    this.offset = 0;
    this.touch();
  }

  read(offset: number): number {
    switch (offset) {
      case 0:
        return this.block;
      case 1:
        return this.offset;
      case 2: {
        if (this.busy) {
          this.ctx.diag('storage-busy', 'warning', [this.id], () => ({
            title: 'Read from a busy disk',
            detail: `The program read DATA while ${this.name} was still seeking, so it got 0xFF instead of real data. Disks are slow: wait until STATUS says ready (0x01).`,
            fix: 'Poll STATUS in a loop before reading DATA.',
          }));
          return 0xff;
        }
        const v = this.data[this.block * 16 + this.offset]!;
        this.offset = (this.offset + 1) & 15;
        this.reads++;
        this.touch();
        return v;
      }
      default:
        return this.busy ? 0x80 : 0x01;
    }
  }

  write(offset: number, v: number): void {
    switch (offset) {
      case 0:
        this.block = v & 15;
        this.offset = 0;
        this.readyAt = this.ctx.sim.now + this.latencyTicks;
        break;
      case 1:
        this.offset = v & 15;
        break;
      case 2:
        if (this.busy) {
          this.ctx.diag('storage-busy-write', 'warning', [this.id], () => ({
            title: 'Write to a busy disk was lost',
            detail: `The program wrote ${hx(v)} to DATA while ${this.name} was still seeking, so the byte was never stored.`,
            fix: 'Poll STATUS in a loop before writing DATA.',
          }));
          return;
        }
        this.data[this.block * 16 + this.offset] = v & 0xff;
        this.offset = (this.offset + 1) & 15;
        this.writes++;
        this.dirty = true;
        break;
      default:
        return;
    }
    this.touch();
  }

  override updateProps(props: Props): boolean {
    this.props = props;
    this.touch();
    return true;
  }

  getState(): StorageState {
    return {
      data: this.data.slice(),
      block: this.block,
      offset: this.offset,
      readyAt: this.readyAt,
      reads: this.reads,
      writes: this.writes,
    };
  }
  setState(raw: unknown): void {
    const s = raw as StorageState;
    this.data.set(s.data);
    this.block = s.block;
    this.offset = s.offset;
    this.readyAt = s.readyAt;
    this.reads = s.reads;
    this.writes = s.writes;
    this.touch();
  }
  view(): StorageView {
    return {
      kind: 'storage',
      powered: this.powered,
      block: this.block,
      offset: this.offset,
      busy: this.busy,
      bytes: this.data.slice(),
      reads: this.reads,
      writes: this.writes,
    };
  }
}
