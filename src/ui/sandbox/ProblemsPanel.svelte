<script lang="ts">
  /**
   * What's wrong, and how to break things on purpose: every problem the board check and
   * the running machine found (with what to do about it), the wires you broke and can
   * repair, and the chaos tools (cosmic rays, bit flips, stuck wires, overclocking).
   */
  import { sfx } from '../../audio/sfx';
  import { PART_DEFS, type CpuRegister, type Diagnostic, type NetKind } from '../../engine';
  import Icon from '../components/Icon.svelte';
  import { fmtHz, hex2 } from '../format';
  import { SetProps } from '../state/commands';
  import { doc } from '../state/doc.svelte';
  import { sim } from '../state/sim.svelte';
  import { toast } from '../state/toast.svelte';
  import { bitName, CTRL_BITS, netLabel, signalChoices } from './signals';

  interface Props {
    /** Show the parts and wires a problem is about. */
    onfocus?: (parts: string[], wires: string[]) => void;
  }
  let { onfocus }: Props = $props();

  const ORDER = { error: 0, warning: 1, info: 2 } as const;
  const problems = $derived([...sim.problems].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]));
  const seen = (d: Diagnostic) => d.count ?? 0;

  function pick(d: Diagnostic): void {
    const parts = (d.parts ?? []).filter((id) => doc.target.parts.some((p) => p.id === id));
    const wires = (d.wires ?? []).filter((id) => doc.target.wires.some((w) => w.id === id));
    if (!parts.length && !wires.length) return;
    onfocus?.(parts, wires);
    sfx.play('select');
  }

  // ------------------------------------------------------------ faults

  const kindOf = (port: string): { kind: NetKind; width: number } => {
    const c = doc.compiled;
    const n = c?.portNet[port];
    const net = n === undefined ? undefined : c?.nets[n];
    return { kind: net?.kind ?? 'none', width: net?.width ?? 0 };
  };

  function faultText(port: string, bit: number, level: number): string {
    const { kind, width } = kindOf(port);
    const b = bitName(kind, width, bit);
    return `${netLabel(port)}${b ? ` ${b}` : ''} stuck at ${level}`;
  }

  const stuck = $derived(sim.faults.filter((f) => f.kind === 'stuck'));

  // ------------------------------------------------------------ flip a bit

  const REGS: CpuRegister[] = ['a', 'b', 'pc', 'sp', 'flags', 'ir'];

  interface FlipTarget {
    id: string;
    name: string;
    kind: 'cpu' | 'ram';
    base: number;
    size: number;
  }
  const flipTargets = $derived.by((): FlipTarget[] => {
    const out: FlipTarget[] = [];
    for (const p of doc.compiled?.parts ?? []) {
      if (p.type === 'cpu') out.push({ id: p.id, name: p.name, kind: 'cpu', base: 0, size: 0 });
      else if (p.type === 'ram') {
        const base = typeof p.props.base === 'number' ? p.props.base : 0;
        const size = typeof p.props.size === 'number' ? p.props.size : 64;
        out.push({ id: p.id, name: p.name, kind: 'ram', base, size });
      }
    }
    return out;
  });

  let flipPart = $state('');
  let flipReg = $state<CpuRegister>('a');
  let flipAddr = $state('');
  let flipBit = $state(0);
  const flipTarget = $derived(flipTargets.find((t) => t.id === flipPart) ?? flipTargets[0]);

  function flip(): void {
    const t = flipTarget;
    if (!t) return;
    if (t.kind === 'cpu') {
      sim.fault({ kind: 'flip', part: t.id, target: flipReg, bit: flipBit });
      return;
    }
    const text = flipAddr.trim();
    const addr = text ? Number(text.replace(/^\$/, '0x')) : t.base;
    if (!Number.isInteger(addr) || addr < t.base || addr >= t.base + t.size) {
      toast(`Pick an address inside ${t.name}: 0x${hex2(t.base)} to 0x${hex2(t.base + t.size - 1)}.`, 'warn');
      return;
    }
    sim.fault({ kind: 'flip', part: t.id, target: String(addr - t.base), bit: flipBit });
  }

  // ------------------------------------------------------------ stick a wire

  const wires = $derived.by(() => {
    void doc.compiledVersion;
    void doc.scope;
    return signalChoices();
  });
  let stickPort = $state('');
  let stickBit = $state(0);
  let stickLevel = $state<0 | 1>(1);
  const stickChoice = $derived(wires.find((w) => w.port === stickPort) ?? wires[0]);
  const stickBits = $derived.by(() => {
    const c = stickChoice;
    if (!c) return [];
    const n = c.kind === 'ctrl' ? CTRL_BITS.length : Math.max(1, c.width);
    return Array.from({ length: n }, (_, i) => i);
  });

  function stick(): void {
    const c = stickChoice;
    if (!c) return;
    const bit = stickBits.includes(stickBit) ? stickBit : 0;
    sim.fault({ kind: 'stuck', port: c.port, bit, level: stickLevel });
  }

  // ------------------------------------------------------------ overclock

  const clocks = $derived.by(() => {
    void doc.version;
    return doc.target.parts.filter((p) => p.type === 'clock');
  });

  function overclock(): void {
    const clock = clocks[0];
    if (!clock) return;
    const hz = 4_000_000;
    const before = clock.props;
    const was = typeof before.hz === 'number' ? before.hz : (PART_DEFS.clock?.defaults.hz as number);
    if (was === hz) {
      toast('The clock is already at its fastest setting (4 MHz).', 'info');
      return;
    }
    doc.run(new SetProps(clock.id, before, { ...before, hz, running: true }, 'Overclock'));
    doc.seal();
    sfx.play('glitch');
    toast(
      `Clock: ${fmtHz(was)} → ${fmtHz(hz)}, four times what the CPU is rated for. Run it and watch the problems pile up. Undo (Ctrl+Z) puts it back.`,
      'warn',
      8000,
    );
  }
</script>

<div class="problems-panel">
  <section class="found">
    <h3>
      Problems
      {#if problems.length}<span class="badge">{problems.length}</span>{/if}
    </h3>
    {#if problems.length}
      <ul>
        {#each problems as d, i (i)}
          <li>
            <button class="item {d.severity}" onclick={() => pick(d)}>
              <span class="dot"></span>
              <span class="txt">
                <b>{d.title}</b>
                <span>{d.detail}</span>
                {#if seen(d)}<span class="seen muted">
                    While running{seen(d) > 1 ? `, ${seen(d)} times` : ''}
                  </span>{/if}
                {#if d.fix}<span class="fix">Fix: {d.fix}</span>{/if}
              </span>
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="ok">
        <Icon name="check" size={16} /> Everything is wired up sensibly and nothing has gone wrong yet. Time to
        break something?
      </p>
    {/if}
  </section>

  <section>
    <h3>
      Broken on purpose
      {#if stuck.length}
        <button class="btn btn-sm btn-ok fixall" onclick={() => sim.repairAll()}>Repair all</button>
      {/if}
    </h3>
    {#if stuck.length}
      <ul class="faults">
        {#each stuck as f, i (i)}
          {#if f.kind === 'stuck'}
            <li>
              <Icon name="bolt" size={16} />
              <span>{faultText(f.port, f.bit, f.level)}</span>
              <button class="btn btn-sm" onclick={() => sim.repair(f.port, f.bit)}>Repair</button>
            </li>
          {/if}
        {/each}
      </ul>
    {:else}
      <p class="muted small">
        No stuck wires. A stuck bit stays broken while you edit, until you repair it here. Bit flips happen
        once and are gone (the damage they do stays!).
      </p>
    {/if}
    <h3 class="sub">Ways to break it</h3>
    <ul class="tips small">
      <li><kbd>K</kbd> then click a wire: cut it, even while running.</li>
      <li>Delete a part while the machine runs and watch what depends on it.</li>
      <li>Pull the power: delete the power supply's wire.</li>
    </ul>
  </section>

  <section class="chaos">
    <h3>Chaos</h3>
    <div class="tool">
      <button class="btn btn-sm" onclick={() => sim.cosmicRay()} disabled={!flipTargets.length}>
        <Icon name="dice" size={16} /> Cosmic ray
      </button>
      <span class="muted small">Flips one random bit in a register or RAM, like a particle from space.</span>
    </div>

    <div class="tool">
      <b class="small">Flip a bit</b>
      <div class="row">
        <select
          value={flipTarget?.id ?? ''}
          onchange={(e) => (flipPart = e.currentTarget.value)}
          aria-label="Where to flip a bit"
          disabled={!flipTargets.length}
        >
          {#each flipTargets as t (t.id)}<option value={t.id}>{t.name}</option>{/each}
        </select>
        {#if flipTarget?.kind === 'cpu'}
          <select bind:value={flipReg} aria-label="Register">
            {#each REGS as r (r)}<option value={r}>{r.toUpperCase()}</option>{/each}
          </select>
        {:else if flipTarget}
          <input
            class="mono addr"
            bind:value={flipAddr}
            placeholder="0x{hex2(flipTarget.base)}"
            aria-label="Address"
            spellcheck="false"
          />
        {/if}
        <select bind:value={flipBit} aria-label="Bit">
          {#each [7, 6, 5, 4, 3, 2, 1, 0] as b (b)}<option value={b}>bit {b}</option>{/each}
        </select>
        <button class="btn btn-sm" onclick={flip} disabled={!flipTarget}>Flip</button>
      </div>
    </div>

    <div class="tool">
      <b class="small">Stick a wire</b>
      <div class="row">
        <select
          value={stickChoice?.port ?? ''}
          onchange={(e) => (stickPort = e.currentTarget.value)}
          aria-label="Wire to break"
          disabled={!wires.length}
        >
          {#each wires as w (w.port)}<option value={w.port}>{w.name}</option>{/each}
        </select>
        {#if stickBits.length > 1}
          <select bind:value={stickBit} aria-label="Bit">
            {#each stickBits as b (b)}
              <option value={b}>{stickChoice ? bitName(stickChoice.kind, stickChoice.width, b) : b}</option>
            {/each}
          </select>
        {/if}
        <select bind:value={stickLevel} aria-label="Stuck at">
          <option value={1}>at 1</option>
          <option value={0}>at 0</option>
        </select>
        <button class="btn btn-sm btn-danger" onclick={stick} disabled={!stickChoice}>Stick</button>
      </div>
    </div>

    {#if clocks.length}
      <div class="tool">
        <button class="btn btn-sm" onclick={overclock}>
          <Icon name="clock" size={16} /> Overclock
        </button>
        <span class="muted small">Runs the clock at 4 MHz: faster than the parts can switch.</span>
      </div>
    {/if}
  </section>
</div>

<style>
  .problems-panel {
    height: 100%;
    overflow: auto;
    display: grid;
    grid-template-columns: minmax(280px, 1.4fr) minmax(240px, 1fr) minmax(260px, 1fr);
  }
  section {
    padding: 8px 10px;
    border-right: 2px solid var(--c0);
    min-width: 0;
    overflow: auto;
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
  h3.sub {
    margin-top: 14px;
  }
  .fixall {
    margin-left: auto;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .item {
    display: flex;
    gap: 8px;
    width: 100%;
    text-align: left;
    padding: 6px 4px;
    background: transparent;
    border: 0;
    border-bottom: 1px solid var(--c2);
    color: var(--ui-text);
    font: inherit;
    font-size: 16px;
    cursor: pointer;
  }
  .item:hover {
    background: var(--ui-panel-hi);
  }
  .dot {
    flex: none;
    width: 10px;
    height: 10px;
    margin-top: 5px;
    background: var(--ui-info);
  }
  .error .dot {
    background: var(--ui-danger);
  }
  .warning .dot {
    background: var(--ui-warn);
  }
  .txt {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .fix {
    color: var(--ui-ok);
  }
  .seen {
    font-size: 14px;
  }
  .ok {
    display: flex;
    gap: 6px;
    align-items: flex-start;
    color: var(--ui-ok);
    font-size: 16px;
  }
  .faults li {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 0;
    border-bottom: 1px solid var(--c2);
    font-size: 16px;
    color: var(--ui-warn);
  }
  .faults li span {
    flex: 1;
    color: var(--ui-text);
  }
  .tips li {
    margin: 4px 0;
  }
  .tool {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding: 6px 0;
    border-bottom: 1px solid var(--c2);
  }
  .tool:last-child {
    border-bottom: 0;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    width: 100%;
  }
  .row select,
  .row input {
    font-size: 16px;
    min-height: 28px;
    max-width: 180px;
  }
  .addr {
    width: 70px;
  }
  .small {
    font-size: 15px;
  }
  @media (max-width: 900px) {
    .problems-panel {
      grid-template-columns: 1fr;
    }
    section {
      border-right: 0;
      border-bottom: 2px solid var(--c0);
    }
  }
</style>
