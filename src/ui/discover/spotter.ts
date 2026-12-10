/**
 * Spotting discoveries: which of them (see `content/discoveries.ts`) a frame of the running
 * machine, or an edit to the board, just made happen. Pure TypeScript, so it can be tested
 * against a real machine; `state/discoveryWatch.svelte.ts` feeds it and records the finds.
 */
import { DIAGNOSTIC_DISCOVERIES } from '../../content/discoveries';
import { SIG, opcodeTable, type Board, type Diagnostic, type Microcode, type PartView } from '../../engine';

/** Instructions a program must run without halting to count as looping forever. */
export const FOREVER = 5000;
/** Lit pixels that count as a drawing. */
const DRAWING = 8;

/** What a board looked like, for spotting what an edit changed. */
export interface BoardSummary {
  parts: number;
  wires: number;
  chips: Set<string>;
  /** Program bytes of each ROM and RAM chip. */
  programs: Map<string, string>;
}

export function summarize(board: Board): BoardSummary {
  let wires = board.wires.length;
  for (const c of board.chips) wires += c.wires.length;
  const programs = new Map<string, string>();
  for (const p of board.parts)
    if ((p.type === 'rom' || p.type === 'ram') && typeof p.props.data === 'string')
      programs.set(p.id, p.props.data);
  return { parts: board.parts.length, wires, chips: new Set(board.chips.map((c) => c.id)), programs };
}

export class Spotter {
  /** Highest stack pointer seen per CPU: where its stack starts. */
  private stackTop = new Map<string, number>();
  /** A CPU seen jumping to itself: where, and its instruction count then. */
  private spinning = new Map<string, { addr: number; at: number }>();

  /** Forget what was learned about the machine (it was rebuilt or rewound). */
  restart(): void {
    this.stackTop.clear();
    this.spinning.clear();
  }

  /**
   * Discoveries in one frame: `views` holds every part's latest view, `diagnostics` the
   * runtime problems when they changed. `known` says which are already found (skipped).
   */
  frame(
    views: Record<string, PartView>,
    diagnostics: readonly Diagnostic[] | null,
    known: (id: string) => boolean,
    microcode: (cpuId: string) => Microcode,
  ): string[] {
    const out: string[] = [];
    const add = (id: string) => {
      if (!known(id) && !out.includes(id)) out.push(id);
    };
    for (const d of diagnostics ?? []) {
      const id = DIAGNOSTIC_DISCOVERIES[d.code];
      if (id) add(id);
    }
    for (const id in views) {
      const v = views[id]!;
      switch (v.kind) {
        case 'cpu': {
          if (!v.powered) break;
          if (v.halted && v.instructions > 0) add('halted');
          if (!v.halted && v.instructions >= FOREVER) add('forever');
          if (v.phase === 2) add('interrupt');
          if (v.customMicrocode && v.instructions > 0) add('brain-surgery');
          const top = this.stackTop.get(id);
          if (top === undefined || v.sp > top) this.stackTop.set(id, v.sp);
          else if (v.sp < top) add('stack');
          if (!known('spin')) this.spin(id, v, microcode, add);
          break;
        }
        case 'irq':
          if (v.inService) add('interrupt');
          break;
        case 'psu':
          if (v.on && !v.tripped && v.capacity > 0 && v.load > v.capacity) add('brownout');
          break;
        case 'terminal':
          if (!known('hello') && v.text.some((b) => b > 32 && b < 127)) add('hello');
          break;
        case 'display': {
          if (known('pixels')) break;
          let lit = 0;
          for (const p of v.pixels) if (p) lit++;
          if (lit >= DRAWING) add('pixels');
          break;
        }
        case 'sound':
          if (v.note) add('beep');
          break;
        case 'storage':
          if (v.writes > 0) add('disk');
          break;
        case 'keyboard':
          // A key went in (last) and the program took it out (the buffer is empty).
          if (v.last !== 0 && v.buffer.length === 0) add('keys');
          break;
      }
    }
    return out;
  }

  /** A jump to itself, seen twice a few instructions apart. */
  private spin(
    id: string,
    v: Extract<PartView, { kind: 'cpu' }>,
    microcode: (cpuId: string) => Microcode,
    add: (id: string) => void,
  ): void {
    const seen = this.spinning.get(id);
    if (seen && seen.addr !== v.instrAddr) this.spinning.delete(id);
    const l = v.last;
    if (!l || l.phase !== 1 || l.skipped || !(l.mask & SIG.PCI) || l.bus !== v.instrAddr) return;
    const def = opcodeTable(microcode(id))[l.ir];
    if (!def || def.operand !== 'addr' || !/^J/i.test(def.syntax)) return;
    const first = this.spinning.get(id);
    if (!first) this.spinning.set(id, { addr: v.instrAddr, at: v.instructions });
    else if (v.instructions - first.at >= 3) add('spin');
  }

  /** Discoveries in an edit (not a load) that turned `before` into `after`. */
  edit(before: BoardSummary, after: Board, running: boolean): string[] {
    const out: string[] = [];
    const now = summarize(after);
    // Pasting a ready-made setup brings wires and chips too, but you didn't make those:
    // drawing a wire adds at most a junction, making a chip at most its instance.
    const yours = now.parts - before.parts <= 1;
    if (now.wires > before.wires && yours) out.push('first-wire');
    if (now.wires < before.wires && running) out.push('live-cut');
    const added = yours ? after.chips.filter((c) => !before.chips.has(c.id)) : [];
    if (added.length) out.push('custom-chip');
    if (added.some((c) => c.parts.some((p) => p.type === 'chip'))) out.push('nested-chip');
    for (const [id, data] of now.programs) {
      const old = before.programs.get(id);
      if (old !== undefined && old !== data && /[1-9a-f]/i.test(data)) {
        out.push('first-program');
        break;
      }
    }
    return out;
  }
}
