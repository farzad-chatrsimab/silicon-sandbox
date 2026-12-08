/**
 * A tiny expression language for the debugger: watch expressions ("what is A + B right
 * now?") and conditional breakpoints ("stop when [COUNT] == 10").
 *
 *   A  B  PC  SP  IR  OPR  MAR  FLAGS (or F)   registers of the CPU being debugged
 *   Z  C  N                                    one flag each, 0 or 1
 *   [0x80]   [COUNT]   [B + 1]                 the byte in memory at an address
 *   COUNT                                      a label or constant from the program
 *   42  0x2A  $2A  2Ah  0b101010  %101010  'A' numbers, as in the assembler
 *   + - * / % << >> & | ^ ~ !                  arithmetic and bit operators
 *   == != < <= > >= && ||                      comparisons (1 = true, 0 = false)
 *
 * `=` on its own also means "equals", because that is what people type. Register and
 * flag names win over labels with the same name. Compiled expressions are closures, so
 * checking a condition after every instruction is cheap.
 */
import { parseNumber } from '../asm/assembler';

export type ExprRegister = 'a' | 'b' | 'pc' | 'sp' | 'ir' | 'opr' | 'mar' | 'flags' | 'z' | 'c' | 'n';

/** Where an expression reads its values from. */
export interface ExprEnv {
  reg(name: ExprRegister): number;
  /** The byte at a memory address, as the CPU would see it (without side effects). */
  mem(addr: number): number;
}

export interface CompiledExpr {
  text: string;
  eval(env: ExprEnv): number;
  /** It reads memory (`[…]`), not just registers. */
  usesMemory: boolean;
}

export interface ExprError {
  error: string;
  /** Character position of the problem. */
  at: number;
}

const REGISTERS: Record<string, ExprRegister> = {
  A: 'a',
  B: 'b',
  PC: 'pc',
  SP: 'sp',
  IR: 'ir',
  OPR: 'opr',
  MAR: 'mar',
  F: 'flags',
  FLAGS: 'flags',
  Z: 'z',
  C: 'c',
  N: 'n',
};

/** Names an expression may use for registers and flags (for autocomplete and docs). */
export const EXPR_REGISTERS = Object.keys(REGISTERS);

type Tok =
  | { t: 'num'; v: number; at: number }
  | { t: 'id'; v: string; at: number }
  | { t: 'op'; v: string; at: number }
  | { t: 'end'; at: number };

type Fn = (env: ExprEnv) => number;

class ExprSyntaxError extends Error {
  constructor(
    message: string,
    readonly at: number,
  ) {
    super(message);
  }
}

const OPS = [
  '<<',
  '>>',
  '<=',
  '>=',
  '==',
  '!=',
  '&&',
  '||',
  '+',
  '-',
  '*',
  '/',
  '%',
  '&',
  '|',
  '^',
  '~',
  '!',
];

function tokenize(text: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const rest = text.slice(i);
    let m: RegExpMatchArray | null;
    if ((m = rest.match(/^'(\\.|[^\\'])'/))) {
      toks.push({ t: 'num', v: parseNumber(m[0]), at: i });
      i += m[0].length;
    } else if (
      (m = rest.match(/^(0x[0-9a-f]+|0b[01]+|\$[0-9a-f]+|%[01]+|[0-9][0-9a-f]*h(?![\w])|[0-9]+)/i))
    ) {
      const v = parseNumber(m[0]);
      if (Number.isNaN(v)) throw new ExprSyntaxError(`"${m[0]}" is not a number`, i);
      toks.push({ t: 'num', v, at: i });
      i += m[0].length;
    } else if ((m = rest.match(/^[A-Za-z_.][\w.]*/))) {
      toks.push({ t: 'id', v: m[0], at: i });
      i += m[0].length;
    } else if (c === '[' || c === ']' || c === '(' || c === ')') {
      toks.push({ t: 'op', v: c, at: i });
      i++;
    } else {
      const op = OPS.find((o) => rest.startsWith(o));
      if (op) {
        toks.push({ t: 'op', v: op, at: i });
        i += op.length;
      } else if (c === '=' || c === '<' || c === '>') {
        // A single `=` means "equals"; lone < and > are comparisons.
        toks.push({ t: 'op', v: c === '=' ? '==' : c, at: i });
        i++;
      } else {
        throw new ExprSyntaxError(`Unexpected "${c}"`, i);
      }
    }
  }
  toks.push({ t: 'end', at: text.length });
  return toks;
}

/** Binding power of each binary operator (higher binds tighter), as in C. */
const BINARY: Record<string, number> = {
  '||': 1,
  '&&': 2,
  '|': 3,
  '^': 4,
  '&': 5,
  '==': 6,
  '!=': 6,
  '<': 7,
  '<=': 7,
  '>': 7,
  '>=': 7,
  '<<': 8,
  '>>': 8,
  '+': 9,
  '-': 9,
  '*': 10,
  '/': 10,
  '%': 10,
};

function binary(op: string, l: Fn, r: Fn): Fn {
  switch (op) {
    case '||':
      return (e) => (l(e) || r(e) ? 1 : 0);
    case '&&':
      return (e) => (l(e) && r(e) ? 1 : 0);
    case '|':
      return (e) => l(e) | r(e);
    case '^':
      return (e) => l(e) ^ r(e);
    case '&':
      return (e) => l(e) & r(e);
    case '==':
      return (e) => (l(e) === r(e) ? 1 : 0);
    case '!=':
      return (e) => (l(e) !== r(e) ? 1 : 0);
    case '<':
      return (e) => (l(e) < r(e) ? 1 : 0);
    case '<=':
      return (e) => (l(e) <= r(e) ? 1 : 0);
    case '>':
      return (e) => (l(e) > r(e) ? 1 : 0);
    case '>=':
      return (e) => (l(e) >= r(e) ? 1 : 0);
    case '<<':
      return (e) => l(e) << (r(e) & 31);
    case '>>':
      return (e) => l(e) >>> (r(e) & 31);
    case '+':
      return (e) => l(e) + r(e);
    case '-':
      return (e) => l(e) - r(e);
    case '*':
      return (e) => Math.imul(l(e), r(e));
    case '/':
      return (e) => {
        const d = r(e);
        return d === 0 ? 0 : Math.trunc(l(e) / d);
      };
    default:
      return (e) => {
        const d = r(e);
        return d === 0 ? 0 : l(e) % d;
      };
  }
}

/**
 * Compile an expression. `symbols` are the program's labels and constants (any case).
 * Returns an error with its position instead of throwing.
 */
export function compileExpr(text: string, symbols: Record<string, number> = {}): CompiledExpr | ExprError {
  const syms = new Map<string, number>();
  for (const [k, v] of Object.entries(symbols)) syms.set(k.toUpperCase(), v);
  let usesMemory = false;
  try {
    const toks = tokenize(text);
    let pos = 0;
    const peek = () => toks[pos]!;
    const next = () => toks[pos++]!;
    const expect = (v: string, what: string) => {
      const t = next();
      if (t.t !== 'op' || t.v !== v) throw new ExprSyntaxError(`Expected ${what}`, t.at);
    };

    const primary = (): Fn => {
      const t = next();
      if (t.t === 'num') {
        const v = t.v;
        return () => v;
      }
      if (t.t === 'id') {
        const name = t.v.toUpperCase();
        const reg = REGISTERS[name];
        if (reg) return (e) => e.reg(reg);
        const v = syms.get(name);
        if (v === undefined)
          throw new ExprSyntaxError(`Unknown name "${t.v}" (not a register or a label)`, t.at);
        return () => v;
      }
      if (t.t === 'op') {
        if (t.v === '(') {
          const inner = expr(0);
          expect(')', 'a closing )');
          return inner;
        }
        if (t.v === '[') {
          const addr = expr(0);
          expect(']', 'a closing ]');
          usesMemory = true;
          return (e) => e.mem(addr(e) & 0xff) & 0xff;
        }
        if (t.v === '-') {
          const a = primary();
          return (e) => -a(e);
        }
        if (t.v === '~') {
          const a = primary();
          return (e) => ~a(e) & 0xff;
        }
        if (t.v === '!') {
          const a = primary();
          return (e) => (a(e) ? 0 : 1);
        }
        if (t.v === '+') return primary();
      }
      throw new ExprSyntaxError(t.t === 'end' ? 'Something is missing at the end' : 'Expected a value', t.at);
    };

    const expr = (min: number): Fn => {
      let left = primary();
      for (;;) {
        const t = peek();
        if (t.t !== 'op') break;
        const power = BINARY[t.v];
        if (power === undefined || power <= min) break;
        next();
        const right = expr(power);
        left = binary(t.v, left, right);
      }
      return left;
    };

    if (!text.trim()) return { error: 'Type an expression, like A or [0x80] == 5', at: 0 };
    const fn = expr(0);
    const rest = peek();
    if (rest.t !== 'end') throw new ExprSyntaxError('Unexpected text after the expression', rest.at);
    return { text, eval: fn, usesMemory };
  } catch (err) {
    if (err instanceof ExprSyntaxError) return { error: err.message, at: err.at };
    throw err;
  }
}

export function isExprError(x: CompiledExpr | ExprError): x is ExprError {
  return 'error' in x;
}
