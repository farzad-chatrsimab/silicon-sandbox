/**
 * The shape of a Field Guide entry. Entries are plain data: text in the tiny markup of
 * `../markup.ts`, links to other entries by id, and a "Try it" setup that builds a small
 * circuit to drop onto the board.
 */
import type { BoardBuilder } from '../../engine';

export type GuideCategory = 'concepts' | 'parts' | 'logic' | 'instructions' | 'tools';

export const CATEGORY_NAMES: Record<GuideCategory, string> = {
  concepts: 'Big ideas',
  parts: 'Computer parts',
  logic: 'Logic parts',
  instructions: 'Instructions',
  tools: 'Tools',
};

export interface TryIt {
  /** A few words: what gets added ("two switches, an AND gate and a lamp"). */
  label: string;
  /**
   * Build the setup on an empty builder, starting at (0, 0). It should include a note
   * saying what to do with it.
   */
  build(b: BoardBuilder): void;
}

export interface GuideEntry {
  id: string;
  title: string;
  category: GuideCategory;
  /** One sentence, for lists and search results. */
  summary: string;
  /** The main text. */
  body: string;
  /** "It's like…": a comparison with something from everyday life. */
  analogy?: string;
  /** More detail for the curious. */
  deeper?: string;
  /** Other entries worth reading next. */
  related?: string[];
  /** Extra words people might search for. */
  keywords?: string[];
  /** Part types this entry is about: their pins and settings are listed under the text. */
  parts?: string[];
  /** The instruction this entry is about: its forms, timing and micro-steps are listed. */
  mnemonic?: string;
  tryIt?: TryIt;
}
