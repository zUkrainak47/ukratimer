// Prefer the current puzzle whenever its notation fits. Move counts cannot
// distinguish puzzles reliably, especially for custom and trainer scrambles.
const TYPE_PUZZLES = {
    ll: '333', pll: '333', cmll: '333', zbll: '333', lsll: '333',
    '222cll': '222', '222eg1': '222', '222eg2': '222', pyrl4e: 'pyram',
};
const CUBE_PUZZLES = ['222', '333', '444', '555', '666', '777'];
const SCRAMBLE_TYPES = new Set([...CUBE_PUZZLES, ...Object.keys(TYPE_PUZZLES), 'pyram', 'skewb', 'fto', 'sq1', 'clock', 'minx']);

export function normalizeSolveScrambleType(value) {
    const type = typeof value === 'string' ? value.trim().toLowerCase() : '';
    return SCRAMBLE_TYPES.has(type) ? type : null;
}

export function inferScrambleType(scramble, preferredType = '333') {
    const text = String(scramble ?? '').trim().replace(/[’′]/g, "'");
    const moves = text.split(/\s+/).filter(Boolean);
    const preferredPuzzle = TYPE_PUZZLES[preferredType] || preferredType;
    if (!moves.length) return preferredType;

    if (/\(-?\d+\s*,\s*-?\d+\)/.test(text) && /^[\s\d(),/+-]+$/.test(text)) return 'sq1';
    if (moves.some((move) => /^(?:UR|DR|DL|UL|ALL|[URDL])\d[+-]$/.test(move))) return 'clock';
    if (moves.some((move) => /^[RD](?:\+\+|--)$/.test(move))) return 'minx';
    if (moves.some((move) => /^(?:BL|BR)'?$/.test(move))) return 'fto';
    const fitsPyraminx = moves.every((move) => /^[ULRBulrb]'?$/.test(move));
    if (preferredPuzzle === 'pyram' && fitsPyraminx) return preferredType;
    if (preferredPuzzle === 'skewb' && moves.every((move) => /^[ULRB]'?$/.test(move))) return preferredType;
    if (preferredPuzzle === 'fto' && moves.every((move) => /^[URFDLB]'?$/.test(move))) return preferredType;

    if (moves.every((move) => /^(?:[234]?[URFDLB]w?|[urfdlb]|[MESxyz])(?:2'?|')?$/.test(move))) {
        const innerMoves = moves.some((move) => /w|^[234urfdlbMES]/.test(move));
        const layerCount = Math.max(0, ...moves.map((move) => Number(move.match(/^([234])[URFDLB]/)?.[1]) || 0));
        const puzzleSize = Number(preferredPuzzle[0]);
        if (CUBE_PUZZLES.includes(preferredPuzzle)
            && (!innerMoves || puzzleSize >= 3)
            && puzzleSize >= layerCount) return preferredType;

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
