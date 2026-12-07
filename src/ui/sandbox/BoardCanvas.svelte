<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { BusEvent, Diagnostic, PartView } from '../../engine';
  import { onPaletteChange } from '../../styles/tokens';
  import type { BoardController } from '../board/controller.svelte';
  import { PacketAnimator } from '../board/packets';
  import { netLooks, render, type NetLevel, type NetLooks } from '../board/render';
  import { doc } from '../state/doc.svelte';
  import { settings } from '../state/settings.svelte';

  interface Props {
    controller: BoardController;
    /** Live part views from a running machine (empty while editing). */
    views?: Readonly<Record<string, PartView>>;
    /** Live logic levels by net index. */
    levels?: (net: number) => NetLevel | undefined;
    /** Bumped whenever a new frame of the running machine arrives. */
    frame?: number;
    /** Hands over the bus events that arrived since it was last called (they become packets). */
    takeEvents?: () => BusEvent[];
    /** Show bus packets travelling along the wires. */
    packets?: boolean;
    /** The machine is running (packets hurry). */
    running?: boolean;
    /** Problems to mark on parts (default: those found by checking the board). */
    problems?: readonly Diagnostic[];
  }
  let {
    controller: ctl,
    views = {},
    levels,
    frame: frameNo = 0,
    takeEvents,
    packets = false,
    running = false,
    problems,
  }: Props = $props();

  const animator = new PacketAnimator();

  let wrap: HTMLDivElement;
  let canvas: HTMLCanvasElement;
  let ctx: CanvasRenderingContext2D | null = null;
  let raf = 0;
  let dpr = 1;

  // Net colours only change when the board is recompiled or re-laid out.
  let looksCache: { compiled: unknown; layout: unknown; looks: NetLooks } | null = null;
  function looks(): NetLooks {
    const compiled = doc.compiled;
    const layout = doc.layout;
    if (!looksCache || looksCache.compiled !== compiled || looksCache.layout !== layout) {
      looksCache = { compiled, layout, looks: netLooks(compiled, layout) };
    }
    return looksCache.looks;
  }

  const badges = $derived.by(() => {
    const map = new Map<string, 'error' | 'warning'>();
    for (const d of problems ?? doc.diagnostics) {
      if (d.severity === 'info') continue;
      for (const id of d.parts ?? []) {
        if (d.severity === 'error') map.set(id, 'error');
        else if (!map.has(id)) map.set(id, 'warning');
      }
    }
    return map;
  });

  const chipColors = $derived(new Map(doc.board.chips.map((c) => [c.id, c.color])));

  function invalidate(): void {
    if (!raf && typeof requestAnimationFrame !== 'undefined') raf = requestAnimationFrame(frame);
  }

  function frame(): void {
    raf = 0;
    if (!ctx || ctl.width <= 0 || ctl.height <= 0) return;
    const now = performance.now();
    const moving = animator.active ? animator.frame(now) : null;
    render(ctx, {
      layout: doc.layout,
      camera: ctl.camera,
      width: ctl.width,
      height: ctl.height,
      dpr,
      selection: doc.selection,
      looks: looks(),
      badges,
      views,
      levels,
      overlay: moving?.length ? { ...ctl.overlay, packets: moving } : ctl.overlay,
      time: now,
      minimap: settings.data.minimap && doc.board.parts.length > 0,
      chipColors,
    });
    const flash = ctl.overlay.flash;
    if ((flash && flash.until > now) || animator.active) invalidate();
  }

  function resize(): void {
    const r = wrap.getBoundingClientRect();
    dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    ctl.width = Math.round(r.width);
    ctl.height = Math.round(r.height);
    canvas.width = Math.round(ctl.width * dpr);
    canvas.height = Math.round(ctl.height * dpr);
    if (ctl.pendingFit && ctl.width > 0 && ctl.height > 0) {
      ctl.pendingFit = false;
      ctl.fit();
    }
    invalidate();
  }

  // Redraw whenever anything the picture depends on changes.
  $effect(() => {
    void doc.version;
    void doc.selection;
    void doc.compiled;
    void badges;
    void views;
    void settings.data.minimap;
    void settings.data.theme;
    void settings.data.wireStyle;
    ctl.overlayMinimap = settings.data.minimap;
    invalidate();
  });

  // A new frame from the machine: start packets for its bus traffic, then redraw.
  $effect(() => {
    void frameNo;
    const events = takeEvents?.() ?? [];
    untrack(() => {
      if (events.length && packets && doc.compiled)
        // Packets hurry when lots of traffic arrives at once.
        animator.push(events, doc.layout, doc.compiled, performance.now(), running && events.length > 3);
    });
    invalidate();
  });

  $effect(() => {
    if (!packets) animator.clear();
  });

  // A board was loaded while the canvas is already visible: fit it.
  $effect(() => {
    void doc.loads;
    animator.clear();
    if (ctl.pendingFit && ctl.width > 0) {
      ctl.pendingFit = false;
      ctl.fit();
    }
  });

  onMount(() => {
    ctx = canvas.getContext('2d', { alpha: false });
    ctl.attach(canvas);
    ctl.onFrame = invalidate;
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    const wheel = (e: WheelEvent) => ctl.wheel(e);
    canvas.addEventListener('wheel', wheel, { passive: false });
    // Blink cursors and LEDs even when nothing else is happening.
    const blink = setInterval(() => {
      if (document.visibilityState === 'visible') invalidate();
    }, 500);
    const offPalette = onPaletteChange(() => invalidate());
    const onDpr = () => resize();
    window.addEventListener('resize', onDpr);
    return () => {
      ro.disconnect();
      canvas.removeEventListener('wheel', wheel);
      clearInterval(blink);
      offPalette();
      window.removeEventListener('resize', onDpr);
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      ctl.onFrame = null;
    };
  });

  function down(e: PointerEvent): void {
    canvas.focus({ preventScroll: true });
    if (e.pointerType !== 'mouse') canvas.setPointerCapture?.(e.pointerId);
    else if (e.button === 0) canvas.setPointerCapture?.(e.pointerId);
    ctl.pointerDown(e);
  }

  const selectionText = $derived.by(() => {
    const s = doc.selection;
    const n = s.parts.size + s.wires.size + s.notes.size;
    if (!n) return 'Nothing selected.';
    const id = doc.selectedPart;
    if (id) {
      const part = doc.board.parts.find((p) => p.id === id);
      return part ? `Selected ${part.label || part.type}.` : '';
    }
    return `${n} items selected.`;
  });
</script>

<div class="board" bind:this={wrap}>
  <!-- A keyboard-driven drawing surface: "application" tells screen readers to pass keys through. -->
  <!-- svelte-ignore a11y_no_interactive_element_to_noninteractive_role -->
  <canvas
    bind:this={canvas}
    tabindex="0"
    role="application"
    aria-label="Circuit board. Drag parts from the drawer, drag between pins to wire them. Arrow keys move the selection, [ and ] visit each part, Delete removes."
    aria-describedby="board-status"
    style:cursor={ctl.cursor}
    onpointerdown={down}
    onpointermove={(e) => ctl.pointerMove(e)}
    onpointerup={(e) => ctl.pointerUp(e)}
    onpointercancel={(e) => ctl.pointerCancel(e)}
    onpointerleave={() => ctl.pointerLeave()}
    ondblclick={(e) => ctl.doubleClick(e)}
    oncontextmenu={(e) => e.preventDefault()}
  ></canvas>
  {#if ctl.tip}
    <div class="tip" style:left="{ctl.tip.x + 14}px" style:top="{ctl.tip.y + 18}px" role="tooltip">
      {ctl.tip.text}
    </div>
  {/if}
  {#if doc.board.parts.length === 0 && !ctl.placing}
    <div class="empty" aria-hidden="true">
      <p class="big">An empty board</p>
      <p>
        Drag a part from the drawer, or start with a <b>Power supply</b>, a <b>Clock</b> and a <b>CPU</b>.
      </p>
      <p class="muted">Scroll or pinch to zoom · drag the background with <kbd>Space</kbd> held to pan</p>
    </div>
  {/if}
  <p id="board-status" class="sr-only" aria-live="polite">{selectionText}</p>
</div>

<style>
  .board {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: var(--ui-board);
  }
  canvas {
    display: block;
    width: 100%;
    height: 100%;
    touch-action: none;
    image-rendering: pixelated;
    outline: none;
  }
  canvas:focus-visible {
    box-shadow: inset 0 0 0 2px var(--ui-focus);
  }
  .tip {
    position: absolute;
    max-width: 320px;
    padding: 4px 8px;
    background: var(--c0);
    color: var(--ui-text);
    border: 2px solid var(--ui-border);
    font-size: 16px;
    pointer-events: none;
    z-index: 5;
    box-shadow: 3px 3px 0 0 rgb(0 0 0 / 0.5);
  }
  .empty {
    position: absolute;
    inset: 0;
    display: grid;
    place-content: center;
    text-align: center;
    pointer-events: none;
    color: var(--ui-text);
    padding: 24px;
  }
  .empty p {
    margin: 4px 0;
    text-shadow: 2px 2px 0 var(--c0);
  }
  .empty .big {
    font-family: var(--font-head);
    font-size: 14px;
    color: var(--ui-accent);
    margin-bottom: 12px;
  }
</style>
