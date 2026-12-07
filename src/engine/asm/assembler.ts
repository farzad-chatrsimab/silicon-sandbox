/**
 * A friendly two-pass assembler for the SS-8.
 *
 * The instruction set is read from the microcode, so instructions added in the
 * Microcode Lab can be used straight away.
 *
 *   ; comment
 *   SCREEN = 0xF0           ; a constant (also: .equ SCREEN, 0xF0)
 *   .org 0x00               ; where the next byte goes
 *   start:  LDI 5           ; a label, then an instruction
 *           ADD #3          ; # means "this number", not "the byte at this address"
 *           STA 0x80        ; a bare number is an address
 *           LDA [B]         ; indirect: the address is in B
 *           JMP start
 *   msg:    .string "HI"    ; bytes + a zero at the end
 *           .byte 1, 2, 'A', 0b1010, $FF
 *           .fill 4, 0
 *
 * Numbers: 42, 0x2A, $2A, 2Ah, 0b101010, %101010, 'A'. Expressions: + - * / % & | ^ ~ << >> ( ),
 * and `$` alone means "the current address". Labels and constants ignore case.
 */
import {
  DEFAULT_MICROCODE,
  parseSyntax,
  type InstructionDef,
  type Microcode,
  type OperandTemplate,
} from '../isa/microcode';

export interface AsmDiagnostic {
  /** 1-based source line. */
  line: number;
  /** Column range within the line (0-based, end exclusive), when known. */
  from?: number;
  to?: number;
  severity: 'error' | 'warning';
  message: string;
}

export interface ListingLine {
  line: number;
  addr: number;
  bytes: number[];
}

export interface AsmResult {
  ok: boolean;
  /** The 256-byte address space with the program in it. */
  image: Uint8Array;
  /** 1 where a byte was emitted. */
  used: Uint8Array;
  /** Source line (1-based) that produced each address, or 0. */
  lineOf: Int32Array;
  listing: ListingLine[];
  /** Labels and constants (upper-case keys → value). */
  symbols: Record<string, number>;
  /** Label names as written, with their addresses. */
  labels: { name: string; addr: number; line: number }[];
  diagnostics: AsmDiagnostic[];
  /** Lowest and highest+1 address used (0, 0 when empty). */
  start: number;
  end: number;
  size: number;
}

interface Candidate {
  def: InstructionDef;
  template: OperandTemplate;
}

const tableCache = new WeakMap<Microcode, Map<string, Candidate[]>>();

/** Mnemonic → instruction forms, from the microcode. */
export function instructionTable(mc: Microcode): Map<string, Candidate[]> {
  const cached = tableCache.get(mc);
  if (cached) return cached;
  const table = new Map<string, Candidate[]>();
  for (const def of mc.instructions) {
    const parsed = parseSyntax(def.syntax);
    if ('error' in parsed) continue;
    const list = table.get(parsed.mnemonic) ?? [];
    list.push({ def, template: parsed.operand });
    table.set(parsed.mnemonic, list);
  }
  tableCache.set(mc, table);
  return table;
}

const REGISTERS = new Set(['A', 'B', 'F', 'PC', 'SP', 'IR', 'MAR', 'OPR']);

// ------------------------------------------------------------------ expressions

type Tok =
  | { t: 'num'; v: number; at: number }
  | { t: 'id'; v: string; at: number }
  | { t: 'op'; v: string; at: number }
  | { t: 'here'; at: number };

class AsmError extends Error {
  constructor(
    message: string,
    readonly from?: number,
    readonly to?: number,
  ) {
    super(message);
  }
}

/** Parse a number literal; returns NaN if it isn't one. */
export function parseNumber(text: string): number {
  const s = text.trim();
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^0x([0-9a-f]+)$/i))) return parseInt(m[1]!, 16);
  if ((m = s.match(/^\$([0-9a-f]+)$/i))) return parseInt(m[1]!, 16);
  if ((m = s.match(/^([0-9][0-9a-f]*)h$/i))) return parseInt(m[1]!, 16);
  if ((m = s.match(/^0b([01]+)$/i))) return parseInt(m[1]!, 2);
  if ((m = s.match(/^%([01]+)$/))) return parseInt(m[1]!, 2);
  if (/^[0-9]+$/.test(s)) return parseInt(s, 10);
  if ((m = s.match(/^'(\\?.)'$/))) return charCode(m[1]!);
  return NaN;
}

function charCode(c: string): number {
  if (c.length === 2 && c[0] === '\\') {
    const e: Record<string, number> = { n: 10, r: 13, t: 9, '0': 0, '\\': 92, "'": 39, '"': 34 };
    return e[c[1]!] ?? c.charCodeAt(1);
  }
  return c.charCodeAt(0);
}

function tokenize(text: string, offset: number): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const at = offset + i;
    const rest = text.slice(i);
    let m: RegExpMatchArray | null;
    if ((m = rest.match(/^'(\\.|[^\\'])'/))) {
      toks.push({ t: 'num', v: charCode(m[1]!), at });
      i += m[0].length;
    } else if (
      (m = rest.match(/^(0x[0-9a-f]+|0b[01]+|\$[0-9a-f]+|%[01]+|[0-9][0-9a-f]*h(?![\w])|[0-9]+)/i))
    ) {
      const v = parseNumber(m[0]);
      if (Number.isNaN(v)) throw new AsmError(`"${m[0]}" is not a number`, at, at + m[0].length);
      toks.push({ t: 'num', v, at });
      i += m[0].length;
    } else if ((m = rest.match(/^[A-Za-z_.][\w.]*/))) {
      toks.push({ t: 'id', v: m[0], at });
      i += m[0].length;
    } else if (rest.startsWith('<<') || rest.startsWith('>>')) {
      toks.push({ t: 'op', v: rest.slice(0, 2), at });
      i += 2;
    } else if (c === '$') {
      toks.push({ t: 'here', at });
      i++;
    } else if ('+-*/%&|^~()'.includes(c)) {
      toks.push({ t: 'op', v: c, at });
      i++;
    } else {
      throw new AsmError(`Unexpected "${c}"`, at, at + 1);
    }
  }
  return toks;
}

type Lookup = (name: string, at: number) => number | undefined;

/** Evaluate an expression. Returns undefined if it uses a symbol that isn't known yet. */
function evaluate(text: string, offset: number, here: number, lookup: Lookup): number | undefined {
  const toks = tokenize(text, offset);
  if (toks.length === 0) throw new AsmError('Missing value', offset, offset + Math.max(1, text.length));
  let pos = 0;
  let unresolved = false;
  const peek = () => toks[pos];
  const isOp = (v: string) => {
    const t = toks[pos];
    return t?.t === 'op' && t.v === v;
  };
  const LEVELS = [['|'], ['^'], ['&'], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
  const binary = (level: number): number => {
    if (level >= LEVELS.length) return unary();
    let left = binary(level + 1);
    while (true) {
      const op = LEVELS[level]!.find((o) => isOp(o));
      if (!op) return left;
      const at = peek()!.at;
      pos++;
      const right = binary(level + 1);
      switch (op) {
        case '|':
          left |= right;
          break;
        case '^':
          left ^= right;
          break;
        case '&':
          left &= right;
          break;
        case '<<':
          left <<= right;
          break;
        case '>>':
          left >>= right;
          break;
        case '+':
          left += right;
          break;
        case '-':
          left -= right;
          break;
        case '*':
          left *= right;
          break;
        default:
          if (right === 0 && !unresolved) throw new AsmError('Division by zero', at, at + 1);
          left = right === 0 ? 0 : op === '/' ? Math.trunc(left / right) : left % right;
      }
    }
  };
  const unary = (): number => {
    if (isOp('-')) {
      pos++;
      return -unary();
    }
    if (isOp('+')) {
      pos++;
      return unary();
    }
    if (isOp('~')) {
      pos++;
      return ~unary() & 0xff;
    }
    return primary();
  };
  const primary = (): number => {
    const t = peek();
    if (!t) throw new AsmError('Expression ends too early', offset + text.length, offset + text.length + 1);
    pos++;
    if (t.t === 'num') return t.v;
    if (t.t === 'here') return here;
    if (t.t === 'id') {
      const v = lookup(t.v, t.at);
      if (v === undefined) {
        unresolved = true;
        return 0;
      }
      return v;
    }
    if (t.v === '(') {
      const v = binary(0);
      if (!isOp(')')) throw new AsmError('Missing ")"', t.at, t.at + 1);
      pos++;
      return v;
    }
    throw new AsmError(`Unexpected "${t.v}"`, t.at, t.at + t.v.length);
  };
  const v = binary(0);
  if (pos < toks.length) {
    const t = toks[pos]!;
    throw new AsmError('Unexpected text after the value', t.at, offset + text.length);
  }
  return unresolved ? undefined : v;
}

// ------------------------------------------------------------------ statements

type Stmt =
  | {
      kind: 'ins';
      line: number;
      addr: number;
      cand: Candidate;
      expr: string | null;
      exprAt: number;
      text: string;
    }
  | {
      kind: 'bytes';
      line: number;
      addr: number;
      items: { expr: string; at: number }[];
      size: number;
      raw: string;
      rawAt: number;
    }
  | { kind: 'fill'; line: number; addr: number; count: number; expr: string; at: number };

interface SymbolDef {
  name: string;
  line: number;
  value?: number;
  expr?: string;
  exprAt?: number;
  here?: number;
  label: boolean;
  resolving?: boolean;
}

/** Strip a `;` comment, ignoring semicolons inside quotes. */
function stripComment(line: string): string {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === ';') return line.slice(0, i);
  }
  return line;
}

/** Split a directive's argument list on commas outside quotes. */
function splitArgs(text: string, offset: number): { expr: string; at: number }[] {
  const out: { expr: string; at: number }[] = [];
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === ',' || c === undefined) {
      const piece = text.slice(start, i);
      const lead = piece.length - piece.trimStart().length;
      out.push({ expr: piece.trim(), at: offset + start + lead });
      start = i + 1;
    }
  }
  return out.filter((a, i, arr) => a.expr !== '' || arr.length > 1);
}

function unescape(s: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && i + 1 < s.length) {
      out.push(charCode(s.slice(i, i + 2)));
      i++;
    } else out.push(s.charCodeAt(i) & 0xff);
  }
  return out;
}

export function assemble(source: string, mc: Microcode = DEFAULT_MICROCODE): AsmResult {
  const table = instructionTable(mc);
  const diagnostics: AsmDiagnostic[] = [];
  const err = (line: number, message: string, from?: number, to?: number) =>
    diagnostics.push({ line, message, from, to, severity: 'error' });
  const warn = (line: number, message: string, from?: number, to?: number) =>
    diagnostics.push({ line, message, from, to, severity: 'warning' });

  const symbols = new Map<string, SymbolDef>();
  const stmts: Stmt[] = [];
  const lines = source.split(/\r?\n/);
  let pc = 0;

  const resolve = (name: string, line: number): number | undefined => {
    const s = symbols.get(name.toUpperCase());
    if (!s) return undefined;
    if (s.value !== undefined) return s.value;
    if (s.expr === undefined || s.resolving) return undefined;
    s.resolving = true;
    try {
      const v = evaluate(s.expr, s.exprAt ?? 0, s.here ?? 0, (n) => resolve(n, line));
      if (v !== undefined) s.value = v;
      return v;
    } catch {
      return undefined;
    } finally {
      s.resolving = false;
    }
  };

  const define = (name: string, line: number, at: number, def: Omit<SymbolDef, 'name' | 'line'>): void => {
    const key = name.toUpperCase();
    if (REGISTERS.has(key)) {
      err(line, `"${name}" is a register name, so it can't be a label or constant`, at, at + name.length);
      return;
    }
    if (table.has(key)) {
      err(line, `"${name}" is an instruction name, so it can't be a label or constant`, at, at + name.length);
      return;
    }
    const prev = symbols.get(key);
    if (prev) {
      err(line, `"${name}" is already defined on line ${prev.line}`, at, at + name.length);
      return;
    }
    symbols.set(key, { name, line, ...def });
  };

  // ---------------------------------------------------------------- pass 1
  lines.forEach((raw, i) => {
    const line = i + 1;
    let text = stripComment(raw);
    let col = 0;
    // Labels (one or more) at the start of the line.
    while (true) {
      const m = text.match(/^(\s*)([A-Za-z_.][\w.]*)\s*:/);
      if (!m) break;
      const at = col + m[1]!.length;
      define(m[2]!, line, at, { value: pc, label: true });
      col += m[0].length;
      text = text.slice(m[0].length);
    }
    const lead = text.length - text.trimStart().length;
    col += lead;
    text = text.trim();
    if (!text) return;

    // Constants: NAME = expr, NAME equ expr, .equ NAME, expr
    let m = text.match(/^([A-Za-z_][\w]*)\s*(?:=|\s(?:\.?equ)\s)\s*(.+)$/i);
    if (!m) {
      const e = text.match(/^\.(?:equ|define|set)\s+([A-Za-z_][\w]*)\s*[,\s]\s*(.+)$/i);
      if (e) m = e;
    }
    if (m) {
      const exprAt = col + text.indexOf(m[2]!, m[1]!.length);
      define(m[1]!, line, col, { expr: m[2]!.trim(), exprAt, here: pc, label: false });
      return;
    }

    const word = text.match(/^(\S+)\s*(.*)$/)!;
    const op = word[1]!;
    const rest = word[2]!;
    const restAt = col + text.length - rest.length;

    if (op.startsWith('.')) {
      const dir = op.toLowerCase();
      switch (dir) {
        case '.org': {
          try {
            const v = evaluate(rest, restAt, pc, (n) => resolve(n, line));
            if (v === undefined)
              err(line, '.org needs a value that is already known here', restAt, restAt + rest.length);
            else if (v < 0 || v > 255)
              err(line, `.org ${v} is outside the address space (0–255)`, restAt, restAt + rest.length);
            else pc = v;
          } catch (e) {
            const x = e as AsmError;
            err(line, x.message, x.from, x.to);
          }
          return;
        }
        case '.byte':
        case '.db':
        case '.ascii':
        case '.string':
        case '.asciz': {
          const items = splitArgs(rest, restAt);
          if (!items.length || items.every((x) => !x.expr)) {
            err(line, `${op} needs at least one value`, col, col + op.length);
            return;
          }
          let size = 0;
          for (const it of items) {
            const s = it.expr.match(/^"((?:\\.|[^"\\])*)"$/);
            size += s ? unescape(s[1]!).length : 1;
          }
          if (dir === '.string' || dir === '.asciz') size++;
          stmts.push({ kind: 'bytes', line, addr: pc, items, size, raw: dir, rawAt: col });
          pc += size;
          return;
        }
        case '.fill':
        case '.ds':
        case '.space': {
          const [count, value] = splitArgs(rest, restAt);
          if (!count?.expr) {
            err(line, `${op} needs a count, e.g. ${op} 4, 0`, col, col + op.length);
            return;
          }
          try {
            const n = evaluate(count.expr, count.at, pc, (x) => resolve(x, line));
            if (n === undefined || n < 0 || n > 256) {
              err(
                line,
                `${op} needs a known count between 0 and 256`,
                count.at,
                count.at + count.expr.length,
              );
              return;
            }
            stmts.push({
              kind: 'fill',
              line,
              addr: pc,
              count: n,
              expr: value?.expr || '0',
              at: value?.at ?? restAt,
            });
            pc += n;
          } catch (e) {
            const x = e as AsmError;
            err(line, x.message, x.from, x.to);
          }
          return;
        }
        default:
          err(
            line,
            `Unknown directive "${op}". Try .org, .byte, .string, .fill or .equ`,
            col,
            col + op.length,
          );
          return;
      }
    }

    // An instruction.
    const mnemonic = op.toUpperCase();
    const cands = table.get(mnemonic);
    if (!cands) {
      const hint = suggest(mnemonic, [...table.keys()]);
      err(line, `Unknown instruction "${op}"${hint ? `. Did you mean ${hint}?` : ''}`, col, col + op.length);
      return;
    }
    const operand = rest.trim();
    const form = classify(operand);
    const match = cands.find((c) => fits(c.template, form, operand));
    if (!match) {
      const forms = cands.map((c) => c.def.syntax).join(', ');
      const takesHash = cands.some((c) => c.template.kind === 'imm');
      const takesAddr = cands.some((c) => c.template.kind === 'addr' || c.template.kind === 'port');
      const what =
        form === 'none'
          ? `${mnemonic} needs an operand`
          : form === 'imm' && !takesHash
            ? `${mnemonic} doesn't take a # number`
            : form === 'expr' && takesHash && !takesAddr
              ? `${mnemonic} needs a # before the number`
              : `${mnemonic} can't be used like that`;
      err(line, `${what}. It can be written as: ${forms}`, col, col + text.length);
      return;
    }
    const hasOperand = match.def.operand !== 'none';
    let expr: string | null = null;
    let exprAt = restAt;
    if (hasOperand) {
      expr = form === 'imm' ? operand.slice(1).trim() : operand;
      exprAt = form === 'imm' ? restAt + rest.indexOf('#') + 1 : restAt;
      if (!expr) {
        err(line, `${mnemonic} needs a value after #`, col, col + text.length);
        return;
      }
    }
    stmts.push({ kind: 'ins', line, addr: pc, cand: match, expr, exprAt, text });
    pc += hasOperand ? 2 : 1;
  });

  // ---------------------------------------------------------------- pass 2
  const image = new Uint8Array(256);
  const used = new Uint8Array(256);
  const lineOf = new Int32Array(256);
  const listing: ListingLine[] = [];
  let overflowReported = false;

  const emit = (addr: number, bytes: number[], line: number): void => {
    for (let k = 0; k < bytes.length; k++) {
      const a = addr + k;
      if (a > 255) {
        if (!overflowReported) {
          err(
            line,
            'The program runs past the end of memory (address 0xFF). The SS-8 can only address 256 bytes.',
          );
          overflowReported = true;
        }
        return;
      }
      if (used[a]) {
        err(line, `This overlaps line ${lineOf[a]} at address 0x${hex(a)}. Use .org to move one of them.`);
        return;
      }
      used[a] = 1;
      image[a] = bytes[k]! & 0xff;
      lineOf[a] = line;
    }
    listing.push({ line, addr, bytes: bytes.map((b) => b & 0xff) });
  };

  const value = (expr: string, at: number, here: number, line: number): number | undefined => {
    try {
      const v = evaluate(expr, at, here, (n, pos) => {
        const r = resolve(n, line);
        if (r === undefined) {
          const key = n.toUpperCase();
          if (REGISTERS.has(key))
            throw new AsmError(
              `"${n}" is a register; it can't be used as a number here`,
              pos,
              pos + n.length,
            );
          const hint = suggest(key, [...symbols.keys()]);
          throw new AsmError(
            `Unknown label or constant "${n}"${hint ? `. Did you mean ${hint}?` : ''}`,
            pos,
            pos + n.length,
          );
        }
        return r;
      });
      return v;
    } catch (e) {
      const x = e as AsmError;
      err(line, x.message, x.from, x.to);
      return undefined;
    }
  };

  for (const s of stmts) {
    if (s.kind === 'ins') {
      const def = s.cand.def;
      if (def.operand === 'none') {
        emit(s.addr, [def.opcode], s.line);
        continue;
      }
      const v = value(s.expr!, s.exprAt, s.addr, s.line);
      if (v === undefined) {
        emit(s.addr, [def.opcode, 0], s.line);
        continue;
      }
      if (def.operand === 'imm') {
        if (v < -128 || v > 255)
          err(
            s.line,
            `${v} doesn't fit in a byte (use 0–255, or −128–127)`,
            s.exprAt,
            s.exprAt + s.expr!.length,
          );
      } else if (v < 0 || v > 255) {
        err(
          s.line,
          `${def.operand === 'port' ? 'Port' : 'Address'} ${v} is outside 0–255`,
          s.exprAt,
          s.exprAt + s.expr!.length,
        );
      }
      emit(s.addr, [def.opcode, v & 0xff], s.line);
    } else if (s.kind === 'bytes') {
      const bytes: number[] = [];
      for (const it of s.items) {
        const str = it.expr.match(/^"((?:\\.|[^"\\])*)"$/);
        if (str) {
          bytes.push(...unescape(str[1]!));
          continue;
        }
        if (!it.expr) {
          err(s.line, 'Empty value in the list', it.at, it.at + 1);
          bytes.push(0);
          continue;
        }
        const v = value(it.expr, it.at, s.addr + bytes.length, s.line);
        if (v !== undefined && (v < -128 || v > 255))
          err(s.line, `${v} doesn't fit in a byte`, it.at, it.at + it.expr.length);
        bytes.push(v ?? 0);
      }
      if (s.raw === '.string' || s.raw === '.asciz') bytes.push(0);
      emit(s.addr, bytes, s.line);
    } else {
      const v = value(s.expr, s.at, s.addr, s.line) ?? 0;
      if (v < -128 || v > 255) err(s.line, `${v} doesn't fit in a byte`, s.at, s.at + s.expr.length);
      emit(s.addr, new Array<number>(s.count).fill(v), s.line);
    }
  }

  // Unresolvable constants (e.g. circular definitions).
  for (const sym of symbols.values()) {
    if (sym.value === undefined && sym.expr !== undefined) {
      try {
        const v = evaluate(sym.expr, sym.exprAt ?? 0, sym.here ?? 0, (n, pos) => {
          const r = resolve(n, sym.line);
          if (r === undefined)
            throw new AsmError(`"${n}" is unknown or defined in a circle`, pos, pos + n.length);
          return r;
        });
        sym.value = v;
      } catch (e) {
        const x = e as AsmError;
        err(sym.line, `Can't work out ${sym.name}: ${x.message}`, x.from, x.to);
      }
    }
  }

  const out: Record<string, number> = {};
  const labels: AsmResult['labels'] = [];
  for (const [key, s] of symbols) {
    if (s.value === undefined) continue;
    out[key] = s.value;
    if (s.label) labels.push({ name: s.name, addr: s.value, line: s.line });
  }
  let start = 256;
  let end = 0;
  let size = 0;
  for (let a = 0; a < 256; a++) {
    if (!used[a]) continue;
    start = Math.min(start, a);
    end = a + 1;
    size++;
  }
  if (size === 0) start = 0;
  const hasCode = stmts.some((s) => s.kind === 'ins');
  if (hasCode && !stmts.some((s) => s.kind === 'ins' && /^(HLT|JMP)$/i.test(s.cand.def.mnemonic))) {
    warn(
      1,
      'The program never stops: add HLT, or a JMP back to the start, or the CPU will run into whatever comes after it.',
    );
  }
  diagnostics.sort((a, b) => a.line - b.line);
  return {
    ok: !diagnostics.some((d) => d.severity === 'error'),
    image,
    used,
    lineOf,
    listing,
    symbols: out,
    labels,
    diagnostics,
    start,
    end,
    size,
  };
}

type Form = 'none' | 'imm' | 'literal' | 'expr';

function classify(operand: string): Form {
  if (!operand) return 'none';
  if (operand.startsWith('#')) return 'imm';
  const norm = operand.replace(/\s+/g, '').toUpperCase();
  if (REGISTERS.has(norm) || /^\[[A-Z]+\]$/.test(norm)) return 'literal';
  return 'expr';
}

function fits(t: OperandTemplate, form: Form, operand: string): boolean {
  switch (t.kind) {
    case 'none':
      return form === 'none';
    case 'literal':
      return form === 'literal' && operand.replace(/\s+/g, '').toUpperCase() === t.text;
    case 'imm':
      return form === 'imm' || (form === 'expr' && t.hash === 'optional');
    case 'addr':
    case 'port':
      return form === 'expr';
  }
}

function hex(v: number): string {
  return (v & 0xff).toString(16).toUpperCase().padStart(2, '0');
}

/** The closest known word (edit distance ≤ 2), for "did you mean" hints. */
function suggest(word: string, words: string[]): string | null {
  let best: string | null = null;
  let bestD = 3;
  for (const w of words) {
    const d = distance(word.toUpperCase(), w.toUpperCase());
    if (d < bestD) {
      bestD = d;
      best = w;
    }
  }
  return best;
}

function distance(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]!;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j]!;
      dp[j] = Math.min(dp[j]! + 1, dp[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length]!;
}
