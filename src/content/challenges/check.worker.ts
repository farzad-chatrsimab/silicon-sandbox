/**
 * Runs challenge checks off the main thread: a check may simulate millions of events
 * (a slow program, a stuck loop), and the page should stay smooth meanwhile.
 */
import type { Board } from '../../engine';
import { checkChallenge, type CheckResult } from './index';

export interface CheckRequest {
  run: number;
  id: string;
  board: Board;
}

export interface CheckReply {
  run: number;
  result: CheckResult;
}

const post = (m: CheckReply) => (self as unknown as { postMessage(m: CheckReply): void }).postMessage(m);

self.onmessage = (e: MessageEvent<CheckRequest>) => {
  const { run, id, board } = e.data;
  post({ run, result: checkChallenge(id, board) });
};
