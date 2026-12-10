/**
 * The Field Guide's tiny text format. It is parsed into plain data and rendered by a
 * Svelte component, never injected as HTML.
 *
 *   Paragraphs are separated by blank lines.
 *   ## A heading
 *   - list items, one per line
 *   > a callout (tips, analogies)
 *   ```asm            a code block, until the closing ```
 *   **bold**, _italic_, `code`, [[cpu]] or [[cpu|the CPU]] (a link to another entry)
 */

export type Inline =
  | { t: 'text'; text: string }
  | { t: 'b'; text: string }
  | { t: 'i'; text: string }
  | { t: 'code'; text: string }
  | { t: 'link'; to: string; text: string };

export type Block =
  | { t: 'p'; body: Inline[] }
  | { t: 'h'; text: string }
  | { t: 'ul'; items: Inline[][] }
  | { t: 'note'; body: Inline[] }
  | { t: 'code'; lang: string; text: string };

// `_italic_` only between non-word characters, so names like T_CTRL stay as they are.
const INLINE =
  /\*\*(.+?)\*\*|(?<![A-Za-z0-9])_([^_]+?)_(?![A-Za-z0-9])|`([^`]+)`|\[\[([a-z0-9-]+)(?:\|([^\]]+))?\]\]/g;

/** Parse bold, italic, code and links inside one paragraph. */
export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of src.matchAll(INLINE)) {
    const at = m.index;
    if (at > last) out.push({ t: 'text', text: src.slice(last, at) });
    if (m[1] !== undefined) out.push({ t: 'b', text: m[1] });
    else if (m[2] !== undefined) out.push({ t: 'i', text: m[2] });
    else if (m[3] !== undefined) out.push({ t: 'code', text: m[3] });
    else out.push({ t: 'link', to: m[4]!, text: m[5] ?? m[4]! });
    last = at + m[0].length;
  }
  if (last < src.length) out.push({ t: 'text', text: src.slice(last) });
  return out;
}

/** Parse a whole entry into blocks. */
export function parseMarkup(src: string): Block[] {
  const blocks: Block[] = [];
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  let para: string[] = [];
  let list: string[] = [];
  let note: string[] = [];

  const flush = () => {
    if (para.length) blocks.push({ t: 'p', body: parseInline(para.join(' ')) });
    if (list.length) blocks.push({ t: 'ul', items: list.map(parseInline) });
    if (note.length) blocks.push({ t: 'note', body: parseInline(note.join(' ')) });
    para = [];
    list = [];
    note = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    const line = raw.trim();
    if (line.startsWith('```')) {
      flush();
      const lang = line.slice(3).trim();
      const code: string[] = [];
      for (i++; i < lines.length && !lines[i]!.trim().startsWith('```'); i++) code.push(lines[i]!);
      blocks.push({ t: 'code', lang, text: dedent(code).join('\n') });
      continue;
    }
    if (!line) {
      flush();
      continue;
    }
    if (line.startsWith('## ')) {
      flush();
      blocks.push({ t: 'h', text: line.slice(3).trim() });
    } else if (line.startsWith('- ')) {
      if (para.length || note.length) flush();
      list.push(line.slice(2).trim());
    } else if (line.startsWith('> ')) {
      if (para.length || list.length) flush();
      note.push(line.slice(2).trim());
    } else if (list.length && /^\s+/.test(raw)) {
      // An indented line continues the list item above it.
      list[list.length - 1] += ' ' + line;
    } else {
      if (list.length || note.length) flush();
      para.push(line);
    }
  }
  flush();
  return blocks;
}

function dedent(lines: string[]): string[] {
  const indents = lines.filter((l) => l.trim()).map((l) => l.match(/^\s*/)![0].length);
  const cut = indents.length ? Math.min(...indents) : 0;
  return lines.map((l) => l.slice(cut));
}

/** Every entry id a text links to. */
export function linksIn(src: string): string[] {
  return [...src.matchAll(/\[\[([a-z0-9-]+)(?:\|[^\]]+)?\]\]/g)].map((m) => m[1]!);
}

/** The words of a text without any markup (for search). */
export function plainText(src: string): string {
  return src
    .replace(/\[\[[a-z0-9-]+\|([^\]]+)\]\]/g, '$1')
    .replace(/\[\[([a-z0-9-]+)\]\]/g, '$1')
    .replace(/[*_`#>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
