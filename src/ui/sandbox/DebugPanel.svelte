<script lang="ts">
  /**
   * The debugger: watch expressions, breakpoints of every kind, and the probes pinned to
   * wires. Expressions read the CPU's registers (a, b, pc, sp, flags, z, c, n…), memory
   * (`[0x80]`, `[COUNT]`) and the labels of the program in the code editor.
   */
  import { sfx } from '../../audio/sfx';
  import { disassemble } from '../../engine';
  import Icon from '../components/Icon.svelte';
  import { fmt, hex2 } from '../format';
  import { analyzer, MAX_CHANNELS } from '../state/analyzer.svelte';
  import { debug, scopeKey } from '../state/debug.svelte';
  import { doc } from '../state/doc.svelte';
  import { settings } from '../state/settings.svelte';
  import { sim } from '../state/sim.svelte';
  import { toast } from '../state/toast.svelte';
  import { netLabel } from './signals';

  const nf = $derived(settings.data.numberFormat);
  const view = $derived.by(() => {
    const v = debug.cpu ? sim.views[debug.cpu] : undefined;
    return v?.kind === 'cpu' ? v : undefined;
  });
  const mc = $derived(sim.microcode(debug.cpu));

  const show = (v: number) => {
    const bits = v > 0xff || v < 0 ? 16 : 8;
    const main = fmt(v, nf, bits).replace(/ /g, '');
    return nf === 'dec' ? main : `${nf === 'hex' ? '0x' : '0b'}${main} (${v})`;
  };

  /** One instruction at an address, as the CPU would read it now. */
  function instr(addr: number): string {
    const read = (a: number) => sim.peek(a) ?? 0;
    return disassemble(read, addr, 1, mc)[0]?.text ?? '';
  }

  const where = (addr: number) => {
    const label = debug.labelAt(addr);
    return `0x${hex2(addr)}${label ? ` ${label}` : ''}`;
  };

  // ------------------------------------------------------------ watches

  let watchText = $state('');

  function addWatch(): void {
    if (!watchText.trim()) return;
    debug.addWatch(watchText);
    watchText = '';
  }

  /** Re-read on every frame. */
  function watchValue(text: string): { value: number } | { error: string } {
    void sim.frames;
    return debug.evaluate(text);
  }

  // ------------------------------------------------------------ breakpoints

  let bpKind = $state<'pc' | 'write' | 'opcode' | 'condition'>('pc');
  let bpText = $state('');
  let bpError = $state('');

  const KIND_HELP: Record<typeof bpKind, string> = {
    pc: 'Stop before running the instruction at this address (or label).',
    write: 'Stop right after the CPU writes to this address.',
    opcode: 'Stop before every instruction of this kind.',
    condition: 'Stop when this becomes true, e.g. a == 0x10 or [COUNT] > 5.',
  };

  const opcodes = $derived([...mc.instructions].sort((a, b) => a.syntax.localeCompare(b.syntax)));

  function addBreakpoint(): void {
    bpError = '';
    if (bpKind === 'opcode') {
      const op = Number(bpText);
      if (!bpText || !Number.isFinite(op)) return;
      if (!debug.opcodes.includes(op)) debug.toggleOpcode(op);
    } else if (bpKind === 'condition') {
      if (!bpText.trim()) return;
      const check = debug.evaluate(bpText);
      if ('error' in check) {
        bpError = check.error;
        return;
      }
      debug.addCondition(bpText.trim());
    } else {
      if (!bpText.trim()) return;
      const a = debug.address(bpText);
      if (typeof a !== 'number') {
        bpError = a.error;
        return;
      }
      if (bpKind === 'pc' && !debug.pcs.includes(a)) debug.togglePc(a);
      if (bpKind === 'write' && !debug.writes.includes(a)) debug.toggleWrite(a);
    }
    bpText = '';
    sfx.play('click');
  }

  const opName = (op: number) =>
    mc.instructions.find((d) => d.opcode === op)?.syntax ?? `opcode 0x${hex2(op)}`;

  // ------------------------------------------------------------ probes

  const here = $derived.by(() => {
    void doc.scope;
    return scopeKey();
  });

  function record(port: string, name: string): void {
    if (!analyzer.add(port, name)) {
      toast(`The analyzer records at most ${MAX_CHANNELS} signals: remove one first.`, 'warn');
      return;
    }
    toast(`Recording ${name}: see the Analyzer tab.`, 'ok');
  }

  const probeName = netLabel;
</script>

<div class="debug">
  <div class="regs">
    {#if debug.cpus.length > 1}
      <select
        value={debug.cpu ?? ''}
        onchange={(e) => (debug.chosen = e.currentTarget.value)}
        aria-label="CPU to debug"
      >
        {#each debug.cpus as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
      </select>
    {:else if debug.cpus.length}
      <b class="cpu">{debug.cpus[0]!.name}</b>
    {/if}
    {#if view?.powered}
      {#each [['A', view.a], ['B', view.b], ['PC', view.pc], ['SP', view.sp], ['IR', view.ir]] as const as [name, v] (name)}
        <span class="reg">
          <span class="rn">{name}</span><span class="mono">{fmt(v, nf).replace(/ /g, '')}</span>
        </span>
      {/each}
      <span class="flags mono" title="Flags: Z zero, C carry, N negative">
        <span class:on={view.flags & 1}>Z</span><span class:on={view.flags & 2}>C</span><span
          class:on={view.flags & 4}
        >
          N
        </span>
      </span>
      <span class="next" title="The next instruction the CPU will run">
        {view.halted ? 'Halted at' : 'Next:'}
        <b class="mono">{where(view.pc)}</b>
        <span class="mono">{instr(view.pc)}</span>
      </span>
    {:else if debug.cpus.length}
      <span class="muted">The CPU is off. Wire a power supply to it and run the board.</span>
    {:else}
      <span class="muted">
        No CPU on this board: breakpoints and watches need one. Probes work on any wire.
      </span>
    {/if}
  </div>

  <div class="cols">
    <section>
      <h3>Watch</h3>
      <form
        class="addrow"
        onsubmit={(e) => {
          e.preventDefault();
          addWatch();
        }}
      >
        <input
          class="mono"
          bind:value={watchText}
          placeholder="a + b, [0x80], [COUNT]…"
          aria-label="Watch expression"
          spellcheck="false"
        />
        <button class="btn btn-sm" type="submit" disabled={!watchText.trim()}>Add</button>
      </form>
      {#if debug.watches.length}
        <ul class="list">
          {#each debug.watches as w (w.id)}
            {@const r = watchValue(w.text)}
            <li>
              <input
                class="expr mono"
                value={w.text}
                aria-label="Watch expression"
                spellcheck="false"
                onchange={(e) => debug.updateWatch(w.id, e.currentTarget.value)}
              />
              {#if 'error' in r}
                <span class="err" title={r.error}>{r.error}</span>
              {:else}
                <span class="val mono">{view?.powered ? show(r.value) : '—'}</span>
              {/if}
              <button class="x" onclick={() => debug.removeWatch(w.id)} aria-label="Remove watch">
                <Icon name="close" size={12} />
              </button>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="hint muted">
          Watch registers (<code>a</code>, <code>pc</code>, <code>flags</code>), memory (<code>[0x80]</code>)
          or anything you can compute from them. Labels from your program work too.
        </p>
      {/if}
    </section>

    <section>
      <h3>
        Breakpoints {#if debug.count}<span class="badge">{debug.count}</span>{/if}
        {#if debug.count}
          <button class="btn btn-sm btn-ghost clear" onclick={() => debug.clearBreakpoints()}>
            Clear all
          </button>
        {/if}
      </h3>
      <form
        class="addrow"
        onsubmit={(e) => {
          e.preventDefault();
          addBreakpoint();
        }}
      >
        <select
          bind:value={bpKind}
          aria-label="Kind of breakpoint"
          onchange={() => ((bpText = ''), (bpError = ''))}
        >
          <option value="pc">At address</option>
          <option value="write">On write to</option>
          <option value="opcode">On instruction</option>
          <option value="condition">When true</option>
        </select>
        {#if bpKind === 'opcode'}
          <select bind:value={bpText} aria-label="Instruction">
            <option value="">Pick one…</option>
            {#each opcodes as d (d.opcode)}<option value={String(d.opcode)}>{d.syntax}</option>{/each}
          </select>
        {:else}
          <input
            class="mono"
            bind:value={bpText}
            placeholder={bpKind === 'condition' ? 'a == 5' : '0x1A or a label'}
            aria-label="Breakpoint"
            spellcheck="false"
            aria-invalid={!!bpError}
          />
        {/if}
        <button class="btn btn-sm" type="submit" disabled={!bpText.trim()}>Add</button>
      </form>
      {#if bpError}<p class="err small">{bpError}</p>{:else}<p class="hint muted small">
          {KIND_HELP[bpKind]}
        </p>{/if}
      <ul class="list">
        {#each debug.pcs as a (a)}
          <li>
            <span class="tag pc">at</span>
            <span class="mono what">{where(a)} <span class="muted">{instr(a)}</span></span>
            <button class="x" onclick={() => debug.togglePc(a)} aria-label="Remove breakpoint at {where(a)}">
              <Icon name="close" size={12} />
            </button>
          </li>
        {/each}
        {#each debug.writes as a (a)}
          <li>
            <span class="tag wr">write</span>
            <span class="mono what">{where(a)}</span>
            <button
              class="x"
              onclick={() => debug.toggleWrite(a)}
              aria-label="Remove watchpoint on {where(a)}"
            >
              <Icon name="close" size={12} />
            </button>
          </li>
        {/each}
        {#each debug.opcodes as op (op)}
          <li>
            <span class="tag op">instr</span>
            <span class="mono what">{opName(op)}</span>
            <button
              class="x"
              onclick={() => debug.toggleOpcode(op)}
              aria-label="Remove breakpoint on {opName(op)}"
            >
              <Icon name="close" size={12} />
            </button>
          </li>
        {/each}
        {#each debug.conditions as c (c.id)}
          {@const problem = sim.debugErrors.find(
            (e) => e.startsWith(`${c.text}:`) || e.includes(`“${c.text}”`),
          )}
          <li>
            <input
              type="checkbox"
              checked={c.on}
              aria-label="Breakpoint on"
              onchange={(e) => debug.updateCondition(c.id, { on: e.currentTarget.checked })}
            />
            <span class="tag if">if</span>
            <input
              class="expr mono"
              value={c.text}
              aria-label="Condition"
              spellcheck="false"
              onchange={(e) => debug.updateCondition(c.id, { text: e.currentTarget.value })}
            />
            {#if problem}<span class="err" title={problem}>!</span>{/if}
            <button class="x" onclick={() => debug.removeCondition(c.id)} aria-label="Remove condition">
              <Icon name="close" size={12} />
            </button>
          </li>
        {/each}
      </ul>
      {#if sim.debugErrors.length}
        <ul class="errors">
          {#each sim.debugErrors as e (e)}<li class="err small">{e}</li>{/each}
        </ul>
      {/if}
      {#if !debug.count}
        <p class="hint muted">Tip: click in the code editor's left margin to stop at a line.</p>
      {/if}
    </section>

    <section>
      <h3>Probes</h3>
      {#if debug.probes.length}
        <ul class="list">
          {#each debug.probes as p (p.id)}
            {@const r = debug.read(p.port)}
            <li>
              <span class="swatch" style:background="var(--c{p.color})"></span>
              <span class="what">
                {probeName(p.port)}
                {#if p.scope !== here}<span class="muted small">(inside a chip)</span>{/if}
              </span>
              <span class="val mono">{r?.text ?? '—'}</span>
              <button
                class="btn btn-sm btn-ghost"
                onclick={() => record(p.port, probeName(p.port))}
                disabled={analyzer.has(p.port)}
                title="Record this wire in the logic analyzer"
              >
                <Icon name="wave" size={16} />
              </button>
              <button class="x" onclick={() => debug.removeProbe(p.id)} aria-label="Remove probe">
                <Icon name="close" size={12} />
              </button>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="hint muted">
          Press <kbd>P</kbd> (or the probe button) and click any wire or pin to pin a live readout to it.
        </p>
      {/if}
    </section>
  </div>
</div>

<style>
  .debug {
    height: 100%;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .regs {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 12px;
    padding: 6px 10px;
    border-bottom: 2px solid var(--c0);
    font-size: 16px;
  }
  .cpu {
    color: var(--ui-accent);
  }
  .reg {
    display: inline-flex;
    gap: 4px;
    align-items: baseline;
  }
  .rn {
    color: var(--ui-text-dim);
    font-size: 14px;
  }
  .reg .mono {
    font-size: 19px;
    color: var(--c5);
  }
  .flags span {
    padding: 0 2px;
    color: var(--c2);
    font-size: 18px;
  }
  .flags span.on {
    color: var(--c0);
    background: var(--ui-ok);
  }
  .next {
    display: inline-flex;
    gap: 6px;
    align-items: baseline;
    color: var(--ui-text-dim);
  }
  .next b {
    color: var(--ui-accent);
    font-weight: normal;
  }
  .next .mono {
    font-size: 18px;
  }
  .cols {
    flex: 1;
    min-height: 0;
    overflow: auto;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: 0;
  }
  section {
    padding: 8px 10px;
    border-right: 2px solid var(--c0);
    min-width: 0;
  }
  section:last-child {
    border-right: 0;
  }
  h3 {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0 0 6px;
    font-size: 11px;
  }
  .clear {
    margin-left: auto;
  }
  .addrow {
    display: flex;
    gap: 4px;
  }
  .addrow input {
    flex: 1;
    min-width: 0;
    font-size: 17px;
  }
  .addrow select {
    font-size: 16px;
    max-width: 140px;
  }
  .list {
    list-style: none;
    margin: 6px 0 0;
    padding: 0;
  }
  .list li {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 28px;
    border-bottom: 1px solid var(--c2);
  }
  .expr {
    flex: 1;
    min-width: 0;
    font-size: 17px;
    background: transparent;
    border: 1px solid transparent;
    color: var(--ui-text);
    padding: 0 2px;
  }
  .expr:hover,
  .expr:focus {
    border-color: var(--c3);
    background: var(--c0);
  }
  .what {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 16px;
  }
  .what.mono {
    font-size: 18px;
  }
  .val {
    color: var(--c5);
    font-size: 18px;
    white-space: nowrap;
  }
  .err {
    color: var(--ui-danger);
    font-size: 15px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 50%;
  }
  .errors {
    list-style: none;
    padding: 0;
    margin: 4px 0 0;
  }
  .tag {
    flex: none;
    min-width: 40px;
    text-align: center;
    font-size: 13px;
    padding: 0 3px;
    color: var(--c0);
  }
  .tag.pc {
    background: var(--c11);
  }
  .tag.wr {
    background: var(--c9);
  }
  .tag.op {
    background: var(--c13);
    color: var(--c5);
  }
  .tag.if {
    background: var(--c15);
  }
  .swatch {
    flex: none;
    width: 10px;
    height: 10px;
  }
  .x {
    display: grid;
    place-items: center;
    flex: none;
    width: 22px;
    height: 22px;
    padding: 0;
    background: transparent;
    border: 0;
    color: var(--c4);
    cursor: pointer;
  }
  .x:hover {
    color: var(--ui-text);
    background: var(--c2);
  }
  .hint {
    margin: 6px 0 0;
    font-size: 15px;
  }
  .small {
    font-size: 14px;
  }
  code {
    font-family: var(--font-mono);
    font-size: 17px;
    color: var(--c5);
  }
</style>
