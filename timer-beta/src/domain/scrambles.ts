import { trainerIds, trainers } from './trainers.ts';
export const SCRAMBLE_TYPE_OPTIONS = Object.freeze([
  { id: '333', menuLabel: '3x3x3', buttonLabel: '3x3x3', generator: 'worker', eventId: '333' },
  { id: '222', menuLabel: '2x2x2', buttonLabel: '2x2x2', generator: 'worker', eventId: '222' },
  { id: '444', menuLabel: '4x4x4', buttonLabel: '4x4x4', generator: 'worker', eventId: '444' },
  { id: '555', menuLabel: '5x5x5', buttonLabel: '5x5x5', generator: 'worker', eventId: '555' },
  { id: '666', menuLabel: '6x6x6', buttonLabel: '6x6x6', generator: 'worker', eventId: '666' },
  { id: '777', menuLabel: '7x7x7', buttonLabel: '7x7x7', generator: 'worker', eventId: '777' },
  { id: 'pyram', menuLabel: 'Pyraminx', buttonLabel: 'Pyra', generator: 'worker', eventId: 'pyram' },
  { id: 'minx', menuLabel: 'Megaminx', buttonLabel: 'Mega', generator: 'worker', eventId: 'minx' },
  { id: 'skewb', menuLabel: 'Skewb', buttonLabel: 'Skewb', generator: 'worker', eventId: 'skewb' },
  { id: 'sq1', menuLabel: 'Square-1', buttonLabel: 'Sq-1', generator: 'worker', eventId: 'sq1' },
  { id: 'clock', menuLabel: 'Clock', buttonLabel: 'Clock', generator: 'worker', eventId: 'clock' },
  { id: 'fto', menuLabel: 'FTO', buttonLabel: 'FTO', generator: 'worker', eventId: 'fto' },
  ...[...trainerIds]
    .sort((a, b) => trainers[a].order - trainers[b].order)
    .map((key) => {
      const { scrambleType: id, label, generator } = trainers[key];
      return { id, menuLabel: label, buttonLabel: label, generator };
    }),
  { id: 'lsll', menuLabel: 'LSLL', buttonLabel: 'LSLL', generator: 'worker' },
  { id: '222cll', menuLabel: 'CLL', buttonLabel: 'CLL', generator: 'custom' },
  { id: '222eg1', menuLabel: 'EG1', buttonLabel: 'EG1', generator: 'custom' },
  { id: '222eg2', menuLabel: 'EG2', buttonLabel: 'EG2', generator: 'custom' },
  { id: 'pyrl4e', menuLabel: 'L4E', buttonLabel: 'L4E', generator: 'custom' },
] as const);

export type ScrambleType = (typeof SCRAMBLE_TYPE_OPTIONS)[number]['id'];
export type PuzzleType = Extract<(typeof SCRAMBLE_TYPE_OPTIONS)[number], { eventId: string }>['id'];
export type ScrambleEntry = {
  type: ScrambleType;
  text: string;
  caseId: string | null;
  isManual: boolean;
};
// Prefer the current puzzle whenever its notation fits. Move counts cannot
// distinguish puzzles reliably, especially for custom and trainer scrambles.
export const SUBSET_MENU_ORDER = {
  '333': ['ll', 'pll', 'zbll', 'lsll', 'cmll'],
  '222': ['222cll', '222eg1', '222eg2'],
  pyram: ['pyrl4e'],
} as const satisfies Partial<Record<PuzzleType, readonly ScrambleType[]>>;
export const TYPE_PUZZLES: Partial<Record<ScrambleType, PuzzleType>> = Object.fromEntries(
  Object.entries(SUBSET_MENU_ORDER).flatMap(([puzzle, types]) => types.map((type) => [type, puzzle])),
);
const CUBE_PUZZLES = ['222', '333', '444', '555', '666', '777'];
const SCRAMBLE_TYPES = new Set<string>(SCRAMBLE_TYPE_OPTIONS.map((option) => option.id));
export function isScrambleType(value: string): value is ScrambleType {
  return SCRAMBLE_TYPES.has(value);
}

export function normalizeSolveScrambleType(value: unknown) {
  const type = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return isScrambleType(type) ? type : null;
}

export function inferScrambleType(scramble: unknown, preferredType: ScrambleType = '333'): ScrambleType {
  const text = String(scramble ?? '')
    .trim()
    .replace(/[’′]/g, "'");
  const moves = text.split(/\s+/).filter(Boolean);
  const preferredPuzzle = TYPE_PUZZLES[preferredType] || preferredType;
  if (!moves.length) return preferredType;

  if (/\(-?\d+\s*,\s*-?\d+\)/.test(text) && /^[\s\d(),/+-]+$/.test(text)) return 'sq1';
  if (moves.some((move) => /^(?:UR|DR|DL|UL|ALL|[URDL])\d[+-]$/.test(move))) return 'clock';
  if (moves.some((move) => /^[RD](?:\+\+|--)$/.test(move))) return 'minx';
  if (moves.some((move) => /^(?:BL|BR)'?$/.test(move))) return 'fto';
  const fitsPyraminx = moves.every((move) => /^[ULRBulrb]'?$/.test(move));
  if (preferredPuzzle === 'pyram' && fitsPyraminx) return preferredType;
  if (preferredPuzzle === 'skewb' && moves.every((move) => /^[ULRB]'?$/.test(move)))
    return preferredType;
  if (preferredPuzzle === 'fto' && moves.every((move) => /^[URFDLB]'?$/.test(move)))
    return preferredType;

  if (moves.every((move) => /^(?:[234]?[URFDLB]w?|[urfdlb]|[MESxyz])(?:2'?|')?$/.test(move))) {
    const innerMoves = moves.some((move) => /w|^[234urfdlbMES]/.test(move));
    const layerCount = Math.max(
      0,
      ...moves.map((move) => Number(move.match(/^([234])[URFDLB]/)?.[1]) || 0),
    );
    const puzzleSize = Number(preferredPuzzle[0]);
    if (
      CUBE_PUZZLES.includes(preferredPuzzle) &&
      (!innerMoves || puzzleSize >= 3) &&
      puzzleSize >= layerCount
    )
      return preferredType;

    // The current puzzle is incompatible. Pick a matching family without
    // pretending that overlapping cube sizes or subsets can be recovered.
    if (fitsPyraminx && moves.some((move) => /^[ulrb]/.test(move))) return 'pyram';
    if (layerCount >= 4) return '777';
    if (layerCount === 3) return '666';
    if (moves.some((move) => /^[234]?[URFDLB]w/.test(move))) return '444';
    return '333';
  }
  return preferredType;
}
