/**
 * Microcode for the SS-8 CPU.
 *
 * Every instruction is a short list of *micro-steps*. One micro-step happens per clock
 * cycle and is simply a set of control signals: which register drives the CPU's shared
 * bus, which registers latch from it, whether memory is read or written, and so on.
 *
 * Inside a step things happen in hardware order:
 *   1. drivers put their value on the bus (two drivers at once = a bus conflict!)
 *   2. latches capture the bus value (and memory/I-O writes happen)
 *   3. counters update (PC+, SP+, SP-) and flags latch (FU)
 * so `SP-` followed by `SPO` must be two separate steps, exactly as on real hardware.
 *
 * The text form used everywhere (docs, Microcode Lab, tests) is one step per `|`:
 *   `PCO MARI | MEMO OPI PC+ | ALU=ADD SRC=OPR ALUO AI FU END`
 * and `?Z` at the start of a step means "only if the Z flag is set".
 */

export const SIGNALS = [
  // drive the internal bus
  'AO',
  'BO',
  'PCO',
  'SPO',
  'OPO',
  'FO',
  'ALUO',
  'MEMO',
  'IOO',
  'VECO',
  // latch from the internal bus
  'AI',
  'BI',
  'PCI',
  'SPI',
  'OPI',
  'II',
  'FI',
  'MARI',
  'MEMI',
  'IOI',
  // counters, flags, sequencing
  'PC+',
  'SP+',
  'SP-',
  'FU',
  'HLT',
  'END',
] as const;

export type Signal = (typeof SIGNALS)[number];

/** Bit mask for each signal (index in {@link SIGNALS}). */
export const SIG = Object.fromEntries(SIGNALS.map((s, i) => [s, 1 << i])) as Record<Signal, number>;

export const DRIVER_SIGNALS: Signal[] = [
  'AO',
  'BO',
  'PCO',
  'SPO',
  'OPO',
  'FO',
  'ALUO',
  'MEMO',
  'IOO',
  'VECO',
];
export const LATCH_SIGNALS: Signal[] = ['AI', 'BI', 'PCI', 'SPI', 'OPI', 'II', 'FI', 'MARI', 'MEMI', 'IOI'];
export const DRIVER_MASK = DRIVER_SIGNALS.reduce((m, s) => m | SIG[s], 0);
export const LATCH_MASK = LATCH_SIGNALS.reduce((m, s) => m | SIG[s], 0);
/** Signals that talk to the outside world over the system buses. */
export const EXTERNAL_MASK = SIG.MEMO | SIG.IOO | SIG.MEMI | SIG.IOI | SIG.VECO;

/** Plain-language meaning of every control signal (Microcode Lab tooltips, captions). */
export const SIGNAL_DOCS: Record<Signal, string> = {
  AO: 'A drives the bus',
  BO: 'B drives the bus',
  PCO: 'PC (program counter) drives the bus',
  SPO: 'SP (stack pointer) drives the bus',
  OPO: 'OPR (operand register) drives the bus',
  FO: 'FLAGS drive the bus',
  ALUO: 'The ALU result drives the bus',
  MEMO: 'Memory read: the device at address MAR puts a byte on the data bus (RD)',
  IOO: 'I/O read: the device at port MAR puts a byte on the data bus (RD + IO)',
  VECO: 'Interrupt acknowledge: the interrupt controller puts its vector on the data bus (INTA)',
  AI: 'A latches the bus',
  BI: 'B latches the bus',
  PCI: 'PC latches the bus (this is how a jump works)',
  SPI: 'SP latches the bus',
  OPI: 'OPR latches the bus',
  II: 'IR (instruction register) latches the bus; the decoder reads it',
  FI: 'FLAGS latch the bus',
  MARI: 'MAR latches the bus; MAR drives the address bus',
  MEMI: 'Memory write: the device at address MAR stores the bus value (WR)',
  IOI: 'I/O write: the device at port MAR stores the bus value (WR + IO)',
  'PC+': 'PC counts up by one',
  'SP+': 'SP counts up by one (pop)',
  'SP-': 'SP counts down by one (push)',
  FU: 'FLAGS update from the ALU (Z, C, N)',
  HLT: 'Halt the CPU until reset or an interrupt',
  END: 'End of instruction: go back to fetch',
};

export const ALU_OPS = [
  'PASS',
  'ADD',
  'SUB',
  'AND',
  'OR',
  'XOR',
  'NOT',
  'SHL',
  'SHR',
  'INC',
  'DEC',
  'ADC',
  'SBC',
  'ROL',
  'ROR',
] as const;
export type AluOp = (typeof ALU_OPS)[number];

export const ALU_DOCS: Record<AluOp, string> = {
  PASS: 'result = Y (copy the second input)',
  ADD: 'result = A + Y',
  SUB: 'result = A − Y (C = borrow)',
  AND: 'result = A AND Y',
  OR: 'result = A OR Y',
  XOR: 'result = A XOR Y',
  NOT: 'result = NOT A',
  SHL: 'result = A shifted left (C = bit pushed out)',
  SHR: 'result = A shifted right (C = bit pushed out)',
  INC: 'result = A + 1',
  DEC: 'result = A − 1',
  ADC: 'result = A + Y + C (add with carry)',
  SBC: 'result = A − Y − C (subtract with borrow)',
  ROL: 'rotate A left through the carry flag',
  ROR: 'rotate A right through the carry flag',
};

export const CONDITIONS = ['', 'Z', 'NZ', 'C', 'NC', 'N', 'NN'] as const;
export type Condition = Exclude<(typeof CONDITIONS)[number], ''>;

export type AluSrc = 'B' | 'OPR';

export interface MicroStep {
  signals: Signal[];
  alu?: AluOp;
  src?: AluSrc;
  when?: Condition;
}

/** What the optional second byte of an instruction means. */
export type OperandKind = 'none' | 'imm' | 'addr' | 'port';

export interface InstructionDef {
  opcode: number;
  mnemonic: string;
  /** Assembler pattern, e.g. `ADD #n`, `LDA [B]`, `IN p`. */
  syntax: string;
  operand: OperandKind;
  summary: string;
  /** Flags affected, for docs (`Z C N`). */
  flags?: string;
  steps: MicroStep[];
}

export interface Microcode {
  name: string;
  fetch: MicroStep[];
  interrupt: MicroStep[];
  instructions: InstructionDef[];
}

// ------------------------------------------------------------------ text form

export interface ParseResult<T> {
  value: T;
  errors: string[];
}

/** Parse one step such as `?Z MEMO PCI END` or `ALU=ADD SRC=OPR ALUO AI FU`. */
export function parseStep(text: string): ParseResult<MicroStep> {
  const step: MicroStep = { signals: [] };
  const errors: string[] = [];
  for (const raw of text.trim().split(/\s+/).filter(Boolean)) {
    const tok = raw.toUpperCase();
    if (tok.startsWith('?')) {
      const c = tok.slice(1);
      if ((CONDITIONS as readonly string[]).includes(c) && c !== '') step.when = c as Condition;
      else errors.push(`Unknown condition "${raw}" (use ?Z ?NZ ?C ?NC ?N ?NN)`);
    } else if (tok.startsWith('ALU=')) {
      const op = tok.slice(4);
      if ((ALU_OPS as readonly string[]).includes(op)) step.alu = op as AluOp;
      else errors.push(`Unknown ALU operation "${op}"`);
    } else if (tok.startsWith('SRC=')) {
      const src = tok.slice(4);
      if (src === 'B' || src === 'OPR') step.src = src;
      else errors.push(`ALU source must be B or OPR, not "${src}"`);
    } else if ((SIGNALS as readonly string[]).includes(tok)) {
      if (!step.signals.includes(tok as Signal)) step.signals.push(tok as Signal);
    } else {
      errors.push(`Unknown signal "${raw}"`);
    }
  }
  return { value: step, errors };
}

/** Parse `step | step | step`. An empty string is zero steps. */
export function parseSteps(text: string): ParseResult<MicroStep[]> {
  const errors: string[] = [];
  const steps = text.trim()
    ? text.split('|').map((part, i) => {
        const r = parseStep(part);
        r.errors.forEach((e) => errors.push(`step ${i + 1}: ${e}`));
        return r.value;
      })
    : [];
  return { value: steps, errors };
}

/** Canonical text for a step: condition, drivers, latches, counters, ALU settings. */
export function formatStep(step: MicroStep): string {
  const parts: string[] = [];
  if (step.when) parts.push('?' + step.when);
  for (const s of SIGNALS) if (step.signals.includes(s) && s !== 'END') parts.push(s);
  if (step.alu) parts.push('ALU=' + step.alu);
  if (step.src) parts.push('SRC=' + step.src);
  if (step.signals.includes('END')) parts.push('END');
  return parts.join(' ');
}

export function formatSteps(steps: MicroStep[]): string {
  return steps.map(formatStep).join(' | ');
}

function S(text: string): MicroStep[] {
  const r = parseSteps(text);
  if (r.errors.length) throw new Error(`Bad built-in microcode "${text}": ${r.errors.join('; ')}`);
  return r.value;
}

// ------------------------------------------------------------------ the default ISA

const OPERAND_FETCH = 'PCO MARI | MEMO OPI PC+';

type Row = [
  opcode: number,
  syntax: string,
  operand: OperandKind,
  summary: string,
  flags: string,
  steps: string,
];

const ROWS: Row[] = [
  [0x00, 'NOP', 'none', 'Do nothing for one instruction.', '', 'END'],
  [0x01, 'HLT', 'none', 'Halt: stop until reset or an interrupt.', '', 'HLT END'],

  [0x10, 'LDI n', 'imm', 'Load the number n into A.', '', 'PCO MARI | MEMO AI PC+ END'],
  [0x11, 'LDA a', 'addr', 'Load A from memory address a.', '', 'PCO MARI | MEMO MARI PC+ | MEMO AI END'],
  [0x12, 'LDA [B]', 'none', 'Load A from the address held in B.', '', 'BO MARI | MEMO AI END'],
  [0x13, 'LDA B', 'none', 'Copy B into A.', '', 'BO AI END'],
  [0x14, 'LDB a', 'addr', 'Load B from memory address a.', '', 'PCO MARI | MEMO MARI PC+ | MEMO BI END'],
  [0x15, 'LDB #n', 'imm', 'Load the number n into B.', '', 'PCO MARI | MEMO BI PC+ END'],
  [0x16, 'LDB A', 'none', 'Copy A into B.', '', 'AO BI END'],
  [0x17, 'STA a', 'addr', 'Store A at memory address a.', '', 'PCO MARI | MEMO MARI PC+ | AO MEMI END'],
  [0x18, 'STA [B]', 'none', 'Store A at the address held in B.', '', 'BO MARI | AO MEMI END'],

  [0x20, 'ADD B', 'none', 'A = A + B.', 'Z C N', 'ALU=ADD SRC=B ALUO AI FU END'],
  [0x21, 'ADD #n', 'imm', 'A = A + n.', 'Z C N', `${OPERAND_FETCH} | ALU=ADD SRC=OPR ALUO AI FU END`],
  [0x22, 'SUB B', 'none', 'A = A − B (C = borrow).', 'Z C N', 'ALU=SUB SRC=B ALUO AI FU END'],
  [
    0x23,
    'SUB #n',
    'imm',
    'A = A − n (C = borrow).',
    'Z C N',
    `${OPERAND_FETCH} | ALU=SUB SRC=OPR ALUO AI FU END`,
  ],
  [0x24, 'AND B', 'none', 'A = A AND B (bitwise).', 'Z N', 'ALU=AND SRC=B ALUO AI FU END'],
  [
    0x25,
    'AND #n',
    'imm',
    'A = A AND n (bitwise).',
    'Z N',
    `${OPERAND_FETCH} | ALU=AND SRC=OPR ALUO AI FU END`,
  ],
  [0x26, 'OR B', 'none', 'A = A OR B (bitwise).', 'Z N', 'ALU=OR SRC=B ALUO AI FU END'],
  [0x27, 'OR #n', 'imm', 'A = A OR n (bitwise).', 'Z N', `${OPERAND_FETCH} | ALU=OR SRC=OPR ALUO AI FU END`],
  [0x28, 'XOR B', 'none', 'A = A XOR B (bitwise).', 'Z N', 'ALU=XOR SRC=B ALUO AI FU END'],
  [
    0x29,
    'XOR #n',
    'imm',
    'A = A XOR n (bitwise).',
    'Z N',
    `${OPERAND_FETCH} | ALU=XOR SRC=OPR ALUO AI FU END`,
  ],
  [0x2a, 'CMP B', 'none', 'Compare A with B: set flags from A − B, keep A.', 'Z C N', 'ALU=SUB SRC=B FU END'],
  [
    0x2b,
    'CMP #n',
    'imm',
    'Compare A with n: set flags from A − n, keep A.',
    'Z C N',
    `${OPERAND_FETCH} | ALU=SUB SRC=OPR FU END`,
  ],
  [0x2c, 'NOT', 'none', 'A = NOT A (flip every bit).', 'Z N', 'ALU=NOT ALUO AI FU END'],
  [0x2d, 'SHL', 'none', 'Shift A left one bit (C = bit 7).', 'Z C N', 'ALU=SHL ALUO AI FU END'],
  [0x2e, 'SHR', 'none', 'Shift A right one bit (C = bit 0).', 'Z C N', 'ALU=SHR ALUO AI FU END'],

  [0x40, 'JMP a', 'addr', 'Jump to address a.', '', 'PCO MARI | MEMO PCI END'],
  [
    0x41,
    'JZ a',
    'addr',
    'Jump to a if Z is set (last result was zero).',
    '',
    'PCO MARI | ?Z MEMO PCI END | PC+ END',
  ],
  [
    0x42,
    'JNZ a',
    'addr',
    'Jump to a if Z is clear (last result was not zero).',
    '',
    'PCO MARI | ?NZ MEMO PCI END | PC+ END',
  ],
  [
    0x43,
    'JC a',
    'addr',
    'Jump to a if C is set (carry, or borrow after SUB/CMP).',
    '',
    'PCO MARI | ?C MEMO PCI END | PC+ END',
  ],
  [
    0x44,
    'CALL a',
    'addr',
    'Push the return address, then jump to a.',
    '',
    'PCO MARI | MEMO OPI PC+ SP- | SPO MARI | PCO MEMI | OPO PCI END',
  ],
  [0x45, 'RET', 'none', 'Return: pop the return address into PC.', '', 'SPO MARI | MEMO PCI SP+ END'],

  [0x50, 'PUSH A', 'none', 'Push A onto the stack.', '', 'SP- | SPO MARI | AO MEMI END'],
  [0x51, 'PUSH B', 'none', 'Push B onto the stack.', '', 'SP- | SPO MARI | BO MEMI END'],
  [0x52, 'PUSH F', 'none', 'Push FLAGS onto the stack.', '', 'SP- | SPO MARI | FO MEMI END'],
  [0x53, 'POP A', 'none', 'Pop the top of the stack into A.', '', 'SPO MARI | MEMO AI SP+ END'],
  [0x54, 'POP B', 'none', 'Pop the top of the stack into B.', '', 'SPO MARI | MEMO BI SP+ END'],
  [0x55, 'POP F', 'none', 'Pop the top of the stack into FLAGS.', 'Z C N', 'SPO MARI | MEMO FI SP+ END'],

  [0x60, 'IN p', 'port', 'Read I/O port p into A.', '', 'PCO MARI | MEMO MARI PC+ | IOO AI END'],
  [0x61, 'OUT p', 'port', 'Write A to I/O port p.', '', 'PCO MARI | MEMO MARI PC+ | AO IOI END'],
];

export const DEFAULT_MICROCODE: Microcode = Object.freeze({
  name: 'SS-8 default',
  fetch: S('PCO MARI | MEMO II PC+'),
  interrupt: S('SP- | SPO MARI | PCO MEMI | VECO PCI END'),
  instructions: ROWS.map(([opcode, syntax, operand, summary, flags, steps]) => ({
    opcode,
    mnemonic: syntax.split(/\s+/)[0]!,
    syntax,
    operand,
    summary,
    flags: flags || undefined,
    steps: S(steps),
  })),
}) as Microcode;

/** Deep copy (microcode is edited in the Lab and stored per CPU part). */
export function cloneMicrocode(mc: Microcode): Microcode {
  return JSON.parse(JSON.stringify(mc)) as Microcode;
}

// ------------------------------------------------------------------ storage form

type StoredRow = [
  opcode: number,
  syntax: string,
  operand: OperandKind,
  summary: string,
  flags: string,
  steps: string,
];

interface StoredMicrocode {
  name: string;
  fetch: string;
  interrupt: string;
  instructions: StoredRow[];
}

/** Compact JSON (text-form steps) for the CPU's `microcode` property and share links. */
export function serializeMicrocode(mc: Microcode): string {
  const stored: StoredMicrocode = {
    name: mc.name,
    fetch: formatSteps(mc.fetch),
    interrupt: formatSteps(mc.interrupt),
    instructions: mc.instructions.map((d) => [
      d.opcode,
      d.syntax,
      d.operand,
      d.summary,
      d.flags ?? '',
      formatSteps(d.steps),
    ]),
  };
  return JSON.stringify(stored);
}

const OPERAND_KINDS: OperandKind[] = ['none', 'imm', 'addr', 'port'];

/**
 * Parse a stored microcode property. An empty string means the default microcode.
 * Problems are reported, and whatever could be read is still returned.
 */
export function parseMicrocode(text: string): { mc: Microcode; errors: string[] } {
  if (!text.trim()) return { mc: DEFAULT_MICROCODE, errors: [] };
  const errors: string[] = [];
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return {
      mc: DEFAULT_MICROCODE,
      errors: ['The microcode is not valid JSON, so the default microcode is used.'],
    };
  }
  if (!raw || typeof raw !== 'object') {
    return {
      mc: DEFAULT_MICROCODE,
      errors: ['The microcode is not an object, so the default microcode is used.'],
    };
  }
  const o = raw as Partial<StoredMicrocode>;
  const steps = (s: unknown, where: string): MicroStep[] => {
    if (typeof s !== 'string') {
      errors.push(`${where}: missing steps`);
      return [];
    }
    const r = parseSteps(s);
    r.errors.forEach((e) => errors.push(`${where}: ${e}`));
    return r.value;
  };
  const instructions: InstructionDef[] = [];
  if (Array.isArray(o.instructions)) {
    for (const row of o.instructions) {
      if (!Array.isArray(row) || row.length < 6) {
        errors.push('An instruction row is malformed and was skipped.');
        continue;
      }
      const [opcode, syntax, operand, summary, flags, text] = row as unknown[];
      if (typeof opcode !== 'number' || typeof syntax !== 'string') {
        errors.push('An instruction row has no opcode or syntax and was skipped.');
        continue;
      }
      const kind = OPERAND_KINDS.includes(operand as OperandKind) ? (operand as OperandKind) : 'none';
      instructions.push({
        opcode: opcode & 0xff,
        mnemonic: (syntax.trim().split(/\s+/)[0] ?? '').toUpperCase(),
        syntax: syntax.trim(),
        operand: kind,
        summary: typeof summary === 'string' ? summary : '',
        flags: typeof flags === 'string' && flags ? flags : undefined,
        steps: steps(text, syntax),
      });
    }
  } else {
    errors.push('No instruction list found.');
  }
  return {
    mc: {
      name: typeof o.name === 'string' && o.name ? o.name : 'Custom microcode',
      fetch: steps(o.fetch, 'fetch'),
      interrupt: steps(o.interrupt, 'interrupt'),
      instructions,
    },
    errors,
  };
}

// ------------------------------------------------------------------ syntax templates

export type OperandTemplate =
  | { kind: 'none' }
  | { kind: 'imm'; hash: 'required' | 'optional' }
  | { kind: 'addr' }
  | { kind: 'port' }
  | { kind: 'literal'; text: string };

const REGISTER_LITERAL = /^\[?[A-Z]{1,3}\]?$/;

/** Parse an assembler pattern such as `ADD #n` into mnemonic + operand template. */
export function parseSyntax(
  syntax: string,
): { mnemonic: string; operand: OperandTemplate } | { error: string } {
  const parts = syntax.trim().split(/\s+/);
  const mnemonic = (parts[0] ?? '').toUpperCase();
  if (!/^[A-Z][A-Z0-9]{0,5}$/.test(mnemonic)) {
    return { error: `Mnemonic "${parts[0] ?? ''}" must be 1–6 letters/digits, starting with a letter` };
  }
  if (parts.length > 2) return { error: 'Only one operand is allowed' };
  const op = parts[1];
  if (op === undefined) return { mnemonic, operand: { kind: 'none' } };
  if (op === 'n') return { mnemonic, operand: { kind: 'imm', hash: 'optional' } };
  if (op === '#n') return { mnemonic, operand: { kind: 'imm', hash: 'required' } };
  if (op === 'a') return { mnemonic, operand: { kind: 'addr' } };
  if (op === 'p') return { mnemonic, operand: { kind: 'port' } };
  const lit = op.toUpperCase();
  if (REGISTER_LITERAL.test(lit)) return { mnemonic, operand: { kind: 'literal', text: lit } };
  return { error: `Unknown operand pattern "${op}" (use n, #n, a, p or a register like B or [B])` };
}

export function templateOperandKind(t: OperandTemplate): OperandKind {
  switch (t.kind) {
    case 'imm':
      return 'imm';
    case 'addr':
      return 'addr';
    case 'port':
      return 'port';
    default:
      return 'none';
  }
}

// ------------------------------------------------------------------ compiled form

/** A micro-step packed into integers for the CPU's inner loop. */
export interface CStep {
  mask: number;
  alu: number;
  src: number; // 0 = B, 1 = OPR
  when: number; // index into CONDITIONS, 0 = always
}

export interface CompiledMicrocode {
  fetch: CStep[];
  interrupt: CStep[];
  ops: (CStep[] | undefined)[];
  defs: (InstructionDef | undefined)[];
  source: Microcode;
}

export function compileStep(step: MicroStep): CStep {
  let mask = 0;
  for (const s of step.signals) mask |= SIG[s];
  return {
    mask,
    alu: ALU_OPS.indexOf(step.alu ?? 'PASS'),
    src: step.src === 'OPR' ? 1 : 0,
    when: step.when ? CONDITIONS.indexOf(step.when) : 0,
  };
}

export function compileMicrocode(mc: Microcode): CompiledMicrocode {
  const ops: (CStep[] | undefined)[] = new Array(256).fill(undefined);
  const defs: (InstructionDef | undefined)[] = new Array(256).fill(undefined);
  for (const def of mc.instructions) {
    if (def.opcode < 0 || def.opcode > 255 || ops[def.opcode]) continue;
    ops[def.opcode] = def.steps.map(compileStep);
    defs[def.opcode] = def;
  }
  return {
    fetch: mc.fetch.map(compileStep),
    interrupt: mc.interrupt.map(compileStep),
    ops,
    defs,
    source: mc,
  };
}

// ------------------------------------------------------------------ validation

export interface MicrocodeIssue {
  severity: 'error' | 'warning';
  opcode?: number;
  step?: number;
  message: string;
}

/**
 * Sanity-check microcode for the Microcode Lab. Nothing here *blocks* running it:
 * broken microcode is a great way to learn, so these are explanations, not rules.
 */
export function validateMicrocode(mc: Microcode): MicrocodeIssue[] {
  const issues: MicrocodeIssue[] = [];
  const seenOpcodes = new Map<number, string>();
  const seenSyntax = new Map<string, number>();

  const checkSteps = (steps: MicroStep[], opcode?: number) => {
    steps.forEach((st, i) => {
      const drivers = st.signals.filter((s) => DRIVER_SIGNALS.includes(s));
      const latches = st.signals.filter((s) => LATCH_SIGNALS.includes(s));
      if (drivers.length > 1) {
        issues.push({
          severity: 'warning',
          opcode,
          step: i,
          message: `${drivers.join(' and ')} drive the bus at the same time: a bus conflict.`,
        });
      }
      if (latches.length > 0 && drivers.length === 0) {
        issues.push({
          severity: 'warning',
          opcode,
          step: i,
          message: `${latches.join(', ')} latch the bus but nothing drives it, so they read a floating 0xFF.`,
        });
      }
      if (st.signals.includes('ALUO') && !st.alu) {
        issues.push({
          severity: 'warning',
          opcode,
          step: i,
          message: 'ALUO without ALU=… outputs PASS (a copy of B/OPR).',
        });
      }
    });
  };

  checkSteps(mc.fetch);
  checkSteps(mc.interrupt);
  if (!mc.fetch.some((s) => s.signals.includes('II'))) {
    issues.push({
      severity: 'error',
      message: 'The fetch sequence never loads IR (II), so no instruction can be decoded.',
    });
  }

  for (const def of mc.instructions) {
    const hex = def.opcode.toString(16).toUpperCase().padStart(2, '0');
    if (!Number.isInteger(def.opcode) || def.opcode < 0 || def.opcode > 255) {
      issues.push({
        severity: 'error',
        opcode: def.opcode,
        message: `Opcode ${def.opcode} is outside 00–FF.`,
      });
      continue;
    }
    const prev = seenOpcodes.get(def.opcode);
    if (prev) {
      issues.push({
        severity: 'error',
        opcode: def.opcode,
        message: `Opcode ${hex} is used by both ${prev} and ${def.syntax}.`,
      });
    }
    seenOpcodes.set(def.opcode, def.syntax);

    const parsed = parseSyntax(def.syntax);
    if ('error' in parsed) {
      issues.push({ severity: 'error', opcode: def.opcode, message: parsed.error });
    } else {
      const key = `${parsed.mnemonic} ${parsed.operand.kind === 'literal' ? parsed.operand.text : parsed.operand.kind}`;
      if (seenSyntax.has(key)) {
        issues.push({
          severity: 'error',
          opcode: def.opcode,
          message: `"${def.syntax}" looks the same to the assembler as opcode ${seenSyntax.get(key)!.toString(16).toUpperCase().padStart(2, '0')}.`,
        });
      }
      seenSyntax.set(key, def.opcode);
      if (templateOperandKind(parsed.operand) !== def.operand) {
        issues.push({
          severity: 'error',
          opcode: def.opcode,
          message: `The pattern "${def.syntax}" doesn't match the operand type "${def.operand}".`,
        });
      }
    }

    if (def.operand !== 'none') {
      // Skipping the operand: count past it (PC+) or jump away (PCI).
      const advances = def.steps.some((s) => s.signals.includes('PC+') || s.signals.includes('PCI'));
      if (!advances) {
        issues.push({
          severity: 'warning',
          opcode: def.opcode,
          message: `${def.syntax} has an operand byte but never does PC+ past it, so the CPU will run the operand as the next instruction.`,
        });
      }
    }
    checkSteps(def.steps, def.opcode);
  }
  return issues;
}

/** Number of clock cycles an instruction takes (fetch + execute; conditional steps count as 1). */
export function instructionCycles(mc: Microcode, def: InstructionDef): { min: number; max: number } {
  const fetch = mc.fetch.length;
  let max = 0;
  let min = Infinity;
  // Walk the steps: a conditional step that ENDs may finish early when taken.
  for (let i = 0; i < def.steps.length; i++) {
    const st = def.steps[i]!;
    if (st.signals.includes('END')) {
      if (st.when) {
        min = Math.min(min, i + 1);
        continue;
      }
      min = Math.min(min, i + 1);
      max = Math.max(max, i + 1);
      break;
    }
    if (i === def.steps.length - 1) {
      min = Math.min(min, i + 1);
      max = Math.max(max, i + 1);
    }
  }
  if (def.steps.length === 0) {
    min = 0;
    max = 0;
  }
  return { min: fetch + min, max: fetch + Math.max(max, min) };
}
