<script lang="ts">
  import { tick } from 'svelte';
  import { sfx } from '../../audio/sfx';
  import {
    busSize,
    decodeHex,
    defOf,
    type PropField,
    type PropValue,
    type Props as PartProps,
  } from '../../engine';
  import { SLOT } from '../../styles/palette';
  import type { BoardController } from '../board/controller.svelte';
  import { lookColor, netLooks, type WireLook } from '../board/render';
  import Icon from '../components/Icon.svelte';
  import { fmtHz, hex2 } from '../format';
  import {
    Batch,
    RemoveItems,
    RenameBoard,
    SetLabel,
    SetProps,
    SetWire,
    UpdateNote,
  } from '../state/commands';
  import { analyzer } from '../state/analyzer.svelte';
  import { countInstances, unpackChip } from '../state/chips';
  import { code } from '../state/code.svelte';
  import { debug } from '../state/debug.svelte';
  import { doc, selectionSize } from '../state/doc.svelte';
  import { lab } from '../state/lab.svelte';
  import { library } from '../state/library.svelte';
  import { sim } from '../state/sim.svelte';
  import { toast } from '../state/toast.svelte';
  import { zoom } from '../state/zoom.svelte';
  import type { ChipRequest } from './ChipDialog.svelte';
  import { guideEntry } from '../../content/guide';
  import { fieldGuide } from '../state/fieldGuide.svelte';
  import { explain } from './explain';
  import LivePanel from './LivePanel.svelte';
  import { partPreview } from './preview';
  import { bitName, CTRL_BITS, flatPort, netLabel } from './signals';

  interface Props {
    controller: BoardController;
    /** Bumped to move keyboard focus into the inspector (double-click on a part or note). */
    focusToken?: number;
    /** Start typing into a keyboard part. */
    ontype?: (id: string) => void;
    /** Open the chip dialog (make a chip from parts, or edit a design). */
    onchip?: (request: ChipRequest) => void;
  }
  let { controller: ctl, focusToken = 0, ontype, onchip }: Props = $props();

  let root: HTMLElement;
  let showExplain = $state(false);
  let showAdvanced = $state(false);

  // The board is mutated in place, so take fresh copies whenever its version changes.
  const part = $derived.by(() => {
    void doc.version;
    const id = doc.selectedPart;
    const p = id ? doc.target.parts.find((q) => q.id === id) : undefined;
    if (!p) return null;
    const def = defOf(p, doc.target.chips);
    const props: PartProps = { ...(def?.defaults ?? {}), ...p.props };
    return { id: p.id, type: p.type, label: p.label ?? '', raw: { ...p.props }, props, def };
  });

  const selWire = $derived.by(() => {
    void doc.version;
    const s = doc.selection;
    if (s.wires.size !== 1 || s.parts.size || s.notes.size) return null;
    const id = [...s.wires][0]!;
    const w = doc.target.wires.find((q) => q.id === id);
    return w ? { ...w, path: w.path?.map(([x, y]) => [x, y] as [number, number]) } : null;
  });

  const selNote = $derived.by(() => {
    void doc.version;
    const s = doc.selection;
    if (s.notes.size !== 1 || s.parts.size || s.wires.size) return null;
    const id = [...s.notes][0]!;
    const n = doc.target.notes.find((q) => q.id === id);
    return n ? { ...n } : null;
  });

  const many = $derived(selectionSize(doc.selection) > 1 ? doc.selection : null);

  const partProblems = $derived(part ? sim.problems.filter((d) => d.parts?.includes(part.id)) : []);

  const ports = $derived.by(() => {
    void doc.version;
    if (!part) return [];
    const layout = doc.layout;
    const pl = layout.parts.get(part.id);
    return (pl?.ports ?? []).map((p) => ({ ...p.def, wires: layout.portWires.get(p.key)?.length ?? 0 }));
  });

  // Reset the explanation when another part is selected.
  let lastPart = '';
  $effect(() => {
    const id = part?.id ?? '';
    if (id !== lastPart) {
      lastPart = id;
      showExplain = false;
    }
  });

  $effect(() => {
    if (!focusToken) return;
    // Making a wire from the keyboard: straight to the first pin to connect.
    void tick().then(() =>
      (
        root?.querySelector<HTMLElement>('[data-wire-target]') ??
        root?.querySelector<HTMLElement>('[data-autofocus]')
      )?.focus(),
    );
  });

  // ------------------------------------------------------------ part edits

  function setProp(field: PropField, value: PropValue): void {
    const p = doc.target.parts.find((q) => q.id === part?.id);
    if (!p) return;
    const before = p.props;
    const current = before[field.key] ?? part?.def?.defaults[field.key];
    if (current === value) return;
    const after = { ...before, [field.key]: value };
    const cmd = new SetProps(p.id, before, after, `Change ${field.label.toLowerCase()}`);
    if (field.structural) {
      const def = defOf({ type: p.type, props: after }, doc.target.chips);
      const keep = new Set((def?.ports({ ...def.defaults, ...after }) ?? []).map((q) => q.id));
      const orphans = doc.target.wires
        .filter(
          (w) => (w.a.part === p.id && !keep.has(w.a.port)) || (w.b.part === p.id && !keep.has(w.b.port)),
        )
        .map((w) => w.id);
      if (orphans.length) {
        doc.run(new Batch(cmd.label, [cmd, new RemoveItems('Remove wires', doc.target, { wires: orphans })]));
        doc.seal();
        toast(
          `Removed ${orphans.length} wire${orphans.length > 1 ? 's' : ''} from pins that no longer exist.`,
          'info',
        );
        return;
      }
    }
    doc.run(cmd);
  }

  function setNumber(field: PropField, text: string): void {
    const v = Number(text);
    if (text.trim() === '' || !Number.isFinite(v)) return;
    const min = field.min ?? -Infinity;
    const max = field.max ?? Infinity;
    if (v < min || v > max) return;
    setProp(field, v);
  }

  function setHex(field: PropField, input: HTMLInputElement): void {
    const m = /^\s*(?:0x|\$|#)?([0-9a-f]{1,2})\s*$/i.exec(input.value);
    const v = m ? parseInt(m[1]!, 16) : NaN;
    if (Number.isNaN(v) || v < (field.min ?? 0) || v > (field.max ?? 255)) {
      toast(`“${input.value}” isn’t a hex byte like 0x80.`, 'warn');
      input.value = hexText(part?.props[field.key]);
      return;
    }
    setProp(field, v);
    input.value = hexText(v);
  }

  function setSelect(field: PropField, value: string): void {
    const opt = field.options?.find((o) => String(o.value) === value);
    if (opt) setProp(field, opt.value);
  }

  const hexText = (v: unknown) => `0x${hex2(typeof v === 'number' ? v : 0)}`;

  function setLabel(text: string): void {
    if (!part) return;
    const before = doc.target.parts.find((q) => q.id === part.id)?.label;
    const after = text.trim() ? text : undefined;
    if (before === after) return;
    doc.run(new SetLabel(part.id, before, after));
  }

  const fields = $derived(part?.def?.fields ?? []);
  const basicFields = $derived(fields.filter((f) => !f.advanced));
  const advancedFields = $derived(fields.filter((f) => f.advanced));

  /** Which addresses a bus device answers. */
  const answers = $derived.by(() => {
    if (!part) return null;
    const n = busSize(part.type, part.props);
    if (!n || typeof part.props.base !== 'number') return null;
    const base = part.props.base;
    const last = Math.min(255, base + n - 1);
    const space = part.props.space === 'io' ? 'I/O port' : 'memory';
    return n === 1 ? `${space} 0x${hex2(base)}` : `${space} 0x${hex2(base)}–0x${hex2(last)}`;
  });

  const program = $derived.by(() => {
    if (!part || part.type !== 'rom') return null;
    const bytes = decodeHex(String(part.props.data ?? ''));
    let used = bytes.length;
    while (used > 0 && bytes[used - 1] === 0) used--;
    return { used, preview: [...bytes.slice(0, 24)].map((b) => hex2(b)).join(' ') };
  });

  const explanation = $derived(part ? explain(part.type, part.def, part.props) : null);
  const guideFor = $derived(part?.def ? guideEntry(part.def.guide) : undefined);

  // ------------------------------------------------------------ wires

  const wireLook = $derived.by((): WireLook => {
    if (!selWire) return 'unknown';
    return netLooks(doc.compiled, doc.layout).byWire.get(selWire.id) ?? 'unknown';
  });

  const LOOK_NAMES: Record<WireLook, string> = {
    addr: 'Address bus (8 bits)',
    data: 'Data bus (8 bits)',
    ctrl: 'Control bus (RD, WR, IO, IRQ…)',
    pwr: 'Power',
    clk: 'Clock signal',
    bit: 'Logic signal (1 bit)',
    bus: 'Logic bus (several bits)',
    invalid: 'Mismatched: these pins can’t be joined',
    unknown: 'Not checked yet',
  };

  function endName(end: { part: string; port: string }): string {
    const p = doc.target.parts.find((q) => q.id === end.part);
    if (!p) return '?';
    if (p.type === 'junction') return 'a junction';
    const def = defOf(p, doc.target.chips);
    const port = def?.ports({ ...def.defaults, ...p.props }).find((q) => q.id === end.port);
    return `${p.label || def?.name || p.type} · ${port?.label ?? end.port}`;
  }

  function setWireColor(c: number | undefined): void {
    if (!selWire) return;
    doc.run(
      new SetWire(
        selWire.id,
        { path: selWire.path, color: selWire.color },
        { path: selWire.path, color: c },
        'Wire colour',
      ),
    );
    doc.seal();
  }

  function straighten(): void {
    if (!selWire?.path) return;
    doc.run(
      new SetWire(
        selWire.id,
        { path: selWire.path, color: selWire.color },
        { path: undefined, color: selWire.color },
        'Straighten wire',
      ),
    );
    doc.seal();
  }

  // ------------------------------------------------------------ tinkering with a wire

  /** The selected wire's key and net on the running machine. */
  const wireRun = $derived.by(() => {
    if (!selWire) return null;
    const key = flatPort(selWire.a.part, selWire.a.port);
    const c = doc.compiled;
    const n = key ? c?.portNet[key] : undefined;
    if (!key || n === undefined || !c) return null;
    const net = c.nets[n]!;
    if (net.kind === 'pwr' || net.kind === 'none' || net.kind === 'invalid') return null;
    const bits = net.kind === 'ctrl' ? CTRL_BITS.length : Math.max(1, net.width);
    return { key, net: n, kind: net.kind, width: net.width, bits, name: netLabel(key) };
  });

  const wireNow = $derived.by(() => {
    void sim.frames;
    return wireRun ? debug.read(wireRun.key) : null;
  });

  const wireFaults = $derived.by(() => {
    const w = wireRun;
    const c = doc.compiled;
    if (!w || !c) return [];
    return sim.faults.filter((f) => f.kind === 'stuck' && c.portNet[f.port] === w.net);
  });

  let stickBit = $state(0);

  function probeWire(): void {
    const w = wireRun;
    const inst = selWire ? doc.target.wires.find((q) => q.id === selWire.id) : undefined;
    const route = inst ? doc.layout.route(inst) : null;
    if (!w || !route || route.length < 2) return;
    const i = Math.floor((route.length - 1) / 2);
    const a = route[i]!;
    const b = route[i + 1]!;
    debug.addProbe(w.key, (a.x + b.x) / 2, (a.y + b.y) / 2);
    sfx.play('place');
  }

  function recordWire(): void {
    const w = wireRun;
    if (!w) return;
    if (!analyzer.add(w.key, w.name)) {
      toast('The analyzer records at most 8 signals: remove one first.', 'warn');
      return;
    }
    toast(`Recording ${w.name}. Open the Analyzer tab (L) to watch it.`, 'ok');
  }

  function stickWire(level: 0 | 1): void {
    const w = wireRun;
    if (!w) return;
    const bit = Math.min(stickBit, w.bits - 1);
    sim.fault({ kind: 'stuck', port: w.key, bit, level });
    const b = bitName(w.kind, w.width, bit);
    toast(
      `${w.name}${b ? ` ${b}` : ''} is stuck at ${level} now. Repair it here or in the Problems tab.`,
      'warn',
      6000,
    );
  }

  // ------------------------------------------------------------ notes

  function setNoteText(text: string): void {
    if (!selNote) return;
    const n = doc.target.notes.find((q) => q.id === selNote.id);
    if (!n || n.text === text) return;
    doc.run(new UpdateNote(n.id, { text: n.text }, { text }, 'Edit note'));
  }

  function setNoteColor(c: number): void {
    if (!selNote) return;
    doc.run(new UpdateNote(selNote.id, { color: selNote.color }, { color: c }, 'Note colour'));
    doc.seal();
  }

  // ------------------------------------------------------------ chips

  /** The design of the selected custom chip, or of the chip we are inside. */
  const chipDef = $derived.by(() => {
    void doc.version;
    const id = part?.type === 'chip' ? String(part.props.def ?? '') : null;
    return id ? (doc.board.chips.find((c) => c.id === id) ?? null) : null;
  });

  const scopeDef = $derived.by(() => {
    void doc.version;
    return doc.chip;
  });

  const copies = (id: string) => countInstances(doc.board, id);

  /** Is this design saved in My chips (and is that copy the same)? */
  function libraryState(id: string): 'none' | 'same' | 'older' {
    void library.chips;
    const def = doc.board.chips.find((c) => c.id === id);
    if (!library.get(id) || !def) return 'none';
    return library.same(def) ? 'same' : 'older';
  }

  async function saveToLibrary(id: string): Promise<void> {
    const name = doc.board.chips.find((c) => c.id === id)?.name ?? 'chip';
    await library.save(id, doc.board.chips);
    toast(`Saved “${name}” to My chips: find it in the parts drawer on any board.`, 'ok');
  }

  function unpack(): void {
    if (!part) return;
    const r = unpackChip(doc.target, part.id);
    if (!r) return;
    doc.run(r.cmd);
    doc.seal();
    doc.selectIds({ parts: r.parts });
    toast('Unpacked: its parts are loose on the board again. Undo puts the chip back.', 'info');
  }

  function dive(): void {
    if (part && zoom.dive(part.id)) ctl.cancel();
  }

  function openLab(): void {
    if (part) lab.open(part.id);
  }

  function editProgram(): void {
    if (part) code.edit(part.id);
  }

  const LENS_TYPES = new Set(['cpu', 'ram', 'rom']);

  // ------------------------------------------------------------ board

  function rename(text: string): void {
    const name = text.trim() || 'Untitled board';
    if (name === doc.board.name) return;
    doc.run(new RenameBoard(doc.board.name, name));
  }

  const stats = $derived.by(() => {
    void doc.version;
    const b = doc.board;
    return {
      parts: b.parts.filter((p) => p.type !== 'junction').length,
      junctions: b.parts.filter((p) => p.type === 'junction').length,
      wires: b.wires.length,
      notes: b.notes.length,
      chips: b.chips.length,
      power: b.parts.reduce((sum, p) => sum + (defOf(p, b.chips)?.power ?? 0), 0),
      capacity: b.parts
        .filter((p) => p.type === 'psu')
        .reduce((sum, p) => sum + Number(p.props.capacity ?? defOf(p)?.defaults.capacity ?? 0), 0),
    };
  });

  const LEGEND: {
    look: WireLook;
    label: string;
    level?: { value: number; known: boolean; floating: boolean };
  }[] = [
    { look: 'addr', label: 'Address bus' },
    { look: 'data', label: 'Data bus' },
    { look: 'ctrl', label: 'Control bus' },
    { look: 'pwr', label: 'Power' },
    { look: 'clk', label: 'Clock' },
    { look: 'bit', label: 'Logic 1', level: { value: 1, known: true, floating: false } },
    { look: 'bit', label: 'Logic 0', level: { value: 0, known: true, floating: false } },
    { look: 'bit', label: 'Unknown (X)', level: { value: 0, known: false, floating: false } },
    { look: 'bit', label: 'Floating', level: { value: 0, known: false, floating: true } },
  ];

  const SWATCHES = [
    SLOT.LIME,
    SLOT.AMBER,
    SLOT.COPPER,
    SLOT.BRICK,
    SLOT.SKY,
    SLOT.INDIGO,
    SLOT.MAGENTA,
    SLOT.TEAL,
    SLOT.BONE,
    SLOT.FOG,
  ];
</script>

<aside class="inspector scroll" aria-label="Inspector" bind:this={root}>
  {#if part}
    <header class="head">
      <span class="pic">
        <canvas use:partPreview={{ type: part.type, props: part.raw, chips: doc.target.chips, box: 56 }}
        ></canvas>
      </span>
      <div class="title">
        <h2>{part.label || part.def?.name || part.type}</h2>
        <p class="muted">{part.def?.name ?? part.type}{answers ? ` · ${answers}` : ''}</p>
      </div>
    </header>
    <p class="blurb">{part.def?.blurb ?? ''}</p>

    <div class="actions">
      {#if part.type === 'chip' || LENS_TYPES.has(part.type)}
        <button class="btn btn-sm btn-primary" onclick={dive} title="Look inside (double-click)">
          <Icon name="dive" size={16} /> Look inside
        </button>
      {/if}
      {#if part.type === 'cpu'}
        <button
          class="btn btn-sm"
          onclick={openLab}
          title="Change how its instructions work, or invent new ones"
        >
          <Icon name="layers" size={16} /> Microcode Lab
        </button>
      {/if}
      {#if part.type === 'rom' || part.type === 'ram'}
        <button class="btn btn-sm" onclick={editProgram} title="Write a program for it in assembly (E)">
          <Icon name="code" size={16} /> Edit program
        </button>
      {/if}
      <button class="btn btn-sm" aria-expanded={showExplain} onclick={() => (showExplain = !showExplain)}>
        <Icon name="bulb" size={16} /> Explain this
      </button>
      <button class="btn btn-sm" onclick={() => ctl.duplicate()} title="Duplicate (Ctrl+D)">
        <Icon name="copy" size={16} /> Duplicate
      </button>
      <button class="btn btn-sm btn-danger" onclick={() => ctl.deleteSelection()} title="Delete (Del)">
        <Icon name="trash" size={16} /> Delete
      </button>
    </div>

    {#if showExplain && explanation}
      <section class="explain" aria-label="Explanation">
        <p><b>What it does.</b> {explanation.what}</p>
        {#if explanation.how}<p><b>How it works.</b> {explanation.how}</p>{/if}
        {#if explanation.table}
          <table class="truth">
            <thead>
              <tr>
                {#each explanation.table.head as h (h)}<th>{h}</th>{/each}
              </tr>
            </thead>
            <tbody>
              {#each explanation.table.rows as row, i (i)}
                <tr>
                  {#each row as v, j (j)}<td class:hi={v === 1}>{v}</td>{/each}
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
        {#if explanation.tryIt}<p class="try"><Icon name="star" size={16} /> {explanation.tryIt}</p>{/if}
        {#if guideFor}
          <button class="btn btn-sm guide-link" onclick={() => fieldGuide.open(guideFor.id)}>
            <Icon name="book" size={16} /> Read “{guideFor.title}” in the Field Guide
          </button>
        {/if}
        <p class="muted small">
          {#if part.def?.power}Draws {part.def.power} power unit{part.def.power > 1 ? 's' : ''}.{:else}Needs
            no power pin.{/if}
          {#if part.def?.maxHz}
            Rated up to {fmtHz(part.def.maxHz)}.{/if}
        </p>
      </section>
    {/if}

    {#if chipDef}
      {@const saved = libraryState(chipDef.id)}
      <section class="chip-info">
        <h3>Custom chip</h3>
        {#if chipDef.description}<p class="small">{chipDef.description}</p>{/if}
        <p class="small muted">
          {chipDef.parts.filter((p) => p.type !== 'pin').length} parts inside · {chipDef.pins.length} pins ·
          {copies(chipDef.id)} on this board{saved === 'same'
            ? ' · saved in My chips'
            : saved === 'older'
              ? ' · My chips has an older version'
              : ''}
        </p>
        <div class="actions">
          <button class="btn btn-sm" onclick={() => onchip?.({ kind: 'edit', chip: chipDef.id })}>
            <Icon name="pencil" size={16} /> Edit look & pins
          </button>
          {#if saved !== 'same'}
            <button class="btn btn-sm" onclick={() => void saveToLibrary(chipDef.id)}>
              <Icon name="save" size={16} />
              {saved === 'older' ? 'Update My chips' : 'Save to My chips'}
            </button>
          {/if}
          <button class="btn btn-sm" onclick={unpack} title="Put its parts back on the board, loose">
            <Icon name="unpack" size={16} /> Unpack
          </button>
        </div>
      </section>
    {/if}

    {#if partProblems.length}
      <section class="problems">
        {#each partProblems as d, i (i)}
          <div class="problem {d.severity}">
            <Icon name={d.severity === 'info' ? 'info' : 'warning'} size={16} />
            <div>
              <b>{d.title}</b>
              <p>{d.detail}</p>
              {#if d.fix}<p class="fix">Fix: {d.fix}</p>{/if}
            </div>
          </div>
        {/each}
      </section>
    {/if}

    <LivePanel id={part.id} type={part.type} props={part.props} {ontype} />

    <section class="fields">
      <label class="field">
        <span>Label</span>
        <input
          type="text"
          value={part.label}
          placeholder={part.def?.name ?? ''}
          maxlength="24"
          data-autofocus
          oninput={(e) => setLabel(e.currentTarget.value)}
          onchange={() => doc.seal()}
        />
      </label>
      {#snippet fieldInput(f: PropField)}
        {@const v = part?.props[f.key]}
        {#if f.type === 'bool'}
          <label class="check">
            <input
              type="checkbox"
              checked={!!v}
              onchange={(e) => {
                setProp(f, e.currentTarget.checked);
                doc.seal();
              }}
            />
            <span>{f.label}</span>
          </label>
        {:else}
          <label class="field">
            <span>{f.label}</span>
            {#if f.type === 'select'}
              <select
                value={String(v)}
                onchange={(e) => {
                  setSelect(f, e.currentTarget.value);
                  doc.seal();
                }}
              >
                {#each f.options ?? [] as o (o.value)}<option value={String(o.value)}>
                    {o.label}
                  </option>{/each}
              </select>
            {:else if f.type === 'number'}
              <input
                type="number"
                value={v}
                min={f.min}
                max={f.max}
                step={f.step ?? 1}
                oninput={(e) => setNumber(f, e.currentTarget.value)}
                onchange={() => doc.seal()}
              />
            {:else if f.type === 'hex'}
              <input
                type="text"
                class="hex"
                value={hexText(v)}
                spellcheck="false"
                onchange={(e) => {
                  setHex(f, e.currentTarget);
                  doc.seal();
                }}
              />
            {:else if f.type === 'textarea'}
              <textarea
                rows="4"
                value={String(v ?? '')}
                oninput={(e) => setProp(f, e.currentTarget.value)}
                onchange={() => doc.seal()}></textarea>
            {:else}
              <input
                type="text"
                value={String(v ?? '')}
                oninput={(e) => setProp(f, e.currentTarget.value)}
                onchange={() => doc.seal()}
              />
            {/if}
          </label>
        {/if}
        {#if f.help}<p class="help muted">{f.help}</p>{/if}
      {/snippet}
      {#each basicFields as f (f.key)}{@render fieldInput(f)}{/each}
      {#if advancedFields.length}
        <button
          class="more btn-ghost btn btn-sm"
          aria-expanded={showAdvanced}
          onclick={() => (showAdvanced = !showAdvanced)}
        >
          <Icon name={showAdvanced ? 'chevronDown' : 'chevronRight'} size={16} /> More settings
        </button>
        {#if showAdvanced}
          {#each advancedFields as f (f.key)}{@render fieldInput(f)}{/each}
        {/if}
      {/if}
    </section>

    {#if program}
      <section>
        <h3>Program</h3>
        {#if program.used}
          <p class="small">{program.used} byte{program.used > 1 ? 's' : ''} of code and data.</p>
          <p class="dump mono">{program.preview}{program.used > 24 ? ' …' : ''}</p>
        {:else}
          <p class="small muted">Empty. The CPU will read zeros (the NOP instruction) forever.</p>
        {/if}
      </section>
    {/if}

    {#if ports.length}
      {@const wiring = ctl.keyWire}
      {@const partName = part.label || part.def?.name || part.type}
      <section>
        <h3>Pins</h3>
        {#if wiring}
          <p class="small wiring">
            Wiring from <b>{wiring.name}</b>.
            {wiring.part === part.id
              ? 'Now pick another part: click it, or press [ or ] on the board, then Enter.'
              : 'Press the plug next to a pin to connect it.'}
            <button class="btn btn-sm btn-ghost" onclick={() => ctl.cancelKeyWire()}>Cancel</button>
          </p>
        {/if}
        <ul class="pins">
          {#each ports as p, i (p.id)}
            {@const pin = `${partName} · ${p.label ?? p.id}`}
            {@const from = wiring?.part === part.id && wiring.port === p.id}
            <li class:open={!p.wires} class:from>
              <span class="kind k-{p.kind}">{p.kind}</span>
              <span class="pid mono">{p.label ?? p.id}</span>
              <span class="pdoc">{p.doc ?? ''}</span>
              <span class="pw muted">{p.wires ? `${p.wires}×` : '—'}</span>
              <!-- One button per pin that changes job, so keyboard focus stays put. -->
              <button
                class="wbtn"
                class:from
                class:go={wiring && !from}
                data-wire-target={wiring && wiring.part !== part.id && i === 0 ? '' : undefined}
                aria-label={from
                  ? `Cancel the wire from ${pin}`
                  : wiring
                    ? `Connect ${wiring.name} to ${pin}`
                    : `Start a wire from ${pin}`}
                title={from
                  ? 'Cancel this wire'
                  : wiring
                    ? 'Connect the wire here'
                    : 'Start a wire from this pin'}
                onclick={() => {
                  if (from) ctl.cancelKeyWire();
                  else if (wiring) ctl.finishKeyWire(part.id, p.id);
                  else ctl.beginKeyWire(part.id, p.id, pin);
                }}
              >
                <Icon name={wiring && !from ? 'plus' : 'wire'} size={12} />
              </button>
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  {:else if selWire}
    <header class="head plain">
      <span class="swatch big" style:background="var(--c{selWire.color ?? lookColor(wireLook)})"></span>
      <div class="title">
        <h2>Wire</h2>
        <p class="muted">{LOOK_NAMES[wireLook]}</p>
      </div>
    </header>
    <section>
      <p class="small">From <b>{endName(selWire.a)}</b><br />to <b>{endName(selWire.b)}</b></p>
    </section>
    <section>
      <h3>Colour</h3>
      <div class="swatches">
        <button
          class="sw auto"
          aria-pressed={selWire.color === undefined}
          onclick={() => setWireColor(undefined)}
          title="Automatic (by signal)"
        >
          A
        </button>
        {#each SWATCHES as c (c)}
          <button
            class="sw"
            aria-label="Colour {c}"
            aria-pressed={selWire.color === c}
            style:background="var(--c{c})"
            onclick={() => setWireColor(c)}
          ></button>
        {/each}
      </div>
    </section>
    {#if wireRun}
      <section class="tinker">
        <h3>Tinker</h3>
        <p class="small">
          Carrying now: <b class="mono now">{wireNow?.text ?? '—'}</b>
        </p>
        <div class="actions">
          <button class="btn btn-sm" onclick={probeWire} title="Pin a live readout to this wire">
            <Icon name="probe" size={16} /> Probe
          </button>
          <button
            class="btn btn-sm"
            onclick={recordWire}
            disabled={analyzer.has(wireRun.key)}
            title="Record it in the logic analyzer"
          >
            <Icon name="wave" size={16} />
            {analyzer.has(wireRun.key) ? 'Recording' : 'Record'}
          </button>
        </div>
        <div class="stick">
          <span class="small">Break it:</span>
          {#if wireRun.bits > 1}
            <select bind:value={stickBit} aria-label="Which bit">
              {#each Array.from({ length: wireRun.bits }, (_, i) => wireRun.bits - 1 - i) as b (b)}
                <option value={b}>{bitName(wireRun.kind, wireRun.width, b)}</option>
              {/each}
            </select>
          {/if}
          <button class="btn btn-sm" onclick={() => stickWire(0)}>Stuck at 0</button>
          <button class="btn btn-sm" onclick={() => stickWire(1)}>Stuck at 1</button>
        </div>
        {#each wireFaults as f, i (i)}
          {#if f.kind === 'stuck'}
            <p class="fault small">
              <Icon name="bolt" size={16} />
              <span>
                {bitName(wireRun.kind, wireRun.width, f.bit) || 'This wire'} stuck at {f.level}
              </span>
              <button class="btn btn-sm btn-ok" onclick={() => sim.repair(f.port, f.bit)}>Repair</button>
            </p>
          {/if}
        {/each}
      </section>
    {/if}
    <div class="actions">
      <button class="btn btn-sm" disabled={!selWire.path} onclick={straighten}>
        <Icon name="wire" size={16} /> Straighten
      </button>
      <button class="btn btn-sm btn-danger" onclick={() => ctl.deleteSelection()}>
        <Icon name="trash" size={16} /> Delete
      </button>
    </div>
    <p class="muted small">
      Double-click a wire to add a junction, then drag from the junction to branch it.
    </p>
  {:else if selNote}
    <header class="head plain">
      <Icon name="note" size={24} />
      <div class="title"><h2>Note</h2></div>
    </header>
    <section class="fields">
      <label class="field">
        <span>Text</span>
        <textarea
          rows="6"
          value={selNote.text}
          data-autofocus
          oninput={(e) => setNoteText(e.currentTarget.value)}
          onchange={() => doc.seal()}></textarea>
      </label>
      <div class="swatches">
        {#each SWATCHES as c (c)}
          <button
            class="sw"
            aria-label="Colour {c}"
            aria-pressed={selNote.color === c}
            style:background="var(--c{c})"
            onclick={() => setNoteColor(c)}
          ></button>
        {/each}
      </div>
    </section>
    <div class="actions">
      <button class="btn btn-sm btn-danger" onclick={() => ctl.deleteSelection()}>
        <Icon name="trash" size={16} /> Delete
      </button>
    </div>
  {:else if many}
    <header class="head plain">
      <Icon name="select" size={24} />
      <div class="title">
        <h2>{selectionSize(many)} selected</h2>
        <p class="muted">{many.parts.size} parts · {many.wires.size} wires · {many.notes.size} notes</p>
      </div>
    </header>
    <div class="actions">
      {#if many.parts.size}
        <button
          class="btn btn-sm btn-primary"
          title="Package the selected parts into a chip of your own (Ctrl+G)"
          onclick={() => onchip?.({ kind: 'make', parts: [...many.parts] })}
        >
          <Icon name="package" size={16} /> Make a chip
        </button>
      {/if}
      <button class="btn btn-sm" onclick={() => ctl.copy()}><Icon name="copy" size={16} /> Copy</button>
      <button class="btn btn-sm" onclick={() => ctl.duplicate()}>
        <Icon name="layers" size={16} /> Duplicate
      </button>
      <button class="btn btn-sm btn-danger" onclick={() => ctl.deleteSelection()}>
        <Icon name="trash" size={16} /> Delete
      </button>
    </div>
    <p class="muted small">Drag any selected part to move them all. Arrow keys nudge (Shift: 4 cells).</p>
  {:else if scopeDef}
    {@const saved = libraryState(scopeDef.id)}
    <header class="head">
      <span class="pic">
        <canvas
          use:partPreview={{ type: 'chip', props: { def: scopeDef.id }, chips: doc.board.chips, box: 56 }}
        ></canvas>
      </span>
      <div class="title">
        <h2>{scopeDef.name}</h2>
        <p class="muted">Inside a custom chip</p>
      </div>
    </header>
    {#if scopeDef.description}<p class="blurb">{scopeDef.description}</p>{/if}
    <div class="actions">
      <button class="btn btn-sm" onclick={() => zoom.back()} title="Back out (Esc)">
        <Icon name="back" size={16} /> Back out
      </button>
      <button class="btn btn-sm" onclick={() => onchip?.({ kind: 'edit', chip: scopeDef.id })}>
        <Icon name="pencil" size={16} /> Edit look & pins
      </button>
      {#if saved !== 'same'}
        <button class="btn btn-sm" onclick={() => void saveToLibrary(scopeDef.id)}>
          <Icon name="save" size={16} />
          {saved === 'older' ? 'Update My chips' : 'Save to My chips'}
        </button>
      {/if}
    </div>
    <section>
      <h3>Pins</h3>
      {#if scopeDef.pins.length}
        <ul class="pins">
          {#each scopeDef.pins as p (p.id)}
            <li>
              <span class="kind k-{p.kind}">{p.dir === 'out' ? 'out' : p.dir === 'io' ? 'i/o' : 'in'}</span>
              <span class="pid mono">{p.label || p.id}</span>
              <span class="pdoc muted">{p.side}</span>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="small muted">No pins yet.</p>
      {/if}
      <p class="small muted">
        Each <b>Chip pin</b> part in here is a pin on the outside. Add, remove or rename them, then back out: the
        chip updates.
      </p>
    </section>
    <section>
      <h3>Handy keys</h3>
      <ul class="keys">
        <li><kbd>Esc</kbd> back out of the chip</li>
        <li>Double-click a chip, CPU or memory to look inside</li>
      </ul>
    </section>
  {:else}
    <header class="head plain">
      <Icon name="chip" size={24} />
      <div class="title"><h2>Board</h2></div>
    </header>
    <section class="fields">
      <label class="field">
        <span>Name</span>
        <input
          type="text"
          value={doc.board.name}
          maxlength="60"
          oninput={(e) => rename(e.currentTarget.value)}
          onchange={() => doc.seal()}
        />
      </label>
      <p class="small">
        {stats.parts} part{stats.parts === 1 ? '' : 's'} · {stats.wires} wire{stats.wires === 1
          ? ''
          : 's'}{stats.junctions ? ` · ${stats.junctions} junctions` : ''}{stats.notes
          ? ` · ${stats.notes} notes`
          : ''}
      </p>
      {#if stats.capacity}
        <p class="small">
          Power: {stats.power} of {stats.capacity} units{stats.power > stats.capacity ? ' (overloaded!)' : ''}
        </p>
      {/if}
    </section>
    <section>
      <h3>Wire colours</h3>
      <ul class="legend">
        {#each LEGEND as l (l.label)}
          <li>
            <span class="swatch" style:background="var(--c{lookColor(l.look, l.level)})"></span>{l.label}
          </li>
        {/each}
        <li><span class="swatch dashed"></span>Mismatched pins</li>
      </ul>
    </section>
    <section>
      <h3>Handy keys</h3>
      <ul class="keys">
        <li><kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Y</kbd> undo / redo</li>
        <li>
          <kbd>Ctrl</kbd>+<kbd>C</kbd> <kbd>X</kbd> <kbd>V</kbd> <kbd>D</kbd> copy, cut, paste, duplicate
        </li>
        <li><kbd>Del</kbd> delete · <kbd>Esc</kbd> cancel</li>
        <li><kbd>Space</kbd>+drag or middle-drag: pan</li>
        <li><kbd>+</kbd> <kbd>−</kbd> zoom · <kbd>F</kbd> fit · <kbd>N</kbd> note</li>
        <li><kbd>[</kbd> <kbd>]</kbd> visit parts one by one · <kbd>Enter</kbd> its settings and pins</li>
        <li>No mouse? Wire from a pin's plug button in the Inspector</li>
        <li>Double-click a chip, CPU or memory to look inside · <kbd>Esc</kbd> back out</li>
        <li><kbd>Ctrl</kbd>+<kbd>G</kbd> make a chip from the selection</li>
        <li><kbd>P</kbd> probe a wire · <kbd>K</kbd> cut a wire</li>
        <li><kbd>E</kbd> code editor · <kbd>L</kbd> logic analyzer · <kbd>H</kbd> Field Guide</li>
        <li><kbd>W</kbd> “What’s happening?”: the machine explained while it runs</li>
        <li><kbd>R</kbd> run · <kbd>S</kbd> step · <kbd>B</kbd> step back</li>
      </ul>
    </section>
  {/if}
</aside>

<style>
  .inspector {
    height: 100%;
    min-height: 0;
    padding: 12px;
    background: var(--ui-panel);
    border-left: 2px solid var(--c0);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .head {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .pic {
    flex: none;
    display: grid;
    place-items: center;
    width: 60px;
    height: 60px;
    background: var(--ui-board);
    border: 2px solid var(--c0);
  }
  .title {
    min-width: 0;
  }
  .title h2 {
    font-size: 12px;
    margin: 0 0 4px;
    color: var(--ui-accent);
    overflow-wrap: anywhere;
  }
  .title p {
    margin: 0;
    font-size: 15px;
  }
  .blurb {
    margin: 0;
    font-size: 16px;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .tinker .now {
    font-size: 19px;
    color: var(--ui-accent);
    font-weight: normal;
  }
  .stick {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .stick select {
    font-size: 16px;
    min-height: 28px;
  }
  .fault {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    color: var(--ui-warn);
  }
  .fault span {
    flex: 1;
    color: var(--ui-text);
  }
  section {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-top: 10px;
    border-top: 2px solid var(--c0);
  }
  h3 {
    font-size: 10px;
    margin: 0;
    color: var(--ui-text-dim);
    text-transform: uppercase;
  }
  .small {
    font-size: 15px;
    margin: 0;
  }
  .help {
    margin: -4px 0 2px;
    font-size: 14px;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 16px;
  }
  .field input,
  .field select,
  .field textarea {
    width: 100%;
  }
  .hex {
    text-transform: uppercase;
  }
  .more {
    align-self: flex-start;
  }
  .guide-link {
    margin-top: 4px;
  }
  .explain {
    background: var(--c0);
    border: 2px solid var(--ui-panel-hi);
    padding: 10px;
    font-size: 16px;
  }
  .explain p {
    margin: 0;
  }
  .try {
    color: var(--ui-accent);
    display: flex;
    gap: 6px;
    align-items: flex-start;
  }
  .truth {
    border-collapse: collapse;
    font-family: var(--font-mono);
    font-size: 20px;
    align-self: flex-start;
  }
  .truth th,
  .truth td {
    border: 2px solid var(--ui-panel-hi);
    padding: 0 10px;
    text-align: center;
  }
  .truth th {
    color: var(--ui-text-dim);
  }
  .truth td.hi {
    color: var(--sig-bit-high);
  }
  .problems {
    gap: 6px;
  }
  .problem {
    display: flex;
    gap: 8px;
    padding: 8px;
    background: var(--c0);
    border-left: 4px solid var(--ui-warn);
    font-size: 15px;
  }
  .problem.error {
    border-color: var(--ui-danger);
  }
  .problem.info {
    border-color: var(--ui-info);
  }
  .problem p {
    margin: 2px 0 0;
  }
  .problem .fix {
    color: var(--ui-ok);
  }
  .dump {
    margin: 0;
    font-size: 18px;
    color: var(--ui-text-dim);
    overflow-wrap: anywhere;
  }
  .pins {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 15px;
  }
  .pins li {
    display: grid;
    grid-template-columns: 44px 34px 1fr auto auto;
    gap: 6px;
    align-items: baseline;
  }
  .pins li.from {
    outline: 2px solid var(--ui-ok);
    outline-offset: 1px;
  }
  .wbtn {
    align-self: center;
    display: grid;
    place-items: center;
    width: 22px;
    height: 20px;
    padding: 0;
    color: var(--ui-text-dim);
    background: var(--ui-panel-hi);
    border: 2px solid var(--ui-border);
    cursor: pointer;
  }
  .wbtn:hover {
    color: var(--ui-text);
    border-color: var(--ui-text-dim);
  }
  .wbtn.from {
    color: var(--c0);
    background: var(--ui-ok);
    border-color: var(--ui-ok);
  }
  .wbtn.go {
    color: var(--c0);
    background: var(--ui-accent);
    border-color: var(--ui-accent);
  }
  .wiring {
    margin: 0 0 6px;
    padding: 4px 6px;
    border-left: 3px solid var(--ui-ok);
    background: var(--ui-panel-hi);
  }
  .pins li.open .pid {
    color: var(--ui-text-dim);
  }
  .kind {
    font-family: var(--font-mono);
    font-size: 15px;
    text-align: center;
    color: var(--c0);
    background: var(--ui-text-dim);
  }
  .k-addr {
    background: var(--sig-addr);
  }
  .k-data {
    background: var(--sig-data);
  }
  .k-ctrl {
    background: var(--sig-ctrl);
  }
  .k-pwr {
    background: var(--sig-pwr);
  }
  .k-clk {
    background: var(--sig-clk);
  }
  .k-bit,
  .k-bus {
    background: var(--sig-bit-high);
  }
  .pid {
    font-size: 18px;
  }
  .pdoc {
    color: var(--ui-text-dim);
    font-size: 14px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .swatches {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .sw {
    width: 26px;
    height: 26px;
    border: 2px solid var(--c0);
    cursor: pointer;
    padding: 0;
    font-family: var(--font-mono);
    font-size: 18px;
  }
  .sw.auto {
    background: var(--ui-panel-hi);
    color: var(--ui-text);
  }
  .sw[aria-pressed='true'] {
    outline: 2px solid var(--ui-text);
    outline-offset: 1px;
  }
  .swatch {
    display: inline-block;
    width: 22px;
    height: 6px;
    margin-right: 8px;
    vertical-align: middle;
  }
  .swatch.big {
    width: 24px;
    height: 24px;
    border: 2px solid var(--c0);
  }
  .swatch.dashed {
    background: repeating-linear-gradient(90deg, var(--sig-conflict) 0 6px, transparent 6px 10px);
  }
  .legend,
  .keys {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 15px;
  }
  .keys kbd {
    font-size: 15px;
    padding: 0 3px;
  }
</style>
