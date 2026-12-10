<script lang="ts">
  import { sfx } from '../../audio/sfx';
  import type { Diagnostic, RuntimeDiagnostic } from '../../engine';
  import type { BoardController } from '../board/controller.svelte';
  import { DEFAULT_ZOOM } from '../board/camera';
  import Icon from '../components/Icon.svelte';
  import { href } from '../route';
  import { doc } from '../state/doc.svelte';
  import { fieldGuide } from '../state/fieldGuide.svelte';
  import { settings } from '../state/settings.svelte';
  import { sim } from '../state/sim.svelte';

  interface Props {
    controller: BoardController;
    drawerOpen: boolean;
    inspectorOpen: boolean;
    ontoggledrawer: () => void;
    ontoggleinspector: () => void;
    onundo: () => void;
    onredo: () => void;
    ondialog: (which: 'boards' | 'share') => void;
  }
  let {
    controller: ctl,
    drawerOpen,
    inspectorOpen,
    ontoggledrawer,
    ontoggleinspector,
    onundo,
    onredo,
    ondialog,
  }: Props = $props();

  let problemsOpen = $state(false);
  let problemsBox: HTMLElement | undefined = $state();

  const ORDER = { error: 0, warning: 1, info: 2 } as const;
  const problems = $derived([...sim.problems].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]));
  /** How often a problem seen while running happened. */
  const seen = (d: Diagnostic) => ('count' in d ? (d as RuntimeDiagnostic).count : 0);
  const errors = $derived(problems.filter((d) => d.severity === 'error').length);
  const warnings = $derived(problems.filter((d) => d.severity === 'warning').length);
  const count = $derived(errors + warnings);

  function pick(d: Diagnostic): void {
    const parts = d.parts ?? [];
    const wires = d.wires ?? [];
    if (parts.length || wires.length) {
      doc.selectIds({ parts, wires });
      if (parts.length) ctl.focusParts(parts);
    }
    problemsOpen = false;
    sfx.play('select');
  }

  function outside(e: PointerEvent): void {
    if (problemsOpen && problemsBox && !problemsBox.contains(e.target as Node)) problemsOpen = false;
  }

  const zoomPct = $derived(Math.round((ctl.zoomLevel / DEFAULT_ZOOM) * 100));
</script>

<svelte:window onpointerdown={outside} />

<header class="topbar">
  <a class="btn btn-ghost" href={href('menu')} title="Back to the start menu" aria-label="Start menu">
    <Icon name="menu" size={24} />
  </a>
  <button
    class="btn btn-ghost toggle"
    aria-pressed={drawerOpen}
    onclick={ontoggledrawer}
    title="Parts drawer"
  >
    <Icon name="chip" size={24} /><span class="wide-only">Parts</span>
  </button>
  <h1 class="name" title={doc.board.name}>{doc.board.name}</h1>

  <div class="group">
    <button
      class="btn btn-ghost btn-icon"
      onclick={onundo}
      disabled={!doc.undoLabel}
      title={doc.undoLabel ? `Undo ${doc.undoLabel} (Ctrl+Z)` : 'Nothing to undo'}
      aria-label="Undo"
    >
      <Icon name="undo" size={24} />
    </button>
    <button
      class="btn btn-ghost btn-icon"
      onclick={onredo}
      disabled={!doc.redoLabel}
      title={doc.redoLabel ? `Redo ${doc.redoLabel} (Ctrl+Y)` : 'Nothing to redo'}
      aria-label="Redo"
    >
      <Icon name="redo" size={24} />
    </button>
  </div>

  <div class="group" role="group" aria-label="Tools">
    <button
      class="btn btn-ghost btn-icon toggle"
      aria-pressed={ctl.tool === 'select'}
      onclick={() => ctl.setTool('select')}
      title="Select, move and wire (Esc)"
      aria-label="Select tool"
    >
      <Icon name="select" size={24} />
    </button>
    <button
      class="btn btn-ghost btn-icon toggle"
      aria-pressed={ctl.tool === 'probe'}
      onclick={() => ctl.setTool('probe')}
      title="Probe: click a wire to pin a live readout (P)"
      aria-label="Probe tool"
    >
      <Icon name="probe" size={24} />
    </button>
    <button
      class="btn btn-ghost btn-icon toggle"
      aria-pressed={ctl.tool === 'cut'}
      onclick={() => ctl.setTool('cut')}
      title="Scissors: click a wire to cut it, even while running (K)"
      aria-label="Cut tool"
    >
      <Icon name="cut" size={24} />
    </button>
  </div>

  <div class="problems" bind:this={problemsBox}>
    <button
      class="btn btn-ghost pbtn"
      class:err={errors}
      class:warn={!errors && warnings}
      class:quiet={!count}
      aria-expanded={problemsOpen}
      aria-haspopup="true"
      onclick={() => (problemsOpen = !problemsOpen)}
      title="Problems the board found"
    >
      <Icon name={count ? 'warning' : 'check'} size={24} />
      <span>{count ? `${count} problem${count > 1 ? 's' : ''}` : 'No problems'}</span>
    </button>
    {#if problemsOpen}
      <div class="pop" role="dialog" aria-label="Problems">
        {#if problems.length}
          <ul>
            {#each problems as d, i (i)}
              <li>
                <button class="item {d.severity}" onclick={() => pick(d)}>
                  <span class="dot"></span>
                  <span class="txt">
                    <b>{d.title}</b>
                    <span>{d.detail}</span>
                    {#if seen(d)}<span class="seen">
                        While running{seen(d) > 1 ? `, ${seen(d)} times` : ''}
                      </span>{/if}
                    {#if d.fix}<span class="fix">Fix: {d.fix}</span>{/if}
                  </span>
                </button>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="ok">Everything is wired up sensibly. Now try breaking it!</p>
        {/if}
      </div>
    {/if}
  </div>

  <div class="spacer"></div>

  <div class="group zoom">
    <button
      class="btn btn-ghost btn-icon step"
      onclick={() => ctl.zoom(-1)}
      title="Zoom out (−)"
      aria-label="Zoom out"
    >
      <Icon name="zoomOut" size={24} />
    </button>
    <span class="pct" aria-label="Zoom {zoomPct} percent">{zoomPct}%</span>
    <button
      class="btn btn-ghost btn-icon step"
      onclick={() => ctl.zoom(1)}
      title="Zoom in (+)"
      aria-label="Zoom in"
    >
      <Icon name="zoomIn" size={24} />
    </button>
    <button
      class="btn btn-ghost btn-icon"
      onclick={() => ctl.fit()}
      title="Fit the board (F)"
      aria-label="Fit the board"
    >
      <Icon name="fit" size={24} />
    </button>
  </div>

  <div class="group">
    <button
      class="btn btn-ghost"
      onclick={() => fieldGuide.toggle()}
      aria-pressed={fieldGuide.isOpen}
      title="Field Guide: every part, idea and instruction explained (H)"
    >
      <Icon name="book" size={24} /><span class="wide-only">Guide</span>
    </button>
    <button class="btn btn-ghost" onclick={() => ondialog('boards')} title="My boards, new board, open">
      <Icon name="open" size={24} /><span class="wide-only">Boards</span>
    </button>
    <button class="btn btn-ghost" onclick={() => ondialog('share')} title="Share link, export and import">
      <Icon name="share" size={24} /><span class="wide-only">Share</span>
    </button>
    <button
      class="btn btn-ghost btn-icon"
      onclick={() => (settings.data.sound = !settings.data.sound)}
      aria-pressed={settings.data.sound}
      title={settings.data.sound ? 'Mute sounds' : 'Turn sounds on'}
      aria-label="Sound"
    >
      <Icon name={settings.data.sound ? 'sound' : 'mute'} size={24} />
    </button>
    <a class="btn btn-ghost btn-icon" href={href('settings')} title="Settings" aria-label="Settings">
      <Icon name="settings" size={24} />
    </a>
    <button
      class="btn btn-ghost toggle"
      aria-pressed={inspectorOpen}
      onclick={ontoggleinspector}
      title="Inspector"
    >
      <Icon name="info" size={24} /><span class="wide-only">Inspect</span>
    </button>
  </div>
</header>

<style>
  .topbar {
    display: flex;
    align-items: center;
    gap: 4px;
    height: var(--topbar-h);
    padding: 0 6px;
    background: var(--ui-panel);
    border-bottom: 2px solid var(--c0);
    position: relative;
    z-index: 20;
  }
  .name {
    margin: 0 8px;
    font-size: 11px;
    color: var(--ui-accent);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 22vw;
  }
  .group {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .spacer {
    flex: 1;
  }
  .toggle[aria-pressed='true'] {
    background: var(--ui-panel-hi);
    transform: none;
  }
  .pct {
    font-family: var(--font-mono);
    font-size: 19px;
    min-width: 48px;
    text-align: center;
  }
  .problems {
    position: relative;
  }
  .pbtn {
    white-space: nowrap;
  }
  .pbtn.err {
    color: var(--ui-danger);
  }
  .pbtn.warn {
    color: var(--ui-warn);
  }
  .pop {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    width: min(420px, calc(100vw - 24px));
    max-height: 60vh;
    overflow: auto;
    background: var(--ui-panel);
    border: 2px solid var(--ui-panel-hi);
    box-shadow: 6px 6px 0 0 var(--c0);
  }
  .pop ul {
    list-style: none;
    margin: 0;
    padding: 4px;
  }
  .item {
    display: flex;
    gap: 8px;
    width: 100%;
    padding: 8px;
    background: none;
    border: 0;
    color: var(--ui-text);
    text-align: left;
    cursor: pointer;
    font-family: var(--font-body);
    font-size: 15px;
  }
  .item:hover,
  .item:focus-visible {
    background: var(--ui-panel-hi);
  }
  .dot {
    flex: none;
    width: 10px;
    height: 10px;
    margin-top: 4px;
    background: var(--ui-warn);
  }
  .item.error .dot {
    background: var(--ui-danger);
  }
  .item.info .dot {
    background: var(--ui-info);
  }
  .txt {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .txt b {
    font-size: 16px;
  }
  .fix {
    color: var(--ui-ok);
  }
  .seen {
    color: var(--ui-info);
  }
  .ok {
    margin: 0;
    padding: 12px;
    color: var(--ui-ok);
  }
  /* Labels go first, then the quieter readouts, so the bar always fits its window. */
  @media (max-width: 1279px) {
    .wide-only {
      display: none;
    }
    .name {
      max-width: 18vw;
    }
  }
  @media (max-width: 900px) {
    .zoom .pct,
    .pbtn.quiet span {
      display: none;
    }
  }
  @media (max-width: 760px) {
    .pbtn span,
    .name,
    .zoom .step {
      display: none;
    }
  }
  /* Phones: every button stays reachable by swiping the bar sideways. */
  @media (max-width: 560px) {
    .topbar {
      overflow-x: auto;
      scrollbar-width: none;
    }
    .topbar > :global(*) {
      flex-shrink: 0;
    }
    .pop {
      position: fixed;
      top: calc(var(--topbar-h) + 6px);
      left: 12px;
    }
  }
</style>
