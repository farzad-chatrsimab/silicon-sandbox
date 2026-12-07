/**
 * Captions: one plain-language sentence for what the CPU just did in a micro-step,
 * built from the step's control signals and the values that moved. Shown while stepping
 * through a program, so you can follow the fetch–decode–execute cycle tick by tick.
 */
import { formatInstruction, opcodeTable } from '../asm/disasm';
import { FLAG_C, FLAG_N, FLAG_Z } from './alu';
import { ALU_OPS, CONDITIONS, DEFAULT_MICROCODE, SIG, type Microcode, type Signal } from '../isa/microcode';
import type { CpuView, LastMicroStep } from '../views';

const h = (v: number) => '0x' + (v & 0xff).toString(16).toUpperCase().padStart(2, '0');

const has = (mask: number, s: Signal) => (mask & SIG[s]) !== 0;

const ALU_WORDS: Record<string, string> = {
  PASS: 'passes its second input through',
  ADD: 'adds',
  SUB: 'subtracts',
  AND: 'ANDs',
  OR: 'ORs',
  XOR: 'XORs',
  NOT: 'inverts A',
  SHL: 'shifts A left',
  SHR: 'shifts A right',
  INC: 'adds one to A',
  DEC: 'takes one from A',
  ADC: 'adds with carry',
  SBC: 'subtracts with borrow',
  ROL: 'rotates A left through the carry',
  ROR: 'rotates A right through the carry',
};

export interface Caption {
  /** Where we are: "Fetch", "ADD #0x05 · step 2"… */
  where: string;
  /** What happened. */
  text: string;
}

/** Describe the CPU's last micro-step. `mc` is the CPU's microcode (default SS-8). */
export function caption(cpu: CpuView, mc: Microcode = DEFAULT_MICROCODE): Caption | null {
  const l = cpu.last;
  if (!l) return null;
  return { where: where(l, mc), text: describe(l, cpu) };
}

function where(l: LastMicroStep, mc: Microcode): string {
  if (l.phase === 0) return `Fetch · step ${l.step + 1}`;
  if (l.phase === 2) return `Interrupt · step ${l.step + 1}`;
  const def = opcodeTable(mc)[l.ir];
  const name = def ? formatInstruction(def) : `opcode ${h(l.ir)}`;
  return `${name} · step ${l.step + 1}`;
}

function describe(l: LastMicroStep, cpu: CpuView): string {
  if (l.waiting) {
    return `Waiting: the device at ${h(l.addr)} is slow, so the CPU holds everything still for this cycle (a wait state).`;
  }
  if (l.skipped) {
    const cond = CONDITIONS[l.when] ?? '?';
    return `This step only runs when ${condWords(cond)}, and that isn’t true now, so nothing happens.`;
  }
  const m = l.mask;
  if (!m) return 'Nothing happens on this cycle.';

  const parts: string[] = [];
  const value = h(l.bus);
  const src = l.src === 1 ? 'OPR' : 'B';
  const alu = ALU_OPS[l.alu] ?? 'PASS';

  // Who drives the internal bus this step.
  let driver = '';
  if (has(m, 'AO')) driver = `A (${value})`;
  else if (has(m, 'BO')) driver = `B (${value})`;
  else if (has(m, 'PCO')) driver = `PC (${value})`;
  else if (has(m, 'SPO')) driver = `SP (${value})`;
  else if (has(m, 'OPO')) driver = `OPR (${value})`;
  else if (has(m, 'FO')) driver = `the flags (${value})`;
  else if (has(m, 'ALUO'))
    driver = `the ALU, which ${ALU_WORDS[alu] ?? alu}${['NOT', 'SHL', 'SHR', 'INC', 'DEC', 'ROL', 'ROR'].includes(alu) ? '' : ` A and ${src}`} to get ${value},`;
  else if (has(m, 'MEMO')) driver = `memory at address ${h(l.addr)} (sending ${value} over the data bus)`;
  else if (has(m, 'IOO')) driver = `I/O port ${h(l.addr)} (sending ${value} over the data bus)`;
  else if (has(m, 'VECO')) driver = `the interrupt controller (with the handler address ${value})`;

  // Who listens.
  const takers: string[] = [];
  if (has(m, 'AI')) takers.push('A');
  if (has(m, 'BI')) takers.push('B');
  if (has(m, 'PCI')) takers.push('PC (a jump)');
  if (has(m, 'SPI')) takers.push('SP');
  if (has(m, 'OPI')) takers.push('OPR');
  if (has(m, 'II')) takers.push('IR, so the CPU now knows which instruction this is');
  if (has(m, 'FI')) takers.push('the flags');
  if (has(m, 'MARI')) takers.push('MAR, which puts it on the address bus');
  if (has(m, 'MEMI')) takers.push(`memory at address ${h(l.addr)}`);
  if (has(m, 'IOI')) takers.push(`I/O port ${h(l.addr)}`);

  if (l.phase === 0 && has(m, 'PCO') && has(m, 'MARI')) {
    parts.push(
      `The CPU asks for the next instruction: PC (${value}) goes into MAR and out on the address bus.`,
    );
  } else if (l.phase === 0 && has(m, 'MEMO') && has(m, 'II')) {
    parts.push(`Memory at ${h(l.addr)} sends the instruction byte ${value} over the data bus into IR.`);
  } else if (driver && takers.length) {
    parts.push(`${cap(driver)} drives the bus; ${list(takers)} ${takers.length > 1 ? 'take' : 'takes'} it.`);
  } else if (driver) {
    parts.push(`${cap(driver)} drives the bus, but nothing takes the value.`);
  } else if (takers.length) {
    parts.push(
      `${cap(list(takers))} ${takers.length > 1 ? 'take' : 'takes'} whatever is on the bus (nothing drives it, so it floats).`,
    );
  }

  if (has(m, 'PC+')) parts.push(`PC counts up to ${h(cpu.pc)}.`);
  if (has(m, 'SP-')) parts.push(`SP counts down to ${h(cpu.sp)} (a push).`);
  if (has(m, 'SP+')) parts.push(`SP counts up to ${h(cpu.sp)} (a pop).`);
  if (has(m, 'FU')) parts.push(`The flags update: ${flagWords(cpu.flags)}.`);
  if (has(m, 'HLT')) parts.push('The CPU halts. Only a reset or an interrupt wakes it.');
  if (has(m, 'END')) parts.push('That’s the end of this instruction: next comes a fetch.');
  return parts.join(' ');
}

function condWords(c: string): string {
  switch (c) {
    case 'Z':
      return 'the last result was zero (Z = 1)';
    case 'NZ':
      return 'the last result was not zero (Z = 0)';
    case 'C':
      return 'there was a carry (C = 1)';
    case 'NC':
      return 'there was no carry (C = 0)';
    case 'N':
      return 'the last result was negative (N = 1)';
    case 'NN':
      return 'the last result was not negative (N = 0)';
    default:
      return 'its condition holds';
  }
}

function flagWords(flags: number): string {
  const bit = (f: number) => (flags & f ? 1 : 0);
  return `Z=${bit(FLAG_Z)} C=${bit(FLAG_C)} N=${bit(FLAG_N)}`;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function list(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}
