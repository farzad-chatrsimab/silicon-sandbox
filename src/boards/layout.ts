/**
 * Helpers for laying out boards in code: bus "rails" made of junctions, so a backbone of
 * address, data, control and power lines runs under a row of chips like on a real
 * motherboard.
 */
import { BoardBuilder, partPorts, partSize, type Board, type PortDef } from '../engine';

export interface PinSpot {
  part: string;
  port: string;
  /** Cell column of the pin. */
  x: number;
}

/** Where a part's pin sits on the board (cell coordinates of the pin's tip cell). */
export function pinCell(
  board: Board,
  partId: string,
  portId: string,
): { x: number; y: number; def: PortDef } {
  const part = board.parts.find((p) => p.id === partId)!;
  const def = partPorts(part, board.chips).find((p) => p.id === portId)!;
  const size = partSize(part, board.chips);
  switch (def.side) {
    case 'left':
      return { x: part.x - 1, y: part.y + def.pos, def };
    case 'right':
      return { x: part.x + size.w, y: part.y + def.pos, def };
    case 'top':
      return { x: part.x + def.pos, y: part.y - 1, def };
    default:
      return { x: part.x + def.pos, y: part.y + size.h, def };
  }
}

/**
 * A horizontal rail on row `y`: one junction per pin, each pin wired straight down (or
 * up) to its junction, and the junctions chained left to right. `extra` adds junctions
 * at other columns (to join the rail to something else). Returns junction ids by column.
 */
export function rail(b: BoardBuilder, y: number, pins: PinSpot[], extra: number[] = []): Map<number, string> {
  const columns = [...new Set([...pins.map((p) => p.x), ...extra])].sort((a, c) => a - c);
  const junctions = new Map<number, string>();
  for (const x of columns) junctions.set(x, b.part('junction', x, y));
  for (let i = 1; i < columns.length; i++)
    b.wire(junctions.get(columns[i - 1]!)!, 'J', junctions.get(columns[i]!)!, 'J');
  for (const p of pins) b.wire(p.part, p.port, junctions.get(p.x)!, 'J');
  return junctions;
}

/** Roughly how many cells tall a note must be to fit its text (the pixel font fits ~2.2 characters per cell). */
export function noteHeight(text: string, w: number): number {
  const perLine = Math.max(8, Math.floor((w - 1) * 2.2));
  const lines = text.split('\n').reduce((n, para) => n + Math.max(1, Math.ceil(para.length / perLine)), 0);
  return Math.ceil(lines * 0.95 + 2);
}
