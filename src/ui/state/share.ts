/**
 * Share links and file export/import. A shared build is the whole board as compressed
 * JSON in the URL hash (`#/sandbox?build=…`), so links work without any server. Anything
 * coming back in (links, files) is untrusted and goes through `normalizeBoard`.
 */
import * as LZ from 'lz-string';
import { normalizeBoard, type Board } from '../../engine';

// lz-string is CommonJS: depending on the bundler its functions sit on the namespace or on `default`.
const lz = ((LZ as unknown as { default?: typeof LZ }).default ?? LZ) as typeof LZ;

/** Links longer than this may be cut off by chat apps and e-mail clients. */
export const LONG_LINK = 8000;

export function encodeBoard(board: Board): string {
  return lz.compressToEncodedURIComponent(JSON.stringify(board));
}

export function decodeBoard(encoded: string): { board: Board; problems: string[] } | null {
  try {
    const json = lz.decompressFromEncodedURIComponent(encoded);
    if (!json) return null;
    return normalizeBoard(JSON.parse(json));
  } catch {
    return null;
  }
}

/** A full link to the app with this board in it. */
export function shareLink(board: Board, base = `${location.origin}${location.pathname}`): string {
  return `${base}#/sandbox?build=${encodeBoard(board)}`;
}

/** A file name for a board, e.g. `my-adder.board.json`. */
export function boardFileName(board: Board): string {
  const slug =
    board.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'board';
  return `${slug}.board.json`;
}

export function exportBoard(board: Board): void {
  const blob = new Blob([JSON.stringify(board, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = boardFileName(board);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Read a board file the user picked. */
export async function importBoardFile(file: File): Promise<{ board: Board; problems: string[] }> {
  if (file.size > 5_000_000)
    return { board: normalizeBoard(null).board, problems: ['That file is too big to be a board.'] };
  const text = await file.text();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { board: normalizeBoard(null).board, problems: ['That file is not valid JSON.'] };
  }
  return normalizeBoard(raw);
}
