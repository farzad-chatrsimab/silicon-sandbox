/**
 * The simulation Web Worker: a {@link Runner} driven by messages from the UI and, while
 * the machine runs, by a steady timer. Running here keeps the page smooth however hard
 * the machine works. A paused machine costs nothing: the timer stops.
 */
import { TICK_MS, type RunnerCommand, type RunnerEvent } from './protocol';
import { Runner } from './runner';

const post = (e: RunnerEvent) => (self as unknown as { postMessage(m: RunnerEvent): void }).postMessage(e);
const runner = new Runner(post);

let timer: ReturnType<typeof setInterval> | null = null;
let last = 0;

/** Start the timer when the machine runs, stop it when it doesn't. */
function pace(): void {
  if (runner.isRunning && !timer) {
    last = performance.now();
    timer = setInterval(() => {
      const t = performance.now();
      // Never try to catch up more than a tenth of a second (after the tab was hidden, say).
      runner.tick(Math.min(100, t - last));
      last = t;
      if (!runner.isRunning) pace();
    }, TICK_MS);
  } else if (!runner.isRunning && timer) {
    clearInterval(timer);
    timer = null;
  }
}

self.onmessage = (e: MessageEvent<RunnerCommand>) => {
  runner.handle(e.data);
  pace();
};
