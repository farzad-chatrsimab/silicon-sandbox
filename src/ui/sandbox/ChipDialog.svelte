<script lang="ts" module>
  /** Package the selected parts into a new chip, or change the look of a chip design. */
  export type ChipRequest = { kind: 'make'; parts: string[] } | { kind: 'edit'; chip: string };
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import { blankIcon, CHIP_ICONS, fullIcon } from '../../assets/chipIcons';
  import { sfx } from '../../audio/sfx';
  import type { PortDir, PortKind, Side } from '../../engine';
  import { SLOT } from '../../styles/palette';
  import Icon from '../components/Icon.svelte';
  import Modal from '../components/Modal.svelte';
  import {
    packageParts,
    planPins,
    previewChip,
    relookChip,
    suggestChipName,
    type PinPlan,
  } from '../state/chips';
  import { SetChipDef } from '../state/commands';
  import { doc } from '../state/doc.svelte';
  import { library } from '../state/library.svelte';
  import { toast } from '../state/toast.svelte';
  import { iconPreview, partPreview } from './preview';

  interface Props {
    request: ChipRequest | null;
    onclose: () => void;
  }
  let { request, onclose }: Props = $props();

  interface Row {
    /** The planned pin's index (making) or the pin's id (editing). */
    key: string;
    label: string;
    side: Side;
    kind: PortKind;
    dir: PortDir;
    width: number;
  }

  let name = $state('');
  let description = $state('');
  let color = $state<number>(SLOT.MAGENTA);
  let icon = $state<string[]>(blankIcon());
  let rows = $state<Row[]>([]);
  let plans: PinPlan[] = [];
  let save = $state(true);
  /** Palette colour the pencil paints with; -1 rubs pixels out. */
  let brush = $state<number>(SLOT.AMBER);
  let partCount = $state(0);

  const COLOURS = [
    SLOT.MAGENTA,
    SLOT.AMBER,
    SLOT.LIME,
    SLOT.SKY,
    SLOT.TEAL,
    SLOT.BRICK,
    SLOT.COPPER,
    SLOT.INDIGO,
    SLOT.BONE,
    SLOT.FOG,
    SLOT.TRACE,
    SLOT.PCB,
  ];
  const COLOUR_NAMES = [
    'black',
    'ink',
    'slate',
    'steel',
    'fog',
    'bone',
    'board green',
    'trace green',
    'lime',
    'amber',
    'copper',
    'brick',
    'sky',
    'indigo',
    'magenta',
    'teal',
  ];
  const SIDES: { value: Side; label: string }[] = [
    { value: 'left', label: 'Left' },
    { value: 'right', label: 'Right' },
    { value: 'top', label: 'Top' },
    { value: 'bottom', label: 'Bottom' },
  ];

  // Fill the form in each time the dialog opens.
  $effect(() => {
    const r = request;
    untrack(() => {
      if (r) start(r);
    });
  });

  function start(r: ChipRequest): void {
    if (r.kind === 'make') {
      plans = planPins(doc.target, r.parts);
      rows = plans.map((p, i) => ({
        key: String(i),
        label: p.label,
        side: p.side,
        kind: p.kind,
        dir: p.dir,
        width: p.width,
      }));
      partCount = r.parts.length;
      name = suggestChipName(doc.board.chips);
      description = '';
      color = SLOT.MAGENTA;
      icon = blankIcon();
      save = true;
      return;
    }
    const def = doc.board.chips.find((c) => c.id === r.chip);
    if (!def) {
      onclose();
      return;
    }
    plans = [];
    rows = def.pins.map((p) => ({
      key: p.id,
      label: p.label,
      side: p.side,
      kind: p.kind,
      dir: p.dir,
      width: p.width,
    }));
    partCount = def.parts.length;
    name = def.name;
    description = def.description ?? '';
    color = def.color;
    icon = fullIcon(def.icon);
    save = !!library.get(def.id);
  }

  const look = $derived({ name, description, color, icon: [...icon] });
  const preview = $derived(previewChip(look, $state.snapshot(rows)));
  const editing = $derived(request?.kind === 'edit');

  // ------------------------------------------------------------ pins

  /** Pin names are short capitals: A, SUM, CLK. */
  const cleanPin = (s: string) =>
    s
      .toUpperCase()
      .replace(/[^\w ]+/g, '')
      .slice(0, 6);

  function setLabel(row: Row, input: HTMLInputElement): void {
    const v = cleanPin(input.value);
    row.label = v;
    if (input.value !== v) input.value = v;
  }

  function move(i: number, by: -1 | 1): void {
    const j = i + by;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j]!, next[i]!];
    rows = next;
  }

  const dirName = (d: PortDir) => (d === 'out' ? 'out' : d === 'io' ? 'both' : 'in');

  // ------------------------------------------------------------ icon

  let grid: HTMLDivElement | undefined = $state();
  let stroke: { id: number; value: string } | null = null;

  function setPixel(x: number, y: number, value: string): void {
    const row = icon[y]!;
    if (row[x] === value) return;
    icon[y] = row.slice(0, x) + value + row.slice(x + 1);
  }

  const brushDigit = () => (brush < 0 ? '.' : brush.toString(16));

  function cellAt(e: PointerEvent): { x: number; y: number } | null {
    const r = grid?.getBoundingClientRect();
    if (!r) return null;
    const x = Math.floor(((e.clientX - r.left) / r.width) * 8);
    const y = Math.floor(((e.clientY - r.top) / r.height) * 8);
    return x >= 0 && x < 8 && y >= 0 && y < 8 ? { x, y } : null;
  }

  function paintDown(e: PointerEvent): void {
    if (e.button !== 0 && e.button !== 2) return;
    const c = cellAt(e);
    if (!c) return;
    e.preventDefault();
    try {
      grid?.setPointerCapture(e.pointerId);
    } catch {
      // Not a live pointer (some assistive tech sends synthetic events): paint anyway.
    }
    // Right-click, or clicking a pixel already this colour, rubs out.
    const digit = e.button === 2 ? '.' : brushDigit();
    const value = icon[c.y]![c.x] === digit && digit !== '.' ? '.' : digit;
    stroke = { id: e.pointerId, value };
    setPixel(c.x, c.y, value);
  }

  function paintMove(e: PointerEvent): void {
    if (stroke?.id !== e.pointerId) return;
    const c = cellAt(e);
    if (c) setPixel(c.x, c.y, stroke.value);
  }

  function paintUp(e: PointerEvent): void {
    if (stroke?.id === e.pointerId) stroke = null;
  }

  /** Keyboard users paint with Enter or Space on a pixel. */
  function pixelKey(e: MouseEvent, x: number, y: number): void {
    if (e.detail !== 0) return;
    const digit = brushDigit();
    setPixel(x, y, icon[y]![x] === digit ? '.' : digit);
  }

  const pixelName = (px: string) => (px === '.' ? 'clear' : COLOUR_NAMES[parseInt(px, 16)]);

  // ------------------------------------------------------------ done

  function confirm(): void {
    const r = request;
    if (!r) return;
    const chosen = $state.snapshot(rows);
    const lookNow = { ...look, name: name.trim() || 'My chip', icon: $state.snapshot(icon) };
    if (r.kind === 'make') {
      const pins = chosen.map((row) => {
        const plan = plans[Number(row.key)]!;
        return { ...plan, label: row.label || plan.label, side: row.side };
      });
      const made = packageParts(doc.target, r.parts, pins, lookNow);
      if (!made) {
        toast('Select some parts to put inside the chip first.', 'warn');
        return;
      }
      doc.run(made.cmd);
      doc.seal();
      doc.selectIds({ parts: [made.instance] });
      sfx.play('discovery');
      if (save) void library.save(made.def.id, doc.board.chips);
      toast(
        `Made the chip “${made.def.name}”${save ? ' and saved it to My chips' : ''}. Double-click it to look inside.`,
        'ok',
        6000,
      );
    } else {
      const def = doc.board.chips.find((c) => c.id === r.chip);
      if (!def) return onclose();
      const after = relookChip(
        def,
        lookNow,
        chosen.map((row) => ({ id: row.key, label: row.label, side: row.side })),
      );
      if (JSON.stringify(after) !== JSON.stringify(def)) {
        doc.run(new SetChipDef(`Edit chip “${after.name}”`, def, after));
        doc.seal();
        sfx.play('place');
      }
      if (save) void library.save(def.id, doc.board.chips);
      toast(`Updated “${after.name}”${save ? ' here and in My chips' : ''}.`, 'ok');
    }
    onclose();
  }
</script>

<Modal open={!!request} title={editing ? 'Edit chip' : 'Make a chip'} {onclose} wide>
  <form
    class="chip-dialog"
    onsubmit={(e) => {
      e.preventDefault();
      confirm();
    }}
  >
    <p class="intro">
      {#if editing}
        Change how this chip looks and where its pins are. Every copy of it changes too.
      {:else}
        The {partCount} selected part{partCount === 1 ? '' : 's'} go inside a new chip. Every wire that leaves the
        group becomes a pin.
      {/if}
    </p>

    <div class="cols">
      <div class="col">
        <label class="field">
          <span>Name</span>
          <input type="text" bind:value={name} maxlength="40" required />
        </label>
        <label class="field">
          <span>What it does (optional)</span>
          <textarea rows="2" bind:value={description} maxlength="400" placeholder="Adds two bits."></textarea>
        </label>

        <fieldset>
          <legend>Colour</legend>
          <div class="swatches">
            {#each COLOURS as c (c)}
              <button
                type="button"
                class="sw"
                aria-label={COLOUR_NAMES[c]}
                aria-pressed={color === c}
                style:background="var(--c{c})"
                onclick={() => (color = c)}
              ></button>
            {/each}
          </div>
        </fieldset>

        <fieldset>
          <legend>Icon</legend>
          <div class="icon-row">
            <div
              class="pixels"
              role="grid"
              tabindex="-1"
              aria-label="Icon, 8 by 8 pixels. Click to paint, right-click to rub out."
              bind:this={grid}
              onpointerdown={paintDown}
              onpointermove={paintMove}
              onpointerup={paintUp}
              onpointercancel={paintUp}
              oncontextmenu={(e) => e.preventDefault()}
            >
              {#each icon as row, y (y)}
                <div role="row" class="prow">
                  {#each row.split('') as px, x (x)}
                    <button
                      type="button"
                      role="gridcell"
                      class="px"
                      class:clear={px === '.'}
                      style:background={px === '.' ? undefined : `var(--c${parseInt(px, 16)})`}
                      aria-label="Pixel {x + 1}, {y + 1}: {pixelName(px)}"
                      onclick={(e) => pixelKey(e, x, y)}
                    ></button>
                  {/each}
                </div>
              {/each}
            </div>
            <div class="tools">
              <div class="brushes" role="radiogroup" aria-label="Paint colour">
                {#each [5, 4, 8, 9, 10, 11, 12, 13, 14, 15, 6, 0] as c (c)}
                  <button
                    type="button"
                    class="sw small"
                    role="radio"
                    aria-checked={brush === c}
                    aria-label="Paint {COLOUR_NAMES[c]}"
                    style:background="var(--c{c})"
                    onclick={() => (brush = c)}
                  ></button>
                {/each}
                <button
                  type="button"
                  class="sw small eraser"
                  role="radio"
                  aria-checked={brush === -1}
                  aria-label="Rubber"
                  title="Rubber"
                  onclick={() => (brush = -1)}
                >
                  ✕
                </button>
              </div>
              <div class="presets" aria-label="Starter icons">
                {#each CHIP_ICONS as preset (preset.name)}
                  <button
                    type="button"
                    class="preset"
                    title={preset.name}
                    aria-label="Use the {preset.name} icon"
                    onclick={() => (icon = fullIcon(preset.rows))}
                  >
                    <canvas use:iconPreview={preset.rows}></canvas>
                  </button>
                {/each}
              </div>
              <button type="button" class="btn btn-sm" onclick={() => (icon = blankIcon())}>
                <Icon name="trash" size={16} /> Clear icon
              </button>
            </div>
          </div>
        </fieldset>
      </div>

      <div class="col">
        <div class="preview" aria-label="Preview of the chip">
          <canvas use:partPreview={{ type: 'chip', props: { def: preview.id }, chips: [preview], box: 180 }}
          ></canvas>
        </div>

        <fieldset>
          <legend>Pins ({rows.length})</legend>
          {#if rows.length}
            <ol class="pins">
              {#each rows as row, i (row.key)}
                <li>
                  <span class="dir k-{row.kind}" title="{row.kind}, {dirName(row.dir)}">
                    {dirName(row.dir)}
                  </span>
                  <input
                    class="mono"
                    type="text"
                    value={row.label}
                    maxlength="6"
                    aria-label="Name of pin {i + 1}"
                    oninput={(e) => setLabel(row, e.currentTarget)}
                  />
                  <select bind:value={row.side} aria-label="Side for pin {row.label}">
                    {#each SIDES as s (s.value)}
                      <option value={s.value}>{s.label}</option>
                    {/each}
                  </select>
                  <button
                    type="button"
                    class="btn btn-sm btn-icon"
                    aria-label="Move pin {row.label} up"
                    disabled={i === 0}
                    onclick={() => move(i, -1)}
                  >
                    ▲
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm btn-icon"
                    aria-label="Move pin {row.label} down"
                    disabled={i === rows.length - 1}
                    onclick={() => move(i, 1)}
                  >
                    ▼
                  </button>
                </li>
              {/each}
            </ol>
          {:else}
            <p class="muted small">
              No wires leave the group, so the chip has no pins. Add <b>Chip pins</b> inside it later to give it
              some.
            </p>
          {/if}
        </fieldset>

        <label class="check">
          <input type="checkbox" bind:checked={save} />
          <span>{editing ? 'Update it in My chips too' : 'Save it to My chips, for any board'}</span>
        </label>
      </div>
    </div>

    <div class="buttons">
      <button type="button" class="btn" onclick={onclose}>Cancel</button>
      <button type="submit" class="btn btn-primary">
        <Icon name={editing ? 'check' : 'package'} size={16} />
        {editing ? 'Save changes' : 'Make chip'}
      </button>
    </div>
  </form>
</Modal>

<style>
  .chip-dialog {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .intro {
    margin: 0;
  }
  .cols {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 16px;
  }
  @media (max-width: 720px) {
    .cols {
      grid-template-columns: 1fr;
    }
  }
  .col {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
  }
  fieldset {
    margin: 0;
    padding: 6px 8px 8px;
    border: 2px solid var(--ui-border);
  }
  legend {
    padding: 0 4px;
    color: var(--ui-accent);
    font-family: var(--font-head);
    font-size: 9px;
    text-transform: uppercase;
  }
  .swatches,
  .brushes {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .sw {
    width: 26px;
    height: 26px;
    border: 2px solid var(--c0);
    cursor: pointer;
    padding: 0;
  }
  .sw.small {
    width: 20px;
    height: 20px;
  }
  .sw[aria-pressed='true'],
  .sw[aria-checked='true'] {
    outline: 2px solid var(--ui-text);
    outline-offset: 1px;
  }
  .eraser {
    background: var(--ui-panel);
    color: var(--ui-text-dim);
    font-size: 12px;
    line-height: 1;
  }
  .icon-row {
    display: flex;
    gap: 10px;
    align-items: flex-start;
  }
  .pixels {
    flex: none;
    display: grid;
    grid-template-rows: repeat(8, 18px);
    width: 144px;
    border: 2px solid var(--c0);
    background-color: var(--ui-panel);
    background-image:
      linear-gradient(45deg, var(--c1) 25%, transparent 25%, transparent 75%, var(--c1) 75%),
      linear-gradient(45deg, var(--c1) 25%, transparent 25%, transparent 75%, var(--c1) 75%);
    background-size: 18px 18px;
    background-position:
      0 0,
      9px 9px;
    touch-action: none;
    cursor: crosshair;
  }
  .prow {
    display: grid;
    grid-template-columns: repeat(8, 18px);
  }
  .px {
    width: 18px;
    height: 18px;
    padding: 0;
    border: 0;
    box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.18);
    cursor: inherit;
  }
  .px.clear {
    background: transparent;
  }
  .px:focus-visible {
    outline: 2px solid var(--ui-accent);
    outline-offset: -2px;
  }
  .tools {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }
  .presets {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .preset {
    display: grid;
    place-items: center;
    padding: 2px;
    background: var(--c0);
    border: 2px solid var(--ui-panel-hi);
    cursor: pointer;
  }
  .preset:hover,
  .preset:focus-visible {
    border-color: var(--ui-accent);
  }
  .preview {
    display: grid;
    place-items: center;
    min-height: 200px;
    background: var(--ui-board);
    border: 2px solid var(--c0);
  }
  .pins {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-height: 260px;
    overflow-y: auto;
  }
  .pins li {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .pins input {
    width: 76px;
    min-width: 0;
    text-transform: uppercase;
  }
  .pins select {
    flex: 1;
    min-width: 0;
  }
  .dir {
    flex: none;
    width: 42px;
    font-size: 14px;
    text-align: center;
    padding: 1px 0;
    background: var(--c0);
    border-left: 4px solid var(--c7);
  }
  .dir.k-clk {
    border-left-color: var(--c15);
  }
  .dir.k-pwr {
    border-left-color: var(--c11);
  }
  .dir.k-addr {
    border-left-color: var(--c12);
  }
  .dir.k-data {
    border-left-color: var(--c9);
  }
  .dir.k-ctrl {
    border-left-color: var(--c14);
  }
  .dir.k-bus {
    border-left-color: var(--c8);
  }
  .check {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
  }
  .buttons {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
</style>
