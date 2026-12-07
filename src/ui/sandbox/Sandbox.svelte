<script lang="ts">
  import { onMount } from 'svelte';
  import { sfx } from '../../audio/sfx';
  import { prebuiltComputer } from '../../boards/prebuilt';
  import { emptyBoard } from '../../engine';
  import { BoardController } from '../board/controller.svelte';
  import Icon from '../components/Icon.svelte';
  import Toasts from '../components/Toasts.svelte';
  import { router } from '../router.svelte';
  import { doc } from '../state/doc.svelte';
  import { loadAutosave, saveAutosave, saveBoard } from '../state/persist';
  import { decodeBoard } from '../state/share';
  import { toast } from '../state/toast.svelte';
  import BoardCanvas from './BoardCanvas.svelte';
  import BoardsDialog from './BoardsDialog.svelte';
  import Drawer from './Drawer.svelte';
  import Inspector from './Inspector.svelte';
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
    const onBoard = target === document.body || target.tagName === 'CANVAS';
    if (!onBoard) {
      if (e.key === 'Escape' && (ctl.placing || ctl.wiring)) ctl.cancel();
      return;
    }
    if (ctl.keyDown(e)) e.preventDefault();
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
      <BoardCanvas controller={ctl} />
    </div>
    {#if inspectorOpen}
      <div class="side right"><Inspector controller={ctl} {focusToken} /></div>
    {/if}
  </div>

  <footer class="status">
    <span class="hint">
      {ctl.status || 'Drag from a pin to draw a wire. Double-click a wire to add a junction.'}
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
    position: relative;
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
