/**
 * The ALU as logic gates, bit by bit: what every wire inside an 8-bit ripple-carry ALU
 * carries for one operation. The ALU close-up draws this; tests check it always agrees
 * with the engine's `alu()`.
 *
 * Arithmetic uses one adder for everything: subtracting adds the inverted second input
 * plus one (two's complement), INC adds 0 with a carry in, DEC adds 0xFF.
 */
import type { AluOp } from '../../engine';

export type AluFamily = 'adder' | 'bitwise' | 'shift' | 'pass';

/** One bit of a full adder: A and Y in, the half sums and carries, a carry out. */
export interface AdderBit {
  a: number;
  /** The second input after the optional inverter. */
  y: number;
  /** a XOR y */
  p: number;
  /** a AND y (this bit makes a carry by itself) */
  g: number;
  cin: number;
  /** The sum bit: p XOR cin */
  s: number;
  /** p AND cin (a carry passed along) */
  t: number;
  /** g OR t */
  cout: number;
}

export interface AluTrace {
  op: AluOp;
  family: AluFamily;
  a: number;
  /** The second input (B or OPR), or the constant INC/DEC use instead. */
  y: number;
  /** INC and DEC add a constant instead of the second input. */
  constant: boolean;
  /** The second input goes through inverters (subtracting). */
  invert: boolean;
  /** Carry into bit 0. */
  cin: number;
  /** For the adder family: bit 0 first. */
  bits: AdderBit[];
  /** For bitwise ops. */
  gate?: 'AND' | 'OR' | 'XOR' | 'NOT';
  /** For shifts and rotates. */
  shift?: { dir: 'left' | 'right'; rotate: boolean };
  value: number;
  /** The C flag this operation produces. */
  carry: number;
  /** C means "borrowed" (subtracting): it is the adder's carry out, inverted. */
  borrow: boolean;
}

const bit = (v: number, i: number) => (v >> i) & 1;

/** Every wire of the ALU for `op` on inputs `a` and `y`, with the carry flag `carryIn` (0 or 1). */
export function traceAlu(op: AluOp, a: number, y: number, carryIn: number): AluTrace {
  a &= 0xff;
  y &= 0xff;
  const c = carryIn ? 1 : 0;
  const base = { op, a, y, constant: false, invert: false, cin: 0, bits: [], borrow: false };
  switch (op) {
    case 'ADD':
    case 'ADC':
    case 'SUB':
    case 'SBC':
    case 'INC':
    case 'DEC': {
      const sub = op === 'SUB' || op === 'SBC';
      const constant = op === 'INC' || op === 'DEC';
      const second = op === 'INC' ? 0 : op === 'DEC' ? 0xff : y;
      const invert = sub;
      const cin = op === 'ADC' ? c : op === 'SUB' || op === 'INC' ? 1 : op === 'SBC' ? 1 - c : 0;
      const bits: AdderBit[] = [];
      let carry = cin;
      for (let i = 0; i < 8; i++) {
        const ai = bit(a, i);
        const yi = bit(second, i) ^ (invert ? 1 : 0);
        const p = ai ^ yi;
        const g = ai & yi;
        const s = p ^ carry;
        const t = p & carry;
        const cout = g | t;
        bits.push({ a: ai, y: yi, p, g, cin: carry, s, t, cout });
        carry = cout;
      }
      const value = bits.reduce((v, b, i) => v | (b.s << i), 0);
      // Subtracting (and DEC) report a borrow: the opposite of the adder's carry out.
      const borrow = sub || op === 'DEC';
      return {
        ...base,
        family: 'adder',
        y: constant ? second : y,
        constant,
        invert,
        cin,
        bits,
        value,
        carry: borrow ? 1 - carry : carry,
        borrow,
      };
    }
    case 'AND':
    case 'OR':
    case 'XOR':
    case 'NOT': {
      const value = (op === 'AND' ? a & y : op === 'OR' ? a | y : op === 'XOR' ? a ^ y : ~a) & 0xff;
      return { ...base, family: 'bitwise', gate: op, value, carry: 0 };
    }
    case 'SHL':
    case 'ROL':
      return {
        ...base,
        family: 'shift',
        shift: { dir: 'left', rotate: op === 'ROL' },
        cin: op === 'ROL' ? c : 0,
        value: ((a << 1) | (op === 'ROL' ? c : 0)) & 0xff,
        carry: bit(a, 7),
      };
    case 'SHR':
    case 'ROR':
      return {
        ...base,
        family: 'shift',
        shift: { dir: 'right', rotate: op === 'ROR' },
        cin: op === 'ROR' ? c : 0,
        value: ((a >> 1) | (op === 'ROR' && c ? 0x80 : 0)) & 0xff,
        carry: bit(a, 0),
      };
    case 'PASS':
    default:
      return { ...base, op: 'PASS', family: 'pass', value: y, carry: 0 };
  }
}
