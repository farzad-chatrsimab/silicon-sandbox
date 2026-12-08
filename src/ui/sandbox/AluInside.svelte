<script lang="ts">
  import { untrack } from 'svelte';
  import { ALU_DOCS, ALU_OPS, FLAG_C, type AluOp, type CpuView } from '../../engine';
  import { fmt, fmtPrefixed } from '../format';
  import { settings } from '../state/settings.svelte';
  import { sim } from '../state/sim.svelte';
  import type { Lens } from '../state/zoom.svelte';
  import { traceAlu, type AdderBit } from './aluGates';

  /**
   * The logic view of the ALU: an 8-bit ripple-carry adder (and the gates for AND, OR,
   * XOR, NOT and the shifts) drawn wire by wire. When the inputs change, the carry ripples
   * from bit 0 to bit 7, one stage at a time; slow the machine down to watch it crawl.
   */
  let { lens }: { lens: Lens } = $props();

  const cpu = $derived.by((): CpuView | null => {
    const v = lens.part ? sim.views[lens.part] : undefined;
    return v?.kind === 'cpu' ? v : null;
  });
  const nf = $derived(settings.data.numberFormat);

  /** Your own numbers instead of the CPU's (to experiment while it is paused). */
  let own = $state<{ op: AluOp; a: number; y: number; c: number } | null>(null);

  const live = $derived.by(() => {
    const last = cpu?.last;
    const op = ALU_OPS[last?.alu ?? 1] ?? 'ADD';
    const src: 'b' | 'opr' = last?.src === 1 ? 'opr' : 'b';
    return {
      op,
      a: cpu?.a ?? 0,
      y: cpu ? cpu[src] : 0,
      c: cpu && cpu.flags & FLAG_C ? 1 : 0,
      src: src === 'opr' ? 'OPR' : 'B',
    };
  });
  const input = $derived(own ?? live);
  const trace = $derived(traceAlu(input.op, input.a, input.y, input.c));

  // ------------------------------------------------------------ the ripple

  /** How many adder stages have settled since the inputs last changed (8 = all). */
  let settled = $state(8);
  let lastKey = '';
  let timer: ReturnType<typeof setInterval> | undefined;
  $effect(() => {
    const key = `${trace.op}|${trace.a}|${trace.y}|${trace.cin}`;
    untrack(() => {
      if (key === lastKey) return;
      const first = lastKey === '';
      lastKey = key;
      clearInterval(timer);
      if (first || trace.family !== 'adder' || settings.reducedMotion) {
        settled = 8;
        return;
      }
      settled = 0;
      // Two gate delays (AND, OR) per stage; at slow-motion speeds that becomes visible.
      const speed = sim.speed > 0 ? sim.speed : 1;
      const ms = Math.min(600, Math.max(70, (4e-9 / speed) * 1000));
      timer = setInterval(() => {
        settled++;
        if (settled >= 8) clearInterval(timer);
      }, ms);
    });
  });
  $effect(() => () => clearInterval(timer));

  // ------------------------------------------------------------ drawing

  const W = 120;
  const X0 = 64;
  const WIDTH = X0 + 8 * W + 72;
  const HEIGHT = 300;
  const col = (i: number) => X0 + (7 - i) * W;

  /** CSS class for a wire carrying `v`; unknown while the carry is still on its way. */
  const wire = (v: number, known = true) => (known ? (v ? 'w1' : 'w0') : 'wx');
  const pts = (x0: number, list: [number, number][]) => list.map(([x, y]) => `${x0 + x},${y}`).join(' ');

  const AND = (x: number, y: number) => `M${x} ${y}h24v10a12 12 0 0 1 -24 0z`;
  const OR = (x: number, y: number) => `M${x} ${y}q12 6 24 0q0 14 -12 22q-12 -8 -12 -22z`;
  const XOR_ARC = (x: number, y: number) => `M${x} ${y - 4}q12 6 24 0`;
  const NOT = (x: number, y: number) => `M${x} ${y}h24l-12 16z`;

  const bitOf = (v: number, i: number) => (v >> i) & 1;
  const BITS = [7, 6, 5, 4, 3, 2, 1, 0];

  function adderKnown(i: number): { cin: boolean; cout: boolean } {
    return { cin: i <= settled, cout: i < settled };
  }

  const resultKnown = (i: number) => trace.family !== 'adder' || i <= settled;
  const carryKnown = $derived(trace.family !== 'adder' || settled >= 8);

  // ------------------------------------------------------------ trying your own

  function toggleBit(which: 'a' | 'y', i: number): void {
    const base = own ?? { op: live.op, a: live.a, y: live.y, c: live.c };
    own = { ...base, [which]: base[which] ^ (1 << i) };
  }

  function setOp(op: AluOp): void {
    const base = own ?? { op: live.op, a: live.a, y: live.y, c: live.c };
    own = { ...base, op };
  }

  function toggleCarry(): void {
    const base = own ?? { op: live.op, a: live.a, y: live.y, c: live.c };
    own = { ...base, c: base.c ? 0 : 1 };
  }

  /** Enter or Space on a lamp flips it, like a click. */
  function lampKey(e: KeyboardEvent, run: () => void): void {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    run();
  }

  const yName = $derived(
    trace.constant ? `the constant ${fmtPrefixed(trace.y, 'hex')}` : own ? 'Y' : `Y (from ${live.src})`,
  );
</script>

<div class="lens alu-inside">
  <div class="sum">
    <span class="mono big">{fmt(trace.a, nf)}</span>
    <label class="op">
      <span class="sr-only">Operation</span>
      <select value={trace.op} onchange={(e) => setOp(e.currentTarget.value as AluOp)}>
        {#each ALU_OPS as op (op)}<option value={op}>{op}</option>{/each}
      </select>
    </label>
    {#if trace.family !== 'shift' && trace.op !== 'NOT'}
      <span class="mono big">{fmt(trace.y, nf)}</span>
    {/if}
    <span class="eq">=</span>
    <span class="mono big result" class:unsettled={!carryKnown}>{fmt(trace.value, nf)}</span>
    <span class="muted">{ALU_DOCS[trace.op]}</span>
  </div>
  <p class="mode">
    {#if own}
      Your own numbers: click the A and Y lamps to flip bits.
      <button class="btn btn-sm" onclick={() => (own = null)}>Follow the CPU again</button>
    {:else if cpu}
      Following the CPU: A {trace.op}
      {yName}, as the last micro-step set it up. Click a lamp to try your own numbers.
    {:else}
      Nothing is running here: click the lamps to try the gates yourself.
    {/if}
  </p>

  <div class="schematic">
    <svg
      viewBox="0 0 {WIDTH} {HEIGHT}"
      width={WIDTH}
      role="img"
      aria-label="The ALU's gates, bit 7 on the left"
    >
      <!-- Row labels -->
      <text class="lbl" x={X0 - 40} y="30">A</text>
      <text class="lbl" x={X0 - 40} y="48">Y</text>
      <text class="lbl" x={X0 - 52} y="274">OUT</text>

      {#each BITS as i (i)}
        {@const x0 = col(i)}
        {@const a = bitOf(trace.a, i)}
        {@const y = bitOf(trace.y, i)}
        <text class="lbl bitno" x={x0 + 60} y="12">bit {i}</text>

        {#if trace.family === 'adder'}
          {@const b = trace.bits[i] as AdderBit}
          {@const k = adderKnown(i)}
          <!-- inputs: A straight down to both half-adder gates -->
          <polyline
            class={wire(a)}
            points={pts(x0, [
              [18, 33],
              [18, 110],
            ])}
          />
          <polyline
            class={wire(a)}
            points={pts(x0, [
              [18, 100],
              [54, 100],
              [54, 110],
            ])}
          />
          <circle class="dot {wire(a)}" cx={x0 + 18} cy="100" r="2.5" />
          <!-- Y through the inverter (XOR with the invert line) -->
          <polyline
            class={wire(y)}
            points={pts(x0, [
              [60, 51],
              [60, 66],
            ])}
          />
          <polyline
            class={wire(trace.invert ? 1 : 0)}
            points={pts(x0, [
              [72, 56],
              [72, 66],
            ])}
          />
          <circle class="dot {wire(trace.invert ? 1 : 0)}" cx={x0 + 72} cy="56" r="2.5" />
          <path class="gate" d={OR(x0 + 54, 66)} />
          <path class="gate arc" d={XOR_ARC(x0 + 54, 66)} />
          <polyline
            class={wire(b.y)}
            points={pts(x0, [
              [66, 88],
              [66, 110],
            ])}
          />
          <polyline
            class={wire(b.y)}
            points={pts(x0, [
              [66, 104],
              [30, 104],
              [30, 110],
            ])}
          />
          <circle class="dot {wire(b.y)}" cx={x0 + 66} cy="104" r="2.5" />
          <!-- half adder: P = A xor Y, G = A and Y -->
          <path class="gate" d={OR(x0 + 12, 110)} />
          <path class="gate arc" d={XOR_ARC(x0 + 12, 110)} />
          <path class="gate" d={AND(x0 + 48, 110)} />
          <polyline
            class={wire(b.p)}
            points={pts(x0, [
              [24, 132],
              [24, 142],
              [18, 142],
              [18, 160],
            ])}
          />
          <polyline
            class={wire(b.p)}
            points={pts(x0, [
              [24, 142],
              [54, 142],
              [54, 160],
            ])}
          />
          <circle class="dot {wire(b.p)}" cx={x0 + 24} cy="142" r="2.5" />
          <!-- carry in from the bit to the right -->
          <polyline
            class={wire(b.cin, k.cin)}
            points={pts(x0, [
              [W, 150],
              [30, 150],
              [30, 160],
            ])}
          />
          <polyline
            class={wire(b.cin, k.cin)}
            points={pts(x0, [
              [66, 150],
              [66, 160],
            ])}
          />
          <circle class="dot {wire(b.cin, k.cin)}" cx={x0 + 66} cy="150" r="2.5" />
          <!-- second half adder: S = P xor Cin, T = P and Cin -->
          <path class="gate" d={OR(x0 + 12, 160)} />
          <path class="gate arc" d={XOR_ARC(x0 + 12, 160)} />
          <path class="gate" d={AND(x0 + 48, 160)} />
          <!-- carry out = G or T -->
          <polyline
            class={wire(b.g)}
            points={pts(x0, [
              [60, 132],
              [60, 138],
              [90, 138],
              [90, 196],
            ])}
          />
          <polyline
            class={wire(b.t, k.cin)}
            points={pts(x0, [
              [60, 182],
              [60, 190],
              [102, 190],
              [102, 196],
            ])}
          />
          <path class="gate" d={OR(x0 + 84, 196)} />
          <polyline
            class={wire(b.cout, k.cout)}
            points={pts(x0, [
              [96, 218],
              [96, 236],
              [0, 236],
              [0, 150],
            ])}
          />
          <!-- the sum bit -->
          <polyline
            class={wire(b.s, k.cin)}
            points={pts(x0, [
              [24, 182],
              [24, 262],
            ])}
          />
        {:else if trace.family === 'bitwise'}
          {#if trace.gate === 'NOT'}
            <polyline
              class={wire(a)}
              points={pts(x0, [
                [18, 33],
                [18, 96],
                [24, 96],
                [24, 110],
              ])}
            />
            <path class="gate" d={NOT(x0 + 12, 110)} />
            <circle class="gate" cx={x0 + 24} cy="129" r="3" />
          {:else}
            <polyline
              class={wire(a)}
              points={pts(x0, [
                [18, 33],
                [18, 110],
              ])}
            />
            <polyline
              class={wire(y)}
              points={pts(x0, [
                [60, 51],
                [60, 96],
                [30, 96],
                [30, 110],
              ])}
            />
            <path class="gate" d={trace.gate === 'AND' ? AND(x0 + 12, 110) : OR(x0 + 12, 110)} />
            {#if trace.gate === 'XOR'}<path class="gate arc" d={XOR_ARC(x0 + 12, 110)} />{/if}
          {/if}
          <polyline
            class={wire(bitOf(trace.value, i))}
            points={pts(x0, [
              [24, 133],
              [24, 262],
            ])}
          />
        {:else if trace.family === 'shift'}
          {@const from = trace.shift?.dir === 'left' ? i - 1 : i + 1}
          {#if from >= 0 && from <= 7}
            <polyline
              class={wire(bitOf(trace.a, from))}
              points={pts(x0, [
                [18 + (i - from) * W, 33],
                [18 + (i - from) * W, 120],
                [24, 210],
                [24, 262],
              ])}
            />
          {/if}
        {:else}
          <polyline
            class={wire(y)}
            points={pts(x0, [
              [60, 51],
              [60, 200],
              [24, 236],
              [24, 262],
            ])}
          />
        {/if}

        <!-- input lamps (click to try your own numbers) -->
        <g
          class="lamp"
          role="button"
          tabindex="0"
          aria-label="A bit {i} is {a}. Flip it"
          onclick={() => toggleBit('a', i)}
          onkeydown={(e) => lampKey(e, () => toggleBit('a', i))}
        >
          <circle cx={x0 + 18} cy="26" r="7" class={a ? 'on' : 'off'} />
        </g>
        {#if trace.family !== 'shift' && !(trace.family === 'bitwise' && trace.gate === 'NOT')}
          <g
            class="lamp"
            class:fixed={trace.constant}
            role="button"
            tabindex={trace.constant ? -1 : 0}
            aria-label="Y bit {i} is {y}{trace.constant ? ' (fixed)' : '. Flip it'}"
            onclick={() => !trace.constant && toggleBit('y', i)}
            onkeydown={(e) => !trace.constant && lampKey(e, () => toggleBit('y', i))}
          >
            <circle cx={x0 + 60} cy="44" r="7" class={y ? 'on' : 'off'} />
          </g>
        {/if}
        <!-- result lamp -->
        <circle
          cx={x0 + 24}
          cy="272"
          r="9"
          class={resultKnown(i) ? (bitOf(trace.value, i) ? 'on' : 'off') : 'unknown'}
        />
        <text class="lbl small" x={x0 + 38} y="292">{resultKnown(i) ? bitOf(trace.value, i) : '?'}</text>
      {/each}

      <!-- the invert line, the carry into bit 0, the carry out of bit 7 -->
      {#if trace.family === 'adder'}
        <polyline class={wire(trace.invert ? 1 : 0)} points="{X0 - 6},56 {X0 + 8 * W + 8},56" />
        <text class="lbl small" x={X0 + 8 * W + 12} y="60">invert Y {trace.invert ? '1' : '0'}</text>
        <polyline class={wire(trace.cin)} points="{X0 + 8 * W + 40},150 {X0 + 8 * W},150" />
        <polyline class={wire(trace.bits[7]!.cout, settled >= 8)} points="{X0},236 {X0 - 28},236" />
      {:else if trace.family === 'shift'}
        {#if trace.shift?.dir === 'left'}
          <polyline
            class={wire(trace.cin)}
            points="{X0 + 8 * W + 40},150 {col(0) + 60},150 {col(0) + 24},210"
          />
          <polyline class={wire(trace.carry)} points="{col(7) + 18},33 {col(7) + 18},120 {X0 - 28},236" />
        {:else}
          <polyline class={wire(trace.cin)} points="{X0 - 28},150 {col(7) - 10},150 {col(7) + 24},210" />
          <polyline
            class={wire(trace.carry)}
            points="{col(0) + 18},33 {col(0) + 18},120 {X0 + 8 * W + 40},236"
          />
        {/if}
      {/if}
      {#if trace.family === 'adder' || trace.shift?.rotate}
        <g
          class="lamp"
          role="button"
          tabindex="0"
          aria-label="Carry in is {trace.cin}. Flip the carry flag"
          onclick={toggleCarry}
          onkeydown={(e) => lampKey(e, toggleCarry)}
        >
          <circle
            cx={trace.shift?.dir === 'right' ? X0 - 36 : X0 + 8 * W + 48}
            cy="150"
            r="7"
            class={trace.cin ? 'on' : 'off'}
          />
        </g>
        <text class="lbl small" x={trace.shift?.dir === 'right' ? X0 - 60 : X0 + 8 * W + 30} y="136">
          carry in
        </text>
      {/if}
      {#if trace.family === 'adder' || trace.family === 'shift'}
        {@const cx = trace.shift?.dir === 'right' ? X0 + 8 * W + 48 : X0 - 36}
        <circle {cx} cy="236" r="7" class={carryKnown ? (trace.carry ? 'on' : 'off') : 'unknown'} />
        <text class="lbl small" x={cx - 24} y="258">C flag</text>
      {/if}
    </svg>
  </div>

  <div class="flags">
    <div class="flag">
      <span class="lampbox {carryKnown ? (trace.value === 0 ? 'on' : 'off') : 'unknown'}"></span>
      <p><b>Z (zero)</b> is 1 when every output bit is 0: one NOR gate watches all eight.</p>
    </div>
    <div class="flag">
      <span class="lampbox {resultKnown(7) ? (trace.value & 0x80 ? 'on' : 'off') : 'unknown'}"></span>
      <p><b>N (negative)</b> is simply bit 7 of the output.</p>
    </div>
    <div class="flag">
      <span class="lampbox {carryKnown ? (trace.carry ? 'on' : 'off') : 'unknown'}"></span>
      <p>
        <b>C (carry)</b>
        {#if trace.family === 'adder'}
          {trace.borrow
            ? 'is the carry out of bit 7, inverted: subtracting borrowed when the adder did not carry.'
            : 'is the carry out of bit 7.'}
        {:else if trace.family === 'shift'}
          is the bit pushed out of the end.
        {:else}
          is cleared to 0.
        {/if}
      </p>
    </div>
  </div>
  {#if trace.family === 'adder'}
    <p class="muted note">
      Each column is a <b>full adder</b>: two XOR gates make the sum bit, two AND gates and an OR gate make
      the carry for the next column. The carry has to ripple through all eight, so the top bits are the last
      to be right. Subtracting adds the inverted Y plus one (two’s complement).
    </p>
  {/if}
</div>

<style>
  .lens {
    height: 100%;
    overflow: auto;
    padding: 12px 16px 24px;
    background: var(--ui-board);
  }
  .sum {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }
  .big {
    font-size: 26px;
    background: var(--c0);
    padding: 0 8px;
    color: var(--c8);
  }
  .result.unsettled {
    color: var(--c3);
  }
  .eq {
    font-size: 26px;
  }
  .op select {
    font-family: var(--font-head);
    font-size: 11px;
  }
  .mode {
    margin: 8px 0;
  }
  .schematic {
    overflow-x: auto;
    background: var(--c0);
    border: 2px solid var(--c1);
    padding: 6px;
  }
  svg {
    display: block;
    max-width: none;
    height: auto;
  }
  polyline {
    fill: none;
    stroke-width: 3;
    stroke-linejoin: miter;
  }
  .w0 {
    stroke: var(--c7);
    fill: var(--c7);
  }
  .w1 {
    stroke: var(--c8);
    fill: var(--c8);
  }
  .wx {
    stroke: var(--c3);
    fill: var(--c3);
    stroke-dasharray: 5 4;
  }
  circle.dot {
    stroke: none;
  }
  .gate {
    fill: var(--c1);
    stroke: var(--c5);
    stroke-width: 2;
  }
  .gate.arc {
    fill: none;
  }
  .lamp {
    cursor: pointer;
  }
  .lamp.fixed {
    cursor: default;
  }
  .lamp:focus-visible circle {
    stroke: var(--ui-accent);
    stroke-width: 3;
  }
  circle.on {
    fill: var(--c8);
    stroke: var(--c5);
    stroke-width: 2;
  }
  circle.off {
    fill: var(--c6);
    stroke: var(--c3);
    stroke-width: 2;
  }
  circle.unknown {
    fill: var(--c2);
    stroke: var(--c3);
    stroke-width: 2;
    stroke-dasharray: 3 3;
  }
  .lbl {
    fill: var(--c4);
    font-family: var(--font-mono);
    font-size: 15px;
  }
  .lbl.small {
    font-size: 13px;
  }
  .bitno {
    text-anchor: middle;
  }
  .flags {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 8px;
    margin-top: 10px;
  }
  .flag {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    padding: 6px 8px;
    background: var(--c1);
    border: 2px solid var(--c0);
  }
  .flag p {
    margin: 0;
    font-size: 15px;
  }
  .lampbox {
    flex: none;
    width: 16px;
    height: 16px;
    margin-top: 2px;
    border: 2px solid var(--c3);
    background: var(--c6);
  }
  .lampbox.on {
    background: var(--c8);
    border-color: var(--c5);
  }
  .lampbox.unknown {
    background: var(--c2);
    border-style: dashed;
  }
  .note {
    margin-top: 10px;
    font-size: 15px;
    max-width: 860px;
  }
</style>
