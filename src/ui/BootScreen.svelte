<script lang="ts">
  /**
   * A short, skippable fake BIOS power-on self test. Purely for fun: it introduces the
   * vocabulary (CPU, clock, memory, buses, I/O) before the sandbox opens.
   */
  import { onMount } from 'svelte';
  import { sfx } from '../audio/sfx';
  import { settings } from './state/settings.svelte';

  interface Props {
    onDone: () => void;
  }
  let { onDone }: Props = $props();

  type Line = { label: string; status?: string; tone?: 'ok' | 'info' | 'head' };

  const SCRIPT: Line[] = [
    { label: 'SILICON SANDBOX BIOS v1.0', tone: 'head' },
    { label: 'Copyright (C) 2026 Silicon Sandbox contributors - MIT License' },
    { label: '' },
    { label: 'CPU ........ SS-8 8-bit educational processor', status: 'OK' },
    { label: 'CLOCK ...... manual pulse / 1 Hz - 1 MHz / turbo', status: 'OK' },
    { label: 'MEMORY TEST  ', status: 'MEM' },
    { label: 'BUSES ...... ADDRESS 8 / DATA 8 / CONTROL 6', status: 'OK' },
    { label: 'I/O ........ LEDS 7SEG TERM PIXEL32 KBD SOUND DISK', status: 'DETECTED' },
    { label: 'MICROCODE .. default ISA, editable', status: 'OK' },
    { label: '' },
    { label: 'Booting sandbox', tone: 'info' },
  ];

  let shown = $state(0);
  let mem = $state(0);
  let memDone = $state(false);
  let finished = false;

  function finish(): void {
    if (finished) return;
    finished = true;
    onDone();
  }

  function skip(): void {
    sfx.unlock();
    sfx.play('boot');
    finish();
  }

  onMount(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const later = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));

    if (settings.reducedMotion) {
      shown = SCRIPT.length;
      mem = 256;
      memDone = true;
      later(900, finish);
    } else {
      let t = 120;
      SCRIPT.forEach((line, i) => {
        later(t, () => (shown = i + 1));
        if (line.status === 'MEM') {
          for (let m = 8; m <= 256; m += 8) later(t + m * 2.4, () => (mem = m));
          t += 256 * 2.4 + 120;
          later(t - 60, () => (memDone = true));
        } else {
          t += line.label === '' ? 90 : 210;
        }
      });
      later(t + 650, finish);
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') return;
      e.preventDefault();
      skip();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      timers.forEach(clearTimeout);
      window.removeEventListener('keydown', onKey);
    };
  });
</script>

<section class="boot" aria-label="Boot screen" onclick={skip} role="presentation">
  <div class="screen mono">
    {#each SCRIPT.slice(0, shown) as line, i (i)}
      <div class="line {line.tone ?? ''}">
        <span>{line.label}</span>
        {#if line.status === 'MEM'}
          <span class="mem">{String(mem).padStart(3, '0')} BYTES</span>
          {#if memDone}<span class="ok">OK</span>{/if}
        {:else if line.status}
          <span class="ok">{line.status}</span>
        {/if}
        {#if i === shown - 1 && line.tone === 'info'}<span class="cursor-blink"></span>{/if}
      </div>
    {/each}
  </div>
  <button class="btn btn-ghost skip" onclick={skip}>Press any key to skip</button>
</section>

<style>
  .boot {
    position: fixed;
    inset: 0;
    background: var(--c0);
    color: var(--c4);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: clamp(16px, 4vw, 48px);
    cursor: pointer;
  }
  .screen {
    font-size: clamp(18px, 2.4vw, 28px);
    line-height: 1.25;
    max-width: 60ch;
  }
  .line {
    min-height: 1.25em;
    display: flex;
    gap: 1ch;
    flex-wrap: wrap;
  }
  .line.head {
    color: var(--ui-accent);
  }
  .line.info {
    color: var(--ui-text);
  }
  .ok {
    color: var(--ui-ok);
  }
  .mem {
    color: var(--ui-text);
  }
  .skip {
    align-self: flex-start;
    color: var(--ui-text-dim);
    font-size: 16px;
  }
</style>
