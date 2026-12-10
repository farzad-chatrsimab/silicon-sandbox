/**
 * The Field Guide: every part, concept, instruction and tool, readable in any order.
 * Entries are plain data (see `types.ts`); the UI renders them and builds their "Try it"
 * setups on demand.
 */
import { BoardBuilder, type Board } from '../../engine';
import { plainText } from '../markup';
import { CONCEPT_ENTRIES } from './concepts';
import { INSTRUCTION_ENTRIES } from './instructions';
import { LOGIC_ENTRIES } from './logic';
import { PART_ENTRIES } from './parts';
import { TOOL_ENTRIES } from './tools';
import { CATEGORY_NAMES, type GuideCategory, type GuideEntry } from './types';

export { CATEGORY_NAMES, type GuideCategory, type GuideEntry };

/** Every entry, in reading order within each category. */
export const GUIDE: GuideEntry[] = [
  ...CONCEPT_ENTRIES,
  ...PART_ENTRIES,
  ...LOGIC_ENTRIES,
  ...INSTRUCTION_ENTRIES,
  ...TOOL_ENTRIES,
];

export const CATEGORIES: GuideCategory[] = ['concepts', 'parts', 'logic', 'instructions', 'tools'];

const BY_ID = new Map(GUIDE.map((e) => [e.id, e]));

export function guideEntry(id: string): GuideEntry | undefined {
  return BY_ID.get(id);
}

/** The entry for an instruction mnemonic (`lda` → the LDA entry). */
export function instructionEntry(mnemonic: string): GuideEntry | undefined {
  return BY_ID.get(`op-${mnemonic.toLowerCase()}`);
}

/** Entries of one category, in order. */
export function entriesIn(category: GuideCategory): GuideEntry[] {
  return GUIDE.filter((e) => e.category === category);
}

/** The board a "Try it" button drops in (a fragment at the origin, with its note). */
export function tryItBoard(entry: GuideEntry): Board | null {
  if (!entry.tryIt) return null;
  const b = new BoardBuilder(`Try it: ${entry.title}`);
  entry.tryIt.build(b);
  return b.build();
}

/** The entries that link to this one (shown as "Mentioned in"). */
export function backlinks(id: string): GuideEntry[] {
  return GUIDE.filter((e) => e.id !== id && (e.related?.includes(id) || e.body.includes(`[[${id}`)));
}

// ------------------------------------------------------------------ search

interface Indexed {
  entry: GuideEntry;
  title: string;
  keywords: string;
  summary: string;
  text: string;
}

let index: Indexed[] | null = null;

function searchIndex(): Indexed[] {
  index ??= GUIDE.map((entry) => ({
    entry,
    title: entry.title.toLowerCase(),
    keywords: [entry.mnemonic ?? '', ...(entry.keywords ?? []), ...(entry.parts ?? [])]
      .join(' ')
      .toLowerCase(),
    summary: entry.summary.toLowerCase(),
    text: plainText([entry.body, entry.analogy ?? '', entry.deeper ?? ''].join(' ')).toLowerCase(),
  }));
  return index;
}

/**
 * Entries matching a query, best first. Every word must appear somewhere; a hit in the
 * title counts most, then keywords, then the summary, then the text.
 */
export function searchGuide(query: string): GuideEntry[] {
  const words = query
    .toLowerCase()
    .split(/[^a-z0-9#+\-[\]]+/)
    .filter(Boolean);
  if (!words.length) return [];
  const scored: { entry: GuideEntry; score: number }[] = [];
  for (const it of searchIndex()) {
    let score = 0;
    let all = true;
    for (const w of words) {
      let s = 0;
      if (it.title === w) s += 20;
      if (it.title.startsWith(w)) s += 8;
      if (it.title.includes(w)) s += 6;
      if (it.keywords.split(' ').includes(w)) s += 5;
      else if (it.keywords.includes(w)) s += 3;
      if (it.summary.includes(w)) s += 2;
      if (it.text.includes(w)) s += 1;
      if (!s) {
        all = false;
        break;
      }
      score += s;
    }
    if (all) scored.push({ entry: it.entry, score });
  }
  return scored.sort((a, b) => b.score - a.score).map((s) => s.entry);
}
