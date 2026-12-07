/** RAM and ROM: rows of bytes on the bus. */
import type { BusDevice } from '../bus';
import { decodeHex } from '../hex';
import { hx, PartRuntime, propNum, propStr, type Ctx } from '../runtime/base';
import type { Props } from '../types';
import type { MemoryView } from '../views';

interface MemoryState {
  bytes: Uint8Array;
  lastRead: number;
  lastWrite: number;
  reads: number;
  writes: number;
}

export class Memory extends PartRuntime implements BusDevice {
  bytes: Uint8Array;
  readonly readOnly: boolean;
  lastRead = -1;
  lastWrite = -1;
  reads = 0;
  writes = 0;

  constructor(id: string, type: 'ram' | 'rom', name: string, ctx: Ctx, props: Props) {
    super(id, type, name, ctx, props);
    this.readOnly = type === 'rom';
    this.bytes = new Uint8Array(propNum(props, 'size', type === 'rom' ? 128 : 112, 1, 256));
    // ROM contents exist even without power.
    if (this.readOnly) this.loadImage();
  }

  get size(): number {
    return this.bytes.length;
  }

  /** Copy the `data` property (hex) into memory. */
  private loadImage(): void {
    const img = decodeHex(propStr(this.props, 'data', ''));
    this.bytes.set(img.subarray(0, this.bytes.length));
  }

  protected override powerOn(): void {
    if (this.readOnly) {
      this.bytes.fill(0);
      this.loadImage();
    } else {
      if (propStr(this.props, 'fill', 'zero') === 'random') {
        for (let i = 0; i < this.bytes.length; i++) this.bytes[i] = this.ctx.rng.int(256);
      } else {
        this.bytes.fill(0);
      }
      this.loadImage();
    }
    this.lastRead = this.lastWrite = -1;
    this.reads = this.writes = 0;
  }

  protected override powerOff(): void {
    // RAM forgets everything the moment power goes away. ROM keeps its program.
    if (!this.readOnly) this.bytes.fill(0);
    this.lastRead = this.lastWrite = -1;
  }

  override updateProps(props: Props): boolean {
    const oldSize = propNum(this.props, 'size', 0);
    if (propNum(props, 'size', 0) !== oldSize) return false;
    const dataChanged = propStr(props, 'data', '') !== propStr(this.props, 'data', '');
    this.props = props;
    if (dataChanged && this.readOnly) {
      this.bytes.fill(0);
      this.loadImage();
    }
    this.touch();
    return true;
  }

  read(offset: number): number {
    this.reads++;
    this.lastRead = offset;
    this.touch();
    return this.bytes[offset] ?? 0xff;
  }

  write(offset: number, value: number): void {
    if (this.readOnly) {
      const base = propNum(this.props, 'base', 0);
      this.ctx.diag('rom-write', 'info', [this.id], () => ({
        title: `Tried to write to ${this.name}`,
        detail: `The program wrote ${hx(value)} to address ${hx(base + offset)}, which belongs to ${this.name}. ROM is read-only, so nothing changed.`,
        fix: 'Variables need RAM. Use an address in a RAM chip instead.',
      }));
      return;
    }
    this.writes++;
    this.lastWrite = offset;
    this.bytes[offset] = value & 0xff;
    this.touch();
  }

  waitStates(): number {
    return propNum(this.props, 'waits', 0, 0, 64);
  }

  /** Debugger access (memory viewer, assembler "load"): ignores read-only. */
  poke(offset: number, value: number): void {
    if (offset < 0 || offset >= this.bytes.length) return;
    this.bytes[offset] = value & 0xff;
    this.lastWrite = offset;
    this.touch();
  }

  peek(offset: number): number {
    return this.bytes[offset] ?? 0;
  }

  getState(): MemoryState {
    return {
      bytes: this.bytes.slice(),
      lastRead: this.lastRead,
      lastWrite: this.lastWrite,
      reads: this.reads,
      writes: this.writes,
    };
  }

  setState(raw: unknown): void {
    const s = raw as MemoryState;
    this.bytes.fill(0);
    this.bytes.set(s.bytes.subarray(0, this.bytes.length));
    this.lastRead = s.lastRead;
    this.lastWrite = s.lastWrite;
    this.reads = s.reads;
    this.writes = s.writes;
    this.touch();
  }

  view(): MemoryView {
    return {
      kind: 'memory',
      powered: this.powered,
      bytes: this.bytes.slice(),
      readOnly: this.readOnly,
      lastRead: this.lastRead,
      lastWrite: this.lastWrite,
      reads: this.reads,
      writes: this.writes,
    };
  }
}
