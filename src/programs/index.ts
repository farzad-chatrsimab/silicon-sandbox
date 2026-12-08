/**
 * The example programs (`src/programs/*.asm`), for the code editor's Examples menu and
 * the tests. Each file starts with a comment block: its first line is the title, the
 * rest (up to the first blank line) says what it does.
 */
const files = import.meta.glob('./*.asm', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>;

export interface ExampleProgram {
  /** File name without `.asm`. */
  id: string;
  title: string;
  summary: string;
  source: string;
}

/** The order they appear in the menu: simplest first. */
const ORDER = [
  'hello',
  'led-counter',
  'adder',
  'multiply',
  'keyboard-echo',
  'fibonacci',
  'sprite',
  'bouncing-pixel',
  'melody',
  'catch',
];

/** Titles as they should read (the files shout them in capitals). */
const TITLES: Record<string, string> = {
  hello: 'Hello, world!',
  'led-counter': 'LED counter',
  'keyboard-echo': 'Keyboard echo',
  'bouncing-pixel': 'Bouncing pixel',
  melody: 'Beep melody',
  catch: 'Catch! (a tiny game)',
};

function describe(id: string, source: string): ExampleProgram {
  const header: string[] = [];
  for (const line of source.split('\n')) {
    const m = line.match(/^;\s?(.*)$/);
    if (!m) break;
    header.push(m[1]!);
  }
  const [first = id, ...rest] = header;
  const title = first.replace(/\s+for the SS-8$/i, '').trim();
  const summary = rest.join(' ').replace(/\s+/g, ' ').trim();
  return { id, title: TITLES[id] ?? title.charAt(0) + title.slice(1).toLowerCase(), summary, source };
}

export const EXAMPLES: ExampleProgram[] = Object.entries(files)
  .map(([path, source]) => describe(path.replace(/^.*\/|\.asm$/g, ''), source))
  .sort((a, b) => {
    const ia = ORDER.indexOf(a.id);
    const ib = ORDER.indexOf(b.id);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.id.localeCompare(b.id);
  });

export function example(id: string): ExampleProgram | undefined {
  return EXAMPLES.find((e) => e.id === id);
}
