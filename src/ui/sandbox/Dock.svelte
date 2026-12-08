<script lang="ts">
  /**
   * The tool dock under the board: code editor, logic analyzer, debugger and problems.
   * Drag its top edge to resize it. Panels stay alive once opened, so switching tabs
   * keeps the editor's undo history and the analyzer's recording.
   */
  import type { IconName } from '../../assets/icons';
  import Icon from '../components/Icon.svelte';
  import { analyzer } from '../state/analyzer.svelte';
  import { debug } from '../state/debug.svelte';
  import { dock, type DockTab } from '../state/dock.svelte';
  import { sim } from '../state/sim.svelte';
  import AnalyzerPanel from './AnalyzerPanel.svelte';
  import CodePanel from './CodePanel.svelte';
  import DebugPanel from './DebugPanel.svelte';
  import ProblemsPanel from './ProblemsPanel.svelte';

  interface Props {
    onfocus?: (parts: string[], wires: string[]) => void;
  }
  let { onfocus }: Props = $props();

  const problemCount = $derived(sim.problems.filter((d) => d.severity !== 'info').length + sim.faults.length);
  const hasError = $derived(sim.problems.some((d) => d.severity === 'error'));

  const TABS: { id: DockTab; label: string; icon: IconName; key?: string }[] = [
    { id: 'code', label: 'Code', icon: 'code', key: 'E' },
    { id: 'analyzer', label: 'Analyzer', icon: 'wave', key: 'L' },
    { id: 'debug', label: 'Debug', icon: 'flag' },
    { id: 'problems', label: 'Problems', icon: 'warning' },
  ];

  const badge = (id: DockTab): number => {
    if (id === 'analyzer') return analyzer.channels.length;
    if (id === 'debug') return debug.count + debug.probes.length;
    if (id === 'problems') return problemCount;
    return 0;
  };

  let visited = $state.raw<DockTab[]>([]);
  $effect(() => {
    if (dock.open && !visited.includes(dock.tab)) visited = [...visited, dock.tab];
  });

  // ------------------------------------------------------------ resizing

  let resizing: { y: number; h: number } | null = null;

  function startResize(e: PointerEvent): void {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    resizing = { y: e.clientY, h: dock.height };
  }

  function moveResize(e: PointerEvent): void {
    if (!resizing) return;
    const max = Math.max(200, window.innerHeight - 220);
    dock.resize(Math.min(max, resizing.h - (e.clientY - resizing.y)));
  }

  function keyResize(e: KeyboardEvent): void {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      dock.resize(dock.height + (e.key === 'ArrowUp' ? 24 : -24));
    }
  }
</script>

<div class="dock" class:open={dock.open} style:--dock-h="{dock.height}px">
  {#if dock.open}
    <!-- A focusable separator is the ARIA "window splitter" pattern. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div
      class="grip"
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize the tool dock"
      aria-valuenow={dock.height}
      tabindex="0"
      onpointerdown={startResize}
      onpointermove={moveResize}
      onpointerup={() => (resizing = null)}
      onkeydown={keyResize}
    ></div>
  {/if}
  <div class="tabs" role="tablist" aria-label="Tools">
    {#each TABS as t (t.id)}
      {@const n = badge(t.id)}
      <button
        role="tab"
        class="tab"
        aria-selected={dock.open && dock.tab === t.id}
        aria-controls="dock-{t.id}"
        onclick={() => dock.toggle(t.id)}
        title="{t.label}{t.key ? ` (${t.key})` : ''}"
      >
        <Icon name={t.icon} size={16} />
        <span>{t.label}</span>
        {#if n}<span class="count" class:bad={t.id === 'problems' && hasError}>{n}</span>{/if}
      </button>
    {/each}
    <span class="grow"></span>
    {#if dock.open}
      <button
        class="btn btn-sm btn-ghost btn-icon"
        onclick={() => dock.close()}
        aria-label="Close the tool dock"
      >
        <Icon name="chevronDown" size={16} />
      </button>
    {/if}
  </div>
  <div class="panels" hidden={!dock.open}>
    {#each TABS as t (t.id)}
      {#if visited.includes(t.id)}
        <div class="panel" id="dock-{t.id}" role="tabpanel" hidden={dock.tab !== t.id} aria-label={t.label}>
          {#if t.id === 'code'}
            <CodePanel />
          {:else if t.id === 'analyzer'}
            <AnalyzerPanel />
          {:else if t.id === 'debug'}
            <DebugPanel />
          {:else}
            <ProblemsPanel {onfocus} />
          {/if}
        </div>
      {/if}
    {/each}
  </div>
</div>

<style>
  .dock {
    flex: none;
    display: flex;
    flex-direction: column;
    background: var(--ui-panel);
    border-top: 2px solid var(--c0);
    position: relative;
    z-index: 5;
  }
  .dock.open {
    height: min(var(--dock-h), 70vh);
  }
  .grip {
    position: absolute;
    left: 0;
    right: 0;
    top: -5px;
    height: 8px;
    cursor: ns-resize;
    touch-action: none;
    z-index: 2;
  }
  .grip:hover,
  .grip:focus-visible {
    background: linear-gradient(
      to bottom,
      transparent 3px,
      var(--ui-accent) 3px,
      var(--ui-accent) 5px,
      transparent 5px
    );
    outline: none;
  }
  .tabs {
    flex: none;
    display: flex;
    align-items: stretch;
    gap: 2px;
    height: 30px;
    padding: 0 4px;
    background: var(--c1);
  }
  .tab {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 10px;
    background: transparent;
    border: 0;
    border-bottom: 2px solid transparent;
    color: var(--ui-text-dim);
    font: inherit;
    font-size: 16px;
    cursor: pointer;
  }
  .tab:hover {
    color: var(--ui-text);
    background: var(--ui-panel-hi);
  }
  .tab[aria-selected='true'] {
    color: var(--ui-accent);
    border-bottom-color: var(--ui-accent);
    background: var(--ui-panel);
  }
  .count {
    min-width: 18px;
    padding: 0 4px;
    font-size: 13px;
    line-height: 16px;
    text-align: center;
    color: var(--c0);
    background: var(--c4);
  }
  .count.bad {
    background: var(--ui-danger);
  }
  .grow {
    flex: 1;
  }
  .tabs > .btn {
    align-self: center;
  }
  .panels {
    flex: 1;
    min-height: 0;
  }
  .panels[hidden],
  .panel[hidden] {
    display: none;
  }
  .panel {
    height: 100%;
  }
  @media (max-width: 600px) {
    .tab span:not(.count) {
      display: none;
    }
  }
</style>
