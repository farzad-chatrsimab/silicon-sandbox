<script lang="ts">
  /**
   * What a part is doing right now, inside the running machine: a CPU's registers and
   * flags, a memory's bytes (with the last read and write lit up), a timer's count…
   */
  import {
    FLAG_C,
    FLAG_N,
    FLAG_Z,
    disassemble,
    noteHz,
    type CpuView,
    type PartView,
    type Props as PartProps,
  } from '../../engine';
  import { fmt, fmtHz, hex2 } from '../format';
  import { settings } from '../state/settings.svelte';
  import { sim } from '../state/sim.svelte';

  interface Props {
    id: string;
    type: string;
    props: PartProps;
    /** Start typing into a keyboard part. */
    ontype?: (id: string) => void;
  }
  let { id, type, props, ontype }: Props = $props();

  const view = $derived<PartView | undefined>(sim.views[id]);
  const nf = $derived(settings.data.numberFormat);
  const base = $derived(typeof props.base === 'number' ? props.base : 0);

  // ---- CPU: which registers changed since the previous frame (they light up).
  const REGS = ['a', 'b', 'pc', 'sp', 'ir', 'opr', 'mar'] as const;
  type Reg = (typeof REGS)[number];
  const REG_NAMES: Record<Reg, string> = {
    a: 'A',
    b: 'B',
    pc: 'PC',
    sp: 'SP',
    ir: 'IR',
    opr: 'OPR',
    mar: 'MAR',
  };
  const REG_HELP: Record<Reg, string> = {
    a: 'Accumulator: the main working register',
    b: 'B: the second input of the ALU',
    pc: 'Program counter: the address of the next instruction byte',
    sp: 'Stack pointer: the top of the stack',
    ir: 'Instruction register: the opcode being run',
    opr: 'Operand register: the byte after the opcode',
    mar: 'Memory address register: what the CPU puts on the address bus',
  };
  let prevCpu: CpuView | null = null;
  let changed = $state.raw<ReadonlySet<string>>(new Set());
  $effect(() => {
    const v = view;
    if (v?.kind !== 'cpu') {
      prevCpu = null;
      return;
    }
    const p = prevCpu;
    const c = new Set<string>();
    if (p && p !== v) {
      for (const r of REGS) if (p[r] !== v[r]) c.add(r);
      if (p.flags !== v.flags) c.add('flags');
    }
    prevCpu = v;
    changed = c;
  });

  /** Between two instructions (the next micro-step starts a fetch). */
  const boundary = $derived(view?.kind === 'cpu' && view.phase === 0 && view.step === 0);

  /** The instruction being run (or the next one), read back from memory: `LDB #0x38`. */
  const instruction = $derived.by(() => {
    if (view?.kind !== 'cpu') return null;
    const at = boundary ? view.pc : view.instrAddr;
    if (sim.peek(at) === undefined) return null;
    const [line] = disassemble((a) => sim.peek(a) ?? 0, at, 1, sim.microcode(id));
    return line ? { addr: at, text: line.text } : null;
  });

  const phase = $derived.by(() => {
    if (view?.kind !== 'cpu') return '';
    if (!view.powered) return 'No power';
    if (view.halted) return 'Halted';
    if (view.stall) return 'Waiting for a slow device';
    if (boundary) return 'Next up';
    return ['Fetching', 'Executing', 'Answering an interrupt'][view.phase] ?? '';
  });

  // ---- Memory: rows of 8 bytes.
  const ROW = 8;
  const rows = $derived.by(() => {
    if (view?.kind !== 'memory' && view?.kind !== 'storage') return [];
    const bytes = view.bytes;
    const out: { addr: number; cells: number[] }[] = [];
    for (let i = 0; i < bytes.length; i += ROW) out.push({ addr: i, cells: [...bytes.subarray(i, i + ROW)] });
    return out;
  });
  const lastRead = $derived(view?.kind === 'memory' ? view.lastRead : -1);
  const lastWrite = $derived(view?.kind === 'memory' ? view.lastWrite : -1);
  /** Storage: the byte its block/offset registers point at. */
  const cursor = $derived(view?.kind === 'storage' ? view.block * 16 + view.offset : -1);

  const ascii = (b: number) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '·');

  // ---- Everything else: a few named values.
  const facts = $derived.by((): [string, string][] => {
    const v = view;
    if (!v) return [];
    switch (v.kind) {
      case 'leds':
        return [['Showing', `${fmt(v.value, 'bin')} (0x${hex2(v.value)})`]];
      case 'sevenseg':
        return [['Showing', `${v.value} (0x${hex2(v.value)})`]];
      case 'switches':
        return [
          ['Value read', `${fmt(v.value, 'bin')} (0x${hex2(v.value)})`],
          ...(v.external ? ([['Driven by pins', fmt(v.external, 'bin')]] as [string, string][]) : []),
        ];
      case 'keyboard':
        return [
          ['Waiting keys', v.buffer.length ? v.buffer.map((k) => keyName(k)).join(' ') : 'none'],
          ['Last key', v.last ? keyName(v.last) : '—'],
        ];
      case 'terminal':
        return [['Cursor', `column ${v.cx + 1}, row ${v.cy + 1}`]];
      case 'display':
        return [
          ['Pen', `x ${v.x}, y ${v.y}`],
          ['Colour', String(v.color)],
        ];
      case 'sound':
        return [
          ['Note', v.note ? `${v.note} (${Math.round(noteHz(v.note))} Hz)` : 'silent'],
          ['Control', `0x${hex2(v.ctrl)}`],
        ];
      case 'timer':
        return [
          ['Count', String(v.count)],
          ['Reload', String(v.reload)],
          ['Control', `0x${hex2(v.ctrl)}${v.expired ? ' · expired' : ''}`],
        ];
      case 'irq':
        return [
          ['Inputs', fmt(v.inputs, 'bin', 4)],
          ['Mask', fmt(v.mask, 'bin', 4)],
          ['Pending', fmt(v.pending, 'bin', 4)],
          ['In service', v.inService ? fmt(v.inService, 'bin', 4) : 'none'],
        ];
      case 'cache': {
        const total = v.hits + v.misses;
        return [
          ['Hits', `${v.hits}${total ? ` (${Math.round((v.hits / total) * 100)}%)` : ''}`],
          ['Misses', String(v.misses)],
        ];
      }
      case 'clock':
        return [
          ['Ticking', v.hz ? fmtHz(v.hz) : 'by hand'],
          ['Edges', String(v.edges)],
          ['Output', v.level ? 'high' : 'low'],
        ];
      case 'psu':
        return [
          ['Output', `${v.voltage.toFixed(2)} V${v.tripped ? ' · tripped!' : v.on ? '' : ' · off'}`],
          ['Load', `${v.load} of ${v.capacity}`],
        ];
      default:
        return [];
    }
  });

  function keyName(code: number): string {
    if (code === 10) return '⏎';
    if (code === 8) return '⌫';
    if (code === 27) return 'Esc';
    if (code >= 0x11 && code <= 0x14) return ['↑', '↓', '←', '→'][code - 0x11]!;
    if (code === 32) return '␣';
    return code > 32 && code < 127 ? String.fromCharCode(code) : `0x${hex2(code)}`;
  }
</script>

{#if view}
  <section class="live" aria-label="Live state">
    <h3>Live</h3>
    {#if view.kind === 'cpu'}
      <p class="state" class:bad={view.halted || !view.powered}>
        {phase}{#if instruction}
          <span class="now mono" title="The instruction at this address in memory">
            0x{hex2(instruction.addr)}: {instruction.text}
          </span>{/if}
      </p>
      <table class="regs mono">
        <tbody>
          {#each REGS as r (r)}
            <tr class:hot={changed.has(r)} title={REG_HELP[r]}>
              <th>{REG_NAMES[r]}</th>
              <td>{fmt(view[r], nf)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
      <div class="flags" class:hot={changed.has('flags')} title="Flags: set by the ALU, tested by jumps">
        <span class:on={view.flags & FLAG_Z} title="Zero: the last result was 0">Z</span>
        <span class:on={view.flags & FLAG_C} title="Carry: the last sum carried out of bit 7">C</span>
        <span class:on={view.flags & FLAG_N} title="Negative: bit 7 of the last result">N</span>
      </div>
      <p class="small muted">
        {view.instructions.toLocaleString()} instructions · {view.cycles.toLocaleString()} cycles{#if sim.running && view.hz}
          · {fmtHz(view.hz)}{/if}
      </p>
    {:else if view.kind === 'memory' || view.kind === 'storage'}
      <p class="small muted">
        {view.kind === 'storage'
          ? `Block ${view.block}, byte ${view.offset}${view.busy ? ' · busy' : ''}`
          : view.readOnly
            ? 'Read-only'
            : 'Read/write'} · {view.reads.toLocaleString()} reads · {view.writes.toLocaleString()} writes
      </p>
      <div class="dump mono" role="table" aria-label="Memory contents">
        {#each rows as row (row.addr)}
          <div class="row" role="row">
            <span class="addr" role="rowheader">
              {hex2(view.kind === 'memory' ? base + row.addr : row.addr)}
            </span>
            {#each row.cells as b, i (i)}
              <span
                role="cell"
                class="b"
                class:zero={b === 0}
                class:rd={row.addr + i === lastRead}
                class:wr={row.addr + i === lastWrite}
                class:cur={row.addr + i === cursor}
              >
                {hex2(b)}
              </span>
            {/each}
            <span class="txt" aria-hidden="true">{row.cells.map(ascii).join('')}</span>
          </div>
        {/each}
      </div>
      {#if view.kind === 'memory'}
        <p class="legend small muted">
          <span class="k rd"></span> last read <span class="k wr"></span> last write
        </p>
      {/if}
    {:else if facts.length}
      <dl class="facts">
        {#each facts as [k, v] (k)}
          <dt>{k}</dt>
          <dd class="mono">{v}</dd>
        {/each}
      </dl>
      {#if type === 'keyboard' && ontype}
        <button class="btn btn-sm" onclick={() => ontype(id)}>Type into it</button>
      {/if}
    {/if}
  </section>
{/if}

<style>
  .live h3 {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .live h3::before {
    content: '';
    width: 8px;
    height: 8px;
    background: var(--ui-ok);
  }
  .state {
    margin: 0 0 4px;
    color: var(--ui-ok);
  }
  .state.bad {
    color: var(--ui-danger);
  }
  .now {
    display: block;
    color: var(--ui-text);
    font-size: 18px;
  }
  .regs {
    border-collapse: collapse;
    font-size: 18px;
    width: 100%;
  }
  .regs th {
    text-align: left;
    width: 44px;
    color: var(--ui-text-dim);
    font-weight: normal;
  }
  .regs td {
    padding: 0 6px 0 0;
  }
  .regs tr.hot td:first-of-type {
    color: var(--c0);
    background: var(--ui-accent);
  }
  .flags {
    display: flex;
    gap: 4px;
    margin: 6px 0;
  }
  .flags span {
    width: 24px;
    text-align: center;
    border: 2px solid var(--ui-border);
    color: var(--ui-text-dim);
  }
  .flags span.on {
    background: var(--ui-ok);
    border-color: var(--ui-ok);
    color: var(--c0);
  }
  .flags.hot span {
    border-color: var(--ui-accent);
  }
  .dump {
    max-height: 264px;
    overflow: auto;
    font-size: 16px;
    line-height: 1.15;
    background: var(--c0);
    padding: 4px;
    border: 2px solid var(--ui-border);
  }
  .row {
    display: flex;
    gap: 4px;
    white-space: pre;
  }
  .addr {
    color: var(--ui-info);
    margin-right: 4px;
  }
  .b.zero {
    color: var(--ui-text-dim);
  }
  .b.rd {
    outline: 2px solid var(--ui-info);
  }
  .b.wr {
    background: var(--ui-accent);
    color: var(--c0);
  }
  .b.cur {
    outline: 2px solid var(--ui-accent2);
  }
  .txt {
    margin-left: 6px;
    color: var(--ui-text-dim);
  }
  .legend {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .legend .k {
    display: inline-block;
    width: 12px;
    height: 12px;
  }
  .legend .k.rd {
    outline: 2px solid var(--ui-info);
    outline-offset: -2px;
  }
  .legend .k.wr {
    background: var(--ui-accent);
  }
  .facts {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 2px 10px;
    margin: 0 0 6px;
  }
  .facts dt {
    color: var(--ui-text-dim);
  }
  .facts dd {
    margin: 0;
  }
</style>
