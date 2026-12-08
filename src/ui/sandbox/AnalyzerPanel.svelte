<script lang="ts">
  /**
   * The logic analyzer: up to eight wires recorded as pixel waveforms, with the exact
   * simulated time of every change. Scroll to zoom, drag to pan, click to drop a cursor;
   * hover somewhere else to measure the time between the two (a clock's period, say).
   */
  import { drawText, textWidth } from '../../assets/font3x5';
  import { TICKS_PER_SECOND, type NetKind } from '../../engine';
  import { SLOT } from '../../styles/palette';
  import { color, onPaletteChange } from '../../styles/tokens';
  import Icon from '../components/Icon.svelte';
  import { analyzer, MAX_CHANNELS } from '../state/analyzer.svelte';
  import { doc } from '../state/doc.svelte';
  import { settings } from '../state/settings.svelte';
  import { sim } from '../state/sim.svelte';
  import { flatPort, pinName, signalChoices, valueText } from './signals';

  const ROW = 30;
  const RULER = 18;
  const MIN_NS_PX = 0.05;
  const MAX_NS_PX = 5e8;

  let nsPerPx = $state(20_000);
  let follow = $state(true);
  /** The time at the right edge while not following. */
  let viewEnd = $state(0);
  let hoverX = $state<number | null>(null);
  /** A cursor dropped by clicking (a time). */
  let pinned = $state<number | null>(null);
  let width = $state(0);

  let wrap: HTMLDivElement;
  let canvas: HTMLCanvasElement;

  /** Kind and width of every channel's wire on the running board. */
  const meta = $derived.by(() => {
    const c = doc.compiled;
    return analyzer.channels.map((ch) => {
      const n = c?.portNet[ch.port];
      const net = n === undefined ? undefined : c?.nets[n];
      return { kind: (net?.kind ?? 'none') as NetKind, width: net?.width ?? 0 };
    });
  });

  const choices = $derived.by(() => {
    void doc.compiledVersion;
    void doc.scope;
    return signalChoices().filter((s) => !analyzer.has(s.port));
  });
  const busChoices = $derived(choices.filter((c) => c.kind !== 'logic'));
  const logicChoices = $derived(choices.filter((c) => c.kind === 'logic'));

  const viewSpan = $derived(Math.max(1, width) * nsPerPx);
  /** Following, a short recording grows from the left edge; a long one scrolls. */
  const start = $derived(
    Math.max(0, follow ? Math.max(analyzer.from, analyzer.to - viewSpan) : viewEnd - viewSpan),
  );
  const end = $derived(start + viewSpan);
  const timeAt = (x: number) => start + x * nsPerPx;
  const hoverTime = $derived(hoverX === null ? null : timeAt(hoverX));
  /** The time the value column reads: the cursor, else the hover, else now. */
  const readTime = $derived(pinned ?? hoverTime ?? analyzer.to);

  function add(e: Event): void {
    const sel = e.currentTarget as HTMLSelectElement;
    const pick = choices.find((c) => c.port === sel.value);
    sel.value = '';
    if (pick) analyzer.add(pick.port, pick.name);
  }

  /** The CPU on the level being shown (local id), if the machine has it. */
  const cpuHere = $derived.by(() => {
    void doc.compiledVersion;
    for (const pl of doc.layout.parts.values())
      if (pl.part.type === 'cpu' && doc.flatId(pl.part.id)) return pl.part.id;
    return null;
  });
  const CPU_PINS = ['CLK', 'A', 'D', 'C'];
  const cpuKeys = $derived.by(() => {
    const id = cpuHere;
    if (!id) return [];
    return CPU_PINS.map((port) => ({ port, key: flatPort(id, port) })).filter(
      (k): k is { port: string; key: string } => !!k.key && doc.compiled?.portNet[k.key] !== undefined,
    );
  });
  const hasCpu = $derived(cpuKeys.some((k) => !analyzer.has(k.key)));

  /** Add the CPU's clock and buses in one go. */
  function addCpu(): void {
    for (const k of cpuKeys) if (cpuHere) analyzer.add(k.key, pinName(cpuHere, k.port));
  }

  // ------------------------------------------------------------ view

  function zoomBy(factor: number, atX = width / 2): void {
    const t = timeAt(atX);
    const next = Math.min(MAX_NS_PX, Math.max(MIN_NS_PX, nsPerPx * factor));
    if (next === nsPerPx) return;
    // Keep the time under the pointer where it is (while following, the newest stays in view).
    if (!follow) viewEnd = Math.max(width * next, t + (width - atX) * next);
    nsPerPx = next;
  }

  function fit(): void {
    const span = analyzer.to - analyzer.from;
    if (span <= 0 || !width) return;
    nsPerPx = Math.min(MAX_NS_PX, Math.max(MIN_NS_PX, (span * 1.05) / width));
    follow = true;
  }

  function pan(px: number): void {
    const from = end;
    follow = false;
    viewEnd = Math.max(viewSpan, from + px * nsPerPx);
    if (viewEnd >= analyzer.to && px > 0) follow = true;
  }

  function setFollow(on: boolean): void {
    if (!on) viewEnd = end;
    follow = on;
  }

  // ------------------------------------------------------------ pointer

  let drag: { x: number; end: number; moved: boolean } | null = null;

  function down(e: PointerEvent): void {
    if (e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { x: e.offsetX, end, moved: false };
  }

  function move(e: PointerEvent): void {
    hoverX = e.offsetX;
    if (!drag) return;
    const dx = e.offsetX - drag.x;
    if (!drag.moved && Math.abs(dx) < 4) return;
    drag.moved = true;
    follow = false;
    viewEnd = Math.max(viewSpan, drag.end - dx * nsPerPx);
    if (viewEnd >= analyzer.to && dx < 0) follow = true;
  }

  function up(e: PointerEvent): void {
    if (drag && !drag.moved) {
      const t = timeAt(e.offsetX);
      pinned = pinned !== null && Math.abs(pinned - t) < 4 * nsPerPx ? null : t;
    }
    drag = null;
  }

  function key(e: KeyboardEvent): void {
    const handled = (() => {
      switch (e.key) {
        case 'ArrowLeft':
          pan(-width / 8);
          return true;
        case 'ArrowRight':
          pan(width / 8);
          return true;
        case '+':
        case '=':
          zoomBy(0.5);
          return true;
        case '-':
          zoomBy(2);
          return true;
        case 'Home':
          fit();
          return true;
        case 'End':
          setFollow(true);
          return true;
        case 'Escape':
          pinned = null;
          return true;
        default:
          return false;
      }
    })();
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  $effect(() => {
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) pan((e.deltaX || e.deltaY) * 0.8);
      else zoomBy(Math.pow(1.0018, e.deltaY), e.offsetX);
    };
    canvas.addEventListener('wheel', wheel, { passive: false });
    const ro = new ResizeObserver(() => (width = Math.floor(wrap.clientWidth)));
    ro.observe(wrap);
    const off = onPaletteChange(() => schedule());
    return () => {
      canvas.removeEventListener('wheel', wheel);
      ro.disconnect();
      off();
      cancelAnimationFrame(raf);
    };
  });

  // ------------------------------------------------------------ drawing

  let raf = 0;
  function schedule(): void {
    if (!raf) raf = requestAnimationFrame(() => ((raf = 0), draw()));
  }

  $effect(() => {
    void analyzer.version;
    void meta;
    void start;
    void hoverX;
    void pinned;
    void settings.data.numberFormat;
    schedule();
  });

  /** A round step (1, 2 or 5 × 10ⁿ ticks) at least `min` ticks long. */
  function niceStep(min: number): number {
    const p = Math.pow(10, Math.floor(Math.log10(Math.max(min, 1e-9))));
    for (const m of [1, 2, 5, 10]) if (m * p >= min) return m * p;
    return 10 * p;
  }

  const UNITS: [number, string, string][] = [
    [TICKS_PER_SECOND, 'S', 's'],
    [TICKS_PER_SECOND / 1e3, 'MS', 'ms'],
    [TICKS_PER_SECOND / 1e6, 'US', 'µs'],
    [1, 'NS', 'ns'],
  ];

  /** Time as the ruler shows it: the unit suits the view (`ref`), the decimals suit the step. */
  function rulerTime(t: number, step: number, ref: number): string {
    const [unit, name] = UNITS.find(([u]) => ref >= u) ?? UNITS[3]!;
    const decimals = Math.max(0, Math.min(6, Math.ceil(-Math.log10(step / unit) - 1e-9)));
    return `${(t / unit).toFixed(decimals)}${name}`;
  }

  function draw(): void {
    const ctx = canvas?.getContext('2d');
    if (!ctx || !width) return;
    const rows = analyzer.channels.length;
    const W = width;
    const H = RULER + Math.max(1, rows) * ROW;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.width = `${W}px`;
      canvas.style.height = `${H}px`;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = color(SLOT.VOID);
    ctx.fillRect(0, 0, W, H);

    const t0 = start;
    const X = (t: number) => Math.round((t - t0) / nsPerPx);

    // Ruler and grid.
    const step = niceStep(nsPerPx * 96);
    ctx.fillStyle = color(SLOT.INK);
    ctx.fillRect(0, 0, W, RULER);
    for (let t = Math.ceil(t0 / step) * step; t <= end; t += step) {
      const x = X(t);
      ctx.fillStyle = color(SLOT.INK);
      ctx.fillRect(x, RULER, 1, H - RULER);
      ctx.fillStyle = color(SLOT.STEEL);
      ctx.fillRect(x, RULER - 5, 1, 5);
      const label = rulerTime(t, step, Math.max(Math.abs(end), step));
      if (x + 3 + textWidth(label) * 2 < W) drawText(ctx, label, x + 3, 4, color(SLOT.FOG), 2);
    }

    // Recorded so far: anything outside is unknown.
    const recFrom = X(analyzer.from);
    const recTo = X(analyzer.to);

    for (let i = 0; i < rows; i++) {
      const y = RULER + i * ROW;
      ctx.fillStyle = color(SLOT.INK);
      ctx.fillRect(0, y + ROW - 1, W, 1);
      const track = analyzer.tracks[i];
      const m = meta[i];
      const ch = analyzer.channels[i]!;
      if (!track || !m || !track.t.length) continue;
      drawTrack(ctx, track, m.kind, m.width, color(ch.color), y, X, W, recTo);
    }

    // Gaps: too much happened to keep every change.
    for (const [a, b] of analyzer.gaps) {
      const xa = Math.max(0, X(a));
      const xb = Math.min(W, Math.max(X(b), xa + 2));
      if (xb <= 0 || xa >= W) continue;
      hatch(ctx, xa, RULER, xb - xa, H - RULER, color(SLOT.SLATE));
    }

    // Before the recording started / after it ends: dimmed.
    ctx.fillStyle = 'rgb(0 0 0 / 0.35)';
    if (recFrom > 0) ctx.fillRect(0, RULER, Math.min(W, recFrom), H - RULER);
    if (recTo < W) ctx.fillRect(Math.max(0, recTo), RULER, W - Math.max(0, recTo), H - RULER);

    // Cursors.
    if (pinned !== null) {
      const x = X(pinned);
      if (x >= 0 && x < W) {
        ctx.fillStyle = color(SLOT.AMBER);
        ctx.fillRect(x, 0, 1, H);
        ctx.fillRect(x - 2, 0, 5, 3);
      }
    }
    if (hoverX !== null && !drag?.moved) {
      ctx.fillStyle = color(SLOT.TEAL);
      ctx.fillRect(Math.round(hoverX), RULER, 1, H - RULER);
    }
  }

  function hatch(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    fill: string,
  ): void {
    ctx.fillStyle = fill;
    for (let yy = 0; yy < h; yy += 2) {
      for (let xx = (yy / 2) % 4; xx < w; xx += 4) ctx.fillRect(x + xx, y + yy, 1, 1);
    }
  }

  function drawTrack(
    ctx: CanvasRenderingContext2D,
    track: { t: number[]; v: number[]; x: number[]; z: number[] },
    kind: NetKind,
    bits: number,
    ink: string,
    y: number,
    X: (t: number) => number,
    W: number,
    recTo: number,
  ): void {
    const hi = y + 6;
    const lo = y + ROW - 8;
    const mid = Math.round((hi + lo) / 2);
    const n = track.t.length;
    // Binary search for the change in force at the left edge.
    let a = 0;
    let b = n - 1;
    while (a < b) {
      const c = (a + b + 1) >> 1;
      if (track.t[c]! <= start) a = c;
      else b = c - 1;
    }
    let k = a;
    const oneBit = kind === 'logic' && bits === 1;
    const mask = bits >= 8 || bits === 0 ? 0xff : (1 << bits) - 1;
    let prevLevel = -1;
    for (; k < n; k++) {
      const tStart = track.t[k]!;
      if (tStart > end) break;
      const x0 = Math.max(0, X(tStart));
      const x1 = Math.min(W, k + 1 < n ? X(track.t[k + 1]!) : recTo);
      if (x1 < 0) continue;
      const v = track.v[k]!;
      const xs = track.x[k]!;
      const zs = track.z[k]!;
      const floating = kind === 'ctrl' ? false : (zs & mask) === mask && !xs;
      const unknown = !floating && (xs | zs) !== 0;
      const idle = kind === 'ctrl' && v === 0;
      const edge = tStart >= start;
      if (oneBit) {
        if (floating) {
          ctx.fillStyle = color(SLOT.FOG);
          for (let x = x0; x < x1; x += 3) ctx.fillRect(x, mid, 2, 1);
          prevLevel = -1;
          continue;
        }
        if (unknown) {
          hatch(ctx, x0, hi, Math.max(1, x1 - x0), lo - hi + 2, color(SLOT.BRICK));
          prevLevel = -1;
          continue;
        }
        const level = v & 1;
        const ly = level ? hi : lo;
        ctx.fillStyle = ink;
        ctx.fillRect(x0, ly, Math.max(1, x1 - x0), 2);
        if (edge && prevLevel !== level && prevLevel !== -1) ctx.fillRect(x0, hi, 1, lo - hi + 2);
        else if (edge && prevLevel === -1 && k > 0) ctx.fillRect(x0, hi, 1, lo - hi + 2);
        if (level) {
          // A soft glow under a high level, so ones read at a glance.
          ctx.fillStyle = 'rgb(255 255 255 / 0.06)';
          ctx.fillRect(x0, hi + 2, Math.max(1, x1 - x0), lo - hi);
        }
        prevLevel = level;
        continue;
      }
      // Buses: a box per value, the value written inside when it fits.
      if (floating || idle) {
        ctx.fillStyle = color(floating ? SLOT.FOG : SLOT.STEEL);
        for (let x = x0; x < x1; x += floating ? 3 : 1) ctx.fillRect(x, mid, floating ? 2 : 1, 1);
        if (edge) {
          ctx.fillStyle = ink;
          ctx.fillRect(x0, hi, 1, lo - hi + 2);
        }
        continue;
      }
      if (unknown) {
        hatch(ctx, x0, hi, Math.max(1, x1 - x0), lo - hi + 2, color(SLOT.BRICK));
        continue;
      }
      ctx.fillStyle = ink;
      const w = Math.max(1, x1 - x0);
      ctx.fillRect(x0, hi, w, 1);
      ctx.fillRect(x0, lo + 1, w, 1);
      if (edge) {
        // A little crossover, like the classic bus diagram.
        ctx.fillRect(x0, mid - 1, 1, 3);
        ctx.fillRect(x0 + 1, hi + 1, 1, mid - hi - 1);
        ctx.fillRect(x0 + 1, mid + 2, 1, lo - mid - 1);
      }
      const label = valueText(kind, bits, v, xs, zs);
      const tw = textWidth(label) * 2;
      if (x1 - x0 > tw + 8) {
        const cx = Math.max(
          x0 + 4,
          Math.min(x1 - tw - 4, Math.round((Math.max(x0, 0) + Math.min(x1, W)) / 2 - tw / 2)),
        );
        drawText(ctx, label, cx, mid - 4, color(SLOT.BONE), 2);
      } else if (x1 - x0 > 7) {
        ctx.fillStyle = color(SLOT.BONE);
        ctx.fillRect(Math.round((x0 + x1) / 2), mid, 1, 1);
      }
    }
  }

  // ------------------------------------------------------------ readouts

  function readAt(i: number): string {
    void analyzer.version;
    const v = analyzer.valueAt(i, readTime);
    const m = meta[i];
    if (!v || !m) return '—';
    return valueText(m.kind, m.width, v.v, v.x, v.z);
  }

  function dur(ticks: number): string {
    const s = Math.abs(ticks) / TICKS_PER_SECOND;
    if (s < 1e-6) return `${(s * 1e9).toFixed(1)} ns`;
    if (s < 1e-3) return `${(s * 1e6).toFixed(2)} µs`;
    if (s < 1) return `${(s * 1e3).toFixed(2)} ms`;
    return `${s.toFixed(3)} s`;
  }

  const delta = $derived(pinned !== null && hoverTime !== null ? Math.abs(hoverTime - pinned) : null);
  /** A round span: "200 µs", "1.5 ms". */
  function span(ticks: number): string {
    const [unit, , name] = UNITS.find(([u]) => ticks >= u) ?? UNITS[3]!;
    return `${+(ticks / unit).toPrecision(3)} ${name}`;
  }
  const scaleText = $derived(`${span(niceStep(nsPerPx * 96))} / grid`);
</script>

<div class="analyzer">
  <div class="bar">
    <button
      class="btn btn-sm"
      class:rec={analyzer.recording}
      aria-pressed={analyzer.recording}
      onclick={() => analyzer.setRecording(!analyzer.recording)}
      title={analyzer.recording ? 'Pause recording (what was recorded stays)' : 'Record again'}
    >
      <span class="dot"></span>{analyzer.recording ? 'Recording' : 'Paused'}
    </button>
    <button
      class="btn btn-sm btn-ghost"
      onclick={() => analyzer.clear()}
      disabled={!analyzer.channels.length}
    >
      Clear
    </button>
    <span class="sep"></span>
    <button
      class="btn btn-sm btn-ghost btn-icon"
      onclick={() => zoomBy(2)}
      aria-label="Zoom out"
      title="Zoom out (−)"
    >
      <Icon name="zoomOut" size={16} />
    </button>
    <button
      class="btn btn-sm btn-ghost btn-icon"
      onclick={() => zoomBy(0.5)}
      aria-label="Zoom in"
      title="Zoom in (+)"
    >
      <Icon name="zoomIn" size={16} />
    </button>
    <button class="btn btn-sm btn-ghost" onclick={fit} title="Show the whole recording (Home)">Fit</button>
    <label class="follow" title="Keep the newest changes in view (End)">
      <input type="checkbox" checked={follow} onchange={(e) => setFollow(e.currentTarget.checked)} /> Follow
    </label>
    <span class="muted scale">{scaleText}</span>
    <span class="grow"></span>
    {#if delta !== null}
      <span class="readout" title="Time between the cursor and the pointer">
        Δ {dur(delta)}{delta > 0 ? ` · ${(TICKS_PER_SECOND / delta).toPrecision(3)} Hz` : ''}
      </span>
    {:else if pinned !== null}
      <span class="readout">Cursor at {dur(pinned)}</span>
    {/if}
    {#if hasCpu}
      <button class="btn btn-sm" onclick={addCpu} disabled={analyzer.channels.length >= MAX_CHANNELS}>
        <Icon name="plus" size={16} /> CPU buses
      </button>
    {/if}
    <select
      class="add"
      onchange={add}
      aria-label="Add a signal to record"
      disabled={!choices.length || analyzer.channels.length >= MAX_CHANNELS}
    >
      <option value="">
        {analyzer.channels.length >= MAX_CHANNELS ? 'All 8 channels used' : 'Add signal…'}
      </option>
      {#if busChoices.length}
        <optgroup label="Buses">
          {#each busChoices as c (c.port)}<option value={c.port}>{c.name}</option>{/each}
        </optgroup>
      {/if}
      {#if logicChoices.length}
        <optgroup label="Logic wires">
          {#each logicChoices as c (c.port)}
            <option value={c.port}>{c.name}{c.width > 1 ? ` (${c.width} bits)` : ''}</option>
          {/each}
        </optgroup>
      {/if}
    </select>
  </div>

  <div class="body scroll">
    <div class="names">
      <div class="head" style:height="{RULER}px">
        <span>Signal</span><span class="at">
          {pinned !== null ? 'at cursor' : hoverTime !== null ? 'at pointer' : 'now'}
        </span>
      </div>
      {#each analyzer.channels as ch, i (ch.id)}
        <div class="row" style:height="{ROW}px">
          <span class="swatch" style:background="var(--c{ch.color})"></span>
          <input
            class="name"
            value={ch.name}
            aria-label="Signal name"
            maxlength="20"
            onchange={(e) => analyzer.rename(ch.id, e.currentTarget.value.trim() || ch.name)}
          />
          <span class="val mono">{readAt(i)}</span>
          <span class="tools">
            <button
              class="mini up"
              onclick={() => analyzer.move(ch.id, -1)}
              disabled={i === 0}
              aria-label="Move up"
            >
              <Icon name="chevronDown" size={12} />
            </button>
            <button
              class="mini"
              onclick={() => analyzer.move(ch.id, 1)}
              disabled={i === analyzer.channels.length - 1}
              aria-label="Move down"
            >
              <Icon name="chevronDown" size={12} />
            </button>
            <button class="mini" onclick={() => analyzer.remove(ch.id)} aria-label="Stop recording {ch.name}">
              <Icon name="close" size={12} />
            </button>
          </span>
        </div>
      {/each}
    </div>
    <div class="wave" bind:this={wrap}>
      <canvas
        bind:this={canvas}
        tabindex="0"
        aria-roledescription="waveform view"
        aria-label="Waveforms of {analyzer.channels.length} signals. Arrow keys pan, plus and minus zoom."
        onpointerdown={down}
        onpointermove={move}
        onpointerup={up}
        onpointerleave={() => (hoverX = null)}
        onkeydown={key}
      ></canvas>
    </div>
  </div>
  {#if !analyzer.channels.length}
    <p class="empty muted">
      Pick a signal to record above{hasCpu ? ', or add the CPU buses in one go' : ''}. You can also select a
      wire and press
      <b>Record</b> in the inspector. {sim.running
        ? ''
        : 'Then run the machine (R) and watch the waveforms appear.'}
    </p>
  {/if}
</div>

<style>
  .analyzer {
    height: 100%;
    display: flex;
    flex-direction: column;
    min-height: 0;
    position: relative;
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding: 6px 8px;
    border-bottom: 2px solid var(--c0);
  }
  .sep {
    width: 2px;
    height: 20px;
    background: var(--c0);
  }
  .grow {
    flex: 1;
  }
  .dot {
    display: inline-block;
    width: 8px;
    height: 8px;
    margin-right: 6px;
    background: var(--c3);
  }
  .rec .dot {
    background: var(--c11);
    animation: blink 1s steps(2) infinite;
  }
  @keyframes blink {
    50% {
      opacity: 0.3;
    }
  }
  :global(.reduce-motion) .rec .dot {
    animation: none;
  }
  .follow {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 16px;
  }
  .scale,
  .readout {
    font-size: 15px;
  }
  .readout {
    color: var(--c9);
  }
  .add {
    font-size: 16px;
    min-height: 28px;
    max-width: 220px;
  }
  .body {
    flex: 1;
    min-height: 0;
    display: flex;
    align-items: flex-start;
    overflow-y: auto;
    overflow-x: hidden;
  }
  .names {
    flex: none;
    width: 230px;
    border-right: 2px solid var(--c0);
    background: var(--ui-panel);
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 8px;
    font-size: 14px;
    color: var(--ui-text-dim, var(--c4));
    background: var(--c1);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 4px 0 6px;
    border-bottom: 1px solid var(--c1);
  }
  .swatch {
    flex: none;
    width: 10px;
    height: 10px;
  }
  .name {
    flex: 1;
    min-width: 0;
    font-size: 16px;
    padding: 0 2px;
    background: transparent;
    border: 1px solid transparent;
    color: var(--ui-text);
  }
  .name:hover,
  .name:focus {
    border-color: var(--c3);
    background: var(--c0);
  }
  .val {
    flex: none;
    min-width: 44px;
    text-align: right;
    font-size: 18px;
    color: var(--c5);
  }
  .tools {
    display: flex;
    flex: none;
  }
  .mini {
    display: grid;
    place-items: center;
    width: 18px;
    height: 20px;
    padding: 0;
    background: transparent;
    border: 0;
    color: var(--c4);
    cursor: pointer;
  }
  .mini.up :global(svg) {
    transform: rotate(180deg);
  }
  .mini:hover:not(:disabled) {
    color: var(--ui-text);
    background: var(--c2);
  }
  .mini:disabled {
    opacity: 0.3;
    cursor: default;
  }
  .wave {
    flex: 1;
    min-width: 0;
  }
  canvas {
    display: block;
    image-rendering: pixelated;
    cursor: crosshair;
    touch-action: none;
  }
  canvas:focus-visible {
    outline: 2px solid var(--ui-focus, var(--c9));
    outline-offset: -2px;
  }
  .empty {
    position: absolute;
    left: 240px;
    right: 16px;
    top: 80px;
    font-size: 16px;
    pointer-events: none;
  }
  @media (max-width: 700px) {
    .names {
      width: 150px;
    }
    .tools {
      display: none;
    }
    .empty {
      left: 16px;
      top: 120px;
    }
  }
</style>
