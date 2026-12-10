import { describe, expect, it } from 'vitest';
import { romProps } from '../../../src/boards/computer';
import { CHALLENGES, challenge, checkChallenge } from '../../../src/content/challenges';
import { boardChanges } from '../../../src/content/challenges/harness';
import { SCENARIO_CHIPS } from '../../../src/content/scenarios';
import { compileBoard, type Board, type Props } from '../../../src/engine';

/** Add parts and wires to a board (ids that can't clash with the starter's). */
function edit(board: Board) {
  let n = 0;
  const fresh = (prefix: string): string => {
    let id: string;
    do id = `${prefix}${++n}`;
    while (board.parts.some((p) => p.id === id) || board.wires.some((w) => w.id === id));
    return id;
  };
  return {
    part(type: string, props: Props = {}): string {
      const id = fresh('t');
      board.parts.push({ id, type, x: 100 + n * 6, y: 100 + (n % 7) * 6, props });
      return id;
    },
    wire(a: string, ap: string, b: string, bp: string): void {
      board.wires.push({ id: fresh('tw'), a: { part: a, port: ap }, b: { part: b, port: bp } });
    },
    label(label: string): string {
      return board.parts.find((p) => p.label === label)!.id;
    },
    ofType(type: string): string {
      return board.parts.find((p) => p.type === type)!.id;
    },
    program(source: string): void {
      const rom = board.parts.find((p) => p.type === 'rom')!;
      rom.props = { ...rom.props, ...romProps(source) };
    },
  };
}

type Edit = ReturnType<typeof edit>;

function nand(e: Edit, a: [string, string], b: [string, string]): string {
  const g = e.part('nand');
  e.wire(a[0], a[1], g, 'A');
  e.wire(b[0], b[1], g, 'B');
  return g;
}

const out = (id: string): [string, string] => [id, 'Y'];

/** XOR of two outputs from four NANDs; returns the NAND of the inputs too (for carries). */
function xor(e: Edit, a: [string, string], b: [string, string]): { y: string; n1: string } {
  const n1 = nand(e, a, b);
  const n2 = nand(e, a, out(n1));
  const n3 = nand(e, b, out(n1));
  return { y: nand(e, out(n2), out(n3)), n1 };
}

function solve(id: string, fix: (e: Edit, b: Board) => void): Board {
  const b = challenge(id)!.starter();
  fix(edit(b), b);
  return b;
}

describe('challenges', () => {
  it('has eight, with unique ids and par scores', () => {
    expect(CHALLENGES).toHaveLength(8);
    expect(new Set(CHALLENGES.map((c) => c.id)).size).toBe(8);
    for (const c of CHALLENGES) {
      expect(c.par).toBeGreaterThan(0);
      expect(c.hints.length).toBeGreaterThanOrEqual(3);
    }
  });

  it.each(CHALLENGES.map((c) => [c.id, c] as const))(
    '%s: the starter builds and compiles cleanly',
    (_id, c) => {
      const board = c.starter();
      expect(board.notes.length).toBeGreaterThan(0);
      const errors = compileBoard(board).diagnostics.filter((d) => d.severity === 'error');
      // The repair shop is broken on purpose; everything else starts clean.
      if (c.id !== 'repair-shop') expect(errors).toEqual([]);
    },
  );

  it('reports an unknown challenge instead of throwing', () => {
    expect(checkChallenge('nope', challenge('smiley')!.starter()).ok).toBe(false);
  });
});

describe('XOR from NANDs', () => {
  it('fails on the empty starter', () => {
    const r = checkChallenge('xor-from-nand', challenge('xor-from-nand')!.starter());
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/NAND/);
  });

  it('passes with four NANDs', () => {
    const b = solve('xor-from-nand', (e) => {
      const { y } = xor(e, [e.label('A'), 'Y'], [e.label('B'), 'Y']);
      e.wire(y, 'Y', e.label('Y'), 'A');
    });
    expect(checkChallenge('xor-from-nand', b)).toMatchObject({ ok: true, score: 4 });
  });

  it('refuses an XOR gate', () => {
    const b = solve('xor-from-nand', (e) => {
      const g = e.part('xor');
      e.wire(e.label('A'), 'Y', g, 'A');
      e.wire(e.label('B'), 'Y', g, 'B');
      e.wire(g, 'Y', e.label('Y'), 'A');
    });
    const r = checkChallenge('xor-from-nand', b);
    expect(r.ok).toBe(false);
    expect(r.message).toContain('XOR');
  });

  it('says which row of the truth table is wrong', () => {
    const b = solve('xor-from-nand', (e) => {
      const g = nand(e, [e.label('A'), 'Y'], [e.label('B'), 'Y']);
      e.wire(g, 'Y', e.label('Y'), 'A');
    });
    const r = checkChallenge('xor-from-nand', b);
    expect(r.ok).toBe(false);
    expect(r.message).toContain('A = 0, B = 0');
    expect(r.lines?.filter((l) => !l.ok)).toHaveLength(1);
  });

  it('wants the starting parts', () => {
    const b = challenge('xor-from-nand')!.starter();
    b.parts = b.parts.filter((p) => p.label !== 'Y');
    expect(checkChallenge('xor-from-nand', b).message).toContain('“Y”');
  });
});

describe('One bit of memory', () => {
  it('passes with a 4-NAND gated latch', () => {
    const b = solve('memory-bit', (e) => {
      const d = e.label('D');
      const store = e.label('STORE');
      const set = nand(e, [d, 'Y'], [store, 'Y']);
      const reset = nand(e, [set, 'Y'], [store, 'Y']);
      const q = e.part('nand');
      const qb = e.part('nand');
      e.wire(set, 'Y', q, 'A');
      e.wire(qb, 'Y', q, 'B');
      e.wire(reset, 'Y', qb, 'A');
      e.wire(q, 'Y', qb, 'B');
      e.wire(q, 'Y', e.label('Q'), 'A');
    });
    expect(checkChallenge('memory-bit', b)).toMatchObject({ ok: true, score: 4 });
  });

  it('fails when Q just follows D', () => {
    const b = solve('memory-bit', (e) => {
      const g = e.part('and');
      e.wire(e.label('D'), 'Y', g, 'A');
      e.wire(e.label('D'), 'Y', g, 'B');
      e.wire(g, 'Y', e.label('Q'), 'A');
    });
    const r = checkChallenge('memory-bit', b);
    expect(r.ok).toBe(false);
    expect(r.message).toContain('without pressing STORE');
  });

  it('refuses a flip-flop', () => {
    const b = solve('memory-bit', (e) => {
      const ff = e.part('dff');
      e.wire(e.label('D'), 'Y', ff, 'D');
      e.wire(e.label('STORE'), 'Y', ff, 'CLK');
      e.wire(ff, 'Q', e.label('Q'), 'A');
    });
    const r = checkChallenge('memory-bit', b);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/no flip-flops/);
  });
});

describe('4-bit adder from NANDs', () => {
  function adder(e: Edit): void {
    // Column 0: a half adder (5 NANDs).
    const a0: [string, string] = [e.label('A0'), 'Y'];
    const b0: [string, string] = [e.label('B0'), 'Y'];
    const h = xor(e, a0, b0);
    e.wire(h.y, 'Y', e.label('S0'), 'A');
    let carry: [string, string] = out(nand(e, out(h.n1), out(h.n1)));
    // Columns 1–3: full adders (9 NANDs each).
    for (let i = 1; i < 4; i++) {
      const ab = xor(e, [e.label(`A${i}`), 'Y'], [e.label(`B${i}`), 'Y']);
      const n5 = nand(e, out(ab.y), carry);
      const n6 = nand(e, out(ab.y), out(n5));
      const n7 = nand(e, carry, out(n5));
      const sum = nand(e, out(n6), out(n7));
      e.wire(sum, 'Y', e.label(`S${i}`), 'A');
      carry = out(nand(e, out(n5), out(ab.n1)));
    }
    e.wire(carry[0], carry[1], e.label('C'), 'A');
  }

  it('passes with 32 NANDs, checking all 256 sums', () => {
    const r = checkChallenge('nand-adder', solve('nand-adder', adder));
    expect(r).toMatchObject({ ok: true, score: 32 });
  });

  it('counts the gates inside custom chips, and refuses non-NAND chips', () => {
    const b = solve('nand-adder', (e, board) => {
      board.chips.push(SCENARIO_CHIPS.HALF_ADDER, SCENARIO_CHIPS.FULL_ADDER);
      e.part('chip', { def: SCENARIO_CHIPS.FULL_ADDER.id });
    });
    const r = checkChallenge('nand-adder', b);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Only NAND/);
  });

  it('names the first wrong sum', () => {
    const b = solve('nand-adder', (e) => {
      // Wire each S straight from a NAND of A and B: wrong almost everywhere.
      for (let i = 0; i < 4; i++) {
        const g = nand(e, [e.label(`A${i}`), 'Y'], [e.label(`B${i}`), 'Y']);
        e.wire(g, 'Y', e.label(`S${i}`), 'A');
      }
    });
    const r = checkChallenge('nand-adder', b);
    expect(r.ok).toBe(false);
    expect(r.message).toContain('0 + 0 = 0');
  });
});

describe('Bare bones', () => {
  it('the starter counts, but with too many parts to solve it', () => {
    const r = checkChallenge('bare-bones', challenge('bare-bones')!.starter());
    expect(r.ok).toBe(false);
    expect(r.score).toBeGreaterThan(8);
    expect(r.message).toContain('8 parts or fewer');
  });

  it('five parts and a four-instruction program do it', () => {
    const b = solve('bare-bones', (e, board) => {
      const keep = new Set(['cpu', 'clock', 'psu', 'rom', 'leds', 'junction']);
      board.parts = board.parts.filter((p) => keep.has(p.type));
      const ids = new Set(board.parts.map((p) => p.id));
      board.wires = board.wires.filter((w) => ids.has(w.a.part) && ids.has(w.b.part));
      e.program('        LDI 1\nloop:   OUT 2\n        ADD #1\n        JMP loop\n');
    });
    expect(checkChallenge('bare-bones', b)).toMatchObject({ ok: true, score: 5 });
  });

  it('fails without the LEDs, and explains a stopped clock', () => {
    const noLeds = solve('bare-bones', (_e, board) => {
      board.parts = board.parts.filter((p) => p.type !== 'leds');
      const ids = new Set(board.parts.map((p) => p.id));
      board.wires = board.wires.filter((w) => ids.has(w.a.part) && ids.has(w.b.part));
    });
    expect(checkChallenge('bare-bones', noLeds).message).toContain('LEDs');
    const manual = solve('bare-bones', (_e, board) => {
      const clock = board.parts.find((p) => p.type === 'clock')!;
      clock.props = { ...clock.props, running: false };
    });
    const r = checkChallenge('bare-bones', manual);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/clock/);
  });
});

describe('Repair shop', () => {
  it('the broken computer fails', () => {
    expect(checkChallenge('repair-shop', challenge('repair-shop')!.starter()).ok).toBe(false);
  });

  it('four fixes make it work, scored as four changes', () => {
    const b = solve('repair-shop', (e, board) => {
      e.wire(e.ofType('clock'), 'CLK', e.ofType('cpu'), 'CLK');
      const set = (type: string, props: Props) => {
        const p = board.parts.find((x) => x.type === type)!;
        p.props = { ...p.props, ...props };
      };
      set('psu', { capacity: 25 });
      set('ram', { base: 0x80 });
      set('terminal', { base: 4 });
    });
    const r = checkChallenge('repair-shop', b);
    expect(r).toMatchObject({ ok: true, score: 4 });
    expect(r.lines?.map((l) => l.text).join('\n')).toContain('Added a wire from');
  });

  it('counts changes, ignoring moves and labels', () => {
    const before = challenge('repair-shop')!.starter();
    const after = structuredClone(before);
    after.parts[0]!.x += 5;
    after.parts[1]!.label = 'Renamed';
    expect(boardChanges(before, after)).toEqual([]);
    after.wires.pop();
    after.parts = after.parts.filter((p) => p.type !== 'leds');
    expect(boardChanges(before, after).length).toBeGreaterThanOrEqual(2);
  });
});

const LOCK = `KEYS = 1
LEDS = 2
PTR = 0x80
KEY = 0x81
start:  LDI code
        STA PTR
wait:   IN  KEYS
        CMP #0
        JZ  wait
        STA KEY
        LDB PTR
        LDA [B]
        LDB KEY
        CMP B
        JNZ start
        LDA PTR
        ADD #1
        STA PTR
        CMP #code + 4
        JNZ wait
        LDI 0xFF
        OUT LEDS
        HLT
code:   .byte '2', '5', '8', '0'
`;

describe('Secret code lock', () => {
  it('the starter only echoes, so it fails', () => {
    const r = checkChallenge('code-lock', challenge('code-lock')!.starter());
    expect(r.ok).toBe(false);
    expect(r.message).toContain('2580');
  });

  it('a table-driven lock passes in 19 instructions', () => {
    const r = checkChallenge(
      'code-lock',
      solve('code-lock', (e) => e.program(LOCK)),
    );
    expect(r).toMatchObject({ ok: true, score: 19 });
    expect(r.lines).toHaveLength(5);
  });

  it('a lock that opens on any four keys fails', () => {
    const sloppy = `wait: IN 1
      CMP #0
      JZ wait
      LDB A
      LDA 0x80
      ADD #1
      STA 0x80
      CMP #4
      JNZ wait
      LDI 0xFF
      OUT 2
      HLT
`;
    const r = checkChallenge(
      'code-lock',
      solve('code-lock', (e) => e.program(sloppy)),
    );
    expect(r.ok).toBe(false);
    expect(r.message).toContain('2508');
  });
});

const SMILEY_15 = `DISP_X = 0xF0
DISP_Y = 0xF1
DISP_C = 0xF2
        LDB #pts
loop:   LDA [B]
        STA DISP_X
        LDA B
        ADD #1
        LDB A
        LDA [B]
        STA DISP_Y
        STA DISP_C          ; colour: the row number (never 0 here)
        LDA B
        ADD #1
        LDB A
        CMP #end
        JNZ loop
        HLT
pts:    .byte 2,1, 3,1, 4,1, 5,1,  1,2, 6,2,  0,3, 2,3, 5,3, 7,3,  0,4, 7,4
        .byte 0,5, 2,5, 5,5, 7,5,  0,6, 3,6, 4,6, 7,6,  1,7, 6,7,  2,8, 3,8, 4,8, 5,8
end:
`;

describe('Smiley in under 20', () => {
  it('the starter draws it in 33 instructions: not under 20', () => {
    const r = checkChallenge('smiley', challenge('smiley')!.starter());
    expect(r).toMatchObject({ ok: false, score: 33 });
    expect(r.message).toContain('19 instructions or fewer');
  });

  it('a table of points does it in 15', () => {
    expect(
      checkChallenge(
        'smiley',
        solve('smiley', (e) => e.program(SMILEY_15)),
      ),
    ).toMatchObject({
      ok: true,
      score: 15,
    });
  });

  it('shows the picture when it is wrong', () => {
    const r = checkChallenge(
      'smiley',
      solve('smiley', (e) => e.program('LDI 3\nSTA 0xF0\nSTA 0xF1\nSTA 0xF2\nHLT\n')),
    );
    expect(r.ok).toBe(false);
    expect(r.pictures?.map((p) => p.label)).toEqual(['Your screen', 'The smiley']);
  });

  it('insists on HLT', () => {
    const r = checkChallenge(
      'smiley',
      solve('smiley', (e) => e.program('loop: JMP loop\n')),
    );
    expect(r.ok).toBe(false);
    expect(r.message).toContain('HLT');
  });
});

const FAST_MULTIPLY = `SW = 0
SEG = 3
X = 0x80
Y = 0x81
T = 0x82
        IN  SW
        AND #0x0F
        STA Y
        IN  SW
        SHR
        SHR
        SHR
        SHR
        STA X
        LDI 0
        STA T
loop:   LDA X
        CMP #0
        JZ  done
        SHR
        STA X
        JC  plus
        JMP shift
plus:   LDB Y
        LDA T
        ADD B
        STA T
shift:  LDA Y
        SHL
        STA Y
        JMP loop
done:   LDA T
        OUT SEG
        HLT
`;

const UNROLLED = `SW = 0
SEG = 3
T = 0x80
S = 0x81
        IN  SW
        AND #0x0F
        LDB A
        LDI 0
        STA T
        IN  SW
        STA S
        AND #0x10
        JZ  b1
        LDA B
        STA T
b1:     LDA B
        ADD B
        LDB A
        LDA S
        AND #0x20
        JZ  b2
        LDA T
        ADD B
        STA T
b2:     LDA B
        ADD B
        LDB A
        LDA S
        AND #0x40
        JZ  b3
        LDA T
        ADD B
        STA T
b3:     LDA B
        ADD B
        LDB A
        LDA S
        AND #0x80
        JZ  done
        LDA T
        ADD B
        STA T
done:   LDA T
        OUT SEG
        HLT
`;

const QUARTER = `SW = 0
SEG = 3
NA = 0x80
NB = 0x81
        IN  SW
        AND #0x0F
        STA NB          ; b
        IN  SW
        SHR
        SHR
        SHR
        SHR
        STA NA          ; a
        LDB NB
        ADD B           ; a + b
        ADD #squares
        LDB A
        LDA [B]         ; q(a + b)
        STA 0x82
        LDA NA
        LDB NB
        SUB B           ; a - b (C = borrow when a < b)
        JC  neg
        JMP look
neg:    NOT
        ADD #1
look:   ADD #squares
        LDB A
        LDA [B]         ; q(|a - b|)
        LDB A
        LDA 0x82
        SUB B
        OUT SEG
        HLT
squares: .byte 0,0,1,2,4,6,9,12,16,20,25,30,36,42,49,56,64,72,81,90,100,110,121,132,144,156,169,182,196,210,225
`;

describe('Fast multiplier', () => {
  it('the slow starter is right, but too slow to solve it', () => {
    const r = checkChallenge('multiplier', challenge('multiplier')!.starter());
    expect(r.ok).toBe(false);
    expect(r.score).toBeGreaterThan(challenge('multiplier')!.pass!);
    expect(r.lines?.every((l) => l.ok)).toBe(true);
  });

  it('a shift-and-add loop is right, and fast enough to solve it', () => {
    const slow = checkChallenge('multiplier', challenge('multiplier')!.starter()).score!;
    const r = checkChallenge(
      'multiplier',
      solve('multiplier', (e) => e.program(FAST_MULTIPLY)),
    );
    expect(r.ok).toBe(true);
    expect(r.score).toBeLessThan(slow * 0.6);
  });

  it('unrolled shift-and-add beats par, and a table of quarter-squares beats that', () => {
    const par = challenge('multiplier')!.par;
    const unrolled = checkChallenge(
      'multiplier',
      solve('multiplier', (e) => e.program(UNROLLED)),
    );
    const quarter = checkChallenge(
      'multiplier',
      solve('multiplier', (e) => e.program(QUARTER)),
    );
    expect(unrolled.ok && quarter.ok).toBe(true);
    expect(unrolled.score).toBeLessThan(par);
    expect(quarter.score).toBeLessThan(unrolled.score!);
  });

  it('a wrong product is named', () => {
    const r = checkChallenge(
      'multiplier',
      solve('multiplier', (e) => e.program('IN 0\nOUT 3\nHLT\n')),
    );
    expect(r.ok).toBe(false);
    expect(r.message).toContain('3 × 5 = 15');
  });
});
