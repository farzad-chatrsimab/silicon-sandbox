<script lang="ts">
  import { tick } from 'svelte';
  import {
    alu,
    ALU_DOCS,
    ALU_OPS,
    caption,
    FLAG_C,
    FLAG_N,
    FLAG_Z,
    formatInstruction,
    formatStep,
    opcodeTable,
    SIG,
    SIGNAL_DOCS,
    SIGNALS,
    type CpuRegister,
    type CpuView,
    type MicroStep,
    type Signal,
  } from '../../engine';
  import Icon from '../components/Icon.svelte';
  import { fmt, fmtHz, fmtPrefixed, parseByte } from '../format';
  import { settings } from '../state/settings.svelte';
  import { sim } from '../state/sim.svelte';
  import { toast } from '../state/toast.svelte';
  import { zoom, type Lens } from '../state/zoom.svelte';

  /**
   * Inside the CPU: its registers around the internal bus, the ALU, the way out to memory,
   * and the control unit stepping through microcode. Whatever the last micro-step used
   * lights up: who drove the bus (→) and who latched from it (←).
   */
  let { lens }: { lens: Lens } = $props();

  const cpu = $derived.by((): CpuView | null => {
    const v = lens.part ? sim.views[lens.part] : undefined;
    return v?.kind === 'cpu' ? v : null;
  });
  const nf = $derived(settings.data.numberFormat);
  const last = $derived(cpu?.last ?? null);
  /** Signals of the last micro-step that actually did something. */
  const mask = $derived(last && !last.skipped && !last.waiting ? last.mask : 0);
  const on = (s: Signal | undefined) => !!s && (mask & SIG[s]) !== 0;
  const mc = $derived(sim.microcode(lens.part ?? ''));

  interface Reg {
    reg: CpuRegister;
    name: string;
    out?: Signal;
    in?: Signal;
    /** Other signals that change it (counting, flags from the ALU). */
    also?: Signal[];
    doc: string;
    side: 'left' | 'right';
    row: number;
  }

  const REGS: Reg[] = [
    {
      reg: 'pc',
      name: 'PC',
      out: 'PCO',
      in: 'PCI',
      also: ['PC+'],
      doc: 'Program counter: where the next byte of program is',
      side: 'left',
      row: 1,
    },
    {
      reg: 'sp',
      name: 'SP',
      out: 'SPO',
      in: 'SPI',
      also: ['SP+', 'SP-'],
      doc: 'Stack pointer: the top of the stack in RAM',
      side: 'left',
      row: 2,
    },
    {
      reg: 'mar',
      name: 'MAR',
      in: 'MARI',
      doc: 'Memory address register: it drives the address bus',
      side: 'left',
      row: 3,
    },
    {
      reg: 'ir',
      name: 'IR',
      in: 'II',
      doc: 'Instruction register: the opcode being run',
      side: 'left',
      row: 4,
    },
    {
      reg: 'a',
      name: 'A',
      out: 'AO',
      in: 'AI',
      doc: 'Accumulator: the ALU’s first input, and where results land',
      side: 'right',
      row: 1,
    },
    { reg: 'b', name: 'B', out: 'BO', in: 'BI', doc: 'A second register for the ALU', side: 'right', row: 2 },
    {
      reg: 'opr',
      name: 'OPR',
      out: 'OPO',
      in: 'OPI',
      doc: 'Operand register: the byte after the opcode',
      side: 'right',
      row: 3,
    },
    {
      reg: 'flags',
      name: 'FLAGS',
      out: 'FO',
      in: 'FI',
      also: ['FU'],
      doc: 'Flags: Z (zero), C (carry), N (negative)',
      side: 'right',
      row: 4,
    },
  ];

  const value = (r: CpuRegister) => (cpu ? cpu[r] : 0);
  const busValue = $derived(last && mask ? last.bus : (cpu?.bus ?? 0));
  const busDriven = $derived(
    (['AO', 'BO', 'PCO', 'SPO', 'OPO', 'FO', 'ALUO', 'MEMO', 'IOO', 'VECO'] as Signal[]).some((s) => on(s)),
  );

  /** Memory or a port drove the bus (a read), or latched from it (a write). */
  const memOut = $derived(on('MEMO') || on('IOO') || on('VECO'));
  const memIn = $derived(on('MEMI') || on('IOI'));

  // ------------------------------------------------------------ ALU

  const aluOp = $derived(ALU_OPS[last?.alu ?? 0] ?? 'PASS');
  const aluSrc = $derived(last?.src === 1 ? 'opr' : 'b');
  const aluY = $derived(cpu ? cpu[aluSrc] : 0);
  const aluOut = $derived(cpu ? alu(aluOp, cpu.a, aluY, cpu.flags & FLAG_C ? 1 : 0) : { value: 0, flags: 0 });

  // ------------------------------------------------------------ control unit

  const routine = $derived.by(() => {
    if (!cpu) return null;
    const phase = last ? last.phase : cpu.phase;
    if (phase === 0) return { title: 'Fetch', steps: mc.fetch, phase };
    if (phase === 2) return { title: 'Interrupt', steps: mc.interrupt, phase };
    const ir = last ? last.ir : cpu.ir;
    const def = opcodeTable(mc)[ir];
    return {
      title: def ? `${formatInstruction(def)}: ${def.summary}` : `Unknown opcode ${fmtPrefixed(ir, 'hex')}`,
      steps: def?.steps ?? [],
      phase,
    };
  });

  /** Is this step of the routine the one that just ran, or the one that runs next? */
  function stepState(i: number): 'ran' | 'next' | '' {
    if (!cpu || !routine) return '';
    if (last && last.phase === routine.phase && last.step === i) return 'ran';
    if (cpu.phase === routine.phase && cpu.step === i) return 'next';
    return '';
  }

  const stepText = (s: MicroStep) => formatStep(s) || '(nothing)';
  const said = $derived(cpu ? caption(cpu, mc) : null);

  // ------------------------------------------------------------ editing registers

  let editing = $state<CpuRegister | null>(null);
  let editBox: HTMLInputElement | undefined = $state();

  async function startEdit(r: CpuRegister): Promise<void> {
    if (sim.running) {
      toast('Pause the machine to change a register.', 'info');
      return;
    }
    editing = r;
    await tick();
    editBox?.select();
  }

  function commit(r: CpuRegister, text: string): void {
    editing = null;
    if (!lens.part) return;
    const v = parseByte(text, nf);
    if (v === null) {
      toast(`“${text}” isn’t a byte (0–255, or 0x00–0xFF).`, 'warn');
      return;
    }
    if (v !== value(r)) sim.setRegister(lens.part, r, v);
  }

  function editKey(e: KeyboardEvent, r: CpuRegister): void {
    if (e.key === 'Enter') commit(r, (e.currentTarget as HTMLInputElement).value);
    else if (e.key === 'Escape') {
      e.stopPropagation();
      editing = null;
    }
  }

  const FLAG_BITS = [
    { bit: FLAG_Z, name: 'Z', doc: 'Zero: the last result was 0' },
    { bit: FLAG_C, name: 'C', doc: 'Carry: the last sum carried out (or a subtraction borrowed)' },
    { bit: FLAG_N, name: 'N', doc: 'Negative: the top bit of the last result was 1' },
  ];
</script>

<div class="lens cpu-inside">
  {#if !cpu}
    <div class="nothing">
      <p class="big">Nothing to show yet</p>
      <p>
        {lens.part
          ? 'This CPU isn’t running: check that it has power and a clock, then press Run or Step.'
          : 'No copy of this chip is on the board, so its CPU never runs.'}
      </p>
    </div>
  {:else}
    <div class="status">
      <span class="phase p{cpu.phase}">
        {cpu.halted ? 'Halted' : cpu.phase === 0 ? 'Fetching' : cpu.phase === 2 ? 'Interrupt' : 'Executing'}
      </span>
      <span class="muted">
        {cpu.instructions} instructions · {cpu.cycles} cycles{cpu.hz ? ` · ${fmtHz(cpu.hz)}` : ''}
      </span>
      {#if !cpu.powered}<span class="warn">No power!</span>{/if}
    </div>

    <div class="datapath" aria-label="Datapath">
      <div class="bus" class:active={busDriven} style:grid-row="1 / span 5">
        <span class="bus-label">BUS</span>
        <span class="bus-value mono">{fmt(busValue, nf)}</span>
      </div>

      {#each REGS as r (r.reg)}
        {@const out = on(r.out)}
        {@const inn = on(r.in)}
        {@const busy = out || inn || (r.also ?? []).some((s) => on(s))}
        <div
          class="reg {r.side}"
          class:busy
          style:grid-row={r.row}
          style:grid-column={r.side === 'left' ? 1 : 5}
          title={r.doc}
        >
          <span class="rname">{r.name}</span>
          {#if editing === r.reg}
            <input
              class="rval mono"
              bind:this={editBox}
              value={fmt(value(r.reg), nf)}
              aria-label="New value for {r.name}"
              onkeydown={(e) => editKey(e, r.reg)}
              onblur={(e) => editing === r.reg && commit(r.reg, e.currentTarget.value)}
            />
          {:else}
            <button
              class="rval mono"
              title="Change {r.name} (while paused)"
              aria-label="{r.name} is {fmtPrefixed(value(r.reg), nf)}. Change it"
              onclick={() => void startEdit(r.reg)}
            >
              {fmt(value(r.reg), nf)}
            </button>
          {/if}
          {#if r.reg === 'flags'}
            <span class="flags">
              {#each FLAG_BITS as f (f.name)}
                <span class="flag" class:set={(cpu.flags & f.bit) !== 0} title={f.doc}>{f.name}</span>
              {/each}
            </span>
          {:else if r.reg === 'ir'}
            {@const def = opcodeTable(mc)[cpu.ir]}
            <span class="rnote">{def ? def.syntax.toUpperCase() : '???'}</span>
          {:else if r.reg === 'mar'}
            <span class="rnote addr">→ address bus</span>
          {:else}
            <span class="rnote muted">{fmt(value(r.reg), nf === 'bin' ? 'dec' : 'bin')}</span>
          {/if}
          {#each r.also ?? [] as s (s)}
            {#if on(s)}<span class="tag also" title={SIGNAL_DOCS[s]}>{s}</span>{/if}
          {/each}
        </div>
        <div
          class="stub {r.side}"
          class:out
          class:in={inn}
          style:grid-row={r.row}
          style:grid-column={r.side === 'left' ? 2 : 4}
          aria-hidden="true"
        >
          {#if out}<span class="sig">{r.out}</span>{:else if inn}<span class="sig">{r.in}</span>{/if}
        </div>
      {/each}

      <!-- Memory and I/O: the CPU's way to the outside world. -->
      <div class="reg left mem" class:busy={memOut || memIn} style:grid-row="5" style:grid-column="1">
        <span class="rname">MEMORY &amp; I/O</span>
        <span class="rnote addr mono">address {fmtPrefixed(cpu.mar, nf)}</span>
        <span class="rnote">
          {#if on('MEMO')}read from memory
          {:else if on('MEMI')}written to memory
          {:else if on('IOO')}read from a port
          {:else if on('IOI')}written to a port
          {:else if on('VECO')}interrupt vector
          {:else}idle{/if}
        </span>
      </div>
      <div
        class="stub left"
        class:out={memOut}
        class:in={memIn}
        style:grid-row="5"
        style:grid-column="2"
        aria-hidden="true"
      ></div>

      <!-- The ALU: always computing A op Y; ALUO puts its answer on the bus. -->
      <button
        class="alu"
        class:busy={on('ALUO') || on('FU')}
        style:grid-row="5"
        style:grid-column="5"
        title="Look inside the ALU: its gates"
        onclick={() => zoom.openAlu()}
      >
        <span class="alu-op">{aluOp}</span>
        <span class="mono small">A {aluSrc === 'opr' ? 'OPR' : 'B'} → {fmt(aluOut.value, nf)}</span>
        <span class="muted small">{ALU_DOCS[aluOp]}</span>
        <span class="dive"><Icon name="dive" size={16} /> gates</span>
      </button>
      <div
        class="stub right"
        class:out={on('ALUO')}
        style:grid-row="5"
        style:grid-column="4"
        aria-hidden="true"
      >
        {#if on('ALUO')}<span class="sig">ALUO</span>{/if}
      </div>
    </div>

    <section class="control" aria-label="Control unit">
      <h3>Control unit</h3>
      {#if said}
        <p class="said"><b>{said.where}.</b> {said.text}</p>
      {/if}
      {#if routine}
        <p class="routine">{routine.title}</p>
        <ol class="steps">
          {#each routine.steps as s, i (i)}
            {@const st = stepState(i)}
            <li class={st}>
              <span class="n">{st === 'next' ? '▶' : i + 1}</span>
              <span class="mono">{stepText(s)}</span>
            </li>
          {/each}
        </ol>
      {/if}
      <div class="signals" aria-label="Control signals">
        {#each SIGNALS as s (s)}
          <span class="signal" class:lit={on(s)} title="{s}: {SIGNAL_DOCS[s]}">{s}</span>
        {/each}
      </div>
    </section>
  {/if}
</div>

<style>
  .lens {
    height: 100%;
    overflow: auto;
    padding: 12px 16px 24px;
    background: var(--ui-board);
    color: var(--ui-text);
  }
  .nothing {
    max-width: 460px;
    margin: 12vh auto 0;
    text-align: center;
  }
  .big {
    font-family: var(--font-head);
    font-size: 12px;
    color: var(--ui-accent);
  }
  .status {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: center;
    margin-bottom: 10px;
  }
  .phase {
    font-family: var(--font-head);
    font-size: 10px;
    padding: 3px 6px;
    background: var(--c0);
    border: 2px solid var(--c12);
  }
  .phase.p1 {
    border-color: var(--c8);
  }
  .phase.p2 {
    border-color: var(--c14);
  }
  .warn {
    color: var(--ui-warn);
  }
  .datapath {
    display: grid;
    grid-template-columns: minmax(150px, 1fr) 56px 64px 56px minmax(150px, 1fr);
    grid-template-rows: repeat(5, minmax(64px, auto));
    row-gap: 10px;
    max-width: 860px;
    margin: 0 auto;
  }
  .bus {
    grid-column: 3;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    padding-top: 6px;
    background: repeating-linear-gradient(90deg, var(--c9) 0 4px, var(--c10) 4px 8px);
    border: 2px solid var(--c0);
    opacity: 0.55;
  }
  .bus.active {
    opacity: 1;
    box-shadow: 0 0 0 2px var(--c9);
  }
  .bus-label,
  .bus-value {
    background: var(--c0);
    color: var(--c9);
    padding: 1px 4px;
    font-size: 15px;
  }
  .bus-label {
    font-family: var(--font-head);
    font-size: 8px;
  }
  .reg {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 6px 8px;
    background: var(--c1);
    border: 2px solid var(--c0);
    box-shadow: inset 0 0 0 2px var(--c2);
  }
  .reg.busy {
    box-shadow:
      inset 0 0 0 2px var(--c9),
      3px 3px 0 0 rgb(0 0 0 / 0.35);
  }
  .rname {
    font-family: var(--font-head);
    font-size: 9px;
    color: var(--ui-accent);
  }
  .rval {
    align-self: flex-start;
    min-width: 64px;
    padding: 1px 6px;
    font-size: 22px;
    text-align: left;
    background: var(--c0);
    color: var(--c8);
    border: 0;
    cursor: text;
  }
  input.rval {
    width: 110px;
  }
  .rnote {
    font-size: 15px;
  }
  .rnote.addr {
    color: var(--c12);
  }
  .flags {
    display: flex;
    gap: 4px;
  }
  .flag {
    padding: 0 5px;
    background: var(--c0);
    color: var(--c3);
    font-family: var(--font-mono);
  }
  .flag.set {
    color: var(--c0);
    background: var(--c8);
  }
  .tag {
    position: absolute;
    top: 4px;
    right: 6px;
    font-size: 13px;
    padding: 0 4px;
    background: var(--c9);
    color: var(--c0);
  }
  .stub {
    position: relative;
    align-self: center;
    height: 4px;
    background: var(--c3);
  }
  .stub.out,
  .stub.in {
    height: 6px;
    background: var(--c9);
  }
  .sig {
    position: absolute;
    top: -20px;
    left: 50%;
    transform: translateX(-50%);
    font-size: 13px;
    color: var(--c9);
    white-space: nowrap;
  }
  /* Arrow heads: toward the bus when driving it, toward the register when latching. */
  .stub.out::after,
  .stub.in::after {
    content: '';
    position: absolute;
    top: -6px;
    border: 9px solid transparent;
    border-top-width: 9px;
    border-bottom-width: 9px;
  }
  .stub.left.out::after,
  .stub.right.in::after {
    right: -4px;
    border-left: 10px solid var(--c9);
    border-right-width: 0;
  }
  .stub.left.in::after,
  .stub.right.out::after {
    left: -4px;
    border-right: 10px solid var(--c9);
    border-left-width: 0;
  }
  .alu {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    padding: 8px 10px 8px;
    background: var(--c1);
    color: var(--ui-text);
    border: 2px solid var(--c0);
    box-shadow: inset 0 0 0 2px var(--c13);
    clip-path: polygon(0 0, 100% 0, 100% 100%, 62% 100%, 50% 82%, 38% 100%, 0 100%);
    cursor: zoom-in;
    font-family: var(--font-body);
  }
  .alu.busy {
    box-shadow: inset 0 0 0 2px var(--c9);
  }
  .alu:hover,
  .alu:focus-visible {
    background: var(--c2);
  }
  .alu-op {
    font-family: var(--font-head);
    font-size: 11px;
    color: var(--ui-accent);
  }
  .alu .dive {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 14px;
    color: var(--ui-text-dim);
  }
  .small {
    font-size: 14px;
  }
  .control {
    max-width: 860px;
    margin: 18px auto 0;
    padding: 10px 12px;
    background: var(--c1);
    border: 2px solid var(--c0);
  }
  .control h3 {
    margin: 0 0 6px;
    font-size: 10px;
    color: var(--ui-accent);
  }
  .said {
    margin: 0 0 8px;
  }
  .routine {
    margin: 0 0 4px;
    color: var(--ui-text-dim);
  }
  .steps {
    list-style: none;
    margin: 0 0 10px;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .steps li {
    display: flex;
    gap: 8px;
    padding: 1px 6px;
    font-size: 16px;
  }
  .steps li.ran {
    background: var(--ui-select);
  }
  .steps li.next {
    outline: 1px dashed var(--ui-accent);
  }
  .steps .n {
    width: 18px;
    color: var(--ui-text-dim);
  }
  .signals {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
  }
  .signal {
    font-family: var(--font-mono);
    font-size: 14px;
    padding: 0 4px;
    background: var(--c0);
    color: var(--c3);
  }
  .signal.lit {
    background: var(--c9);
    color: var(--c0);
  }
  @media (max-width: 720px) {
    .datapath {
      grid-template-columns: minmax(110px, 1fr) 24px 40px 24px minmax(110px, 1fr);
    }
    .sig {
      display: none;
    }
  }
</style>
