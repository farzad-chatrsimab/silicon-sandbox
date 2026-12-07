/**
 * The board clipboard. Copied parts live in memory and in localStorage, so they can be
 * pasted into another board or another tab. Pasted data is re-validated first.
 */
import { BOARD_FORMAT, normalizeBoard } from '../../engine';
import { isClip, type Clip } from './edits';

const KEY = 'silicon-sandbox:clipboard:v1';
let memory: Clip | null = null;

export function setClip(clip: Clip): void {
  memory = clip;
  try {
    localStorage.setItem(KEY, JSON.stringify(clip));
  } catch {
    // Storage full or unavailable: the in-memory copy still works.
  }
}

export function getClip(): Clip | null {
  let raw: unknown = memory;
  try {
    const stored = localStorage.getItem(KEY);
    if (stored) raw = JSON.parse(stored);
  } catch {
    // Ignore unreadable storage.
  }
  if (!isClip(raw)) return null;
  // Run it through the board validator, so a tampered clipboard can't break anything.
  const { board } = normalizeBoard({
    format: BOARD_FORMAT,
    name: 'clip',
    parts: raw.items.parts,
    wires: raw.items.wires,
    notes: raw.items.notes,
    chips: raw.chips,
  });
  return {
    format: 'silicon-sandbox/clip',
    items: { parts: board.parts, wires: board.wires, notes: board.notes },
    chips: board.chips,
  };
}
