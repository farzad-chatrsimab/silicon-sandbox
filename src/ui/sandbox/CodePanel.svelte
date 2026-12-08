<script lang="ts">
  /**
   * The assembler: write SS-8 assembly, see the machine code each line becomes, and load
   * it into any ROM or RAM. Assembling happens as you type, with the CPU's own microcode,
   * so instructions invented in the Microcode Lab work at once. While the machine runs
   * (or steps) the line being executed lights up; click the gutter for breakpoints.
   */
  import { setDiagnostics, type Diagnostic as CmDiagnostic } from '@codemirror/lint';
  import { EditorState } from '@codemirror/state';
  import { EditorView } from '@codemirror/view';
  import { untrack } from 'svelte';
  import { sfx } from '../../audio/sfx';
  import { assemble, decodeHex, disassemble, encodeHex, PART_DEFS, type AsmResult } from '../../engine';
  import { EXAMPLES } from '../../programs';
  import { asmExtensions, setBreakLines, setListing, setPcLine } from '../code/asm';
  import Icon from '../components/Icon.svelte';
  import { fmt, hex2 } from '../format';
  import { code } from '../state/code.svelte';
  import { SetProps } from '../state/commands';
  import { debug } from '../state/debug.svelte';
  import { doc } from '../state/doc.svelte';
  import { settings } from '../state/settings.svelte';
  import { sim } from '../state/sim.svelte';
  import { toast } from '../state/toast.svelte';

  interface Target {
    id: string;
    type: 'rom' | 'ram';
    name: string;
    base: number;
    size: number;
    source: string;
    data: string;
  }

  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

  /** Every ROM and RAM on the level being edited. */
  const targets = $derived.by((): Target[] => {
    void doc.version;
    return doc.target.parts
      .filter((p) => p.type === 'rom' || p.type === 'ram')
      .map((p) => {
        const props = { ...PART_DEFS[p.type]?.defaults, ...p.props };
        const type = p.type as 'rom' | 'ram';
        return {
          id: p.id,
          type,
          name: p.label || (type === 'rom' ? 'ROM' : 'RAM'),
          base: num(props.base, 0) & 0xff,
          size: Math.max(1, Math.min(256, num(props.size, 128))),
          source: typeof props.source === 'string' ? props.source : '',
          data: typeof props.data === 'string' ? props.data : '',
        };
      });
  });

  /** The chip being edited: the one asked for, the selected one, or the first ROM. */
  const target = $derived.by((): Target | null => {
    const list = targets;
    const pick = (id: string | null | undefined) => (id ? list.find((t) => t.id === id) : undefined);
    const selected = doc.selection.parts.size === 1 ? [...doc.selection.parts][0] : undefined;
    return pick(code.wanted) ?? pick(selected) ?? list.find((t) => t.type === 'rom') ?? list[0] ?? null;
  });

  let text = $state('');
  let loadedFor = '';

  /** Text to start from: what's saved with the chip, or the bytes it holds, disassembled. */
  function startingText(t: Target): string {
    const draft = code.draft(t.id);
    if (draft !== undefined) return draft;
    if (t.source.trim()) return t.source;
    const bytes = decodeHex(t.data, t.size);
    let used = bytes.length;
    while (used > 0 && bytes[used - 1] === 0) used--;
    if (!used)
      return `; ${t.name} is empty. Write a program here, or pick one from Examples.\n\n        .org 0x${hex2(t.base)}\n`;
    const lines = disassemble((a) => bytes[(a - t.base) & 0xff] ?? 0, t.base, used, sim.microcode(debug.cpu));
    const out = [
      `; ${t.name} holds ${used} bytes but no source text, so this is what`,
      '; they disassemble to. Edit it and load it back in.',
      '',
      `        .org 0x${hex2(t.base)}`,
    ];
    for (const l of lines) {
      if (l.addr - t.base >= used) break;
      out.push(`        ${l.text}`.padEnd(28) + `; ${hex2(l.addr)}`);
    }
    return out.join('\n') + '\n';
  }

  // ------------------------------------------------------------ the editor

  let host: HTMLDivElement;
  let view = $state.raw<EditorView | null>(null);

  function makeState(doc0: string): EditorState {
    return EditorState.create({
      doc: doc0,
      extensions: asmExtensions({
        doc: doc0,
        completions: {
          microcode: () => sim.microcode(debug.cpu),
          symbols: () => (result?.labels ?? []).map((l) => ({ name: l.name, value: l.addr, label: true })),
        },
        onToggleBreak: toggleBreak,
        onChange: (t) => {
          text = t;
          if (target) code.keep(target.id, t === target.source ? null : t);
        },
      }),
    });
  }

  $effect(() => {
    const v = new EditorView({ state: untrack(() => makeState(text)), parent: host });
    view = v;
    return () => {
      v.destroy();
      view = null;
    };
  });

  // Another chip (or its program changed underneath us, e.g. undo): show its text.
  $effect(() => {
    const t = target;
    const key = t ? `${t.id}|${t.source}|${t.data}` : '';
    if (key === loadedFor) return;
    untrack(() => {
      const sameChip = t && loadedFor.split('|')[0] === t.id;
      loadedFor = key;
      // Our own load just saved this text: keep the editor (and its undo history) as is.
      if (sameChip && t && t.source === text) return;
      text = t ? startingText(t) : '';
      view?.setState(makeState(text));
    });
  });

  // ------------------------------------------------------------ assembling

  const result = $derived<AsmResult | null>(target ? assemble(text, sim.microcode(debug.cpu)) : null);
  const errors = $derived(result?.diagnostics.filter((d) => d.severity === 'error').length ?? 0);
  const warnings = $derived(result?.diagnostics.filter((d) => d.severity === 'warning').length ?? 0);
  const nf = $derived(settings.data.numberFormat);

  /** Addresses the program uses outside the chip. */
  const outside = $derived.by(() => {
    if (!result || !target) return 0;
    let n = 0;
    for (let a = 0; a < 256; a++)
      if (result.used[a] && (a < target.base || a >= target.base + target.size)) n++;
    return n;
  });

  /** The chip already holds exactly these bytes. */
  const inChip = $derived.by(() => {
    if (!result || !target || !result.size) return false;
    const live = sim.views[doc.flatId(target.id) ?? ''];
    const bytes =
      live?.kind === 'memory'
        ? live.bytes
        : target.type === 'rom'
          ? decodeHex(target.data, target.size)
          : null;
    if (!bytes) return false;
    for (let a = 0; a < 256; a++) {
      if (!result.used[a]) continue;
      const i = a - target.base;
      if (i < 0 || i >= bytes.length || bytes[i] !== result.image[a]) return false;
    }
    return true;
  });

  // The debugger understands this program's labels and constants (`[COUNT] == 5`).
  $effect(() => {
    const r = result;
    if (!r?.ok) return;
    debug.symbols = r.symbols;
    debug.labels = r.labels.map((l) => ({ name: l.name, addr: l.addr }));
  });

  const listingText = (bytes: number[]) => {
    const f = nf === 'bin' ? 'bin' : nf === 'dec' ? 'dec' : 'hex';
    const shown = bytes.slice(0, f === 'bin' ? 2 : 4).map((b) => fmt(b, f).replace(/ /g, ''));
    return shown.join(' ') + (bytes.length > shown.length ? ' …' : '');
  };

  // Results into the editor: machine code, problems, breakpoints, the current line.
  $effect(() => {
    const r = result;
    const v = view;
    if (!v || !r) return;
    const lines = new Map<number, string>();
    for (const l of r.listing) {
      if (lines.has(l.line)) continue;
      lines.set(l.line, `${hex2(l.addr)}: ${listingText(l.bytes)}`);
    }
    const docLines = v.state.doc.lines;
    const diags: CmDiagnostic[] = r.diagnostics
      .filter((d) => d.line >= 1 && d.line <= docLines)
      .map((d) => {
        const line = v.state.doc.line(d.line);
        const from = d.from !== undefined ? Math.min(line.to, line.from + d.from) : line.from;
        const to = d.to !== undefined ? Math.min(line.to, line.from + d.to) : line.to;
        return { from, to: Math.max(from, to), severity: d.severity, message: d.message };
      });
    v.dispatch({ effects: setListing.of(lines) });
    v.dispatch(setDiagnostics(v.state, diags));
  });

  const breakLines = $derived.by(() => {
    const r = result;
    const set = new Set<number>();
    if (!r) return set;
    for (const pc of debug.pcs) if (r.lineOf[pc]) set.add(r.lineOf[pc]!);
    return set;
  });
  $effect(() => {
    view?.dispatch({ effects: setBreakLines.of(breakLines) });
  });

  /** The line being executed: only when the chip holds this program. */
  const pcLine = $derived.by(() => {
    const cpu = debug.cpu ? sim.views[debug.cpu] : undefined;
    if (!result || !inChip || cpu?.kind !== 'cpu' || !cpu.powered) return 0;
    const atBoundary = cpu.phase === 0 && cpu.step === 0;
    const addr = atBoundary ? cpu.pc : cpu.instrAddr;
    return result.used[addr] ? result.lineOf[addr]! : 0;
  });
  $effect(() => {
    const line = pcLine;
    const running = sim.running;
    const v = view;
    if (!v) return;
    v.dispatch({ effects: setPcLine.of({ line, running }) });
    // Follow the program while stepping (not while running: it would jump about).
    if (line && !running && line <= v.state.doc.lines) {
      v.dispatch({ effects: EditorView.scrollIntoView(v.state.doc.line(line).from, { y: 'nearest' }) });
    }
  });

  function toggleBreak(line: number): void {
    const entry = result?.listing.find((l) => l.line === line);
    if (!entry || !result) {
      toast('Breakpoints go on lines with an instruction.', 'info');
      return;
    }
    debug.togglePc(entry.addr);
    sfx.play('click');
  }

  // ------------------------------------------------------------ loading

  const dirty = $derived(!!target && text !== target.source);

  function load(): void {
    const t = target;
    const r = result;
    if (!t || !r) return;
    if (!r.ok) {
      toast(
        `Fix the ${errors === 1 ? 'error' : `${errors} errors`} first (they're underlined in red).`,
        'warn',
      );
      sfx.play('error');
      return;
    }
    if (outside) {
      toast(
        `${outside} byte${outside > 1 ? 's are' : ' is'} outside ${t.name} (0x${hex2(t.base)}–0x${hex2(t.base + t.size - 1)}). Move ${outside > 1 ? 'them' : 'it'} with .org, or give the chip more room.`,
        'warn',
        7000,
      );
      sfx.play('error');
      return;
    }
    const part = doc.target.parts.find((p) => p.id === t.id);
    if (!part) return;
    if (t.type === 'rom') {
      const data = encodeHex(r.image.slice(t.base, t.base + t.size));
      doc.run(
        new SetProps(
          part.id,
          part.props,
          { ...part.props, data, source: text },
          `Load program into ${t.name}`,
        ),
      );
      doc.seal();
      code.keep(t.id, null);
      sfx.play('jingle');
      toast(`Loaded ${r.size} byte${r.size === 1 ? '' : 's'} into ${t.name}.`, 'ok', 5000, {
        label: 'Reset CPU',
        run: () => sim.reset(),
      });
      return;
    }
    const id = doc.flatId(t.id);
    const live = id ? sim.views[id] : undefined;
    if (!id || live?.kind !== 'memory' || !live.powered) {
      toast(
        `${t.name} isn't running, so it can't take bytes. Power the board first (it needs a power supply).`,
        'warn',
        6000,
      );
      return;
    }
    for (let a = t.base; a < t.base + t.size && a < 256; a++)
      if (r.used[a]) sim.poke(id, a - t.base, r.image[a]!);
    if (part.props.source !== text) {
      doc.run(
        new SetProps(part.id, part.props, { ...part.props, source: text }, `Save program text of ${t.name}`),
      );
      doc.seal();
    }
    code.keep(t.id, null);
    sfx.play('jingle');
    toast(`Wrote ${r.size} bytes into ${t.name}. RAM forgets them when the power goes off.`, 'ok', 5000);
  }

  function revert(): void {
    if (!target) return;
    code.keep(target.id, null);
    text = startingText(target);
    view?.setState(makeState(text));
  }

  function openExample(e: Event): void {
    const sel = e.currentTarget as HTMLSelectElement;
    const ex = EXAMPLES.find((x) => x.id === sel.value);
    sel.value = '';
    if (!ex || !target) return;
    const before = text;
    text = ex.source;
    code.keep(target.id, text);
    view?.setState(makeState(text));
    toast(`${ex.title}: ${ex.summary}`, 'info', 7000, {
      label: 'Undo',
      run: () => {
        text = before;
        if (target) code.keep(target.id, before === target.source ? null : before);
        view?.setState(makeState(text));
      },
    });
  }

  function pickTarget(e: Event): void {
    code.wanted = (e.currentTarget as HTMLSelectElement).value;
  }
</script>

<div class="code">
  <div class="bar">
    {#if targets.length}
      <label class="target">
        <span class="label">Program for</span>
        <select value={target?.id ?? ''} onchange={pickTarget} aria-label="Memory chip to program">
          {#each targets as t (t.id)}
            <option value={t.id}>{t.name} (0x{hex2(t.base)}–0x{hex2(t.base + t.size - 1)})</option>
          {/each}
        </select>
      </label>
    {/if}
    {#if target}
      <select class="examples" onchange={openExample} aria-label="Open an example program">
        <option value="">Examples…</option>
        {#each EXAMPLES as e (e.id)}
          <option value={e.id} title={e.summary}>{e.title}</option>
        {/each}
      </select>
      <span class="status" role="status">
        {#if !result}
          &nbsp;
        {:else if errors}
          <span class="bad">{errors} error{errors > 1 ? 's' : ''}</span>
        {:else}
          <span class="good">{result.size} byte{result.size === 1 ? '' : 's'}</span>
          {#if result.size}<span class="muted">at 0x{hex2(result.start)}–0x{hex2(result.end - 1)}</span>{/if}
        {/if}
        {#if warnings}<span class="warn">{warnings} warning{warnings > 1 ? 's' : ''}</span>{/if}
        {#if result && !errors && outside}<span class="bad">{outside} outside the chip</span>{/if}
        {#if inChip}<span class="good" title="The chip holds exactly these bytes">
            ✓ in {target.name}
          </span>{/if}
      </span>
      <span class="grow"></span>
      {#if dirty}
        <button class="btn btn-sm btn-ghost" onclick={revert} title="Go back to the text saved with the chip">
          Revert
        </button>
      {/if}
      <button
        class="btn btn-sm btn-primary"
        onclick={load}
        disabled={!result}
        title={target.type === 'ram'
          ? 'Write the bytes into the running RAM'
          : 'Put the bytes into the ROM (saved with the board, undoable)'}
      >
        <Icon name="chip" size={16} />
        {target.type === 'ram' ? 'Write to RAM' : 'Load into ROM'}
      </button>
    {/if}
  </div>
  {#if !target}
    <p class="empty muted">
      Add a ROM or RAM chip to this board to write a program for it. Programs live in memory: the CPU reads
      them byte by byte.
    </p>
  {/if}
  <div class="editor" class:hidden={!target} bind:this={host}></div>
</div>

<style>
  .code {
    height: 100%;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    border-bottom: 2px solid var(--c0);
  }
  .target {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .target select,
  .examples {
    font-size: 17px;
    min-height: 28px;
    padding: 1px 4px;
  }
  .status {
    display: flex;
    gap: 10px;
    font-size: 16px;
  }
  .good {
    color: var(--ui-ok);
  }
  .bad {
    color: var(--ui-danger);
  }
  .warn {
    color: var(--ui-warn);
  }
  .grow {
    flex: 1;
  }
  .editor {
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
  .editor.hidden {
    display: none;
  }
  .empty {
    padding: 16px;
  }
</style>
