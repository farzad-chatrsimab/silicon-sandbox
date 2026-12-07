/**
 * Memory images are stored in board files as compact hex strings ("1005210361..."),
 * with trailing zero bytes trimmed. Whitespace is allowed when reading.
 */

export function encodeHex(bytes: ArrayLike<number>, trimZeros = true): string {
  let end = bytes.length;
  if (trimZeros) while (end > 0 && (bytes[end - 1]! & 0xff) === 0) end--;
  let out = '';
  for (let i = 0; i < end; i++) out += (bytes[i]! & 0xff).toString(16).toUpperCase().padStart(2, '0');
  return out;
}

export function decodeHex(text: string, maxBytes = 256): Uint8Array {
  const clean = text.replace(/[^0-9a-fA-F]/g, '');
  const n = Math.min(maxBytes, Math.floor(clean.length / 2));
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}
