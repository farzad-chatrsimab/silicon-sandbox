/**
 * Saving boards in the browser with IndexedDB (idb-keyval): the autosave slot, plus a
 * list of named saves ("My boards"). If IndexedDB isn't available (some private modes),
 * everything quietly falls back to memory for this visit.
 */
import { createStore, del, get, set, type UseStore } from 'idb-keyval';
import { BOARD_FORMAT, normalizeBoard, type Board, type ChipDef } from '../../engine';

export interface SavedBoard {
  id: string;
  name: string;
  /** Milliseconds since 1970. */
  updated: number;
  parts: number;
}

const AUTOSAVE = 'autosave';
const INDEX = 'index';
const CHIPS = 'chips';

let store: UseStore | null = null;
const memory = new Map<string, unknown>();
let available = typeof indexedDB !== 'undefined';

function db(): UseStore | null {
  if (!available) return null;
  try {
    store ??= createStore('silicon-sandbox', 'boards');
    return store;
  } catch {
    available = false;
    return null;
  }
}

async function read<T>(key: string): Promise<T | undefined> {
  const s = db();
  if (s) {
    try {
      return await get<T>(key, s);
    } catch {
      available = false;
    }
  }
  return memory.get(key) as T | undefined;
}

async function write(key: string, value: unknown): Promise<void> {
  const s = db();
  if (s) {
    try {
      await set(key, value, s);
      return;
    } catch {
      available = false;
    }
  }
  memory.set(key, value);
}

async function remove(key: string): Promise<void> {
  const s = db();
  if (s) {
    try {
      await del(key, s);
      return;
    } catch {
      available = false;
    }
  }
  memory.delete(key);
}

/** False when saves only last until the tab is closed. */
export function persistent(): boolean {
  return available;
}

export async function saveAutosave(board: Board): Promise<void> {
  await write(AUTOSAVE, { board, updated: Date.now() });
}

export async function loadAutosave(): Promise<Board | null> {
  const saved = await read<{ board: unknown }>(AUTOSAVE);
  if (!saved?.board) return null;
  return normalizeBoard(saved.board).board;
}

export async function hasAutosave(): Promise<boolean> {
  const saved = await read<{ board: { parts?: unknown[] } }>(AUTOSAVE);
  return !!saved?.board;
}

export async function clearAutosave(): Promise<void> {
  await remove(AUTOSAVE);
}

export async function listBoards(): Promise<SavedBoard[]> {
  const index = (await read<SavedBoard[]>(INDEX)) ?? [];
  return [...index].sort((a, b) => b.updated - a.updated);
}

/** Save a copy under "My boards". Pass an id to overwrite an earlier save. */
export async function saveBoard(board: Board, id?: string): Promise<SavedBoard> {
  const index = (await read<SavedBoard[]>(INDEX)) ?? [];
  const entry: SavedBoard = {
    id: id ?? `b${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`,
    name: board.name,
    updated: Date.now(),
    parts: board.parts.length,
  };
  await write(`board:${entry.id}`, board);
  await write(INDEX, [...index.filter((e) => e.id !== entry.id), entry]);
  return entry;
}

export async function loadBoard(id: string): Promise<{ board: Board; problems: string[] } | null> {
  const raw = await read<unknown>(`board:${id}`);
  return raw ? normalizeBoard(raw) : null;
}

export async function deleteBoard(id: string): Promise<void> {
  const index = (await read<SavedBoard[]>(INDEX)) ?? [];
  await remove(`board:${id}`);
  await write(
    INDEX,
    index.filter((e) => e.id !== id),
  );
}

/** The custom chip library ("My chips"): designs to use on any board. */
export async function loadChipLibrary(): Promise<ChipDef[]> {
  const raw = await read<unknown>(CHIPS);
  if (!Array.isArray(raw)) return [];
  // Checked like anything else that comes from storage.
  const wrapped = {
    format: BOARD_FORMAT,
    version: 1,
    name: 'library',
    parts: [],
    wires: [],
    notes: [],
    chips: raw,
  };
  return normalizeBoard(wrapped).board.chips;
}

export async function saveChipLibrary(chips: ChipDef[]): Promise<void> {
  await write(CHIPS, chips);
}
