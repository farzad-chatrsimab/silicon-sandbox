<script lang="ts">
  /** One Field Guide entry: its text, its "Try it" button, and the facts behind it. */
  import { backlinks, CATEGORY_NAMES, guideEntry, type GuideEntry } from '../../content/guide';
  import {
    DEFAULT_MICROCODE,
    fmtHz,
    formatSteps,
    instructionCycles,
    PART_DEFS,
    type PortDef,
    type PropField,
  } from '../../engine';
  import Icon from '../components/Icon.svelte';
  import { explain } from '../sandbox/explain';
  import { href } from '../route';
  import Rich from './Rich.svelte';

  interface Props {
    entry: GuideEntry;
    /** Follow a link to another entry (in a window); without it links change the page. */
    onlink?: (id: string) => void;
    /** Drop the entry's setup onto the board. */
    ontry?: (entry: GuideEntry) => void;
  }
  let { entry, onlink, ontry }: Props = $props();

  const KIND: Record<string, string> = {
    addr: 'Address bus',
    data: 'Data bus',
    ctrl: 'Control bus',
    pwr: 'Power',
    clk: 'Clock',
    bit: 'Logic bit',
    bus: 'Logic bus',
    tap: 'Bus listener',
    any: 'Any signal',
  };
  const DIR: Record<string, string> = { in: 'in', out: 'out', io: 'in and out' };

  interface PinRow {
    name: string;
    kind: string;
    dir: string;
    doc: string;
  }

  /** Pins with numbered names in a row (Q7…Q0) share one line. */
  function pinRows(ports: PortDef[]): PinRow[] {
    const rows: (PinRow & { prefix: string; first: string; last: string })[] = [];
    for (const p of ports) {
      const m = /^([A-Z]+)(\d+)$/.exec(p.id);
      const kind = p.kind === 'bus' ? `${KIND.bus} (${p.width} bits)` : (KIND[p.kind] ?? p.kind);
      const row = {
        name: p.id,
        kind,
        dir: DIR[p.dir] ?? p.dir,
        doc: p.doc ?? '',
        prefix: m?.[1] ?? '',
        first: p.id,
        last: p.id,
      };
      const prev = rows[rows.length - 1];
      if (
        m &&
        prev &&
        prev.prefix === m[1] &&
        prev.kind === row.kind &&
        prev.dir === row.dir &&
        prev.doc === row.doc
      ) {
        prev.last = p.id;
        prev.name = `${prev.first}–${p.id}`;
        continue;
      }
      rows.push(row);
    }
    return rows;
  }

  function fieldText(f: PropField): string {
    if (f.options?.length) return f.options.map((o) => o.label).join(' · ');
    if (f.type === 'bool') return 'on or off';
    if (f.min !== undefined && f.max !== undefined) {
      const fmt = (n: number) =>
        f.type === 'hex' ? '0x' + n.toString(16).toUpperCase().padStart(2, '0') : String(n);
      return `${fmt(f.min)} to ${fmt(f.max)}`;
    }
    return f.type === 'text' ? 'text' : '';
  }

  const parts = $derived(
    (entry.parts ?? [])
      .map((t) => PART_DEFS[t])
      .filter((d) => !!d)
      .map((def) => ({
        def,
        pins: pinRows(def.ports(def.defaults)),
        pinDocs: def.ports(def.defaults).some((q) => !!q.doc),
        size: def.size(def.defaults),
        table: explain(def.type, def, def.defaults).table,
      })),
  );

  const forms = $derived(
    entry.mnemonic
      ? DEFAULT_MICROCODE.instructions
          .filter((i) => i.mnemonic === entry.mnemonic)
          .map((i) => {
            const c = instructionCycles(DEFAULT_MICROCODE, i);
            return {
              def: i,
              cycles: c.min === c.max ? `${c.min}` : `${c.min}–${c.max}`,
              steps: formatSteps(i.steps),
            };
          })
      : [],
  );

  const related = $derived((entry.related ?? []).map((id) => guideEntry(id)).filter((e) => !!e));
  const mentioned = $derived(
    backlinks(entry.id)
      .filter((e) => !(entry.related ?? []).includes(e.id))
      .slice(0, 8),
  );

  function follow(e: MouseEvent, id: string): void {
    if (!onlink || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    onlink(id);
  }
</script>

<article class="entry" aria-labelledby="entry-title">
  <p class="category">{CATEGORY_NAMES[entry.category]}</p>
  <h2 id="entry-title">{entry.title}</h2>
  <p class="lead">{entry.summary}</p>

  {#if entry.tryIt && ontry}
    <div class="try">
      <button class="btn btn-primary" onclick={() => ontry(entry)}>
        <Icon name="play" size={16} /> Try it
      </button>
      <span class="muted">Adds {entry.tryIt.label} to your board, with a note saying what to do.</span>
    </div>
  {/if}

  <Rich text={entry.body} {onlink} />

  {#if entry.analogy}
    <aside class="analogy">
      <Icon name="bulb" size={16} />
      <div><b>It’s like…</b> <Rich text={entry.analogy} {onlink} /></div>
    </aside>
  {/if}

  {#if forms.length}
    <h3>Forms</h3>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Opcode</th><th>Written as</th><th>Bytes</th><th>Clock ticks</th><th>Flags</th><th>
              What it does
            </th>
          </tr>
        </thead>
        <tbody>
          {#each forms as g (g.def.opcode)}
            <tr>
              <td class="mono">0x{g.def.opcode.toString(16).toUpperCase().padStart(2, '0')}</td>
              <td class="mono nowrap">{g.def.syntax}</td>
              <td>{g.def.operand === 'none' ? 1 : 2}</td>
              <td>{g.cycles}</td>
              <td class="mono">{g.def.flags ?? '–'}</td>
              <td>{g.def.summary}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <details>
      <summary>Micro-steps (after the 2-step fetch)</summary>
      {#each forms as g (g.def.opcode)}
        <p class="steps"><span class="mono nowrap">{g.def.syntax}</span> <code>{g.steps}</code></p>
      {/each}
      <p class="muted small">
        Each step is one clock tick. See <a
          class="link"
          href={href('guide', ['microcode'])}
          onclick={(e) => follow(e, 'microcode')}
        >
          Microcode
        </a> for what the signals mean.
      </p>
    </details>
  {/if}

  {#each parts as p (p.def.type)}
    <section class="facts" aria-label="{p.def.name}: pins and settings">
      <h3>{p.def.name}</h3>
      <p class="small muted">
        {p.def.blurb}
        {p.def.power ? `Draws ${p.def.power} power unit${p.def.power > 1 ? 's' : ''}.` : 'Needs no power.'}
        {#if p.def.maxHz}Rated up to {fmtHz(p.def.maxHz)}.{/if}
        {p.size.w} × {p.size.h} cells.
      </p>
      {#if p.table}
        <table class="truth" aria-label="Truth table">
          <thead>
            <tr>
              {#each p.table.head as h (h)}<th>{h}</th>{/each}
            </tr>
          </thead>
          <tbody>
            {#each p.table.rows as row, i (i)}
              <tr>
                {#each row as v, j (j)}<td class:hi={v === 1}>{v}</td>{/each}
              </tr>
            {/each}
          </tbody>
        </table>
      {/if}
      {#if p.pins.length}
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Pin</th><th>Signal</th><th>Direction</th>{#if p.pinDocs}<th>What it’s for</th>{/if}
              </tr>
            </thead>
            <tbody>
              {#each p.pins as pin (pin.name)}
                <tr>
                  <td class="mono nowrap">{pin.name}</td><td>{pin.kind}</td><td>{pin.dir}</td>
                  {#if p.pinDocs}<td>{pin.doc}</td>{/if}
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
      {#if p.def.fields.length}
        <dl class="fields">
          {#each p.def.fields as f (f.key)}
            <dt>{f.label}</dt>
            <dd>
              {fieldText(f)}{#if f.help}<span class="muted"> {fieldText(f) ? '· ' : ''}{f.help}</span>{/if}
            </dd>
          {/each}
        </dl>
      {/if}
    </section>
  {/each}

  {#if entry.deeper}
    <details class="deeper">
      <summary>Going deeper</summary>
      <Rich text={entry.deeper} {onlink} />
    </details>
  {/if}

  {#if related.length}
    <h3>Read next</h3>
    <ul class="related">
      {#each related as r (r.id)}
        <li>
          <a class="link" href={href('guide', [r.id])} onclick={(e) => follow(e, r.id)}>{r.title}</a>
          <span class="muted">{r.summary}</span>
        </li>
      {/each}
    </ul>
  {/if}
  {#if mentioned.length}
    <p class="small muted mentioned">
      Mentioned in:
      {#each mentioned as m, i (m.id)}{#if i},
        {/if}<a class="link" href={href('guide', [m.id])} onclick={(e) => follow(e, m.id)}>
          {m.title}
        </a>{/each}
    </p>
  {/if}
</article>

<style>
  .entry {
    max-width: 720px;
  }
  .category {
    margin: 0 0 6px;
    font-family: var(--font-head);
    font-size: 10px;
    color: var(--ui-accent2);
    text-transform: uppercase;
  }
  h2 {
    margin: 0 0 10px;
    font-size: 18px;
    color: var(--ui-accent);
    line-height: 1.4;
  }
  h3 {
    font-size: 12px;
    color: var(--ui-accent);
    margin: 22px 0 8px;
  }
  .lead {
    font-size: 21px;
    margin: 0 0 14px;
  }
  .try {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 12px;
    margin: 0 0 18px;
    padding: 10px 12px;
    background: var(--ui-bg);
    border: 2px dashed var(--ui-panel-hi);
  }
  .try .muted {
    font-size: 17px;
  }
  .analogy {
    display: flex;
    gap: 10px;
    margin: 4px 0 14px;
    padding: 10px 12px;
    background: var(--ui-bg);
    border-left: 4px solid var(--ui-accent2);
    color: var(--ui-text);
  }
  .analogy :global(.icon) {
    flex: none;
    margin-top: 4px;
    color: var(--ui-accent2);
  }
  .analogy :global(.rich p:last-child) {
    margin-bottom: 0;
  }
  .analogy :global(.rich) {
    display: inline;
  }
  .analogy :global(.rich p) {
    display: inline;
  }
  .table-wrap {
    overflow-x: auto;
    margin: 0 0 12px;
  }
  table {
    border-collapse: collapse;
    font-size: 17px;
    width: 100%;
  }
  th,
  td {
    text-align: left;
    padding: 4px 8px;
    border-bottom: 2px solid var(--ui-panel-hi);
    vertical-align: top;
  }
  th {
    font-family: var(--font-head);
    font-size: 9px;
    color: var(--ui-text-dim);
    font-weight: normal;
  }
  .nowrap {
    white-space: nowrap;
  }
  .truth {
    width: auto;
    margin: 0 0 12px;
    font-family: var(--font-mono);
  }
  .truth td,
  .truth th {
    text-align: center;
    padding: 2px 12px;
  }
  .truth td.hi {
    color: var(--ui-ok);
  }
  .facts {
    margin-top: 8px;
  }
  .fields {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 4px 14px;
    margin: 0 0 12px;
    font-size: 17px;
  }
  .fields dt {
    color: var(--ui-accent2);
  }
  .fields dd {
    margin: 0;
  }
  details {
    margin: 12px 0;
  }
  summary {
    cursor: pointer;
    color: var(--ui-accent);
    font-size: 18px;
  }
  .deeper :global(.rich) {
    margin-top: 8px;
  }
  .steps {
    margin: 6px 0;
    font-size: 16px;
  }
  .steps code {
    font-family: var(--font-mono);
    color: var(--ui-accent2);
    margin-left: 8px;
  }
  .related {
    list-style: none;
    padding: 0;
    margin: 0 0 12px;
  }
  .related li {
    margin: 0 0 8px;
    font-size: 18px;
  }
  .related .muted {
    display: block;
    font-size: 16px;
  }
  .link {
    color: var(--ui-info);
    text-decoration: underline;
    text-decoration-thickness: 2px;
    text-underline-offset: 3px;
  }
  .link:hover,
  .link:focus-visible {
    color: var(--ui-accent);
  }
  .small {
    font-size: 16px;
  }
  .mentioned {
    margin-top: 16px;
  }
</style>
