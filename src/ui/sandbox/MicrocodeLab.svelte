<script lang="ts">
  /**
   * The Microcode Lab: every instruction of a CPU is a short list of micro-steps, and each
   * step is a handful of control signals. Change them, or invent new instructions; Apply
   * hands the result to the CPU (and the assembler learns the new instructions at once).
   * Broken microcode is allowed: it's a great way to see why the real thing is the way it is.
   */
  import { sfx } from '../../audio/sfx';
  import {
    ALU_DOCS,
    ALU_OPS,
    CONDITIONS,
    DEFAULT_MICROCODE,
    DRIVER_SIGNALS,
    LATCH_SIGNALS,
    SIGNAL_DOCS,
    cloneMicrocode,
    formatSteps,
    instructionCycles,
    parseMicrocode,
    parseSteps,
    parseSyntax,
    serializeMicrocode,
    templateOperandKind,
    validateMicrocode,
    type AluOp,
    type AluSrc,
    type Condition,
    type InstructionDef,
    type Microcode,
    type MicroStep,
    type Signal,
  } from '../../engine';
  import Icon from '../components/Icon.svelte';
  import { hex2 } from '../format';
  import { SetProps } from '../state/commands';
  import { doc } from '../state/doc.svelte';
  import { lab } from '../state/lab.svelte';
  import { toast } from '../state/toast.svelte';

  const OTHER_SIGNALS: Signal[] = ['PC+', 'SP+', 'SP-', 'FU', 'HLT', 'END'];
  const DEFAULT_TEXT = serializeMicrocode(DEFAULT_MICROCODE);
  const OPERAND_NAMES = {
    none: 'no operand (1 byte)',
    imm: 'a number, #n (2 bytes)',
    addr: 'a memory address, a (2 bytes)',
    port: 'an I/O port, p (2 bytes)',
  } as const;

  let dialog: HTMLDialogElement;
  const part = $derived.by(() => {
    void doc.version;
    return lab.cpu ? (doc.target.parts.find((p) => p.id === lab.cpu && p.type === 'cpu') ?? null) : null;
  });
  const cpuName = $derived(part?.label || 'CPU');

  let mc = $state<Microcode>(cloneMicrocode(DEFAULT_MICROCODE));
  let loadErrors = $state<string[]>([]);
  let selected = $state<'fetch' | 'interrupt' | number>('fetch');
  let filter = $state('');
  let savedText = $state('');
  let leaving = $state(false);
  let openFor = '';

  // Open (or close) with the lab state; load the CPU's microcode when it opens.
  $effect(() => {
    const p = part;
    if (p && openFor !== p.id) {
      openFor = p.id;
      const text = typeof p.props.microcode === 'string' ? p.props.microcode : '';
      const r = parseMicrocode(text);
      mc = cloneMicrocode(r.mc);
      loadErrors = r.errors;
      savedText = serializeMicrocode(mc);
      selected = 'fetch';
      leaving = false;
      filter = '';
      if (!dialog.open) dialog.showModal();
    } else if (!p && dialog.open) {
      openFor = '';
      dialog.close();
    }
  });

  const text = $derived(serializeMicrocode(mc));
  const dirty = $derived(text !== savedText);
  const isDefault = $derived(text === DEFAULT_TEXT);
  const issues = $derived(validateMicrocode(mc));

  const list = $derived(
    mc.instructions
      .map((d, i) => ({ d, i }))
      .filter(({ d }) => {
        const f = filter.trim().toLowerCase();
        return (
          !f ||
          d.syntax.toLowerCase().includes(f) ||
          d.summary.toLowerCase().includes(f) ||
          hex2(d.opcode).toLowerCase() === f
        );
      })
      .sort((a, b) => a.d.opcode - b.d.opcode),
  );

  const def = $derived(typeof selected === 'number' ? mc.instructions[selected] : undefined);
  const steps = $derived(
    selected === 'fetch' ? mc.fetch : selected === 'interrupt' ? mc.interrupt : (def?.steps ?? []),
  );
  const issuesHere = $derived(
    issues.filter((i) => (typeof selected === 'number' ? i.opcode === def?.opcode : i.opcode === undefined)),
  );

  function setSteps(next: MicroStep[]): void {
    if (selected === 'fetch') mc.fetch = next;
    else if (selected === 'interrupt') mc.interrupt = next;
    else if (def) def.steps = next;
  }

  const cycles = (d: InstructionDef) => {
    const c = instructionCycles(mc, d);
    return c.min === c.max ? `${c.max}` : `${c.min}–${c.max}`;
  };

  // ------------------------------------------------------------ steps

  function toggle(step: MicroStep, s: Signal): void {
    const i = step.signals.indexOf(s);
    if (i >= 0) step.signals.splice(i, 1);
    else step.signals.push(s);
  }

  function addStep(at = steps.length): void {
    const next = [...steps];
    next.splice(at, 0, { signals: [] });
    setSteps(next);
  }

  function removeStep(i: number): void {
    setSteps(steps.filter((_, j) => j !== i));
  }

  function moveStep(i: number, by: -1 | 1): void {
    const j = i + by;
    if (j < 0 || j >= steps.length) return;
    const next = [...steps];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setSteps(next);
  }

  let stepsText = $state('');
  let stepsError = $state('');
  // The text form follows the step editor (unless you're typing in it).
  let typing = false;
  $effect(() => {
    const t = formatSteps(steps);
    if (!typing) {
      stepsText = t;
      stepsError = '';
    }
  });

  function applyText(): void {
    typing = false;
    const r = parseSteps(stepsText);
    if (r.errors.length) {
      stepsError = r.errors[0]!;
      return;
    }
    stepsError = '';
    setSteps(r.value);
  }

  // ------------------------------------------------------------ instructions

  function setOpcode(d: InstructionDef, raw: string): void {
    const v = parseInt(raw.replace(/^0x/i, ''), 16);
    if (Number.isInteger(v) && v >= 0 && v <= 255) d.opcode = v;
  }

  function setSyntax(d: InstructionDef, raw: string): void {
    d.syntax = raw.trim();
    d.mnemonic = (d.syntax.split(/\s+/)[0] ?? '').toUpperCase();
    const parsed = parseSyntax(d.syntax);
    if (!('error' in parsed)) d.operand = templateOperandKind(parsed.operand);
  }

  const syntaxError = $derived.by(() => {
    if (!def) return '';
    const p = parseSyntax(def.syntax);
    return 'error' in p ? p.error : '';
  });

  function freeOpcode(): number {
    const used = new Set(mc.instructions.map((d) => d.opcode));
    for (let op = 0x70; op < 0x100; op++) if (!used.has(op)) return op;
    for (let op = 0; op < 0x70; op++) if (!used.has(op)) return op;
    return 0xff;
  }

  function freeName(base: string): string {
    const names = new Set(mc.instructions.map((d) => d.mnemonic));
    for (let i = 1; i < 99; i++) if (!names.has(`${base}${i}`)) return `${base}${i}`;
    return base;
  }

  function addInstruction(copy?: InstructionDef): void {
    const opcode = freeOpcode();
    const d: InstructionDef = copy
      ? { ...JSON.parse(JSON.stringify(copy)), opcode }
      : {
          opcode,
          mnemonic: freeName('MY'),
          syntax: freeName('MY'),
          operand: 'none',
          summary: 'My own instruction.',
          steps: [{ signals: ['END'] }],
        };
    if (copy) {
      // Same pattern twice would confuse the assembler: give the copy its own name.
      const name = freeName(copy.mnemonic.slice(0, 4));
      d.syntax = copy.syntax.replace(/^\S+/, name);
      d.mnemonic = name;
    }
    mc.instructions.push(d);
    selected = mc.instructions.length - 1;
    sfx.play('place');
  }

  function removeInstruction(i: number): void {
    mc.instructions.splice(i, 1);
    selected = 'fetch';
    sfx.play('remove');
  }

  // ------------------------------------------------------------ apply / close

  function apply(): void {
    const p = part;
    if (!p) return;
    const next = isDefault ? '' : serializeMicrocode($state.snapshot(mc) as Microcode);
    const before = typeof p.props.microcode === 'string' ? p.props.microcode : '';
    if (next !== before) {
      doc.run(new SetProps(p.id, p.props, { ...p.props, microcode: next }, `Change ${cpuName}'s microcode`));
      doc.seal();
    }
    savedText = text;
    leaving = false;
    sfx.play('jingle');
    const errs = issues.filter((i) => i.severity === 'error').length;
    toast(
      errs
        ? `Applied, with ${errs} problem${errs > 1 ? 's' : ''}: expect the CPU to misbehave. That's allowed!`
        : `${cpuName} runs the new microcode now, and the assembler knows its instructions.`,
      errs ? 'warn' : 'ok',
      6000,
    );
  }

  function resetDefault(): void {
    mc = cloneMicrocode(DEFAULT_MICROCODE);
    selected = 'fetch';
    toast('Back to the default microcode. Press Apply to give it to the CPU.', 'info');
  }

  function close(): void {
    if (dirty && !leaving) {
      leaving = true;
      return;
    }
    leaving = false;
    lab.close();
  }

  function pickIssue(op: number | undefined): void {
    if (op === undefined) {
      selected = 'fetch';
      return;
    }
    const i = mc.instructions.findIndex((d) => d.opcode === op);
    if (i >= 0) selected = i;
  }

  const sigClass = (s: Signal) =>
    DRIVER_SIGNALS.includes(s)
      ? 'drv'
      : LATCH_SIGNALS.includes(s)
        ? 'lat'
        : s === 'END' || s === 'HLT'
          ? 'seq'
          : 'cnt';
</script>

<dialog
  bind:this={dialog}
  class="lab"
  aria-label="Microcode Lab"
  oncancel={(e) => {
    e.preventDefault();
    close();
  }}
>
  {#if part}
    <div class="frame">
      <header>
        <Icon name="chip" size={24} />
        <h2>Microcode Lab</h2>
        <span class="muted">{cpuName}</span>
        <input class="mcname" bind:value={mc.name} aria-label="Microcode name" maxlength="32" />
        <span class="grow"></span>
        <button
          class="btn btn-sm btn-ghost"
          onclick={resetDefault}
          disabled={isDefault}
          title="Start over from the SS-8's own microcode"
        >
          <Icon name="undo" size={16} /> Reset to default
        </button>
        <button class="btn btn-sm btn-primary" onclick={apply} disabled={!dirty}>
          <Icon name="check" size={16} /> Apply
        </button>
        <button class="btn btn-ghost btn-icon" aria-label="Close" onclick={close}>
          <Icon name="close" size={24} />
        </button>
      </header>
      {#if leaving}
        <div class="leave" role="alert">
          <span>Your changes aren't applied yet.</span>
          <button class="btn btn-sm btn-primary" onclick={() => (apply(), lab.close())}>
            Apply and close
          </button>
          <button class="btn btn-sm btn-danger" onclick={() => ((leaving = false), lab.close())}>
            Throw them away
          </button>
          <button class="btn btn-sm btn-ghost" onclick={() => (leaving = false)}>Keep editing</button>
        </div>
      {/if}
      {#if loadErrors.length}
        <p class="warnbar">Some of this CPU's microcode couldn't be read: {loadErrors[0]}</p>
      {/if}

      <div class="cols">
        <nav class="list" aria-label="Instructions">
          <button class="entry" class:sel={selected === 'fetch'} onclick={() => (selected = 'fetch')}>
            <span class="op">··</span><span class="syn">Fetch</span><span class="cyc">{mc.fetch.length}</span>
          </button>
          <button class="entry" class:sel={selected === 'interrupt'} onclick={() => (selected = 'interrupt')}>
            <span class="op">··</span><span class="syn">Interrupt</span><span class="cyc">
              {mc.interrupt.length}
            </span>
          </button>
          <input class="filter" bind:value={filter} placeholder="Find…" aria-label="Find an instruction" />
          <div class="scroll items">
            {#each list as { d, i } (i)}
              {@const bad = issues.some((x) => x.opcode === d.opcode && x.severity === 'error')}
              <button
                class="entry"
                class:sel={selected === i}
                class:bad
                onclick={() => (selected = i)}
                title={d.summary}
              >
                <span class="op mono">{hex2(d.opcode)}</span>
                <span class="syn mono">{d.syntax}</span>
                <span class="cyc" title="Clock cycles, fetch included">{cycles(d)}</span>
              </button>
            {/each}
          </div>
          <button class="btn btn-sm add" onclick={() => addInstruction()}>
            <Icon name="plus" size={16} /> New instruction
          </button>
        </nav>

        <section class="edit scroll">
          {#if def}
            <div class="fields">
              <label>
                <span>Opcode</span>
                <input
                  class="mono op-in"
                  value={hex2(def.opcode)}
                  maxlength="2"
                  aria-label="Opcode (hex)"
                  onchange={(e) => setOpcode(def, e.currentTarget.value)}
                />
              </label>
              <label class="wide">
                <span>Written as</span>
                <input
                  class="mono"
                  value={def.syntax}
                  aria-invalid={!!syntaxError}
                  spellcheck="false"
                  onchange={(e) => setSyntax(def, e.currentTarget.value)}
                />
              </label>
              <label class="wider">
                <span>What it does</span>
                <input bind:value={def.summary} />
              </label>
            </div>
            <p class="small muted">
              Operand: {OPERAND_NAMES[def.operand]}. Takes {cycles(def)} clock cycles ({mc.fetch.length} to fetch
              it).
              {#if syntaxError}<span class="bad">{syntaxError}</span>{/if}
            </p>
          {:else}
            <h3>{selected === 'fetch' ? 'Fetch' : 'Interrupt'}</h3>
            <p class="small muted">
              {selected === 'fetch'
                ? 'Runs before every instruction: read the byte at PC into IR (the decoder then picks the steps below), and count PC up.'
                : 'Runs instead of the next instruction when an interrupt arrives: push PC, then jump to the vector the interrupt controller puts on the bus.'}
            </p>
          {/if}

          <ol class="steps">
            {#each steps as step, i (i)}
              <li class="step">
                <div class="stephead">
                  <span class="num">T{(typeof selected === 'number' ? mc.fetch.length : 0) + i}</span>
                  <select
                    value={step.when ?? ''}
                    aria-label="Only if"
                    onchange={(e) => {
                      const v = e.currentTarget.value;
                      if (v) step.when = v as Condition;
                      else delete step.when;
                    }}
                  >
                    {#each CONDITIONS as c (c)}<option value={c}>
                        {c ? `only if ${c}` : 'always'}
                      </option>{/each}
                  </select>
                  <label class="alu">
                    ALU
                    <select
                      value={step.alu ?? ''}
                      title={step.alu ? ALU_DOCS[step.alu] : 'No ALU operation'}
                      onchange={(e) => {
                        const v = e.currentTarget.value;
                        if (v) step.alu = v as AluOp;
                        else delete step.alu;
                      }}
                    >
                      <option value="">—</option>
                      {#each ALU_OPS as op (op)}<option value={op} title={ALU_DOCS[op]}>{op}</option>{/each}
                    </select>
                  </label>
                  <label class="alu">
                    Y
                    <select
                      value={step.src ?? ''}
                      title="The ALU's second input"
                      onchange={(e) => {
                        const v = e.currentTarget.value;
                        if (v) step.src = v as AluSrc;
                        else delete step.src;
                      }}
                    >
                      <option value="">B</option>
                      <option value="OPR">OPR</option>
                    </select>
                  </label>
                  <span class="grow"></span>
                  <button
                    class="x"
                    onclick={() => moveStep(i, -1)}
                    disabled={i === 0}
                    aria-label="Move step up"
                  >
                    <Icon name="chevronDown" size={12} />
                  </button>
                  <button
                    class="x down"
                    onclick={() => moveStep(i, 1)}
                    disabled={i === steps.length - 1}
                    aria-label="Move step down"
                  >
                    <Icon name="chevronDown" size={12} />
                  </button>
                  <button class="x" onclick={() => addStep(i + 1)} aria-label="Add a step after this one">
                    <Icon name="plus" size={12} />
                  </button>
                  <button class="x" onclick={() => removeStep(i)} aria-label="Delete this step">
                    <Icon name="close" size={12} />
                  </button>
                </div>
                <div class="sigs">
                  {#each [DRIVER_SIGNALS, LATCH_SIGNALS, OTHER_SIGNALS] as group, g (g)}
                    <span class="group">
                      {#each group as s (s)}
                        <button
                          class="sig {sigClass(s)}"
                          aria-pressed={step.signals.includes(s)}
                          title={SIGNAL_DOCS[s]}
                          onclick={() => toggle(step, s)}
                        >
                          {s}
                        </button>
                      {/each}
                    </span>
                  {/each}
                </div>
              </li>
            {/each}
          </ol>
          <button class="btn btn-sm" onclick={() => addStep()}>
            <Icon name="plus" size={16} /> Add step
          </button>

          <label class="textform">
            <span class="small muted">As text (one step per <code>|</code>)</span>
            <input
              class="mono"
              bind:value={stepsText}
              spellcheck="false"
              aria-invalid={!!stepsError}
              oninput={() => (typing = true)}
              onchange={applyText}
              onblur={() => (typing = false)}
            />
          </label>
          {#if stepsError}<p class="bad small">{stepsError}</p>{/if}

          {#if issuesHere.length}
            <ul class="issues">
              {#each issuesHere as is, k (k)}
                <li class={is.severity}>
                  {is.step !== undefined ? `Step ${is.step + 1}: ` : ''}{is.message}
                </li>
              {/each}
            </ul>
          {/if}

          {#if def}
            <div class="defacts">
              <button class="btn btn-sm" onclick={() => addInstruction(def)}>
                <Icon name="copy" size={16} /> Duplicate
              </button>
              <button
                class="btn btn-sm btn-danger"
                onclick={() => typeof selected === 'number' && removeInstruction(selected)}
              >
                <Icon name="trash" size={16} /> Delete instruction
              </button>
            </div>
          {/if}
        </section>

        <aside class="help scroll">
          <h3>How it works</h3>
          <p>
            Each step is one clock cycle. In a step, one register <b class="drv">drives</b> the CPU's internal
            bus, others <b class="lat">latch</b> it, and counters <b class="cnt">count</b>.
            <b class="seq">END</b> goes back to fetch.
          </p>
          <p>Try inventing an instruction:</p>
          <ul class="ideas">
            <li><code>INC</code>: <code>ALU=INC ALUO AI FU END</code></li>
            <li><code>SWAP</code>: <code>AO OPI | BO AI | OPO BI END</code></li>
            <li><code>DBL</code>: <code>AO BI | ALU=ADD ALUO AI FU END</code></li>
          </ul>
          <p class="small muted">
            Then write it in the code editor and run it. Remove PC+ from LDI and watch the CPU run its operand
            as code.
          </p>
          <h3>
            Checks {#if issues.length}<span class="badge">{issues.length}</span>{/if}
          </h3>
          {#if issues.length}
            <ul class="issues all">
              {#each issues as is, k (k)}
                <li class={is.severity}>
                  <button class="linkish" onclick={() => pickIssue(is.opcode)}>
                    {is.opcode !== undefined ? hex2(is.opcode) : 'fetch'}
                  </button>
                  {is.message}
                </li>
              {/each}
            </ul>
          {:else}
            <p class="small ok">No problems spotted.</p>
          {/if}
        </aside>
      </div>
    </div>
  {/if}
</dialog>

<style>
  dialog.lab {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ui-text);
    width: min(1180px, calc(100vw - 16px));
    height: min(820px, calc(100dvh - 24px));
    max-width: none;
    max-height: none;
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 0.65);
  }
  .frame {
    height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--ui-panel);
    border: 2px solid var(--c0);
    box-shadow:
      inset 0 0 0 2px var(--ui-border),
      6px 6px 0 0 rgb(0 0 0 / 0.5);
  }
  header {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 8px 6px 12px;
    border-bottom: 2px solid var(--c0);
    color: var(--ui-accent);
  }
  h2 {
    margin: 0;
    font-size: 13px;
  }
  .mcname {
    font-size: 16px;
    width: 180px;
  }
  .grow {
    flex: 1;
  }
  .leave {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 6px 12px;
    background: var(--ui-select);
    font-size: 16px;
  }
  .leave span {
    flex: 1;
  }
  .warnbar {
    margin: 0;
    padding: 4px 12px;
    background: var(--c10);
    color: var(--c0);
    font-size: 15px;
  }
  .cols {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 230px 1fr 260px;
  }
  .list {
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-right: 2px solid var(--c0);
    padding: 6px;
    gap: 2px;
  }
  .items {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }
  .filter {
    margin: 6px 0 4px;
    font-size: 16px;
  }
  .entry {
    display: flex;
    gap: 8px;
    align-items: baseline;
    width: 100%;
    padding: 2px 6px;
    background: transparent;
    border: 0;
    color: var(--ui-text);
    font: inherit;
    font-size: 16px;
    text-align: left;
    cursor: pointer;
  }
  .entry:hover {
    background: var(--ui-panel-hi);
  }
  .entry.sel {
    background: var(--ui-select);
  }
  .entry.bad .syn {
    color: var(--ui-danger);
  }
  .op {
    color: var(--ui-text-dim);
    font-size: 17px;
  }
  .syn {
    flex: 1;
    font-size: 18px;
  }
  .cyc {
    color: var(--ui-text-dim);
    font-size: 14px;
  }
  .add {
    margin-top: 6px;
  }
  .edit {
    min-height: 0;
    overflow: auto;
    padding: 10px 12px;
  }
  .fields {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .fields label {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 14px;
    color: var(--ui-text-dim);
  }
  .fields input {
    font-size: 18px;
  }
  .op-in {
    width: 48px;
  }
  .fields .wide {
    flex: 1;
    min-width: 140px;
  }
  .fields .wider {
    flex: 2;
    min-width: 200px;
  }
  h3 {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0 0 6px;
    font-size: 11px;
    color: var(--ui-accent);
  }
  .steps {
    list-style: none;
    margin: 10px 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .step {
    border: 2px solid var(--c0);
    background: var(--c1);
    padding: 4px 6px 6px;
  }
  .stephead {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 4px;
    font-size: 15px;
  }
  .stephead select {
    font-size: 15px;
    min-height: 24px;
  }
  .num {
    color: var(--c15);
    font-family: var(--font-mono);
    font-size: 18px;
  }
  .alu {
    display: flex;
    align-items: center;
    gap: 4px;
    color: var(--ui-text-dim);
  }
  .sigs {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
  }
  .group {
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
  }
  .sig {
    padding: 0 4px;
    min-width: 34px;
    height: 22px;
    font-family: var(--font-mono);
    font-size: 16px;
    border: 1px solid var(--c2);
    background: var(--c0);
    color: var(--c3);
    cursor: pointer;
  }
  .sig:hover {
    color: var(--ui-text);
  }
  .sig[aria-pressed='true'] {
    color: var(--c0);
  }
  .sig.drv[aria-pressed='true'],
  b.drv {
    background: var(--c12);
  }
  .sig.lat[aria-pressed='true'],
  b.lat {
    background: var(--c9);
  }
  .sig.cnt[aria-pressed='true'],
  b.cnt {
    background: var(--c15);
  }
  .sig.seq[aria-pressed='true'],
  b.seq {
    background: var(--c14);
  }
  b.drv,
  b.lat,
  b.cnt,
  b.seq {
    color: var(--c0);
    padding: 0 3px;
    font-weight: normal;
  }
  .x {
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    padding: 0;
    background: transparent;
    border: 0;
    color: var(--c4);
    cursor: pointer;
  }
  .x:hover:not(:disabled) {
    color: var(--ui-text);
    background: var(--c2);
  }
  .x:disabled {
    opacity: 0.3;
  }
  .x:first-of-type :global(svg) {
    transform: rotate(180deg);
  }
  .x.down :global(svg) {
    transform: none;
  }
  .textform {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-top: 12px;
  }
  .textform input {
    font-size: 17px;
  }
  .issues {
    list-style: none;
    padding: 0;
    margin: 8px 0 0;
    font-size: 15px;
  }
  .issues li {
    padding: 2px 0 2px 8px;
    border-left: 3px solid var(--ui-warn);
    margin-bottom: 4px;
  }
  .issues li.error {
    border-left-color: var(--ui-danger);
  }
  .defacts {
    display: flex;
    gap: 6px;
    margin-top: 14px;
  }
  .help {
    min-height: 0;
    overflow: auto;
    border-left: 2px solid var(--c0);
    padding: 10px;
    font-size: 15px;
  }
  .help p {
    margin: 0 0 8px;
  }
  .ideas {
    margin: 0 0 8px;
    padding-left: 14px;
  }
  .ideas li {
    margin-bottom: 4px;
  }
  .linkish {
    background: none;
    border: 0;
    padding: 0;
    color: var(--ui-info);
    font: inherit;
    font-family: var(--font-mono);
    cursor: pointer;
    text-decoration: underline;
  }
  code {
    font-family: var(--font-mono);
    font-size: 16px;
    color: var(--c5);
  }
  .bad {
    color: var(--ui-danger);
  }
  .ok {
    color: var(--ui-ok);
  }
  .small {
    font-size: 15px;
  }
  @media (max-width: 900px) {
    .cols {
      grid-template-columns: 1fr;
      grid-template-rows: 180px 1fr;
      overflow: auto;
    }
    .help {
      display: none;
    }
    .list {
      border-right: 0;
      border-bottom: 2px solid var(--c0);
    }
  }
</style>
