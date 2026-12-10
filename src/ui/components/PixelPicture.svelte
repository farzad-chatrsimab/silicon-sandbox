<script lang="ts">
  /** A small picture from rows of `#` (lit) and `.` (dark), drawn as crisp pixels. */
  interface Props {
    rows: string[];
    label: string;
    /** Screen pixels per picture pixel. */
    scale?: number;
    color?: string;
  }
  let { rows, label, scale = 6, color = 'var(--ui-accent)' }: Props = $props();

  const w = $derived(Math.max(1, ...rows.map((r) => r.length)));
  const h = $derived(Math.max(1, rows.length));
  const lit = $derived(rows.flatMap((r, y) => [...r].flatMap((c, x) => (c === '#' ? [{ x, y }] : []))));
</script>

<figure class="pic">
  <svg
    width={w * scale}
    height={h * scale}
    viewBox="0 0 {w} {h}"
    role="img"
    aria-label="{label}: a {w} by {h} pixel picture"
    shape-rendering="crispEdges"
  >
    <rect width={w} height={h} fill="var(--c0)" />
    {#each lit as p (p.y * 64 + p.x)}<rect x={p.x} y={p.y} width="1" height="1" fill={color} />{/each}
  </svg>
  <figcaption>{label}</figcaption>
</figure>

<style>
  .pic {
    margin: 0;
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
  }
  svg {
    border: 2px solid var(--ui-border);
    max-width: 100%;
    height: auto;
  }
  figcaption {
    font-size: 14px;
    color: var(--ui-text-dim);
  }
</style>
