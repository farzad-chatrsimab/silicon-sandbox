/**
 * The arithmetic logic unit: a pure function of its inputs, exactly like the
 * combinational circuit it models. It always computes; the microcode decides whether
 * anyone listens (ALUO puts the result on the bus, FU latches the flags).
 */
import { ALU_OPS, type AluOp } from '../isa/microcode';

/** FLAGS register layout. */
export const FLAG_C = 0b001;
export const FLAG_Z = 0b010;
export const FLAG_N = 0b100;

export interface AluResult {
  value: number;
  /** Packed flags (C, Z, N) for the FU signal. */
  flags: number;
}

/**
 * @param op   ALU operation index (into {@link ALU_OPS}) or name
 * @param a    first input (always register A)
 * @param y    second input (B or OPR, chosen by the microcode)
 * @param cin  incoming carry flag (for ADC/SBC/ROL/ROR)
 */
export function alu(op: number | AluOp, a: number, y: number, cin = 0): AluResult {
  const name = typeof op === 'number' ? (ALU_OPS[op] ?? 'PASS') : op;
  a &= 0xff;
  y &= 0xff;
  let r: number;
  let c = 0;
  switch (name) {
    case 'ADD':
      r = a + y;
      c = r > 0xff ? 1 : 0;
      break;
    case 'ADC':
      r = a + y + (cin ? 1 : 0);
      c = r > 0xff ? 1 : 0;
      break;
    case 'SUB':
      r = a - y;
      c = a < y ? 1 : 0;
      break;
    case 'SBC':
      r = a - y - (cin ? 1 : 0);
      c = r < 0 ? 1 : 0;
      break;
    case 'AND':
      r = a & y;
      break;
    case 'OR':
      r = a | y;
      break;
    case 'XOR':
      r = a ^ y;
      break;
    case 'NOT':
      r = ~a;
      break;
    case 'SHL':
      c = (a >> 7) & 1;
      r = a << 1;
      break;
    case 'SHR':
      c = a & 1;
      r = a >> 1;
      break;
    case 'ROL':
      c = (a >> 7) & 1;
      r = (a << 1) | (cin ? 1 : 0);
      break;
    case 'ROR':
      c = a & 1;
      r = (a >> 1) | (cin ? 0x80 : 0);
      break;
    case 'INC':
      r = a + 1;
      c = a === 0xff ? 1 : 0;
      break;
    case 'DEC':
      r = a - 1;
      c = a === 0 ? 1 : 0;
      break;
    case 'PASS':
    default:
      r = y;
      break;
  }
  r &= 0xff;
  const flags = (c ? FLAG_C : 0) | (r === 0 ? FLAG_Z : 0) | (r & 0x80 ? FLAG_N : 0);
  return { value: r, flags };
}

export function flagsToString(f: number): string {
  return `${f & FLAG_N ? 'N' : '-'}${f & FLAG_Z ? 'Z' : '-'}${f & FLAG_C ? 'C' : '-'}`;
}
