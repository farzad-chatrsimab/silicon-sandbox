/** Simple I/O devices: LED row, 7-segment display, terminal, keyboard, switch bank, sound chip. */
import type { BusDevice } from '../bus';
import { PartRuntime, propNum, type Ctx } from '../runtime/base';
import type { LogicSim, SimComponent } from '../sim/logic';
import type { Props } from '../types';
import type { KeyboardView, LedsView, SevenSegView, SoundView, SwitchesView, TerminalView } from '../views';

// ------------------------------------------------------------------ LED row

/** Eight LEDs showing one byte. Its Q pins drive logic wires too (a GPIO port). */
export class Leds extends PartRuntime implements BusDevice {
  value = 0;
  constructor(
    id: string,
    name: string,
    ctx: Ctx,
    props: Props,
    /** Driver slots for Q0..Q7 (-1 when a pin is not wired). */
    private readonly qSlots: number[],
  ) {
    super(id, 'leds', name, ctx, props);
  }

  protected override powerOn(): void {
    this.value = 0;
    this.driveOutputs();
  }
  protected override powerOff(): void {
    this.value = 0;
    for (const s of this.qSlots) this.ctx.sim.release(s, 1);
  }
  override reset(): void {
    this.value = 0;
    this.driveOutputs();
    this.touch();
  }

  private driveOutputs(): void {
    this.qSlots.forEach((slot, bit) => this.ctx.sim.drive(slot, (this.value >> bit) & 1, 0, 0, 1));
  }

  read(): number {
    return this.value;
  }
  write(_o: number, v: number): void {
    this.value = v & 0xff;
    this.driveOutputs();
    this.touch();
  }
  getState(): number {
    return this.value;
  }
  setState(s: unknown): void {
    this.value = (s as number) & 0xff;
    this.touch();
  }
  override resume(): void {
    if (this.powered) this.driveOutputs();
  }
  view(): LedsView {
    return { kind: 'leds', powered: this.powered, value: this.value };
  }
}

// ------------------------------------------------------------------ 7-segment

export class SevenSeg extends PartRuntime implements BusDevice {
  value = 0;
  constructor(id: string, name: string, ctx: Ctx, props: Props) {
    super(id, 'sevenseg', name, ctx, props);
  }
  protected override powerOn(): void {
    this.value = 0;
  }
  override reset(): void {
    this.value = 0;
    this.touch();
  }
  read(): number {
    return this.value;
  }
  write(_o: number, v: number): void {
    this.value = v & 0xff;
    this.touch();
  }
  getState(): number {
    return this.value;
  }
  setState(s: unknown): void {
    this.value = (s as number) & 0xff;
    this.touch();
  }
  view(): SevenSegView {
    return { kind: 'sevenseg', powered: this.powered, value: this.value };
  }
}

// ------------------------------------------------------------------ terminal

export const TERM_COLS = 20;
export const TERM_ROWS = 8;

interface TerminalState {
  text: Uint8Array;
  cx: number;
  cy: number;
}

/**
 * A character screen. Write an ASCII code to CHAR and it appears at the cursor.
 * 10 (LF) = new line, 13 (CR) = back to column 0, 8 (BS) = backspace, 12 (FF) = clear.
 * Reading CHAR returns 1: the terminal is always ready.
 */
export class Terminal extends PartRuntime implements BusDevice {
  text = new Uint8Array(TERM_COLS * TERM_ROWS).fill(32);
  cx = 0;
  cy = 0;
  constructor(id: string, name: string, ctx: Ctx, props: Props) {
    super(id, 'terminal', name, ctx, props);
  }
  protected override powerOn(): void {
    this.clear();
  }
  protected override powerOff(): void {
    this.clear();
  }
  override reset(): void {
    this.clear();
    this.touch();
  }
  private clear(): void {
    this.text.fill(32);
    this.cx = 0;
    this.cy = 0;
  }
  private newline(): void {
    this.cx = 0;
    this.cy++;
    if (this.cy >= TERM_ROWS) {
      this.text.copyWithin(0, TERM_COLS);
      this.text.fill(32, (TERM_ROWS - 1) * TERM_COLS);
      this.cy = TERM_ROWS - 1;
    }
  }
  read(): number {
    return 1;
  }
  write(_o: number, v: number): void {
    v &= 0xff;
    if (v === 10) this.newline();
    else if (v === 13) this.cx = 0;
    else if (v === 12) this.clear();
    else if (v === 8) {
      if (this.cx > 0) this.cx--;
      this.text[this.cy * TERM_COLS + this.cx] = 32;
    } else {
      if (this.cx >= TERM_COLS) this.newline();
      this.text[this.cy * TERM_COLS + this.cx] = v;
      this.cx++;
    }
    this.touch();
  }
  /** The screen as lines of text (tests, accessibility). */
  lines(): string[] {
    const out: string[] = [];
    for (let r = 0; r < TERM_ROWS; r++) {
      out.push(String.fromCharCode(...this.text.subarray(r * TERM_COLS, (r + 1) * TERM_COLS)).trimEnd());
    }
    return out;
  }
  getState(): TerminalState {
    return { text: this.text.slice(), cx: this.cx, cy: this.cy };
  }
  setState(raw: unknown): void {
    const s = raw as TerminalState;
    this.text.set(s.text.subarray(0, this.text.length));
    this.cx = s.cx;
    this.cy = s.cy;
    this.touch();
  }
  view(): TerminalView {
    return {
      kind: 'terminal',
      powered: this.powered,
      cols: TERM_COLS,
      rows: TERM_ROWS,
      text: this.text.slice(),
      cx: this.cx,
      cy: this.cy,
    };
  }
}

// ------------------------------------------------------------------ keyboard

export const KEY_BUFFER = 8;
/** Codes for keys that have no ASCII character. */
export const KEY_CODES = {
  up: 0x11,
  down: 0x12,
  left: 0x13,
  right: 0x14,
  enter: 10,
  backspace: 8,
  escape: 27,
} as const;

interface KeyboardState {
  buffer: number[];
  last: number;
}

/**
 * Reading KEY returns the oldest waiting key (and removes it), or 0 when none is waiting.
 * The INT pin is high while keys are waiting: wire it to an interrupt controller.
 */
export class Keyboard extends PartRuntime implements BusDevice {
  buffer: number[] = [];
  last = 0;
  constructor(
    id: string,
    name: string,
    ctx: Ctx,
    props: Props,
    private readonly intSlot: number,
  ) {
    super(id, 'keyboard', name, ctx, props);
  }
  protected override powerOn(): void {
    this.buffer = [];
    this.last = 0;
    this.driveInt();
  }
  protected override powerOff(): void {
    this.buffer = [];
    this.ctx.sim.release(this.intSlot, 1);
  }
  override reset(): void {
    this.buffer = [];
    this.driveInt();
    this.touch();
  }
  private driveInt(): void {
    this.ctx.sim.drive(this.intSlot, this.buffer.length > 0 ? 1 : 0, 0, 0, 1);
  }
  /** A key was pressed (from the on-screen keyboard or the real one). */
  press(code: number): void {
    if (!this.powered) return;
    if (this.buffer.length >= KEY_BUFFER) {
      this.ctx.diag('key-overflow', 'info', [this.id], () => ({
        title: 'Keyboard buffer full',
        detail: `${this.name} can remember ${KEY_BUFFER} keys. More arrived before the program read them, so the newest were dropped.`,
        fix: 'Read the keyboard more often (or use its INT pin with an interrupt).',
      }));
      return;
    }
    this.buffer.push(code & 0xff);
    this.last = code & 0xff;
    this.driveInt();
    this.touch();
  }
  read(): number {
    const k = this.buffer.shift() ?? 0;
    if (k) {
      this.driveInt();
      this.touch();
    }
    return k;
  }
  write(): void {
    // Writing clears the buffer (handy to ignore keys pressed during a slow task).
    this.buffer = [];
    this.driveInt();
    this.touch();
  }
  getState(): KeyboardState {
    return { buffer: this.buffer.slice(), last: this.last };
  }
  setState(raw: unknown): void {
    const s = raw as KeyboardState;
    this.buffer = s.buffer.slice();
    this.last = s.last;
    this.touch();
  }
  override resume(): void {
    if (this.powered) this.driveInt();
  }
  view(): KeyboardView {
    return { kind: 'keyboard', powered: this.powered, buffer: this.buffer.slice(), last: this.last };
  }
}

// ------------------------------------------------------------------ switch bank

/**
 * Eight switches read as a byte. Each D pin that is wired overrides its switch,
 * so logic circuits can feed values to the CPU (a floating pin reads 1, like a pull-up).
 */
export class Switches extends PartRuntime implements BusDevice, SimComponent {
  manual: number;
  constructor(
    id: string,
    name: string,
    ctx: Ctx,
    props: Props,
    /** Nets of D0..D7 (-1 = not wired). */
    readonly dNets: number[],
  ) {
    super(id, 'switches', name, ctx, props);
    this.manual = propNum(props, 'value', 0, 0, 255);
  }
  get external(): number {
    let m = 0;
    this.dNets.forEach((n, i) => {
      if (n >= 0) m |= 1 << i;
    });
    return m;
  }
  current(): number {
    let v = this.manual;
    const sim = this.ctx.sim;
    this.dNets.forEach((n, i) => {
      if (n < 0) return;
      const b = sim.bit(n);
      v = b === 0 ? v & ~(1 << i) : v | (1 << i);
    });
    return v & 0xff;
  }
  /** Wired inputs changed: the view must update. */
  evaluate(_sim: LogicSim): void {
    this.touch();
  }
  setManual(v: number): void {
    this.manual = v & 0xff;
    this.touch();
  }
  override updateProps(props: Props): boolean {
    this.props = props;
    this.manual = propNum(props, 'value', this.manual, 0, 255);
    this.touch();
    return true;
  }
  read(): number {
    return this.current();
  }
  write(): void {}
  getState(): number {
    return this.manual;
  }
  setState(s: unknown): void {
    this.manual = (s as number) & 0xff;
    this.touch();
  }
  view(): SwitchesView {
    return {
      kind: 'switches',
      powered: this.powered,
      value: this.current(),
      manual: this.manual,
      external: this.external,
    };
  }
}

// ------------------------------------------------------------------ sound chip

interface SoundState {
  note: number;
  ctrl: number;
}

/**
 * A one-voice chip. NOTE: 0 = silence, 1–96 = semitones from C1 (49 = C5).
 * CTRL: bits 0–1 wave (0 square, 1 triangle, 2 pulse, 3 noise), bits 2–3 quietness
 * (0 = loudest), bit 4 = pluck (notes fade out by themselves).
 */
export class SoundChip extends PartRuntime implements BusDevice {
  note = 0;
  ctrl = 0;
  constructor(id: string, name: string, ctx: Ctx, props: Props) {
    super(id, 'sound', name, ctx, props);
  }
  protected override powerOn(): void {
    this.note = 0;
    this.ctrl = 0;
    this.emit();
  }
  protected override powerOff(): void {
    this.note = 0;
    this.emit();
  }
  override reset(): void {
    this.note = 0;
    this.ctrl = 0;
    this.emit();
    this.touch();
  }
  private emit(): void {
    this.ctx.sound({ time: this.ctx.sim.now, part: this.id, note: this.note, ctrl: this.ctrl });
  }
  read(offset: number): number {
    return offset === 0 ? this.note : this.ctrl;
  }
  write(offset: number, v: number): void {
    if (offset === 0) this.note = v & 0x7f;
    else this.ctrl = v & 0x1f;
    this.emit();
    this.touch();
  }
  getState(): SoundState {
    return { note: this.note, ctrl: this.ctrl };
  }
  setState(raw: unknown): void {
    const s = raw as SoundState;
    this.note = s.note;
    this.ctrl = s.ctrl;
    this.touch();
  }
  view(): SoundView {
    return { kind: 'sound', powered: this.powered, note: this.note, ctrl: this.ctrl };
  }
}

/** Frequency of a sound-chip note number (1 = C1 … 49 = C5 … 96 = B8). */
export function noteHz(note: number): number {
  if (note <= 0) return 0;
  // C1 = MIDI 24.
  return 440 * Math.pow(2, (note + 23 - 69) / 12);
}
