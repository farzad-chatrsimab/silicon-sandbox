/**
 * "What's happening?": a running commentary on the machine, in plain words, while it runs.
 *
 * Every frame adds samples: where each CPU is in its program, what the outputs show, which
 * lamps changed. Every couple of seconds `tell` turns the samples since last time into a
 * few sentences ("The CPU goes round and round `loop`… Each time round it adds 1 to A and
 * sends A to the LEDs."). Pure TypeScript: the UI feeds it frames and shows what it says.
 */
import {
  PART_DEFS,
  assemble,
  disassemble,
  type Board,
  type CacheView,
  type ClockView,
  type CpuView,
  type DecodeEntry,
  type DisasmLine,
  type DisplayView,
  type KeyboardView,
  type LedsView,
  type LogicView,
  type MemoryView,
  type Microcode,
  type PartInstance,
  type PartView,
  type PsuView,
  type SevenSegView,
  type SoundView,
  type StorageView,
  type SwitchesView,
  type TerminalView,
} from '../../engine';

export interface NarrateContext {
  board: Board;
  /** Who answers which address (from the compiled board). */
  decode: readonly DecodeEntry[];
  /** The microcode a CPU runs, to read its program. */
  microcode(cpuId: string): Microcode;
}

/** A sentence and how much it matters (lower comes first). */
interface Said {
  rank: number;
  text: string;
}

/** Where a CPU was, frame by frame, since the last sentence. */
interface CpuWindow {
  addrs: number[];
  instructions: number;
  cycles: number;
  keyWaits: number;
}

const MAX_SAMPLES = 2000;
/** Most sentences shown at once. */
export const MAX_LINES = 3;

const JUMPS = new Set(['JMP', 'JZ', 'JNZ', 'JC']);

const hex = (v: number) => '0x' + (v & 0xff).toString(16).toUpperCase().padStart(2, '0');
const bin = (v: number) => {
  const s = (v & 0xff).toString(2).padStart(8, '0');
  return `${s.slice(0, 4)} ${s.slice(4)}`;
};
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

function list(items: string[]): string {
  if (items.length < 2) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** "about 120", "about 3,400", "about 1.2 million". */
export function aboutRate(perSecond: number): string {
  if (perSecond >= 1e6) return `${(perSecond / 1e6).toFixed(perSecond >= 1e7 ? 0 : 1)} million`;
  if (perSecond >= 1000) return (Math.round(perSecond / 100) * 100).toLocaleString('en');
  if (perSecond >= 10) return String(Math.round(perSecond));
  const r = Math.round(perSecond * 10) / 10;
  return String(r);
}

/** A device's name for a sentence: "the LEDs", "the terminal", "“Screen”". */
function deviceName(part: PartInstance | undefined): string {
  if (!part) return 'nothing';
  const name = part.label?.trim() || PART_DEFS[part.type]?.name || part.type;
  // "Terminal" reads as "the terminal", but "RAM", "LEDs" and "LED row" keep their capitals.
  return /^[A-Z][a-z]+( [a-z]+)*$/.test(name) ? `the ${name.toLowerCase()}` : `the ${name}`;
}

export class Narrator {
  private ctx: NarrateContext | null = null;
  private parts = new Map<string, PartInstance>();
  private labels: { addr: number; name: string }[] = [];
  private labelAt = new Map<number, string>();
  private sourceKey = '';

  private latest: Record<string, PartView> | null = null;
  private start = -1;
  private cpus = new Map<string, CpuWindow>();
  /** Value changes this window (LEDs, displays, lamps), and the value last seen. */
  private flips = new Map<string, number>();
  private seen = new Map<string, number>();
  /** Copies of what the screens showed when the window began. */
  private terminals = new Map<string, string[]>();
  private screens = new Map<string, Uint8Array>();
  private counters = new Map<string, number[]>();
  private interrupted = false;

  /** Use this board from now on (call it when the board changes). */
  setContext(ctx: NarrateContext): void {
    this.ctx = ctx;
    this.parts = new Map(ctx.board.parts.map((p) => [p.id, p]));
    const sources = ctx.board.parts
      .filter((p) => (p.type === 'rom' || p.type === 'ram') && typeof p.props.source === 'string')
      .map((p) => p.props.source as string);
    const key = sources.join('\u0000');
    if (key === this.sourceKey) return;
    this.sourceKey = key;
    const labels: { addr: number; name: string }[] = [];
    for (const src of sources) {
      const r = assemble(src);
      if (!r.ok) continue;
      for (const l of r.labels) labels.push({ addr: l.addr, name: l.name });
    }
    labels.sort((a, b) => a.addr - b.addr);
    this.labels = labels;
    this.labelAt = new Map(labels.map((l) => [l.addr, l.name]));
  }

  /** Forget the samples (after a reset, a rewind or a new board). */
  restart(): void {
    this.latest = null;
    this.start = -1;
  }

  /** Add one frame: `views` is every part's latest view, `now` the real time in ms. */
  observe(views: Record<string, PartView>, now: number): void {
    if (this.start < 0) this.begin(views, now);
    this.latest = views;
    for (const id in views) {
      const v = views[id]!;
      switch (v.kind) {
        case 'cpu': {
          const w = this.cpus.get(id);
          if (!w) break;
          if (v.powered && !v.halted && w.addrs.length < MAX_SAMPLES) w.addrs.push(v.instrAddr);
          if (v.phase === 2) this.interrupted = true;
          break;
        }
        case 'leds':
        case 'sevenseg':
          this.count(id, v.value);
          break;
        case 'logic': {
          const type = this.parts.get(id)?.type;
          if (type === 'lamp' || type === 'hexdigit') this.count(id, v.state);
          break;
        }
        case 'keyboard':
          if (v.buffer.length === 0) for (const w of this.cpus.values()) w.keyWaits++;
          break;
        case 'irq':
          if (v.inService) this.interrupted = true;
          break;
      }
    }
  }

  /** What happened since the last call, in at most {@link MAX_LINES} sentences. */
  tell(now: number): string[] {
    const views = this.latest;
    if (!views || !this.ctx) return [];
    const seconds = Math.max(0.25, (now - this.start) / 1000);
    const said: Said[] = [];
    const powerOut = this.power(views, said);
    const hasCpu = this.cpuLines(views, seconds, said, powerOut);
    this.deviceLines(views, said);
    this.logicLines(views, said, hasCpu);
    if (!said.length)
      said.push({
        rank: 9,
        text: hasCpu
          ? 'Nothing is changing on the outputs right now.'
          : 'Nothing is changing: every signal has settled. Flip a switch or press a button to see what happens.',
      });
    this.begin(views, now);
    return said
      .sort((a, b) => a.rank - b.rank)
      .slice(0, MAX_LINES)
      .map((s) => s.text);
  }

  // ------------------------------------------------------------------ windows

  private begin(views: Record<string, PartView>, now: number): void {
    this.start = now;
    this.cpus.clear();
    this.flips.clear();
    this.seen.clear();
    this.terminals.clear();
    this.screens.clear();
    this.counters.clear();
    this.interrupted = false;
    for (const id in views) {
      const v = views[id]!;
      switch (v.kind) {
        case 'cpu':
          this.cpus.set(id, { addrs: [], instructions: v.instructions, cycles: v.cycles, keyWaits: 0 });
          break;
        case 'leds':
        case 'sevenseg':
          this.seen.set(id, v.value);
          break;
        case 'logic':
          this.seen.set(id, v.state);
          break;
        case 'terminal':
          this.terminals.set(id, termLines(v));
          break;
        case 'display':
          this.screens.set(id, v.pixels.slice());
          break;
        case 'memory':
          this.counters.set(id, [v.reads, v.writes]);
          break;
        case 'storage':
          this.counters.set(id, [v.reads, v.writes]);
          break;
        case 'cache':
          this.counters.set(id, [v.hits, v.misses]);
          break;
      }
    }
  }

  private count(id: string, value: number): void {
    const before = this.seen.get(id);
    // Settling from unknown (just after power-on) isn't news.
    if (before !== undefined && before !== value && before >= 0)
      this.flips.set(id, (this.flips.get(id) ?? 0) + 1);
    this.seen.set(id, value);
  }

  private name(id: string): string {
    const p = this.parts.get(id);
    return p?.label?.trim() || PART_DEFS[p?.type ?? '']?.name || id;
  }

  // ------------------------------------------------------------------ power

  /** Power problems first: they explain everything else. True if a supply is off. */
  private power(views: Record<string, PartView>, said: Said[]): boolean {
    let out = false;
    for (const id in views) {
      const v = views[id]!;
      if (v.kind !== 'psu') continue;
      const p = v as PsuView;
      if (p.tripped) {
        out = true;
        said.push({
          rank: 0,
          text: `The power supply tripped: its parts need ${p.load} units, but it gives ${p.capacity}. Everything on it lost power. Lighten the load, then switch it off and on again.`,
        });
      } else if (p.on && p.capacity > 0 && p.load > p.capacity) {
        said.push({
          rank: 0,
          text: `The power supply is overloaded (${p.load} of ${p.capacity} units), so its voltage sags to ${p.voltage.toFixed(1)} V and bits flip at random. That's a brownout.`,
        });
      } else if (!p.on) {
        out = true;
        said.push({ rank: 0, text: 'The power supply is switched off, so nothing on it runs.' });
      }
    }
    return out;
  }

  // ------------------------------------------------------------------ CPUs

  private cpuLines(
    views: Record<string, PartView>,
    seconds: number,
    said: Said[],
    powerOut: boolean,
  ): boolean {
    const ids = Object.keys(views).filter((id) => views[id]!.kind === 'cpu' && !id.includes('/'));
    for (const id of ids) {
      const cpu = views[id] as CpuView;
      const who = ids.length > 1 ? `“${this.name(id)}”` : 'The CPU';
      const w = this.cpus.get(id);
      if (!cpu.powered) {
        if (!powerOut) said.push({ rank: 1, text: `${who} has no power: wire it to a power supply.` });
        continue;
      }
      if (cpu.halted) {
        said.push({
          rank: 1,
          text: `${who} ran HLT at ${this.where(cpu.instrAddr)} and stopped. Press Reset to run the program again.`,
        });
        continue;
      }
      if (!w) continue;
      const cycles = cpu.cycles - w.cycles;
      const done = cpu.instructions - w.instructions;
      if (cycles <= 0) {
        said.push({ rank: 1, text: `${who} is frozen, because ${this.clockWhy(views)}` });
        continue;
      }
      const mc = this.ctx!.microcode(id);
      const read = (a: number) => this.peek(views, a);
      if (done <= 0) {
        const line = disassemble(read, cpu.instrAddr, 1, mc, this.labelAt)[0];
        said.push({
          rank: 1,
          text: `${who} is working through ${line ? line.text : 'an instruction'} at ${this.where(cpu.instrAddr)}, one clock tick at a time (step ${cpu.step + 1}). The clock is slow enough to watch every step.`,
        });
        continue;
      }
      said.push(...this.program(who, w, done / seconds, read, mc, views));
    }
    return ids.length > 0;
  }

  /** What the program is doing: where it spends its time, and what that code does. */
  private program(
    who: string,
    w: CpuWindow,
    rate: number,
    read: (a: number) => number,
    mc: Microcode,
    views: Record<string, PartView>,
  ): Said[] {
    const speed = `about ${aboutRate(rate)} instruction${rate >= 1 && rate < 1.05 ? '' : 's'} a second`;
    const addrs = w.addrs;
    if (!addrs.length) return [{ rank: 1, text: `${who} is running ${speed}.` }];
    // Where it keeps coming back to: addresses seen only now and then (the start-up code
    // before a loop, say) don't count.
    const visits = new Map<number, number>();
    for (const a of addrs) visits.set(a, (visits.get(a) ?? 0) + 1);
    let lo = 255;
    let hi = 0;
    for (const [a, n] of visits) {
      if (n < addrs.length * 0.03) continue;
      if (a < lo) lo = a;
      if (a > hi) hi = a;
    }
    if (lo > hi) {
      lo = Math.min(...addrs);
      hi = Math.max(...addrs);
    }
    const lines: DisasmLine[] = [];
    if (hi - lo <= 48) {
      let a = lo;
      for (let i = 0; i < 24 && a <= hi; i++) {
        const l = disassemble(read, a, 1, mc, this.labelAt)[0]!;
        lines.push(l);
        a += l.bytes.length;
      }
    }
    const op = (l: DisasmLine) => l.def?.syntax.split(/\s+/)[0]!.toUpperCase() ?? '';

    // A jump to itself: a loop with nothing in it.
    if (lo === hi && lines.length === 1 && JUMPS.has(op(lines[0]!)) && lines[0]!.bytes[1] === lo)
      return [
        {
          rank: 1,
          text: `${who} is spinning on a jump to itself at ${this.where(lo)}: a loop with nothing in it, forever. Programs often stop like this instead of with HLT.`,
        },
      ];

    const out: Said[] = [];
    // Waiting for input: the loop reads the keyboard, and there is nothing to read.
    const ins = lines.filter((l) => op(l) === 'IN').map((l) => this.ioDevice(l.bytes[1] ?? -1));
    const frames = addrs.length;
    if (ins.some((p) => p?.type === 'keyboard') && w.keyWaits >= frames * 0.8)
      out.push({
        rank: 1,
        text: `${who} is waiting for a key: it keeps checking the keyboard and finds nothing. Click the keyboard part, then type.`,
      });
    const sw = ins.find((p) => p?.type === 'switches');
    if (sw) {
      const v = views[sw.id] as SwitchesView | undefined;
      out.push({
        rank: 2,
        text: `It keeps reading the switches${v ? ` (now ${bin(v.value)})` : ''}: flip some and watch what changes.`,
      });
    }

    const loop = lines.some(
      (l) => JUMPS.has(op(l)) && (l.bytes[1] ?? 256) <= l.addr && (l.bytes[1] ?? -1) >= lo,
    );
    const places = this.places(addrs);
    const where = places.length
      ? `${loop ? 'going round and round' : 'mostly in'} ${list(places.map((p) => `\`${p}\``))}`
      : loop
        ? `going round a loop at ${hex(lo)}–${hex(hi)}`
        : `mostly at ${hex(lo)}–${hex(hi)}`;
    let text = `${who} runs ${speed}, ${where}.`;
    const verbs: string[] = [];
    for (const l of lines) {
      const v = this.verb(l, op(l));
      if (v && !verbs.includes(v)) verbs.push(v);
    }
    if (verbs.length) {
      const doing =
        verbs.length > 4
          ? `${verbs.slice(0, 3).join(', ')}, and does ${verbs.length - 3} more things`
          : list(verbs);
      text += ` ${loop ? 'Each time round it' : 'It'} ${doing}.`;
    }
    out.push({ rank: 1, text });
    return out;
  }

  /** Labels that cover most of the samples, busiest first. */
  private places(addrs: number[]): string[] {
    if (!this.labels.length) return [];
    const counts = new Map<string, number>();
    for (const a of addrs) {
      let name: string | null = null;
      for (const l of this.labels) {
        if (l.addr > a) break;
        name = l.name;
      }
      if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return [...counts]
      .filter(([, n]) => n >= addrs.length * 0.15)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name]) => name);
  }

  /** One instruction, as part of a sentence: "adds 1 to A". */
  private verb(l: DisasmLine, op: string): string | null {
    const def = l.def;
    if (!def) return null;
    const n = l.bytes[1] ?? 0;
    const syntax = def.syntax.toUpperCase();
    const src = syntax.includes('#') ? String(n) : 'B';
    const at = (a: number) => (this.labelAt.has(a) ? `\`${this.labelAt.get(a)}\`` : hex(a));
    const reg = syntax.split(/\s+/)[1] ?? 'A';
    switch (op) {
      case 'NOP':
        return null;
      case 'HLT':
        return 'halts';
      case 'LDI':
        return `puts ${n} in A`;
      case 'LDA':
        return syntax.includes('[B]')
          ? 'loads A from the address in B'
          : syntax === 'LDA B'
            ? 'copies B into A'
            : `loads A from ${at(n)}`;
      case 'LDB':
        return syntax.includes('#')
          ? `puts ${n} in B`
          : syntax === 'LDB A'
            ? 'copies A into B'
            : `loads B from ${at(n)}`;
      case 'STA':
        return syntax.includes('[B]') ? 'stores A at the address in B' : `stores A at ${at(n)}`;
      case 'ADD':
        return `adds ${src} to A`;
      case 'SUB':
        return `takes ${src} from A`;
      case 'AND':
      case 'OR':
      case 'XOR':
        return `${op}s A with ${src}`;
      case 'CMP':
        return `compares A with ${src}`;
      case 'NOT':
        return 'flips every bit of A';
      case 'SHL':
        return 'shifts A left (doubling it)';
      case 'SHR':
        return 'shifts A right (halving it)';
      case 'JMP':
        return n <= l.addr ? `jumps back to ${at(n)}` : `jumps ahead to ${at(n)}`;
      case 'JZ':
        return `jumps to ${at(n)} if the result was zero`;
      case 'JNZ':
        return `jumps to ${at(n)} unless the result was zero`;
      case 'JC':
        return `jumps to ${at(n)} on a carry`;
      case 'CALL':
        return `calls ${at(n)}`;
      case 'RET':
        return 'returns';
      case 'PUSH':
        return `pushes ${reg} onto the stack`;
      case 'POP':
        return `pops ${reg} off the stack`;
      case 'IN':
        return `reads ${deviceName(this.ioDevice(n))}`;
      case 'OUT': {
        const dev = this.ioDevice(n);
        return dev ? `sends A to ${deviceName(dev)}` : `sends A to port ${hex(n)}, where nothing listens`;
      }
      default: {
        const s = def.summary.trim().replace(/\.$/, '');
        return s
          ? `runs ${def.syntax.split(/\s+/)[0]!.toUpperCase()} (${s.charAt(0).toLowerCase()}${s.slice(1)})`
          : null;
      }
    }
  }

  /** The device that answers an I/O port. */
  private ioDevice(port: number): PartInstance | undefined {
    for (const e of this.ctx?.decode ?? [])
      if (e.space === 'io' && port >= e.base && port < e.base + e.size) return this.parts.get(e.device);
    return undefined;
  }

  /** A byte of memory as the CPU sees it (0 where nothing answers). */
  private peek(views: Record<string, PartView>, addr: number): number {
    for (const e of this.ctx?.decode ?? []) {
      if (e.space !== 'mem' || addr < e.base || addr >= e.base + e.size) continue;
      const v = views[e.device];
      if (v?.kind === 'memory') return (v as MemoryView).bytes[addr - e.base] ?? 0;
    }
    return 0;
  }

  /** "`loop` (0x04)" or "0x04". */
  private where(addr: number): string {
    let name: string | null = null;
    for (const l of this.labels) {
      if (l.addr > addr) break;
      name = l.name;
    }
    if (!name) return hex(addr);
    return this.labelAt.get(addr) === name ? `\`${name}\` (${hex(addr)})` : `${hex(addr)}, in \`${name}\``;
  }

  private clockWhy(views: Record<string, PartView>): string {
    const clocks = Object.values(views).filter((v): v is ClockView => v.kind === 'clock');
    if (!clocks.length) return 'it has no clock to step it along. Wire a clock to its CLK pin.';
    if (clocks.every((c) => !c.running))
      return 'the clock is stopped. Start it again in the Inspector, or pulse it by hand.';
    return 'no clock ticks reach it. Is its CLK pin wired to a running clock?';
  }

  // ------------------------------------------------------------------ devices

  private deviceLines(views: Record<string, PartView>, said: Said[]): void {
    const many = (kind: string) => Object.values(views).filter((v) => v.kind === kind).length > 1;
    for (const id in views) {
      if (id.includes('/')) continue;
      const v = views[id]!;
      switch (v.kind) {
        case 'leds': {
          const c = this.flips.get(id) ?? 0;
          if (!c) break;
          const what = many('leds') ? `The LEDs “${this.name(id)}”` : 'The LEDs';
          const value = `${bin((v as LedsView).value)} (${(v as LedsView).value})`;
          said.push({
            rank: 2,
            text:
              c >= 15
                ? `${what} are changing too fast to follow; right now they show ${value}.`
                : c > 1
                  ? `${what} changed ${c} times and now show ${value}.`
                  : `${what} now show ${value}.`,
          });
          break;
        }
        case 'sevenseg': {
          if (!this.flips.get(id)) break;
          const what = many('sevenseg') ? `“${this.name(id)}”` : 'The 7-segment display';
          said.push({ rank: 2, text: `${what} now shows ${(v as SevenSegView).value}.` });
          break;
        }
        case 'terminal': {
          const before = this.terminals.get(id);
          const now = termLines(v as TerminalView);
          if (!before) break;
          const changed = now.filter((l, i) => l !== before[i] && l.trim());
          const last = changed[changed.length - 1]?.trim();
          if (last) {
            const shown = last.length > 32 ? `${last.slice(0, 31)}…` : last;
            said.push({ rank: 2, text: `The terminal printed “${shown}”.` });
          }
          break;
        }
        case 'display': {
          const before = this.screens.get(id);
          if (!before) break;
          const px = (v as DisplayView).pixels;
          let n = 0;
          for (let i = 0; i < px.length; i++) if (px[i] !== before[i]) n++;
          if (n) said.push({ rank: 2, text: `${plural(n, 'pixel')} changed on the screen.` });
          break;
        }
        case 'sound':
          if ((v as SoundView).note)
            said.push({ rank: 2, text: `The sound chip is playing note ${(v as SoundView).note}.` });
          break;
        case 'storage': {
          const [r0 = 0, w0 = 0] = this.counters.get(id) ?? [];
          const s = v as StorageView;
          const r = s.reads - r0;
          const wr = s.writes - w0;
          if (wr > 0) said.push({ rank: 3, text: `It wrote ${plural(wr, 'byte')} to the disk.` });
          else if (r > 0) said.push({ rank: 3, text: `It read ${plural(r, 'byte')} from the disk.` });
          break;
        }
        case 'cache': {
          const [h0 = 0, m0 = 0] = this.counters.get(id) ?? [];
          const c = v as CacheView;
          const hits = c.hits - h0;
          const misses = c.misses - m0;
          if (hits + misses > 0)
            said.push({
              rank: 3,
              text: `The cache answered ${Math.round((100 * hits) / (hits + misses))}% of reads from its fast copy (${plural(hits, 'hit')}, ${plural(misses, 'miss', 'misses')}).`,
            });
          break;
        }
        case 'memory': {
          const m = v as MemoryView;
          if (m.readOnly) break;
          const [, w0 = 0] = this.counters.get(id) ?? [];
          const wr = m.writes - w0;
          if (wr > 0)
            said.push({
              rank: 4,
              text: `It wrote to ${deviceName(this.parts.get(id))} ${plural(wr, 'time')}.`,
            });
          break;
        }
        case 'keyboard': {
          const k = v as KeyboardView;
          if (k.buffer.length)
            said.push({
              rank: 3,
              text: `The keyboard holds ${plural(k.buffer.length, 'key')} the program hasn't read yet.`,
            });
          break;
        }
      }
    }
    if (this.interrupted)
      said.push({
        rank: 1.5,
        text: 'The CPU was interrupted: it put its program aside to run the interrupt handler, then carried on.',
      });
  }

  // ------------------------------------------------------------------ gates

  private logicLines(views: Record<string, PartView>, said: Said[], hasCpu: boolean): void {
    let lamps = 0;
    for (const id in views) {
      if (id.includes('/')) continue;
      const v = views[id]!;
      if (v.kind !== 'logic') continue;
      const part = this.parts.get(id);
      const c = this.flips.get(id) ?? 0;
      if (!c || !part) continue;
      const state = (v as LogicView).state;
      const name = part.label?.trim() ? `“${part.label.trim()}”` : '';
      if (part.type === 'lamp') {
        if (++lamps > 2) continue;
        const now = state < 0 ? 'shows ? (it can’t tell 0 from 1)' : state ? 'is on' : 'is off';
        said.push({
          rank: 2,
          text:
            c > 2
              ? `Lamp ${name} is blinking (${c} changes).`
              : c === 1
                ? `Lamp ${name} turned ${state < 0 ? 'to ?' : state ? 'on' : 'off'}.`
                : `Lamp ${name} changed twice and ${now}.`,
        });
      } else if (part.type === 'hexdigit') {
        said.push({
          rank: 2,
          text: `Hex digit ${name} now shows ${state < 0 ? '?' : (state & 15).toString(16).toUpperCase()}.`,
        });
      }
    }
    if (hasCpu) return;
    const clock = Object.values(views).find((v): v is ClockView => v.kind === 'clock' && v.running);
    if (clock)
      said.push({
        rank: 5,
        text: `The clock ticks ${clock.hz >= 10 ? Math.round(clock.hz) : clock.hz} time${clock.hz === 1 ? '' : 's'} a second; each tick is a chance for flip-flops to change.`,
      });
  }
}

/** A terminal's rows as text (control bytes read as spaces). */
function termLines(v: TerminalView): string[] {
  const out: string[] = [];
  for (let r = 0; r < v.rows; r++) {
    let s = '';
    for (let c = 0; c < v.cols; c++) {
      const b = v.text[r * v.cols + c] ?? 32;
      s += b >= 32 && b < 127 ? String.fromCharCode(b) : ' ';
    }
    out.push(s.trimEnd());
  }
  return out;
}
