<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { decodeHex, encodeHex, PART_DEFS, type MemoryView } from '../../engine';
  import { fmt, fmtPrefixed, hex2, parseByte } from '../format';
  import { SetProps } from '../state/commands';
  import { doc } from '../state/doc.svelte';
  import { settings } from '../state/settings.svelte';
  import { sim } from '../state/sim.svelte';
  import { toast } from '../state/toast.svelte';
  import type { Lens } from '../state/zoom.svelte';

  /**
   * Every byte of a RAM or ROM in one big grid. Cells flash when the CPU reads them (blue)
   * or writes them (amber). Click a cell to change it: RAM changes in the running machine,
   * ROM changes the program saved with the board (an undoable edit).
   */
  let { lens }: { lens: Lens } = $props();

  const part = $derived.by(() => {
    void doc.version;
    const p = doc.target.parts.find((q) => q.id === lens.local);
    return p ? { id: p.id, type: p.type, props: { ...PART_DEFS[p.type]?.defaults, ...p.props } } : null;
  });

  const view = $derived.by((): MemoryView | null => {
    const v = lens.part ? sim.views[lens.part] : undefined;
    return v?.kind === 'memory' ? v : null;
  });

  const rom = $derived(part?.type === 'rom');
  const base = $derived(typeof part?.props.base === 'number' ? part.props.base : 0);
  const size = $derived(Math.max(1, Math.min(256, Number(part?.props.size ?? 0) || 0)));
  /** The bytes: live from the machine, or (nothing running) what the board says. */
  const bytes = $derived.by((): Uint8Array => {
    if (view) return view.bytes;
    if (rom) {
      const out = new Uint8Array(size);
      out.set(decodeHex(String(part?.props.data ?? ''), size).subarray(0, size));
      return out;
    }
    return new Uint8Array(size);
  });

  const nf = $derived(settings.data.numberFormat);
  const perRow = $derived(nf === 'bin' ? 8 : 16);
  const rows = $derived(Math.ceil(bytes.length / perRow));

  // ------------------------------------------------------------ flashes

  /** Offset → time its flash ends, and what it was. */
  let flashes = $state<Record<number, { kind: 'read' | 'write'; until: number }>>({});
  let now = $state(performance.now());
  let previous: Uint8Array | null = null;
  let lastReads = -1;
  let ticker: ReturnType<typeof setInterval> | undefined;

  $effect(() => {
    const b = bytes;
    const v = view;
    untrack(() => spot(b, v));
  });

  /** Compare with the last bytes seen: changed cells flash as writes, the last read as a read. */
  function spot(b: Uint8Array, v: MemoryView | null): void {
    const t = performance.now();
    const next = { ...flashes };
    let any = false;
    if (previous && previous.length === b.length)
      for (let i = 0; i < b.length; i++)
        if (b[i] !== previous[i]) {
          next[i] = { kind: 'write', until: t + 700 };
          any = true;
        }
    if (v && lastReads >= 0 && v.reads !== lastReads && v.lastRead >= 0) {
      next[v.lastRead] = { kind: 'read', until: t + 500 };
      any = true;
    }
    previous = new Uint8Array(b);
    lastReads = v?.reads ?? -1;
    if (!any) return;
    flashes = next;
    now = t;
    if (!ticker)
      ticker = setInterval(() => {
        now = performance.now();
        const live = Object.entries(flashes).filter(([, f]) => f.until > now);
        if (!live.length) {
          clearInterval(ticker);
          ticker = undefined;
          flashes = {};
        }
      }, 100);
  }
  $effect(() => () => clearInterval(ticker));

  const flashOf = (i: number) => {
    const f = flashes[i];
    return f && f.until > now ? f.kind : null;
  };

  // ------------------------------------------------------------ editing

  let editing = $state<number | null>(null);
  let editBox: HTMLInputElement | undefined = $state();

  async function startEdit(i: number): Promise<void> {
    if (!rom && !lens.part) {
      toast('Nothing runs this RAM, so there is nothing to change.', 'info');
      return;
    }
    editing = i;
    await tick();
    editBox?.select();
  }

  function commit(i: number, text: string): void {
    editing = null;
    const v = parseByte(text, nf);
    if (v === null) {
      toast(`“${text}” isn’t a byte (0–255, or 0x00–0xFF).`, 'warn');
      return;
    }
    if (v === bytes[i]) return;
    if (rom) {
      const p = doc.target.parts.find((q) => q.id === lens.local);
      if (!p) return;
      const data = new Uint8Array(size);
      data.set(decodeHex(String(p.props.data ?? ''), size).subarray(0, size));
      data[i] = v;
      const label = `Change ROM byte ${fmtPrefixed(base + i, 'hex')}`;
      doc.run(new SetProps(p.id, p.props, { ...p.props, data: encodeHex(data) }, label));
      doc.seal();
    } else if (lens.part) {
      sim.poke(lens.part, i, v);
    }
  }

  function editKey(e: KeyboardEvent, i: number): void {
    if (e.key === 'Enter') commit(i, (e.currentTarget as HTMLInputElement).value);
    else if (e.key === 'Escape') {
      e.stopPropagation();
      editing = null;
    }
  }

  /** A row of bytes as text, like a hex editor's right-hand column. */
  function asciiRow(r: number): string {
    let out = '';
    for (let i = r * perRow; i < Math.min(bytes.length, (r + 1) * perRow); i++) {
      const v = bytes[i]!;
      out += v >= 32 && v < 127 ? String.fromCharCode(v) : '·';
    }
    return out;
  }
</script>

<div class="lens memory-inside">
  {#if !part}
    <p class="muted">This part is gone.</p>
  {:else}
    <div class="facts">
      <span class="kind">{rom ? 'ROM' : 'RAM'}</span>
      <span>{size} bytes at {fmtPrefixed(base, 'hex')}–{fmtPrefixed(base + size - 1, 'hex')}</span>
      {#if view}
        <span class="muted">{view.reads} reads · {view.writes} writes</span>
        {#if view.lastRead >= 0}<span class="read-key">
            last read {fmtPrefixed(base + view.lastRead, 'hex')}
          </span>{/if}
        {#if view.lastWrite >= 0}<span class="write-key">
            last write {fmtPrefixed(base + view.lastWrite, 'hex')}
          </span>{/if}
      {:else}
        <span class="muted">
          {rom ? 'Not running: showing the program saved with the board.' : 'Not running: RAM is empty.'}
        </span>
      {/if}
    </div>
    <p class="muted hint">
      {rom
        ? 'Click a byte to change the program (it is saved with the board; undo works).'
        : 'Click a byte to change it in the running machine. RAM forgets everything when the power goes off.'}
    </p>

    <div class="grid" style:--cols={perRow} role="grid" aria-label="{rom ? 'ROM' : 'RAM'} contents">
      <div class="corner" role="presentation"></div>
      {#each Array.from({ length: perRow }, (_, c) => c) as c (c)}
        <div class="colhead mono" role="columnheader">+{c.toString(16).toUpperCase()}</div>
      {/each}
      <div class="colhead mono asciihead" role="columnheader">text</div>
      {#each Array.from({ length: rows }, (_, r) => r) as r (r)}
        <div class="rowhead mono" role="rowheader">{hex2(base + r * perRow)}</div>
        {#each Array.from({ length: perRow }, (_, c) => r * perRow + c) as i (i)}
          {#if i < bytes.length}
            {@const f = flashOf(i)}
            {#if editing === i}
              <input
                class="cell mono"
                bind:this={editBox}
                value={fmt(bytes[i]!, nf)}
                aria-label="New value for {fmtPrefixed(base + i, 'hex')}"
                onkeydown={(e) => editKey(e, i)}
                onblur={(e) => editing === i && commit(i, e.currentTarget.value)}
              />
            {:else}
              <button
                class="cell mono"
                class:zero={bytes[i] === 0}
                class:flash-read={f === 'read'}
                class:flash-write={f === 'write'}
                class:last-read={view?.lastRead === i}
                class:last-write={view?.lastWrite === i}
                role="gridcell"
                title="{fmtPrefixed(base + i, 'hex')} = {bytes[i]} ({fmtPrefixed(bytes[i]!, 'hex')})"
                onclick={() => void startEdit(i)}
              >
                {fmt(bytes[i]!, nf)}
              </button>
            {/if}
          {:else}
            <span></span>
          {/if}
        {/each}
        <div class="ascii mono" aria-hidden="true">{asciiRow(r)}</div>
      {/each}
    </div>
  {/if}
</div>

<style>
  .lens {
    height: 100%;
    overflow: auto;
    padding: 12px 16px 24px;
    background: var(--ui-board);
  }
  .facts {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: center;
  }
  .kind {
    font-family: var(--font-head);
    font-size: 10px;
    padding: 3px 6px;
    background: var(--c0);
    color: var(--ui-accent);
  }
  .read-key {
    color: var(--c12);
  }
  .write-key {
    color: var(--c9);
  }
  .hint {
    margin: 6px 0 10px;
    font-size: 15px;
  }
  .grid {
    display: grid;
    grid-template-columns: auto repeat(var(--cols), minmax(0, auto)) auto;
    gap: 2px;
    justify-content: start;
    align-items: center;
    padding: 8px;
    background: var(--c0);
    border: 2px solid var(--c1);
    width: max-content;
    max-width: 100%;
    overflow-x: auto;
  }
  .colhead,
  .rowhead {
    color: var(--c4);
    font-size: 14px;
    text-align: center;
    padding: 0 4px;
  }
  .rowhead {
    color: var(--c12);
    text-align: right;
  }
  .asciihead {
    text-align: left;
  }
  .cell {
    min-width: 30px;
    padding: 1px 4px;
    font-size: 17px;
    text-align: center;
    background: var(--c1);
    color: var(--c8);
    border: 2px solid transparent;
    cursor: text;
  }
  input.cell {
    width: 72px;
    background: var(--c0);
    border-color: var(--ui-accent);
  }
  .cell.zero {
    color: var(--c3);
  }
  .cell:hover {
    border-color: var(--c4);
  }
  .cell.last-read {
    border-color: var(--c12);
  }
  .cell.last-write {
    border-color: var(--c9);
  }
  .cell.flash-read {
    background: var(--c12);
    color: var(--c0);
  }
  .cell.flash-write {
    background: var(--c9);
    color: var(--c0);
  }
  .ascii {
    padding-left: 8px;
    color: var(--c4);
    font-size: 15px;
    white-space: pre;
  }
</style>
