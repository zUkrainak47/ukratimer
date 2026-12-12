import test from 'node:test';
import assert from 'node:assert/strict';
import { inferScrambleType } from '../src/domain/scrambles.ts';
import { normalizeSolveScrambleType } from '../src/domain/scrambles.ts';

const repeat = (moves, count) => Array.from({ length: count }, (_, i) => moves[i % moves.length]).join(' ');

test('recorded scramble types accept only supported puzzle and subset IDs', () => {
    for (const type of ['333', '222', '444', '555', '666', '777', 'll', 'pll', 'cmll', 'zbll', 'lsll', '222cll', '222eg1', '222eg2', 'pyram', 'pyrl4e', 'skewb', 'fto', 'sq1', 'clock', 'minx']) {
        assert.equal(normalizeSolveScrambleType(` ${type.toUpperCase()} `), type);
    }
    for (const value of [null, undefined, {}, 333, '', 'bogus', '333rm']) {
        assert.equal(normalizeSolveScrambleType(value), null);
    }
});

test('detects distinctive puzzle notation despite a different session puzzle', () => {
    for (const [scramble, expected] of [
        ['(1, 0) / (-3, -2) / (0, 3)', 'sq1'],
        ['UR3+ DR2- DL0+ UL5- U6+ R0+ D2- L4+ ALL1+ y2 U1+ R2-', 'clock'],
        ["R++ D-- R-- D++ U'", 'minx'],
        ["U F' R BR L' BL U'", 'fto'],
    ]) assert.equal(inferScrambleType(scramble, '333'), expected, scramble);
});

test('ambiguous notation keeps a compatible current puzzle regardless of length', () => {
    const sune = "R U R' U R U2 R'";
    for (const type of ['222', '333', '444', '555', '666', '777', 'll', 'pll', 'cmll', 'zbll', 'lsll', '222cll']) {
        assert.equal(inferScrambleType(sune, type), type);
    }
    for (const count of [3, 29, 48, 60, 80, 100]) {
        const scramble = repeat(['R', 'Uw2', "F'", 'Rw', 'L2'], count);
        for (const type of ['333', '444', '555', '666', '777', 'cmll']) {
            assert.equal(inferScrambleType(scramble, type), type);
        }
    }
    const tipsOrWideTurns = "U L' R B' U R' L B u r' b";
    for (const type of ['pyram', 'pyrl4e', '333', '444']) {
        assert.equal(inferScrambleType(tipsOrWideTurns, type), type);
    }
});

test('incompatible current puzzles switch to a matching notation family', () => {
    for (const type of ['sq1', 'clock', 'minx', 'pyram', 'skewb', 'fto']) {
        assert.equal(inferScrambleType("R U R' U R U2 R'", type), '333');
    }
    assert.equal(inferScrambleType("U L' R B' u r' b", 'sq1'), 'pyram');
    assert.equal(inferScrambleType("Rw U2 F' Rw'", 'sq1'), '444');
    assert.equal(inferScrambleType("3Uw2 R F'", 'sq1'), '666');
    assert.equal(inferScrambleType("4Rw U2", 'sq1'), '777');
    assert.equal(inferScrambleType("Rw U2 F' Rw'", '222'), '444');
});

test('uses session context for overlapping notation and keeps matching trainer subsets', () => {
    const overlapping = "R U' L B' R' L U B";
    assert.equal(inferScrambleType(overlapping, 'pyram'), 'pyram');
    assert.equal(inferScrambleType(overlapping, 'skewb'), 'skewb');
    assert.equal(inferScrambleType("R U2 F' R2 U' F2 R U F2", '222eg1'), '222eg1');
    assert.equal(inferScrambleType("R U R' U' M2 U M2", 'pll'), 'pll');
    assert.equal(inferScrambleType('custom notation', '444'), '444');
    assert.equal(inferScrambleType('', '555'), '555');
});
