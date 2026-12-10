/**
 * Challenges: optional, open-ended puzzles. Each starts from a board, has an automatic
 * checker that runs the board in a headless machine, and a score to beat.
 */
import type { Board } from '../../engine';
import { CheckFailed } from './harness';
import { HARDWARE_CHALLENGES } from './hardware';
import { LOGIC_CHALLENGES } from './logic';
import { PROGRAMMING_CHALLENGES } from './programming';
import { scoreText, type Challenge, type CheckResult } from './types';

const ALL = [...LOGIC_CHALLENGES, ...HARDWARE_CHALLENGES, ...PROGRAMMING_CHALLENGES];
const ORDER = [
  'bare-bones',
  'xor-from-nand',
  'memory-bit',
  'repair-shop',
  'code-lock',
  'smiley',
  'nand-adder',
  'multiplier',
];

/** Gentlest first. */
export const CHALLENGES: Challenge[] = ORDER.map((id) => ALL.find((c) => c.id === id)!);

export function challenge(id: string): Challenge | undefined {
  return CHALLENGES.find((c) => c.id === id);
}

/** Check a board against a challenge. Never throws. */
export function checkChallenge(id: string, board: Board): CheckResult {
  const c = challenge(id);
  if (!c) return { ok: false, message: 'That challenge doesn’t exist any more.' };
  try {
    const r = c.check(board);
    if (r.ok && c.pass !== undefined && r.score !== undefined && r.score > c.pass)
      return {
        ...r,
        ok: false,
        message: `${r.message} To solve the challenge, get it down to ${scoreText(c, c.pass)} or fewer.`,
      };
    return r;
  } catch (e) {
    if (e instanceof CheckFailed)
      return {
        ok: false,
        message: e.message,
        ...(e.lines?.length ? { lines: e.lines } : {}),
        ...(e.pictures?.length ? { pictures: e.pictures } : {}),
      };
    const why = e instanceof Error ? e.message : String(e);
    return { ok: false, message: `The checker tripped over something unexpected on this board: ${why}` };
  }
}

export * from './types';
