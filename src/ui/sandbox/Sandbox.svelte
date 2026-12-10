<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { sfx } from '../../audio/sfx';
  import { prebuiltComputer } from '../../boards/prebuilt';
  import { challenge } from '../../content/challenges';
  import { guideEntry, tryItBoard, type GuideEntry } from '../../content/guide';
  import { scenario } from '../../content/scenarios';
  import { clockHz, emptyBoard, KEY_CODES, type Board } from '../../engine';
  import { BoardController } from '../board/controller.svelte';
  import type { PartLayout, Pt } from '../board/geometry';
  import type { ProbeMark } from '../board/render';
  import Icon from '../components/Icon.svelte';
  import Modal from '../components/Modal.svelte';
  import PhoneNotice from './PhoneNotice.svelte';
  import Toasts from '../components/Toasts.svelte';
  import GuideBrowser from '../guide/GuideBrowser.svelte';
  import { router } from '../router.svelte';
  import { analyzer } from '../state/analyzer.svelte';
  import { challenges } from '../state/challenge.svelte';
  import { debug, scopeKey } from '../state/debug.svelte';
  import { dock } from '../state/dock.svelte';
  import { doc } from '../state/doc.svelte';
  import { pasteItems } from '../state/edits';
  import { fieldGuide } from '../state/fieldGuide.svelte';
  import { loadAutosave, saveAutosave, saveBoard } from '../state/persist';
  import { settings } from '../state/settings.svelte';
  import { decodeBoard } from '../state/share';
  import { sim } from '../state/sim.svelte';
  import { narration } from '../state/narration.svelte';
  import { watchDiscoveries } from '../state/discoveryWatch.svelte';
  import { watchSound } from '../state/soundWatch.svelte';
  import { toast } from '../state/toast.svelte';
  import { zoom } from '../state/zoom.svelte';
  import AluInside from './AluInside.svelte';
  import BoardCanvas from './BoardCanvas.svelte';
  import BoardsDialog from './BoardsDialog.svelte';
  import Caption from './Caption.svelte';
  import Narration from './Narration.svelte';
  import ChallengeBar from './ChallengeBar.svelte';
  import ChipDialog, { type ChipRequest } from './ChipDialog.svelte';
  import CpuInside from './CpuInside.svelte';
  import Dock from './Dock.svelte';
  import Drawer from './Drawer.svelte';
  import Inspector from './Inspector.svelte';
  import MemoryInside from './MemoryInside.svelte';
  import MicrocodeLab from './MicrocodeLab.svelte';
  import RunBar from './RunBar.svelte';
  import ScopeBar from './ScopeBar.svelte';
  import { flatPort, netLabel } from './signals';
  import Topbar from './Topbar.svelte';

  const NARROW = 900;
  const narrow = () => typeof window !== 'undefined' && window.innerWidth < NARROW;

  let focusToken = $state(0);
  let drawerOpen = $state(!narrow());
  let inspectorOpen = $state(!narrow());
  let dialog = $state<'boards' | 'share' | null>(null);
  let chipRequest = $state<ChipRequest | null>(null);
  let remix = $state<string | null>(null);

  const ctl = new BoardController({
    // Double-click: go inside chips, CPUs and memories; anything else opens its settings.
    inspect: (id) => {
      if (dive(id)) return;
      inspectorOpen = true;
      focusToken++;
    },
    editNote: () => {
      inspectorOpen = true;
      focusToken++;
    },
    focusInspector: () => {
      inspectorOpen = true;
      focusToken++;
    },
    interact: (pl, at, down) => operate(pl, at, down),
    back: () => goBack(),
    probe: (partId, port, at) => pinProbe(partId, port, at),
  });

  // ------------------------------------------------------------ probes

  function pinProbe(partId: string, port: string, at: Pt): void {
    const key = flatPort(partId, port);
    if (!key) {
      toast(
        'This is the design of a chip, not a running copy: open a copy on the board to probe it.',
        'info',
      );
      return;
    }
    if (doc.compiled?.portNet[key] === undefined) {
      toast('Nothing is connected there yet, so there is nothing to measure.', 'info');
      return;
    }
    debug.addProbe(key, at.x, at.y);
    sfx.play('place');
    ctl.status = `Probe pinned on ${netLabel(key)}. Click more wires, or press Esc to stop.`;
  }

  /** Probes on the level being shown, with what their wires carry right now. */
  const probeMarks = $derived.by((): ProbeMark[] => {
    void sim.frames;
    const here = scopeKey();
    const nets = doc.compiled?.portNet;
    return debug.probes
      .filter((p) => p.scope === here && nets?.[p.port] !== undefined)
      .map((p) => ({ x: p.x, y: p.y, text: debug.read(p.port)?.text ?? '—', color: p.color }));
  });

  function focusOn(parts: string[], wires: string[]): void {
    doc.selectIds({ parts, wires });
    if (parts.length) ctl.focusParts(parts);
  }

  // ------------------------------------------------------------ zoom levels

  function dive(id: string): boolean {
    if (!zoom.canDive(id)) return false;
    ctl.cancel();
    if (!zoom.dive(id)) return false;
    sfx.play('discovery');
    return true;
  }

  function goBack(): boolean {
    if (!zoom.back()) return false;
    sfx.play('undo');
    return true;
  }

  /** Make a chip from the selected parts (Ctrl+G). */
  function makeChip(): void {
    const parts = [...doc.selection.parts];
    if (!parts.length) {
      toast('Select the parts to put inside the chip first (drag a box around them).', 'info');
      return;
    }
    ctl.cancel();
    chipRequest = { kind: 'make', parts };
  }

  // A different board: close-ups of the old one make no sense.
  $effect(() => {
    void doc.loads;
    untrack(() => zoom.reset());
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
    // Inside a chip, the machine knows the part as `chip/part` (or not at all).
    const id = doc.flatId(part.id);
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
        if (!id) return false;
        sim.button(id, down);
        if (down) sfx.play('click');
        return true;
      case 'clock':
        // A clock that ticks by itself is just a part; a manual one is a button.
        if (!id || clockHz({ ...pl.def?.defaults, ...props }) > 0) return false;
        if (down) sim.pulse(id);
        return true;
      case 'keyboard':
        if (!id) return false;
        if (down) startTyping(id);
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
    if (!id) return null;
    // Keyboards inside chips are named `chip/part`: look them up in the compiled board.
    const part = doc.compiled?.parts.find((p) => p.id === id);
    if (!part) return null;
    return part.name.split(' › ').pop() || 'Keyboard';
  });

  // The keyboard part was deleted while typing into it.
  $effect(() => {
    if (sim.typingInto && !typingName) stopTyping();
  });

  // ------------------------------------------------------------ loading

  function show(board: Parameters<typeof doc.load>[0], savedId: string | null = null): void {
    ctl.cancel();
    ctl.pendingFit = true;
    doc.load(board, savedId);
  }

  /**
   * Open a board from a link (a scenario, a challenge), keeping the board you had: the
   * toast that follows offers to go back to it.
   */
  function openInstead(board: Board, message: string): void {
    const had = doc.loads > 0;
    const previous = had ? (JSON.parse(JSON.stringify(doc.board)) as Board) : null;
    const previousId = had ? doc.savedId : null;
    // Show it at once: the route changes right after this, and must find a board loaded.
    show(board);
    remix = null;
    const offer = (prev: Board | null, id: string | null) =>
      toast(
        message,
        'ok',
        9000,
        prev?.parts.length ? { label: 'Back to my board', run: () => show(prev, id) } : undefined,
      );
    // On a fresh start the board you had is still in the autosave (it isn't overwritten until you edit).
    if (had) offer(previous, previousId);
    else void loadAutosave().then((saved) => offer(saved, null));
  }

  /**
   * "Try it" from the Field Guide: paste the entry's little setup to the right of whatever
   * is on the board, select it and bring it into view. One undo takes it away again.
   */
  function dropTryIt(entry: GuideEntry): void {
    const frag = tryItBoard(entry);
    if (!frag) return;
    doc.leaveAll();
    ctl.cancel();
    const board = doc.board;
    const xs = [...frag.parts.map((p) => p.x), ...frag.notes.map((n) => n.x)];
    const ys = [...frag.parts.map((p) => p.y), ...frag.notes.map((n) => n.y)];
    const used = board.parts.length || board.notes.length ? doc.layout.bounds() : null;
    const dx = (used ? Math.ceil(used.x + used.w) + 6 : 2) - Math.min(...xs);
    const dy = (used ? Math.floor(used.y) : 2) - Math.min(...ys);
    const clip = {
      format: 'silicon-sandbox/clip' as const,
      items: { parts: frag.parts, wires: frag.wires, notes: frag.notes },
      chips: frag.chips,
    };
    const r = pasteItems(board, clip, dx, dy);
    if (!r) return;
    doc.run(r.cmd);
    doc.seal();
    doc.selectIds(r.ids);
    ctl.showWhenReady(r.ids);
    sfx.play('place');
    toast(`Added “${entry.title}” to your board. Its note says what to try.`, 'ok', 6000, {
      label: 'Undo',
      run: undo,
    });
  }

  function restartChallenge(): void {
    const c = challenges.active;
    if (!c) return;
    openInstead(c.starter(), `“${c.title}” is back to how it started.`);
    doc.dirty = true;
  }

  function loadBestSolution(): void {
    const c = challenges.active;
    const best = c ? challenges.bestBoard(c.id) : null;
    if (!c || !best) return;
    openInstead(best, `Opened your best solution to “${c.title}”.`);
    doc.dirty = true;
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
    if (query.try) {
      // Have a board before the address changes (that change runs this again, without "try").
      if (doc.loads === 0) show((await loadAutosave()) ?? emptyBoard());
      router.go('#/sandbox', true);
      const entry = guideEntry(query.try);
      if (entry?.tryIt) dropTryIt(entry);
      else toast('That Field Guide page has nothing to try.', 'warn');
      return;
    }
    if (query.challenge) {
      router.go('#/sandbox', true);
      const c = challenge(query.challenge);
      if (c) {
        challenges.start(c.id);
        openInstead(
          c.starter(),
          `Challenge: “${c.title}”. The bar at the top says what to do: press Check when you're ready.`,
        );
        // The challenge bar outlives a reload, so its board must too.
        doc.dirty = true;
        return;
      }
      toast('That challenge doesn’t exist any more. Here is your board instead.', 'warn');
    }
    if (query.scenario) {
      router.go('#/sandbox', true);
      const s = scenario(query.scenario);
      if (s) {
        openInstead(s.build(), `Opened “${s.title}”. The note on the board has ideas to try.`);
        return;
      }
      toast('That scenario doesn’t exist any more. Here is your board instead.', 'warn');
    }
    // No instructions: keep the board in memory, or bring back the autosave.
    if (doc.loads > 0) return;
    const saved = await loadAutosave();
    if (doc.loads > 0) return; // something else loaded a board meanwhile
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
    debug.start();
    analyzer.start();
    const stopNarrating = narration.start();
    const stopWatching = watchDiscoveries();
    const stopSounding = watchSound();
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
      stopNarrating();
      stopWatching();
      stopSounding();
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
    if (dialog || chipRequest) return;
    // While the Field Guide is open, keys belong to it (H closes it again).
    if (fieldGuide.isOpen) {
      const inField = !!(e.target as HTMLElement).closest?.('input, textarea');
      if (!inField && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        fieldGuide.close();
      }
      return;
    }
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
    if (mod && !e.altKey && e.key.toLowerCase() === 'g' && !typing) {
      e.preventDefault();
      makeChip();
      return;
    }
    if (typing) return;
    // In a close-up (CPU, ALU, memory) Esc goes back out to the board.
    if (e.key === 'Escape' && zoom.lens && !ctl.placing && !ctl.wiring) {
      e.preventDefault();
      goBack();
      return;
    }
    // The run keys work wherever you are (except in a drop-down, where letters pick options).
    if (!mod && !e.altKey && !e.repeat && target.tagName !== 'SELECT' && runKey(e.key.toLowerCase())) {
      e.preventDefault();
      return;
    }
    // E: the code editor · L: the logic analyzer.
    if (!mod && !e.altKey && !e.repeat && target.tagName !== 'SELECT' && dockKey(e.key.toLowerCase())) {
      e.preventDefault();
      return;
    }
    // P: the probe · K: the scissors. From anywhere, not only with the board focused.
    const tk = e.key.toLowerCase();
    if (
      !mod &&
      !e.altKey &&
      !e.repeat &&
      !zoom.lens &&
      target.tagName !== 'SELECT' &&
      (tk === 'p' || tk === 'k')
    ) {
      e.preventDefault();
      ctl.setTool(tk === 'p' ? 'probe' : 'cut');
      return;
    }
    // Board keys only for the board itself (the analyzer's canvas has keys of its own).
    const onBoard = target === document.body || (target.tagName === 'CANVAS' && !!target.closest('.board'));
    if (!onBoard) {
      if (e.key === 'Escape' && (ctl.placing || ctl.wiring)) ctl.cancel();
      else if (e.key === 'Escape' && ctl.keyWire) ctl.cancelKeyWire();
      return;
    }
    if (ctl.keyDown(e)) e.preventDefault();
  }

  function dockKey(k: string): boolean {
    if (k === 'e') dock.toggle('code');
    else if (k === 'l') dock.toggle('analyzer');
    else if (k === 'h') fieldGuide.toggle();
    else if (k === 'w') narration.toggle();
    else return false;
    sfx.play('select');
    return true;
  }

  /** R run/pause · S step · M micro-step · G gate step (next change) · B step back. */
  function runKey(k: string): boolean {
    if (!doc.board.parts.length) return false;
    switch (k) {
      case 'g':
        sim.step('change');
        return true;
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

  <ChallengeBar onrestart={restartChallenge} onloadbest={loadBestSolution} />

  <div class="main">
    {#if drawerOpen}
      <div class="side left"><Drawer controller={ctl} onpick={closeOnNarrow} /></div>
    {/if}
    <div class="center">
      <RunBar />
      {#if zoom.depth > 0}<ScopeBar />{/if}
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
          probes={probeMarks}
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
            <!-- Labels in `backticks` show as code. -->
            <span>
              {#each sim.notice.split('`') as piece, i (i)}{#if i % 2}<code>
                    {piece}
                  </code>{:else}{piece}{/if}{/each}
            </span>
            <button
              class="btn btn-sm btn-ghost btn-icon"
              aria-label="Dismiss"
              onclick={() => (sim.notice = null)}
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        {/if}
        {#if zoom.lens}
          {@const lens = zoom.lens}
          <div class="closeup" aria-label="Close-up of {lens.name}">
            {#key lens.kind + lens.local}
              {#if lens.kind === 'cpu'}
                <CpuInside {lens} />
              {:else if lens.kind === 'alu'}
                <AluInside {lens} />
              {:else}
                <MemoryInside {lens} />
              {/if}
            {/key}
          </div>
        {/if}
        <Caption />
        <Narration />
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
      <Dock onfocus={focusOn} />
    </div>
    {#if inspectorOpen}
      <div class="side right">
        <Inspector
          controller={ctl}
          {focusToken}
          ontype={startTyping}
          onchip={(request) => (ctl.cancel(), (chipRequest = request))}
        />
      </div>
    {/if}
  </div>

  <footer class="status">
    <span class="hint">
      {ctl.status ||
        (sim.running
          ? 'Running. Click switches and buttons to use them. Press R to pause.'
          : zoom.depth
            ? 'Esc goes back out. Double-click a chip, CPU or memory to go deeper.'
            : 'Press R to run, S to step, E to write code. Double-click a chip, CPU or memory to look inside.')}
    </span>
    <span class="muted">
      {selectionCount ? `${selectionCount} selected · ` : ''}{doc.board.parts.length} parts
    </span>
    <span class="saved muted" title="Your board is autosaved in this browser">
      {saving || doc.dirty ? 'Saving…' : 'Autosaved'}
    </span>
  </footer>

  <ChipDialog request={chipRequest} onclose={() => (chipRequest = null)} />
  <BoardsDialog
    open={dialog}
    onclose={() => (dialog = null)}
    onload={() => (ctl.cancel(), (ctl.pendingFit = true), (remix = null))}
  />
  <MicrocodeLab />
  <PhoneNotice />
  <Modal open={fieldGuide.isOpen} title="Field Guide" large onclose={() => fieldGuide.close()}>
    <GuideBrowser
      id={fieldGuide.id}
      onnavigate={(id) => fieldGuide.go(id)}
      onback={fieldGuide.trail.length ? () => fieldGuide.back() : undefined}
      ontry={(entry) => {
        fieldGuide.close();
        dropTryIt(entry);
      }}
    />
  </Modal>
  <Toasts />
</div>

<style>
  .sandbox {
    height: 100%;
    display: flex;
    flex-direction: column;
    /* clip, not hidden: a hidden box can still be scrolled sideways by focus. */
    overflow: clip;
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
  .closeup {
    position: absolute;
    inset: 0;
    z-index: 3;
    animation: zoom-in 0.22s steps(4) both;
  }
  @keyframes zoom-in {
    from {
      transform: scale(0.6);
      opacity: 0.2;
    }
  }
  :global(.reduce-motion) .closeup {
    animation: none;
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
