/**
 * Watches the running machine and the board for discoveries (`discover/spotter.ts` says
 * what counts) and records each one found. The sandbox starts it once.
 */
import { untrack } from 'svelte';
import type { MachineFrame } from '../../engine';
import { Spotter, summarize, type BoardSummary } from '../discover/spotter';
import { discoveries } from './discoveries.svelte';
import { doc } from './doc.svelte';
import { sim } from './sim.svelte';

export function watchDiscoveries(): () => void {
  const spotter = new Spotter();
  const has = (id: string) => discoveries.has(id);
  const microcode = (id: string) => sim.microcode(id);

  // What a board already does when it loads (a broken one from a challenge, say) isn't a
  // discovery yet: its first frame is skipped. Running it or changing it counts.
  let loadSeen = -1;
  const hook = (f: MachineFrame, full: boolean) => {
    if (full) {
      spotter.restart();
      if (doc.loads !== loadSeen) {
        loadSeen = doc.loads;
        return;
      }
    }
    for (const id of spotter.frame(sim.views, f.diagnostics, has, microcode)) discoveries.discover(id);
  };
  sim.frameHooks.add(hook);

  let before: BoardSummary | null = null;
  let loads = -1;
  const stop = $effect.root(() => {
    $effect(() => {
      void doc.version;
      untrack(() => {
        const board = doc.board;
        if (doc.loads !== loads || !before) {
          loads = doc.loads;
          before = summarize(board);
          return;
        }
        for (const id of spotter.edit(before, board, sim.running)) discoveries.discover(id);
        before = summarize(board);
      });
    });
  });

  return () => {
    sim.frameHooks.delete(hook);
    stop();
  };
}
