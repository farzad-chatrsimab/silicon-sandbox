/**
 * "What's happening?": while the machine runs and the setting is on, every frame goes to
 * a {@link Narrator}, and every couple of seconds what it says is published in `lines`.
 */
import type { MachineFrame } from '../../engine';
import { Narrator } from '../narrate/narrator';
import { doc } from './doc.svelte';
import { settings } from './settings.svelte';
import { sim } from './sim.svelte';
import { toast } from './toast.svelte';

/** The first words come quickly; after that, a new caption every couple of seconds. */
const FIRST_MS = 1200;
const EVERY_MS = 2500;

class NarrationSession {
  /** What the narrator said last (empty until it has something to say). */
  lines = $state<string[]>([]);
  private narrator = new Narrator();
  private compiledVersion = -1;
  private loads = -1;

  toggle(): void {
    settings.data.narration = !settings.data.narration;
    if (settings.data.narration && !sim.running)
      toast(
        '“What’s happening?” is on: press Run (R) and the machine’s doings appear in words.',
        'info',
        4500,
      );
  }

  /** Listen to the machine. Returns a function that stops listening. */
  start(): () => void {
    const hook = (_f: MachineFrame, full: boolean) => {
      if (!settings.data.narration || !sim.running) return;
      if (full) this.narrator.restart();
      this.sync();
      this.narrator.observe(sim.views, performance.now());
    };
    sim.frameHooks.add(hook);
    const stop = $effect.root(() => {
      $effect(() => {
        if (!settings.data.narration || !sim.running) {
          this.narrator.restart();
          this.lines = [];
          return;
        }
        let timer: ReturnType<typeof setTimeout>;
        const tick = () => {
          const said = this.narrator.tell(performance.now());
          if (said.length) this.lines = said;
          timer = setTimeout(tick, EVERY_MS);
        };
        timer = setTimeout(tick, FIRST_MS);
        return () => clearTimeout(timer);
      });
    });
    return () => {
      sim.frameHooks.delete(hook);
      stop();
    };
  }

  /** Keep the narrator's picture of the board current. */
  private sync(): void {
    if (doc.compiledVersion === this.compiledVersion && doc.loads === this.loads) return;
    const compiled = doc.compiled;
    if (!compiled) return;
    this.compiledVersion = doc.compiledVersion;
    this.loads = doc.loads;
    this.narrator.setContext({
      board: doc.board,
      decode: compiled.decode,
      microcode: (id) => sim.microcode(id),
    });
  }
}

export const narration = new NarrationSession();
