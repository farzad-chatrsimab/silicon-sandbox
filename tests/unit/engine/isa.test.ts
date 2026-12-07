import { describe, expect, it } from 'vitest';
import {
  alu,
  compileMicrocode,
  DEFAULT_MICROCODE,
  FLAG_C,
  FLAG_N,
  FLAG_Z,
  formatSteps,
  instructionCycles,
  parseMicrocode,
  parseSteps,
  parseSyntax,
  serializeMicrocode,
  SIG,
  validateMicrocode,
} from '../../../src/engine';

describe('ALU', () => {
  it('adds with carry and zero flags', () => {
    expect(alu('ADD', 200, 100)).toEqual({ value: 44, flags: FLAG_C });
    expect(alu('ADD', 128, 128)).toEqual({ value: 0, flags: FLAG_C | FLAG_Z });
    expect(alu('ADD', 100, 50)).toEqual({ value: 150, flags: FLAG_N });
  });

  it('subtracts with borrow', () => {
    expect(alu('SUB', 5, 3)).toEqual({ value: 2, flags: 0 });
    expect(alu('SUB', 3, 5)).toEqual({ value: 254, flags: FLAG_C | FLAG_N });
    expect(alu('SUB', 7, 7).flags).toBe(FLAG_Z);
  });

  it('does logic and shifts', () => {
    expect(alu('AND', 0b1100, 0b1010).value).toBe(0b1000);
    expect(alu('OR', 0b1100, 0b1010).value).toBe(0b1110);
    expect(alu('XOR', 0b1100, 0b1010).value).toBe(0b0110);
    expect(alu('NOT', 0x0f, 0).value).toBe(0xf0);
    expect(alu('SHL', 0x81, 0)).toEqual({ value: 0x02, flags: FLAG_C });
    expect(alu('SHR', 0x81, 0)).toEqual({ value: 0x40, flags: FLAG_C });
    expect(alu('ROL', 0x80, 0, 1)).toEqual({ value: 0x01, flags: FLAG_C });
    expect(alu('ROR', 0x01, 0, 1)).toEqual({ value: 0x80, flags: FLAG_C | FLAG_N });
  });

  it('increments, decrements and chains carries', () => {
    expect(alu('INC', 0xff, 0)).toEqual({ value: 0, flags: FLAG_C | FLAG_Z });
    expect(alu('DEC', 0, 0)).toEqual({ value: 0xff, flags: FLAG_C | FLAG_N });
    expect(alu('ADC', 1, 1, 1).value).toBe(3);
    expect(alu('SBC', 5, 1, 1).value).toBe(3);
    expect(alu('PASS', 1, 42).value).toBe(42);
  });
});

describe('microcode', () => {
  it('ships a default microcode with no issues', () => {
    expect(validateMicrocode(DEFAULT_MICROCODE)).toEqual([]);
    expect(DEFAULT_MICROCODE.instructions).toHaveLength(40);
    const mnemonics = new Set(DEFAULT_MICROCODE.instructions.map((d) => d.mnemonic));
    for (const m of 'NOP LDA LDB STA LDI ADD SUB AND OR XOR NOT SHL SHR CMP JMP JZ JNZ JC PUSH POP CALL RET IN OUT HLT'.split(
      ' ',
    )) {
      expect(mnemonics.has(m), m).toBe(true);
    }
  });

  it('round-trips the text form of every instruction', () => {
    for (const def of DEFAULT_MICROCODE.instructions) {
      const text = formatSteps(def.steps);
      expect(parseSteps(text).value, def.syntax).toEqual(def.steps);
    }
  });

  it('serializes and parses back to the same microcode', () => {
    const text = serializeMicrocode(DEFAULT_MICROCODE);
    const { mc, errors } = parseMicrocode(text);
    expect(errors).toEqual([]);
    expect(mc).toEqual(JSON.parse(JSON.stringify(DEFAULT_MICROCODE)));
  });

  it('falls back to the default on garbage', () => {
    expect(parseMicrocode('').mc).toBe(DEFAULT_MICROCODE);
    const r = parseMicrocode('{not json');
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.mc).toBe(DEFAULT_MICROCODE);
  });

  it('reports unknown signals and bus conflicts', () => {
    expect(parseSteps('AO BLAH').errors[0]).toMatch(/Unknown signal "BLAH"/);
    const mc = {
      ...DEFAULT_MICROCODE,
      instructions: [
        ...DEFAULT_MICROCODE.instructions,
        {
          opcode: 0x70,
          mnemonic: 'BAD',
          syntax: 'BAD',
          operand: 'none' as const,
          summary: '',
          steps: parseSteps('AO BO AI END').value,
        },
      ],
    };
    expect(validateMicrocode(mc).some((i) => /bus conflict/.test(i.message))).toBe(true);
  });

  it('counts cycles', () => {
    const def = (s: string) => DEFAULT_MICROCODE.instructions.find((d) => d.syntax === s)!;
    expect(instructionCycles(DEFAULT_MICROCODE, def('NOP'))).toEqual({ min: 3, max: 3 });
    expect(instructionCycles(DEFAULT_MICROCODE, def('LDI n'))).toEqual({ min: 4, max: 4 });
    expect(instructionCycles(DEFAULT_MICROCODE, def('JZ a'))).toEqual({ min: 4, max: 5 });
    expect(instructionCycles(DEFAULT_MICROCODE, def('CALL a'))).toEqual({ min: 7, max: 7 });
  });

  it('compiles steps to masks', () => {
    const c = compileMicrocode(DEFAULT_MICROCODE);
    expect(c.fetch[0]!.mask).toBe(SIG.PCO | SIG.MARI);
    expect(c.ops[0x10]).toHaveLength(2);
    expect(c.ops[0xff]).toBeUndefined();
  });

  it('parses assembler patterns', () => {
    expect(parseSyntax('ADD #n')).toEqual({ mnemonic: 'ADD', operand: { kind: 'imm', hash: 'required' } });
    expect(parseSyntax('LDA [B]')).toEqual({ mnemonic: 'LDA', operand: { kind: 'literal', text: '[B]' } });
    expect(parseSyntax('JMP a')).toEqual({ mnemonic: 'JMP', operand: { kind: 'addr' } });
    expect(parseSyntax('X Y Z')).toHaveProperty('error');
  });
});
