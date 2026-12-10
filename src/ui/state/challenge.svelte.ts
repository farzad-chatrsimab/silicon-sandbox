/**
 * The challenge being played (if any), checking it, and personal bests. Challenges are
 * optional: nothing here ever stops you doing anything else in the sandbox.
 */
import {
  CHALLENGES,
  challenge,
  checkChallenge,
  type Challenge,
  type CheckResult,
} from '../../content/challenges';
import type { CheckReply, CheckRequest } from '../../content/challenges/check.worker';
import type { Board } from '../../engine';
import { discoveries } from './discoveries.svelte';
import { decodeBoard, encodeBoard } from './share';

const ACTIVE_KEY = 'silicon-sandbox:challenge';
const BESTS_KEY = 'silicon-sandbox:challenge-bests';
/** A check that takes longer than this is stuck: the worker is stopped and replaced. */
const CHECK_TIMEOUT = 20_000;

export interface Best {
  score: number;
  /** When it was set (ISO date). */
  at: string;
  /** The board that set it, encoded like a share link. */
  board?: string;
}

export interface CheckOutcome extends CheckResult {
  /** This run set a new personal best. */
  newBest?: boolean;
  /** The best before this run, if there was one. */
  previous?: number;
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: bests just aren't kept between visits.
  }
}

// ------------------------------------------------------------------ the checker worker

let worker: Worker | null = null;
let runs = 0;

function runCheck(id: string, board: Board): Promise<CheckResult> {
  if (typeof Worker === 'undefined') return Promise.resolve(checkChallenge(id, board));
  const w = (worker ??= new Worker(new URL('../../content/challenges/check.worker.ts', import.meta.url), {
    type: 'module',
    name: 'challenge checker',
  }));
  const run = ++runs;
  return new Promise((resolve) => {
    const finish = (r: CheckResult) => {
      clearTimeout(timer);
      w.removeEventListener('message', onMessage);
      w.removeEventListener('error', onError);
      resolve(r);
    };
    const discard = () => {
      w.terminate();
      if (worker === w) worker = null;
    };
    const onMessage = (e: MessageEvent<CheckReply>) => {
      if (e.data.run === run) finish(e.data.result);
    };
    const onError = (e: ErrorEvent) => {
      discard();
      finish({ ok: false, message: `The checker crashed (${e.message || 'no reason given'}). Try again?` });
    };
    const timer = setTimeout(() => {
      discard();
      finish({
        ok: false,
        message: 'The check took too long, so I stopped it. Does the program get stuck somewhere?',
      });
    }, CHECK_TIMEOUT);
    w.addEventListener('message', onMessage);
    w.addEventListener('error', onError);
    const req: CheckRequest = { run, id, board };
    w.postMessage(req);
  });
}

// ------------------------------------------------------------------ the session

class ChallengeSession {
  /** The challenge being played. */
  activeId = $state<string | null>(read<string | null>(ACTIVE_KEY, null));
  bests = $state<Record<string, Best>>(read(BESTS_KEY, {}));
  checking = $state(false);
  /** The last check's result, until dismissed. */
  result = $state<CheckOutcome | null>(null);
  /** Bumped on every successful check (discoveries listen). */
  solves = $state(0);

  get active(): Challenge | null {
    return this.activeId ? (challenge(this.activeId) ?? null) : null;
  }

  get solved(): number {
    return Object.keys(this.bests).length;
  }

  /** Forget every personal best (and the solutions kept with them). */
  forgetBests(): void {
    this.bests = {};
    write(BESTS_KEY, null);
  }

  start(id: string): void {
    this.activeId = id;
    this.result = null;
    write(ACTIVE_KEY, id);
  }

  leave(): void {
    this.activeId = null;
    this.result = null;
    write(ACTIVE_KEY, null);
  }

  dismiss(): void {
    this.result = null;
  }

  /** The board that set the personal best, if it was kept. */
  bestBoard(id: string): Board | null {
    const encoded = this.bests[id]?.board;
    return encoded ? (decodeBoard(encoded)?.board ?? null) : null;
  }

  async check(board: Board): Promise<CheckOutcome | null> {
    const c = this.active;
    if (!c || this.checking) return null;
    this.checking = true;
    this.result = null;
    try {
      const plain = JSON.parse(JSON.stringify(board)) as Board;
      const r = await runCheck(c.id, plain);
      const outcome: CheckOutcome = { ...r };
      if (r.ok && r.score !== undefined) {
        const prev = this.bests[c.id];
        if (prev) outcome.previous = prev.score;
        if (!prev || r.score < prev.score) {
          outcome.newBest = true;
          this.bests = {
            ...this.bests,
            [c.id]: { score: r.score, at: new Date().toISOString(), board: encodeBoard(plain) },
          };
          write(BESTS_KEY, this.bests);
        }
        this.solves++;
        // After the result has had its moment.
        const score = r.score;
        setTimeout(() => {
          discoveries.discover('puzzler');
          if (score <= c.par) discoveries.discover('on-par');
          if (CHALLENGES.every((x) => this.bests[x.id])) discoveries.discover('champion');
        }, 1200);
      }
      if (this.activeId === c.id) this.result = outcome;
      return outcome;
    } finally {
      this.checking = false;
    }
  }
}

export const challenges = new ChallengeSession();
