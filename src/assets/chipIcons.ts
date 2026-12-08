/**
 * Original 8×8 starter icons for custom chips. Each pixel is one hex digit, a colour of
 * the 16-colour palette (see `styles/palette.ts`: 5 bone, 8 lime, 9 amber, b brick,
 * c sky, f teal…), or `.` for clear.
 */
export interface ChipIconPreset {
  name: string;
  rows: string[];
}

export const CHIP_ICONS: ChipIconPreset[] = [
  {
    name: 'Plus',
    rows: ['........', '...99...', '...99...', '.999999.', '.999999.', '...99...', '...99...', '........'],
  },
  {
    name: 'Bolt',
    rows: ['.....9..', '....99..', '...99...', '..99999.', '....99..', '...99...', '..99....', '..9.....'],
  },
  {
    name: 'Clock wave',
    rows: ['........', 'fff..fff', '..f..f..', '..f..f..', '..f..f..', '..f..f..', '..ffff..', '........'],
  },
  {
    name: 'Gate',
    rows: ['........', '.cccc...', '.c...c..', '.c....c.', '.c....c.', '.c...c..', '.cccc...', '........'],
  },
  {
    name: 'Memory',
    rows: ['........', '.858585.', '........', '.585858.', '........', '.858585.', '........', '........'],
  },
  {
    name: 'Arrow',
    rows: ['........', '....5...', '....55..', '.555555.', '.555555.', '....55..', '....5...', '........'],
  },
  {
    name: 'Heart',
    rows: ['........', '.bb..bb.', 'bbbbbbbb', 'bbbbbbbb', '.bbbbbb.', '..bbbb..', '...bb...', '........'],
  },
  {
    name: 'Face',
    rows: ['..8888..', '.8....8.', '8.8..8.8', '8......8', '8.8..8.8', '8..88..8', '.8....8.', '..8888..'],
  },
  {
    name: 'Star',
    rows: ['...99...', '...99...', '99999999', '.999999.', '..9999..', '.99..99.', '.9....9.', '........'],
  },
];

/** An empty icon. */
export const blankIcon = (): string[] => Array.from({ length: 8 }, () => '........');

/** Any icon, cleaned up to exactly 8 rows of 8 pixels. */
export function fullIcon(rows: readonly string[]): string[] {
  return Array.from({ length: 8 }, (_, y) =>
    Array.from({ length: 8 }, (_, x) => {
      const c = (rows[y] ?? '')[x] ?? '.';
      return /[0-9a-f]/i.test(c) ? c.toLowerCase() : '.';
    }).join(''),
  );
}
