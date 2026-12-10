<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import {
    compileBoard,
    type Board,
    type BusEvent,
    type CompiledBoard,
    type Diagnostic,
    type PartView,
  } from '../../engine';
  import { onPaletteChange } from '../../styles/tokens';
  import type { BoardController } from '../board/controller.svelte';
  import { PacketAnimator } from '../board/packets';
  import {
    netLooks,
    render,
    type NetLevel,
    type NetLooks,
    type Overlay,
    type ProbeMark,
  } from '../board/render';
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
    /** Probes pinned to wires on this level, with their live values. */
    probes?: readonly ProbeMark[];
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
    probes = [],
  }: Props = $props();

  const animator = new PacketAnimator();

  let wrap: HTMLDivElement;
  let canvas: HTMLCanvasElement;
  let ctx: CanvasRenderingContext2D | null = null;
  let raf = 0;
  let dpr = 1;

  // Net colours only change when the board is recompiled or re-laid out.
  let looksCache: { compiled: unknown; layout: unknown; prefix: string; looks: NetLooks } | null = null;
  let standalone: { target: Board; version: number; compiled: CompiledBoard } | null = null;
  function looks(): NetLooks {
    const layout = doc.layout;
    let compiled = doc.compiled;
    let prefix = '';
    const top = doc.scope[doc.scope.length - 1];
    if (top?.instance) {
      // Inside a chip on the board: its wires are nets of the whole board, named `chip/…`.
      prefix = top.instance + '/';
    } else if (top) {
      // A design with no copy on the board: check it on its own.
      if (!standalone || standalone.target !== doc.target || standalone.version !== doc.version)
        standalone = { target: doc.target, version: doc.version, compiled: compileBoard(doc.target) };
      compiled = standalone.compiled;
    }
    if (
      !looksCache ||
      looksCache.compiled !== compiled ||
      looksCache.layout !== layout ||
      looksCache.prefix !== prefix
    ) {
      looksCache = { compiled, layout, prefix, looks: netLooks(compiled, layout, prefix) };
    }
    return looksCache.looks;
  }

  /** The copy of the chip we are inside, on the running board (`p5/`), if any. */
  const inside = $derived.by(() => {
    const top = doc.scope[doc.scope.length - 1];
    return top ? { prefix: top.instance ? top.instance + '/' : null } : null;
  });

  /** Live views by the ids on this level (inside a chip, the machine calls them `p5/p2`). */
  const shownViews = $derived.by((): Readonly<Record<string, PartView>> => {
    if (!inside) return views;
    const prefix = inside.prefix;
    if (!prefix) return {};
    const out: Record<string, PartView> = {};
    for (const [id, v] of Object.entries(views))
      if (id.startsWith(prefix) && !id.includes('/', prefix.length)) out[id.slice(prefix.length)] = v;
    return out;
  });

  // The board's parts aren't reactive themselves: every edit bumps the version.
  const empty = $derived.by(() => {
    void doc.version;
    return doc.target.parts.length === 0;
  });

  // A design with no copy on the board has no live levels to show.
  const shownLevels = $derived(inside && !inside.prefix ? undefined : levels);

  const badges = $derived.by(() => {
    const map = new Map<string, 'error' | 'warning'>();
    // Problems name parts on the board itself.
    if (inside) return map;
    for (const d of problems ?? doc.diagnostics) {
      if (d.severity === 'info') continue;
      for (const id of d.parts ?? []) {
        if (d.severity === 'error') map.set(id, 'error');
        else if (!map.has(id)) map.set(id, 'warning');
      }
    }
    return map;
  });

  function invalidate(): void {
    if (!raf && typeof requestAnimationFrame !== 'undefined') raf = requestAnimationFrame(frame);
  }

  /** The controller's overlay, plus moving bus packets and a keyboard wire's first pin. */
  function withExtras(o: Overlay, moving: Overlay['packets'] | null): Overlay {
    const anchorPort = ctl.keyWireAnchor();
    if (!moving?.length && !anchorPort) return o;
    return { ...o, ...(moving?.length ? { packets: moving } : {}), anchorPort };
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
      views: shownViews,
      levels: shownLevels,
      overlay: withExtras(ctl.overlay, moving),
      time: now,
      minimap: settings.data.minimap && doc.target.parts.length > 0,
      probes,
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
    if (ctl.width > 0 && ctl.height > 0) ctl.flushFocus();
    invalidate();
  }

  // Redraw whenever anything the picture depends on changes.
  $effect(() => {
    void doc.version;
    void doc.selection;
    void doc.compiled;
    void doc.scope;
    void badges;
    void shownViews;
    void probes;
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
      // Packets travel between parts on the board itself.
      if (events.length && packets && doc.compiled && !doc.scope.length)
        // Packets hurry when lots of traffic arrives at once.
        animator.push(events, doc.layout, doc.compiled, performance.now(), running && events.length > 3);
    });
    invalidate();
  });

  $effect(() => {
    if (!packets) animator.clear();
  });

  // Each level (the board, each chip we went into) keeps its own view.
  const cameras = new Map<string, { x: number; y: number; zoom: number }>();
  let level = '';
  let diving = $state<'in' | 'out' | null>(null);
  let diveTimer: ReturnType<typeof setTimeout> | undefined;
  let loadsSeen = -1;
  $effect(() => {
    const key = doc.scope.map((s) => s.chip).join('>');
    const loads = doc.loads;
    untrack(() => {
      if (loads !== loadsSeen) {
        // Another board: forget the old views (the board gets fitted below).
        loadsSeen = loads;
        cameras.clear();
        level = key;
        return;
      }
      if (key === level) return;
      const deeper = key.length > level.length;
      cameras.set(level, { x: ctl.camera.x, y: ctl.camera.y, zoom: ctl.camera.zoom });
      level = key;
      animator.clear();
      const saved = cameras.get(key);
      if (saved) Object.assign(ctl.camera, saved);
      else if (ctl.width > 0) ctl.fit();
      else ctl.pendingFit = true;
      if (!settings.reducedMotion) {
        diving = deeper ? 'in' : 'out';
        clearTimeout(diveTimer);
        diveTimer = setTimeout(() => (diving = null), 260);
      }
      invalidate();
    });
  });

  // A board was loaded while the canvas is already visible: fit it.
  $effect(() => {
    void doc.loads;
    animator.clear();
    if (ctl.pendingFit && ctl.width > 0) {
      ctl.pendingFit = false;
      ctl.fit();
      ctl.flushFocus();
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
    if (e.pointerType !== 'mouse' || e.button === 0) {
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // The pointer already went away (a very quick tap): nothing to capture.
      }
    }
    ctl.pointerDown(e);
  }

  const selectionText = $derived.by(() => {
    const s = doc.selection;
    const n = s.parts.size + s.wires.size + s.notes.size;
    if (!n) return 'Nothing selected.';
    const id = doc.selectedPart;
    if (id) {
      const part = doc.target.parts.find((p) => p.id === id);
      return part ? `Selected ${part.label || part.type}.` : '';
    }
    return `${n} items selected.`;
  });
</script>

<div class="board" class:dive-in={diving === 'in'} class:dive-out={diving === 'out'} bind:this={wrap}>
  <!-- A keyboard-driven drawing surface: "application" tells screen readers to pass keys through. -->
  <!-- svelte-ignore a11y_no_interactive_element_to_noninteractive_role -->
  <canvas
    bind:this={canvas}
    tabindex="0"
    role="application"
    aria-label="Circuit board. Drag parts from the drawer, drag between pins to wire them. Arrow keys move the selection, [ and ] visit each part, Enter opens its settings and pins (where wires can be made from the keyboard), Delete removes."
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
  {#if empty && !ctl.placing && doc.scope.length}
    <div class="empty" aria-hidden="true">
      <p class="big">An empty chip</p>
      <p>Build its insides here: drag in gates, and <b>Chip pins</b> for its inputs and outputs.</p>
    </div>
  {:else if empty && !ctl.placing}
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
  /* Going into a chip zooms in; coming out zooms out. */
  .dive-in canvas {
    animation: dive-in 0.26s steps(5) both;
  }
  .dive-out canvas {
    animation: dive-out 0.26s steps(5) both;
  }
  @keyframes dive-in {
    from {
      transform: scale(0.55);
      opacity: 0.15;
    }
  }
  @keyframes dive-out {
    from {
      transform: scale(1.6);
      opacity: 0.15;
    }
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
