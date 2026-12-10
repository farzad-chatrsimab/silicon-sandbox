import type { Board } from '../../engine';

export type ChallengeKind = 'logic' | 'hardware' | 'programming';

export const KIND_NAMES: Record<ChallengeKind, string> = {
  logic: 'Logic',
  hardware: 'Hardware',
  programming: 'Programming',
};

/** One test the checker ran. */
export interface CheckLine {
  ok: boolean;
  text: string;
}

/** A small picture to show with a result: rows of `#` (lit) and `.` (dark). */
export interface CheckPicture {
  label: string;
  rows: string[];
}

export interface CheckResult {
  ok: boolean;
  /** The score, when it passed (lower is always better). */
  score?: number;
  /** What happened, in a sentence or two. */
  message: string;
  /** The tests, in the order they ran. */
  lines?: CheckLine[];
  pictures?: CheckPicture[];
}

/**
 * An optional, open-ended puzzle with an automatic checker. Every score counts something
 * to keep small (parts, gates, instructions, changes, clock ticks): lower is better.
 */
export interface Challenge {
  id: string;
  title: string;
  kind: ChallengeKind;
  difficulty: 1 | 2 | 3;
  /** One sentence: what to make. */
  goal: string;
  /** What is allowed and how it is checked (Field Guide markup). */
  rules: string;
  /** From a gentle nudge to nearly the answer. */
  hints: string[];
  /** Field Guide pages that help. */
  related: string[];
  score: {
    /** "NAND gate" */
    one: string;
    /** "NAND gates" */
    many: string;
    /** What exactly is counted. */
    what: string;
  };
  /** A score worth aiming for. */
  par: number;
  /**
   * The score that counts as solved, for challenges whose starting board already works
   * (you solve them by improving it). Without one, any working board solves it.
   */
  pass?: number;
  /** A picture to recreate, if the challenge has one. */
  picture?: string[];
  /** The board the challenge starts from. */
  starter(): Board;
  /** Test a board. May throw a `CheckFailed` (see harness) instead of returning a failure. */
  check(board: Board): CheckResult;
}

export function scoreText(c: Challenge, score: number): string {
  return `${score} ${score === 1 ? c.score.one : c.score.many}`;
}
