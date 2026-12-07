import { describe, expect, it } from 'vitest';
import {
  assemble,
  DEFAULT_MICROCODE,
  disassemble,
  parseNumber,
  parseSteps,
  type Microcode,
} from '../../../src/engine';

const bytes = (src: string, n?: number) => {
  const r = assemble(src);
  expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  return [...r.image.slice(r.start, n === undefined ? r.end : r.start + n)];
};

describe('assembler', () => {
  it('assembles instructions and operands', () => {
    expect(bytes('LDI 5\nADD #3\nSTA 0x80\nOUT 2\nHLT')).toEqual([
      0x10, 5, 0x21, 3, 0x17, 0x80, 0x61, 2, 0x01,
    ]);
    expect(bytes('LDA [B]\nLDA B\nLDB A\nLDB #7\nLDB 0x90\nHLT')).toEqual([
      0x12, 0x13, 0x16, 0x15, 7, 0x14, 0x90, 0x01,
    ]);
    expect(bytes('ldi #9\nhlt')).toEqual([0x10, 9, 0x01]);
  });

  it('understands every number format', () => {
    expect(parseNumber('42')).toBe(42);
    expect(parseNumber('0x2A')).toBe(42);
    expect(parseNumber('$2A')).toBe(42);
    expect(parseNumber('2Ah')).toBe(42);
    expect(parseNumber('0b101010')).toBe(42);
    expect(parseNumber('%101010')).toBe(42);
    expect(parseNumber("'*'")).toBe(42);
    expect(parseNumber('nope')).toBeNaN();
  });

  it('resolves labels, forward references, constants and expressions', () => {
    const r = assemble(`
      LEDS = 2
      .equ COUNT, 3
      start:  LDI COUNT
      loop:   OUT LEDS
              SUB #1
              JNZ loop
              JMP done
      done:   HLT
      table:  .byte loop, done - start, (1 << 4) | 1, ~0, -1
    `);
    expect(r.ok).toBe(true);
    expect(r.symbols.LOOP).toBe(2);
    expect(r.symbols.DONE).toBe(10);
    expect([...r.image.slice(0, 11)]).toEqual([0x10, 3, 0x61, 2, 0x23, 1, 0x42, 2, 0x40, 10, 0x01]);
    expect([...r.image.slice(11, 16)]).toEqual([2, 10, 17, 0xff, 0xff]);
    expect(r.lineOf[2]).toBe(5);
  });

  it('handles directives', () => {
    const r = assemble(`.org 0x80\nmsg: .string "HI\\n"\n.ascii "AB"\n.fill 3, 7\n.org 0\nJMP $`);
    expect(r.ok).toBe(true);
    expect([...r.image.slice(0x80, 0x89)]).toEqual([72, 73, 10, 0, 65, 66, 7, 7, 7]);
    expect([...r.image.slice(0, 2)]).toEqual([0x40, 0]);
    expect(r.start).toBe(0);
    expect(r.end).toBe(0x89);
  });

  it('explains mistakes in plain language', () => {
    const errs = (src: string) =>
      assemble(src)
        .diagnostics.filter((d) => d.severity === 'error')
        .map((d) => d.message);
    expect(errs('LDX 5')[0]).toMatch(/Unknown instruction "LDX". Did you mean (LDA|LDB|LDI)\?/);
    expect(errs('ADD 5')[0]).toMatch(/ADD needs a # before the number/);
    expect(errs('HLT 5')[0]).toMatch(/can be written as: HLT/);
    expect(errs('JMP nowhere')[0]).toMatch(/Unknown label or constant "nowhere"/);
    expect(errs('LDI 300')[0]).toMatch(/doesn't fit in a byte/);
    expect(errs('x: NOP\nx: NOP')[0]).toMatch(/already defined on line 1/);
    expect(errs('B: NOP')[0]).toMatch(/register name/);
    expect(errs('.org 0xF0\n.fill 20, 0')[0]).toMatch(/past the end of memory/);
    expect(errs('NOP\n.org 0\nHLT')[0]).toMatch(/overlaps line 1/);
    expect(errs('.org 300')[0]).toMatch(/outside the address space/);
    expect(errs('.bogus 1')[0]).toMatch(/Unknown directive/);
    expect(errs('x = y\ny = x\nHLT')[0]).toMatch(/Can't work out/);
  });

  it('marks error positions', () => {
    const d = assemble('  JMP nowhere').diagnostics[0]!;
    expect(d.line).toBe(1);
    expect(d.from).toBe(6);
    expect(d.to).toBe(13);
  });

  it('warns when a program never stops', () => {
    const r = assemble('LDI 1\nOUT 2');
    expect(r.ok).toBe(true);
    expect(r.diagnostics[0]!.severity).toBe('warning');
  });

  it('picks up instructions added to the microcode', () => {
    const mc: Microcode = {
      ...DEFAULT_MICROCODE,
      instructions: [
        ...DEFAULT_MICROCODE.instructions,
        {
          opcode: 0x30,
          mnemonic: 'INC',
          syntax: 'INC',
          operand: 'none',
          summary: 'A = A + 1',
          steps: parseSteps('ALU=INC ALUO AI FU END').value,
        },
      ],
    };
    const r = assemble('INC\nHLT', mc);
    expect(r.ok).toBe(true);
    expect([...r.image.slice(0, 2)]).toEqual([0x30, 0x01]);
    expect(assemble('INC').ok).toBe(false);
  });

  it('disassembles back to source', () => {
    const r = assemble('start: LDI 5\nADD #3\nJMP start\nHLT\n.byte 0xFF');
    const lines = disassemble((a) => r.image[a]!, 0, 5, DEFAULT_MICROCODE, new Map([[0, 'start']]));
    expect(lines.map((l) => l.text)).toEqual(['LDI 0x05', 'ADD #0x03', 'JMP start', 'HLT', '.byte 0xFF']);
    expect(lines[2]!.addr).toBe(4);
  });
});
