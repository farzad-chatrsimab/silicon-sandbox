<script lang="ts">
  /**
   * Renders Field Guide text (see `content/markup.ts`). The text is parsed into data and
   * drawn with ordinary elements, never injected as HTML.
   */
  import { parseMarkup, type Inline } from '../../content/markup';
  import { href } from '../route';

  interface Props {
    text: string;
    /** Follow a link to another entry. Without it, links are plain `#/guide/…` links. */
    onlink?: (id: string) => void;
  }
  let { text, onlink }: Props = $props();

  const blocks = $derived(parseMarkup(text));

  function follow(e: MouseEvent, to: string): void {
    if (!onlink || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    onlink(to);
  }

  /** Split a code line into code and comment, so comments can be drawn dimmer. */
  function splitComment(line: string): [string, string] {
    let quoted: string | null = null;
    for (let i = 0; i < line.length; i++) {
      const c = line[i]!;
      if (quoted) {
        if (c === quoted) quoted = null;
      } else if (c === '"' || c === "'") quoted = c;
      else if (c === ';') return [line.slice(0, i), line.slice(i)];
    }
    return [line, ''];
  }

  /** A line break inside the code block. */
  const NL = '\n';
</script>

{#snippet inline(
  items: Inline[],
)}{#each items as it, k (k)}{#if it.t === 'text'}{it.text}{:else if it.t === 'b'}<b>
        {it.text}
      </b>{:else if it.t === 'i'}<i>{it.text}</i>{:else if it.t === 'code'}<code>{it.text}</code>{:else}<a
        class="link"
        href={href('guide', [it.to])}
        onclick={(e) => follow(e, it.to)}
      >
        {it.text}
      </a>{/if}{/each}{/snippet}

<div class="rich">
  {#each blocks as b, i (i)}
    {#if b.t === 'p'}
      <p>{@render inline(b.body)}</p>
    {:else if b.t === 'h'}
      <h3>{b.text}</h3>
    {:else if b.t === 'ul'}
      <ul>
        {#each b.items as item, j (j)}<li>{@render inline(item)}</li>{/each}
      </ul>
    {:else if b.t === 'note'}
      <aside class="note">{@render inline(b.body)}</aside>
    {:else}
      <pre class="code" data-lang={b.lang || undefined}><code
          >{#each b.text.split('\n') as line, j (j)}{@const [code, comment] =
              splitComment(line)}{code}{#if comment}<span class="comment">{comment}</span
              >{/if}{NL}{/each}</code
        ></pre>
    {/if}
  {/each}
</div>

<style>
  .rich {
    font-size: 19px;
    line-height: 1.45;
  }
  .rich p {
    margin: 0 0 12px;
  }
  h3 {
    font-size: 12px;
    color: var(--ui-accent);
    margin: 20px 0 8px;
  }
  ul {
    margin: 0 0 12px;
    padding-left: 22px;
  }
  li {
    margin: 2px 0;
  }
  li::marker {
    color: var(--ui-accent);
  }
  code {
    font-family: var(--font-mono);
    font-size: 0.95em;
    color: var(--ui-accent2);
  }
  .note {
    margin: 0 0 12px;
    padding: 8px 12px;
    border-left: 4px solid var(--ui-accent);
    background: var(--ui-bg);
  }
  .code {
    margin: 0 0 12px;
    padding: 10px 12px;
    background: var(--c0);
    border: 2px solid var(--ui-panel-hi);
    font-family: var(--font-mono);
    font-size: 16px;
    line-height: 1.3;
    overflow-x: auto;
    white-space: pre;
  }
  .code code {
    color: var(--ui-text);
  }
  .comment {
    color: var(--ui-text-dim);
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
</style>
