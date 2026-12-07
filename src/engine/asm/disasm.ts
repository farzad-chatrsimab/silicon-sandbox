/**
 * Disassembler: bytes back into instructions, for the memory viewer and the CPU
 * inspector ("IR = 0x21 → ADD #n"). It follows the CPU's microcode, so custom
 * instructions disassemble too.
 */
import { DEFAULT_MICROCODE, type InstructionDef, type Microcode } from '../isa/microcode';

export interface DisasmLine {
  addr: number;
  bytes: number[];
  /** e.g. `ADD #0x05`, or `.byte 0xFF` for bytes that are not an instruction. */
  text: string;
  def?: InstructionDef;
}

const defCache = new WeakMap<Microcode, (InstructionDef | undefined)[]>();

export function opcodeTable(mc: Microcode): (InstructionDef | undefined)[] {
  let t = defCache.get(mc);
  if (!t) {
    t = new Array<InstructionDef | undefined>(256).fill(undefined);
    for (const d of mc.instructions) if (d.opcode >= 0 && d.opcode < 256 && !t[d.opcode]) t[d.opcode] = d;
    defCache.set(mc, t);
  }
  return t;
}

const h = (v: number) => '0x' + (v & 0xff).toString(16).toUpperCase().padStart(2, '0');

/** Render an instruction with its operand filled in: `ADD #n` + 5 → `ADD #0x05`. */
export function formatInstruction(
  def: InstructionDef,
  operand?: number,
  labels?: Map<number, string>,
): string {
  if (def.operand === 'none' || operand === undefined) return def.syntax.toUpperCase();
  const [mnemonic, pattern = ''] = def.syntax.split(/\s+/);
  const named = def.operand === 'addr' ? labels?.get(operand & 0xff) : undefined;
  const value = named ?? h(operand);
  const text = pattern === '#n' ? `#${value}` : value;
  return `${mnemonic!.toUpperCase()} ${text}`;
}

/** Disassemble `count` instructions starting at `start`. */
export function disassemble(
  read: (addr: number) => number,
  start: number,
  count: number,
  mc: Microcode = DEFAULT_MICROCODE,
  labels?: Map<number, string>,
): DisasmLine[] {
  const table = opcodeTable(mc);
  const out: DisasmLine[] = [];
  let addr = start & 0xff;
  for (let i = 0; i < count; i++) {
    const op = read(addr) & 0xff;
    const def = table[op];
    if (!def) {
      out.push({ addr, bytes: [op], text: `.byte ${h(op)}` });
      addr = (addr + 1) & 0xff;
      continue;
    }
    if (def.operand === 'none') {
      out.push({ addr, bytes: [op], text: formatInstruction(def), def });
      addr = (addr + 1) & 0xff;
    } else {
      const operand = read((addr + 1) & 0xff) & 0xff;
      out.push({ addr, bytes: [op, operand], text: formatInstruction(def, operand, labels), def });
      addr = (addr + 2) & 0xff;
    }
  }
  return out;
}
