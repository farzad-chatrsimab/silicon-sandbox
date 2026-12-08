import { describe, expect, it } from 'vitest';
import { alu, ALU_OPS, FLAG_C } from '../../../src/engine';
import { traceAlu } from '../../../src/ui/sandbox/aluGates';

describe('ALU as gates', () => {
  it('agrees with the engine for every operation, input and carry', () => {
    const samples = [0, 1, 2, 0x0f, 0x10, 0x7f, 0x80, 0x81, 0xaa, 0x55, 0xfe, 0xff];
    for (const op of ALU_OPS)
      for (const a of samples)
        for (const y of samples)
          for (const c of [0, 1]) {
            const want = alu(op, a, y, c);
            const got = traceAlu(op, a, y, c);
            expect(got.value, `${op} ${a} ${y} ${c}`).toBe(want.value);
            expect(got.carry, `${op} ${a} ${y} ${c} carry`).toBe(want.flags & FLAG_C ? 1 : 0);
          }
  });

  it('ripples a carry through every bit of 0xFF + 1', () => {
    const t = traceAlu('ADD', 0xff, 0x01, 0);
    expect(t.value).toBe(0);
    expect(t.bits.map((b) => b.cin)).toEqual([0, 1, 1, 1, 1, 1, 1, 1]);
    expect(t.bits.every((b) => b.cout === 1)).toBe(true);
    expect(t.carry).toBe(1);
  });

  it('subtracts by adding the inverted input plus one', () => {
    const t = traceAlu('SUB', 5, 3, 0);
    expect(t.invert).toBe(true);
    expect(t.cin).toBe(1);
    expect(t.value).toBe(2);
    // No borrow: the adder carried out.
    expect(t.bits[7]!.cout).toBe(1);
    expect(t.carry).toBe(0);
  });
});
