import type { NumberFormat } from './state/settings-data';

/** Format a value as hex (`2A`), binary (`0010 1010`) or decimal (`42`). */
export function fmt(value: number, format: NumberFormat, bits = 8): string {
  const mask = bits >= 32 ? 0xffffffff : (1 << bits) - 1;
  const v = (value >>> 0) & mask;
  switch (format) {
    case 'hex':
      return v
        .toString(16)
        .toUpperCase()
        .padStart(Math.ceil(bits / 4), '0');
    case 'bin': {
      const s = v.toString(2).padStart(bits, '0');
      return bits > 4 ? s.replace(/(.{4})(?=.)/g, '$1 ') : s;
    }
    case 'dec':
      return String(v);
  }
}

/** Like {@link fmt} but with a radix prefix for hex/binary (`0x2A`, `0b00101010`). */
export function fmtPrefixed(value: number, format: NumberFormat, bits = 8): string {
  if (format === 'hex') return '0x' + fmt(value, 'hex', bits);
  if (format === 'bin') return '0b' + fmt(value, 'bin', bits).replace(/ /g, '');
  return fmt(value, 'dec', bits);
}

export function hex2(v: number): string {
  return (v & 0xff).toString(16).toUpperCase().padStart(2, '0');
}

/** Human-friendly frequency: `1 Hz`, `250 Hz`, `4 kHz`, `1.5 MHz`. */
export function fmtHz(hz: number): string {
  if (!Number.isFinite(hz)) return 'turbo';
  if (hz >= 1e6) return `${trim(hz / 1e6)} MHz`;
  if (hz >= 1e3) return `${trim(hz / 1e3)} kHz`;
  return `${trim(hz)} Hz`;
}

function trim(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(n < 10 ? 2 : 1).replace(/\.?0+$/, '');
}
