/**
 * What the running machine sounds like: the Sound Chip's notes, a crackle when something
 * shorts, the power dying when a supply trips, and a tick per clock edge for clocks slow
 * enough to count along with. The sandbox starts it once.
 */
import { untrack } from 'svelte';
import { ChipPlayer } from '../../audio/chip';
import { sfx } from '../../audio/sfx';
import type { MachineFrame } from '../../engine';
import { doc } from './doc.svelte';
import { settings } from './settings.svelte';
import { sim } from './sim.svelte';

/** Clocks at or below this speed tick audibly. */
const TICK_HZ = 8;
/** A short in a running circuit can repeat thousands of times a second: crackle at most this often. */
const CRACKLE_MS = 3000;

export function watchSound(): () => void {
  const chip = new ChipPlayer();
  let counts = new Map<string, number>();
  const edges = new Map<string, number>();
  let lastCrackle = -Infinity;
  let loadSeen = -1;

  const hook = (f: MachineFrame, full: boolean) => {
    if (sim.running && f.sounds.length) chip.play(f.sounds, sim.speed);
    if (full) edges.clear();
    if (f.diagnostics) {
      // Problems a board already had when it loaded make no noise; new ones do.
      const loaded = full && doc.loads !== loadSeen;
      if (full) loadSeen = doc.loads;
      const next = new Map<string, number>();
      for (const d of f.diagnostics) {
        const key = `${d.code}|${(d.parts ?? []).join(',')}`;
        const n = d.count ?? 1;
        next.set(key, n);
        const before = counts.get(key);
        if (loaded || (before !== undefined && (full || n <= before))) continue;
        if (d.code === 'short-circuit' && performance.now() - lastCrackle > CRACKLE_MS) {
          lastCrackle = performance.now();
          sfx.play('crackle');
        } else if (d.code === 'psu-tripped') sfx.play('powerOff');
      }
      counts = next;
    }
    if (!settings.data.clockTicks || !sim.running) return;
    for (const id in f.parts) {
      const v = f.parts[id]!;
      if (v.kind !== 'clock') continue;
      const before = edges.get(id);
      edges.set(id, v.edges);
      if (before !== undefined && v.edges > before && v.running && v.hz <= TICK_HZ) sfx.play('tick');
    }
  };
  sim.frameHooks.add(hook);

  // Notes stop when the machine pauses or sound is muted, and pick up again after.
  const stop = $effect.root(() => {
    $effect(() => {
      if (!sim.running || !settings.data.sound) {
        chip.silence();
        return;
      }
      untrack(() => {
        for (const [id, v] of Object.entries(sim.views))
          if (v.kind === 'sound' && v.note) chip.hold(id, v.note, v.ctrl);
      });
    });
  });

  return () => {
    sim.frameHooks.delete(hook);
    chip.silence();
    stop();
  };
}
