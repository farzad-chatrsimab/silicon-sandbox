/**
 * A small fluent helper for building boards in code: built-in boards, scenarios,
 * challenges and tests all use it.
 *
 *   const b = new BoardBuilder('Blinky');
 *   const psu = b.part('psu', 0, 0);
 *   const clk = b.part('clock', 0, 6, { hz: 2 });
 *   b.wire(psu, 'PWR', clk, 'PWR');
 */
import { emptyBoard } from './board';
import type { Board, ChipDef, NoteInstance, Props } from './types';

export class BoardBuilder {
  readonly board: Board;
  private n = 0;
  private w = 0;
  private notes = 0;

  constructor(name = 'Untitled board') {
    this.board = emptyBoard(name);
  }

  /** Add a part; returns its id. */
  part(type: string, x: number, y: number, props: Props = {}, label?: string, id?: string): string {
    const pid = id ?? `p${++this.n}`;
    this.board.parts.push({ id: pid, type, x, y, props: { ...props }, ...(label ? { label } : {}) });
    return pid;
  }

  /** Wire two pins together; returns the wire id. */
  wire(a: string, ap: string, b: string, bp: string, path?: [number, number][], color?: number): string {
    const id = `w${++this.w}`;
    this.board.wires.push({
      id,
      a: { part: a, port: ap },
      b: { part: b, port: bp },
      ...(path ? { path } : {}),
      ...(color !== undefined ? { color } : {}),
    });
    return id;
  }

  /** Daisy-chain the same pin of several parts (a bus): A–B, B–C, C–D… */
  chain(parts: string[], port: string, ports?: string[]): void {
    for (let i = 1; i < parts.length; i++)
      this.wire(parts[i - 1]!, ports?.[i - 1] ?? port, parts[i]!, ports?.[i] ?? port);
  }

  /** Wire a power supply to each part's + pin. */
  power(psu: string, parts: string[]): void {
    this.chain([psu, ...parts], 'PWR');
  }

  /** Connect a CPU (or other master) to devices on all three system buses. */
  buses(master: string, devices: string[], ports: [string, string, string] = ['A', 'D', 'C']): void {
    const [a, d, c] = ports;
    for (const [mp, dp] of [
      [a, 'A'],
      [d, 'D'],
      [c, 'C'],
    ] as const) {
      this.chain([master, ...devices], dp, [mp, ...devices.map(() => dp)]);
    }
  }

  note(x: number, y: number, w: number, h: number, text: string, color = 9): string {
    const id = `n${++this.notes}`;
    const note: NoteInstance = { id, x, y, w, h, text, color };
    this.board.notes.push(note);
    return id;
  }

  chip(def: ChipDef): void {
    this.board.chips.push(def);
  }

  build(): Board {
    return this.board;
  }
}
