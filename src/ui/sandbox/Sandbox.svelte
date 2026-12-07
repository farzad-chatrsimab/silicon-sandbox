<script lang="ts">
  import { onMount } from 'svelte';
  import { sfx } from '../../audio/sfx';
  import { prebuiltComputer } from '../../boards/prebuilt';
  import { clockHz, emptyBoard, KEY_CODES } from '../../engine';
  import { BoardController } from '../board/controller.svelte';
  import type { PartLayout, Pt } from '../board/geometry';
  import Icon from '../components/Icon.svelte';
  import Toasts from '../components/Toasts.svelte';
  import { router } from '../router.svelte';
  import { doc } from '../state/doc.svelte';
  import { loadAutosave, saveAutosave, saveBoard } from '../state/persist';
  import { settings } from '../state/settings.svelte';
  import { decodeBoard } from '../state/share';
  import { sim } from '../state/sim.svelte';
  import { toast } from '../state/toast.svelte';
  import BoardCanvas from './BoardCanvas.svelte';
  import BoardsDialog from './BoardsDialog.svelte';
  import Caption from './Caption.svelte';
  import Drawer from './Drawer.svelte';
  import Inspector from './Inspector.svelte';
  import RunBar from './RunBar.svelte';
  import Topbar from './Topbar.svelte';

  const NARROW = 900;
  const narrow = () => typeof window !== 'undefined' && window.innerWidth < NARROW;

  let focusToken = $state(0);
  let drawerOpen = $state(!narrow());
  let inspectorOpen = $state(!narrow());
  let dialog = $state<'boards' | 'share' | null>(null);
  let remix = $state<string | null>(null);

  const ctl = new BoardController({
    inspect: () => {
      inspectorOpen = true;
      focusToken++;
    },
    editNote: () => {
      inspectorOpen = true;
      focusToken++;
    },
    interact: (pl, at, down) => operate(pl, at, down),
  });

  // ------------------------------------------------------------ using the machine

  /**
   * Clicking a switch, button, manual clock or keyboard uses it, live: the running
   * machine sees it at once. Flipping a switch is saved with the board, but it isn't an
   * edit you undo, just as flipping a light switch isn't rewiring the house.
   */
  function operate(pl: PartLayout, at: Pt, down: boolean): boolean {
    const part = pl.part;
    const props = part.props;
    switch (part.type) {
      case 'toggle':
        if (down) {
          sim.live(part.id, { ...props, on: !props.on });
          sfx.play('click');
        }
        return true;
      case 'switches': {
        const bit = 7 - Math.floor(at.x - pl.rect.x - 1);
        if (bit < 0 || bit > 7) return false;
        if (down) {
          const v = typeof props.value === 'number' ? props.value : 0;
          sim.live(part.id, { ...props, value: v ^ (1 << bit) });
          sfx.play('click');
        }
        return true;
      }
      case 'button':
        sim.button(part.id, down);
        if (down) sfx.play('click');
        return true;
      case 'clock':
        // A clock that ticks by itself is just a part; a manual one is a button.
        if (clockHz({ ...pl.def?.defaults, ...props }) > 0) return false;
        if (down) sim.pulse(part.id);
        return true;
      case 'keyboard':
        if (down) startTyping(part.id);
        return true;
      default:
        return false;
    }
  }

  let typeSink: HTMLInputElement | undefined = $state();

  function startTyping(id: string): void {
    sim.startTyping(id);
    typeSink?.focus({ preventScroll: true });
    sfx.play('select');
  }

  function stopTyping(): void {
    if (!sim.typingInto) return;
    sim.stopTyping();
    if (document.activeElement === typeSink) typeSink?.blur();
    document.querySelector<HTMLElement>('.board canvas')?.focus({ preventScroll: true });
  }

  const NAMED_KEYS: Record<string, number> = {
    Enter: KEY_CODES.enter,
    Backspace: KEY_CODES.backspace,
    ArrowUp: KEY_CODES.up,
    ArrowDown: KEY_CODES.down,
    ArrowLeft: KEY_CODES.left,
    ArrowRight: KEY_CODES.right,
  };

  function typeKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      stopTyping();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'Tab') return;
    const code = NAMED_KEYS[e.key] ?? (e.key.length === 1 ? e.key.charCodeAt(0) : -1);
    if (code < 0 || code > 126) return;
    e.preventDefault();
    sim.key(code, sim.typingInto ?? undefined);
  }

  /** On-screen keyboards (phones) often send text without key codes. */
  function typeText(e: Event): void {
    const el = e.currentTarget as HTMLInputElement;
    for (const ch of el.value) {
      const code = ch.charCodeAt(0);
      if (code < 127) sim.key(code, sim.typingInto ?? undefined);
    }
    el.value = '';
  }

  const typingName = $derived.by(() => {
    const id = sim.typingInto;
    const part = id ? doc.board.parts.find((p) => p.id === id) : undefined;
    return part ? part.label || 'Keyboard' : null;
  });

  // The keyboard part was deleted while typing into it.
  $effect(() => {
    if (sim.typingInto && !typingName) stopTyping();
  });

  // ------------------------------------------------------------ loading

  function show(board: Parameters<typeof doc.load>[0]): void {
    ctl.cancel();
    ctl.pendingFit = true;
    doc.load(board);
  }

  async function loadFromRoute(query: Record<string, string>): Promise<void> {
    if (query.new === 'empty' || query.new === 'prebuilt') {
      show(query.new === 'empty' ? emptyBoard() : prebuiltComputer());
      remix = null;
      router.go('#/sandbox', true);
      return;
    }
    if (query.build) {
      const decoded = decodeBoard(query.build);
      router.go('#/sandbox', true);
      if (decoded) {
        show(decoded.board);
        remix = decoded.board.name;
        sfx.play('discovery');
        if (decoded.problems.length)
          toast(`Some parts of this link were repaired: ${decoded.problems[0]}`, 'warn', 6000);
        return;
      }
      toast('That share link is broken or cut short, so it could not be opened.', 'error', 6000);
    }
    if (query.scenario) {
      router.go('#/sandbox', true);
      toast('Starter scenarios are on their way. Here is your board instead.', 'info');
    }
    // No instructions: keep the board in memory, or bring back the autosave.
    if (doc.loads > 0) return;
    const saved = await loadAutosave();
    show(saved ?? prebuiltComputer());
  }

  let lastQuery = '';
  $effect(() => {
    const q = router.route.query;
    const key = JSON.stringify(q);
    if (key === lastQuery) return;
    lastQuery = key;
    void loadFromRoute(q);
  });

  // ------------------------------------------------------------ autosave

  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let saving = $state(false);

  async function flush(): Promise<void> {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
    if (!doc.dirty) return;
    doc.dirty = false;
    saving = true;
    try {
      await saveAutosave(doc.board);
    } finally {
      saving = false;
    }
  }

  $effect(() => {
    void doc.version;
    if (!doc.dirty) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => void flush(), 1000);
  });

  onMount(() => {
    sim.start();
    const hide = () => {
      if (document.visibilityState === 'hidden') void flush();
    };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', hide);
    const resize = () => {
      if (narrow()) {
        // On small screens the side panels float over the board, so keep at most one open.
        if (drawerOpen && inspectorOpen) inspectorOpen = false;
      }
    };
    window.addEventListener('resize', resize);
    return () => {
      void flush();
      // Leaving the sandbox: the machine waits, paused, until you come back.
      stopTyping();
      if (sim.running) sim.pause();
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('resize', resize);
    };
  });

  // ------------------------------------------------------------ commands

  function undo(): void {
    ctl.cancel();
    const label = doc.undo();
    if (label) {
      sfx.play('undo');
      ctl.status = `Undid: ${label}`;
    }
  }

  function redo(): void {
    ctl.cancel();
    const label = doc.redo();
    if (label) {
      sfx.play('undo');
      ctl.status = `Redid: ${label}`;
    }
  }

  async function quickSave(): Promise<void> {
    const entry = await saveBoard(doc.board, doc.savedId ?? undefined);
    doc.savedId = entry.id;
    doc.dirtySinceSave = false;
    toast(`Saved “${entry.name}” to My boards`, 'ok');
  }

  async function keepRemix(): Promise<void> {
    await quickSave();
    remix = null;
  }

  function onKey(e: KeyboardEvent): void {
    if (dialog) return;
    const target = e.target as HTMLElement;
    const typing = !!target.closest?.('input, textarea, select, [contenteditable="true"]');
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey && !typing) {
      const k = e.key.toLowerCase();
      if (k === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (k === 'y') {
        e.preventDefault();
        redo();
        return;
      }
    }
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      void quickSave();
      return;
    }
    if (typing) return;
    // The run keys work wherever you are (except in a drop-down, where letters pick options).
    if (!mod && !e.altKey && !e.repeat && target.tagName !== 'SELECT' && runKey(e.key.toLowerCase())) {
      e.preventDefault();
      return;
    }
    const onBoard = target === document.body || target.tagName === 'CANVAS';
    if (!onBoard) {
      if (e.key === 'Escape' && (ctl.placing || ctl.wiring)) ctl.cancel();
      return;
    }
    if (ctl.keyDown(e)) e.preventDefault();
  }

  /** R run/pause · S step · M micro-step · B step back. */
  function runKey(k: string): boolean {
    if (!doc.board.parts.length) return false;
    switch (k) {
      case 'r':
        sim.toggle();
        return true;
      case 's':
        sim.step('instruction');
        return true;
      case 'm':
        sim.step('micro');
        return true;
      case 'b':
        sim.stepBack();
        return true;
      default:
        return false;
    }
  }

  function closeOnNarrow(): void {
    if (narrow()) drawerOpen = false;
  }

  function toggleDrawer(): void {
    drawerOpen = !drawerOpen;
    if (drawerOpen && narrow()) inspectorOpen = false;
  }

  function toggleInspector(): void {
    inspectorOpen = !inspectorOpen;
    if (inspectorOpen && narrow()) drawerOpen = false;
  }

  const selectionCount = $derived(
    doc.selection.parts.size + doc.selection.wires.size + doc.selection.notes.size,
  );
</script>

<svelte:window onkeydown={onKey} onkeyup={(e) => ctl.keyUp(e)} />

<div class="sandbox" class:drawer={drawerOpen} class:inspector={inspectorOpen}>
  <Topbar
    controller={ctl}
    {drawerOpen}
    {inspectorOpen}
    ontoggledrawer={toggleDrawer}
    ontoggleinspector={toggleInspector}
    onundo={undo}
    onredo={redo}
    ondialog={(which) => (dialog = which)}
  />

  {#if remix}
    <div class="remix" role="status">
      <Icon name="star" size={16} />
      <span>
        You opened a shared build, <b>{remix}</b>. This copy is yours: change it, break it, remix it.
      </span>
      <button class="btn btn-sm btn-primary" onclick={keepRemix}>Save to My boards</button>
      <button class="btn btn-sm btn-ghost btn-icon" aria-label="Dismiss" onclick={() => (remix = null)}>
        <Icon name="close" size={16} />
      </button>
    </div>
  {/if}

  <div class="main">
    {#if drawerOpen}
      <div class="side left"><Drawer controller={ctl} onpick={closeOnNarrow} /></div>
    {/if}
    <div class="center">
      <RunBar />
      <div class="stage">
        <BoardCanvas
          controller={ctl}
          views={sim.views}
          levels={sim.level}
          frame={sim.frames}
          takeEvents={() => sim.takeEvents()}
          packets={settings.data.packets && !settings.reducedMotion}
          running={sim.running}
          problems={sim.problems}
        />
        {#if typingName}
          <div class="banner typing" role="status">
            <Icon name="chip" size={16} />
            <span>Typing into <b>{typingName}</b>: your keys go to the computer.</span>
            <button class="btn btn-sm" onclick={stopTyping}>Stop (Esc)</button>
          </div>
        {:else if sim.notice}
          <div class="banner" role="status">
            <Icon name="info" size={16} />
            <span>{sim.notice}</span>
            <button
              class="btn btn-sm btn-ghost btn-icon"
              aria-label="Dismiss"
              onclick={() => (sim.notice = null)}
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        {/if}
        <Caption />
        <input
          class="type-sink"
          bind:this={typeSink}
          aria-label="Keys typed here go to the keyboard part. Press Escape to stop."
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          tabindex="-1"
          onkeydown={typeKey}
          oninput={typeText}
          onblur={() => {
            if (sim.typingInto) sim.stopTyping();
          }}
        />
      </div>
    </div>
    {#if inspectorOpen}
      <div class="side right"><Inspector controller={ctl} {focusToken} ontype={startTyping} /></div>
    {/if}
  </div>

  <footer class="status">
    <span class="hint">
      {ctl.status ||
        (sim.running
          ? 'Running. Click switches and buttons to use them. Press R to pause.'
          : 'Press R to run the machine, S to step. Drag from a pin to draw a wire.')}
    </span>
    <span class="muted">
      {selectionCount ? `${selectionCount} selected · ` : ''}{doc.board.parts.length} parts
    </span>
    <span class="saved muted" title="Your board is autosaved in this browser">
      {saving || doc.dirty ? 'Saving…' : 'Autosaved'}
    </span>
  </footer>

  <BoardsDialog
    open={dialog}
    onclose={() => (dialog = null)}
    onload={() => (ctl.cancel(), (ctl.pendingFit = true), (remix = null))}
  />
  <Toasts />
</div>

<style>
  .sandbox {
    height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .remix {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 12px;
    background: var(--ui-select);
    color: var(--ui-text);
    border-bottom: 2px solid var(--c0);
    font-size: 16px;
  }
  .remix span {
    flex: 1;
  }
  .main {
    flex: 1;
    min-height: 0;
    display: flex;
    position: relative;
  }
  .center {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .stage {
    flex: 1;
    min-height: 0;
    position: relative;
  }
  .banner {
    position: absolute;
    top: 8px;
    left: 50%;
    transform: translateX(-50%);
    max-width: calc(100% - 24px);
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 6px 4px 10px;
    background: var(--c0);
    color: var(--ui-text);
    border: 2px solid var(--ui-info);
    box-shadow: 3px 3px 0 0 rgb(0 0 0 / 0.5);
    font-size: 16px;
    z-index: 4;
  }
  .banner.typing {
    border-color: var(--ui-accent);
  }
  .type-sink {
    position: absolute;
    left: 0;
    bottom: 0;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
    border: 0;
    padding: 0;
  }
  .side {
    flex: none;
    min-height: 0;
  }
  .side.left {
    width: 236px;
  }
  .side.right {
    width: 312px;
  }
  .status {
    display: flex;
    gap: 16px;
    align-items: center;
    height: 28px;
    padding: 0 10px;
    background: var(--ui-panel);
    border-top: 2px solid var(--c0);
    font-size: 15px;
    white-space: nowrap;
  }
  .hint {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  @media (max-width: 900px) {
    .side {
      position: absolute;
      top: 0;
      bottom: 0;
      z-index: 10;
      box-shadow: 6px 0 0 0 rgb(0 0 0 / 0.35);
    }
    .side.left {
      left: 0;
      width: min(280px, 86vw);
    }
    .side.right {
      right: 0;
      width: min(340px, 92vw);
      box-shadow: -6px 0 0 0 rgb(0 0 0 / 0.35);
    }
    .status .muted:not(.saved) {
      display: none;
    }
  }
</style>
