<script lang="ts">
  import { SPEEDS, TICKS_PER_SECOND, type CpuView } from '../../engine';
  import Icon from '../components/Icon.svelte';
  import { fmtHz } from '../format';
  import { doc } from '../state/doc.svelte';
  import { narration } from '../state/narration.svelte';
  import { settings } from '../state/settings.svelte';
  import { sim } from '../state/sim.svelte';

  /** 1e-8 is slow enough to watch single gates switch (one gate delay ≈ a fifth of a second). */
  const speedName = (s: number) => (s === 0 ? 'Max' : s < 1e-4 ? 'Slow-mo' : `${s}×`);

  /** Simulated time, in the unit that reads best. */
  function fmtTime(ticks: number): string {
    const s = ticks / TICKS_PER_SECOND;
    if (s < 1e-3) return `${(s * 1e6).toFixed(1)} µs`;
    if (s < 1) return `${(s * 1e3).toFixed(1)} ms`;
    if (s < 60) return `${s.toFixed(3)} s`;
    const m = Math.floor(s / 60);
    return `${m} min ${(s - m * 60).toFixed(1)} s`;
  }

  const tl = $derived(sim.timeline);
  const pos = $derived(tl.index < 0 ? Math.max(0, tl.count - 1) : tl.index);
  const rewound = $derived(tl.index >= 0);
  const hasMachine = $derived(doc.board.parts.length > 0);

  /** The first CPU's measured clock (what "how fast is it going" means to most people). */
  const cpu = $derived.by(() => {
    for (const v of Object.values(sim.views)) if (v.kind === 'cpu') return v as CpuView;
    return null;
  });

  const rate = $derived.by(() => {
    if (!sim.running) return rewound ? 'Rewound' : 'Paused';
    const parts: string[] = [];
    if (cpu && cpu.powered && !cpu.halted) parts.push(`CPU ${fmtHz(cpu.hz)}`);
    else if (cpu?.halted) parts.push('CPU halted');
    if (sim.speed !== 0 && sim.actualSpeed > 0 && sim.actualSpeed < sim.speed * 0.9)
      parts.push(
        `${sim.actualSpeed < 0.1 ? sim.actualSpeed.toFixed(3) : sim.actualSpeed.toFixed(2)}× (can’t keep up)`,
      );
    else if (sim.speed === 0 && sim.actualSpeed > 0)
      parts.push(
        `${sim.actualSpeed >= 10 ? Math.round(sim.actualSpeed) : sim.actualSpeed.toFixed(1)}× real time`,
      );
    return parts.join(' · ') || 'Running';
  });

  function seekTo(e: Event): void {
    sim.seek(Number((e.currentTarget as HTMLInputElement).value));
  }

  function timeAt(i: number): string {
    if (tl.count < 2) return fmtTime(tl.end);
    // Snapshots are not evenly spaced in time; this is only a label for the slider.
    return fmtTime(tl.start + ((tl.end - tl.start) * i) / (tl.count - 1));
  }
</script>

<div class="runbar" role="toolbar" aria-label="Run controls">
  <button
    class="btn btn-sm run"
    class:on={sim.running}
    disabled={!hasMachine}
    onclick={() => sim.toggle()}
    title={sim.running ? 'Pause (R)' : 'Run the machine in real time (R)'}
  >
    <Icon name={sim.running ? 'pause' : 'play'} size={24} />
    <span>{sim.running ? 'Pause' : 'Run'}</span>
  </button>
  <div class="group">
    <button
      class="btn btn-sm btn-ghost"
      disabled={!hasMachine}
      onclick={() => sim.step('instruction')}
      title="Step: run one whole instruction, then pause (S)"
    >
      <Icon name="step" size={24} /><span class="wide-only">Step</span>
    </button>
    <button
      class="btn btn-sm btn-ghost btn-icon"
      disabled={!hasMachine}
      onclick={() => sim.step('micro')}
      title="Micro-step: one clock cycle of the CPU (M)"
      aria-label="Micro-step"
    >
      <Icon name="micro" size={24} />
    </button>
    <button
      class="btn btn-sm btn-ghost btn-icon"
      disabled={!hasMachine}
      onclick={() => sim.step('change')}
      title="Gate step: jump to the next moment any signal changes, such as one gate switching or a clock edge (G)"
      aria-label="Gate step"
    >
      <Icon name="wave" size={24} />
    </button>
    <button
      class="btn btn-sm btn-ghost btn-icon"
      disabled={!hasMachine || tl.count < 2}
      onclick={() => sim.stepBack()}
      title="Step back in time (B)"
      aria-label="Step back"
    >
      <Icon name="rewind" size={24} />
    </button>
  </div>
  <div class="group">
    <button
      class="btn btn-sm btn-ghost btn-icon"
      disabled={!hasMachine}
      onclick={() => sim.reset()}
      title="Reset: the CPU starts its program again. Memory keeps what it holds."
      aria-label="Reset"
    >
      <Icon name="reset" size={24} />
    </button>
    <button
      class="btn btn-sm btn-ghost btn-icon"
      disabled={!hasMachine}
      onclick={() => sim.powerCycle()}
      title="Power cycle: switch everything off and on again. RAM forgets everything."
      aria-label="Power cycle"
    >
      <Icon name="power" size={24} />
    </button>
  </div>

  <button
    class="btn btn-ghost btn-icon toggle"
    aria-pressed={settings.data.narration}
    onclick={() => narration.toggle()}
    title="What’s happening? Explains in plain words what the machine is doing while it runs (W)"
    aria-label="What’s happening?"
  >
    <Icon name="talk" size={24} />
  </button>

  <label class="timeline" title="Rewind: drag back through the last minute of the machine's life">
    <span class="sr-only">Timeline</span>
    <input
      type="range"
      min="0"
      max={Math.max(0, tl.count - 1)}
      step="1"
      value={pos}
      disabled={tl.count < 2}
      oninput={seekTo}
      aria-valuetext={timeAt(pos)}
    />
  </label>

  <label
    class="speed"
    title="Simulation speed (1× = real time; Slow-mo lets you watch gates switch one by one)"
  >
    <span class="sr-only">Speed</span>
    <select value={sim.speed} onchange={(e) => sim.setSpeed(Number(e.currentTarget.value))}>
      {#each SPEEDS as s (s)}
        <option value={s}>{speedName(s)}</option>
      {/each}
    </select>
  </label>

  <span class="time mono" title="Simulated time since power-on">{fmtTime(sim.time)}</span>
  <span class="rate" class:warn={rate.includes('keep up')} class:paused={!sim.running}>{rate}</span>
</div>

<style>
  .runbar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 8px;
    background: var(--ui-panel);
    border-bottom: 2px solid var(--c0);
    min-height: 40px;
    white-space: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
  }
  /* Only the timeline gives up room; on a phone the bar scrolls sideways instead. */
  .runbar > :not(.timeline) {
    flex-shrink: 0;
  }
  .group {
    display: flex;
    gap: 2px;
  }
  .run {
    min-width: 92px;
    justify-content: center;
    background: var(--ui-accent);
    color: var(--c0);
  }
  .run.on {
    background: var(--ui-select);
    color: var(--ui-text);
  }
  .timeline {
    flex: 1;
    min-width: 80px;
    display: flex;
  }
  .timeline input {
    width: 100%;
    accent-color: var(--ui-accent);
  }
  .speed select {
    font: inherit;
    font-size: 16px;
    background: var(--ui-input, var(--c0));
    color: var(--ui-text);
    border: 2px solid var(--ui-border);
    padding: 0 4px;
    height: 30px;
  }
  .time {
    min-width: 92px;
    text-align: right;
    font-size: 16px;
  }
  .rate {
    min-width: 72px;
    font-size: 15px;
    color: var(--ui-ok);
  }
  .rate.paused {
    color: var(--ui-text-dim);
  }
  .rate.warn {
    color: var(--ui-warn);
  }
  @media (max-width: 900px) {
    .wide-only {
      display: none;
    }
    .run,
    .time {
      min-width: 0;
    }
  }
  @media (max-width: 700px) {
    .rate {
      display: none;
    }
  }
</style>
