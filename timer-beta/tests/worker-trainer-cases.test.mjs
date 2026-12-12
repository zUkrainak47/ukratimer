import test from 'node:test';
import assert from 'node:assert/strict';
import { createScrambleWorkerContext } from './helpers/scramble-worker-harness.mjs';
import { WORKER_TRAINER_CASES } from '../src/features/trainers/workerCases.ts';
import { CMLL_CASE_IDS, ZBLL_CASE_IDS, DEFAULT_ZBLL_CASE_IDS } from '../src/domain/trainers.ts';
import { applyScramble, lastLayerFaceletsToCube } from '../js/cube-display.js';
import { pickTrainerCaseId } from '../src/domain/trainers.ts';
import { createOllCaseScramble } from '../js/oll-cases.js';
import { createPllCaseScramble } from '../js/pll-cases.js';

const AUFS = ['', 'U', 'U2', "U'"];
const SIDE_CYCLE = [1, 5, 4, 2];
const TOP_STICKERS = { 0: [0,1,2,3,4,5,6,7,8], 1: [0,1,2], 2: [0,1,2], 4: [0,1,2], 5: [0,1,2] };
// Compare up to side-colour rotation, ignoring CMLL's unspecified edges.
function signature(cube, reference) {
    return SIDE_CYCLE.map((_, rotation) => {
        const mapping = { 0: 0, 3: 3 };
        SIDE_CYCLE.forEach((color, i) => { mapping[color] = SIDE_CYCLE[(i + rotation) % 4]; });
        return Object.entries(TOP_STICKERS).flatMap(([face, indices]) => indices
            .filter((index) => reference[face][index] !== -1)
            .map((index) => mapping[cube[face][index]])).join('');
    }).sort()[0];
}

test('all 535 CMLL/ZBLL cases match the vendored labels, weights, previews, and generated cube states', () => {
    const worker = createScrambleWorkerContext();
    assert.equal(CMLL_CASE_IDS.length, 42);
    assert.equal(ZBLL_CASE_IDS.length, 493);
    assert.equal(DEFAULT_ZBLL_CASE_IDS.length, 472);
    assert.equal(CMLL_CASE_IDS.includes('o-auf'), false);
    for (const [type, cases] of Object.entries(WORKER_TRAINER_CASES)) {
        worker.ensureTypeLoaded(type);
        assert.equal(new Set(cases.map(({ id }) => id)).size, cases.length);
        for (const entry of cases) {
            assert.equal(worker.scrMgr.getExtra(type, 0)[entry.caseIndex].toLowerCase(), entry.id);
            assert.equal(worker.scrMgr.getExtra(type, 1)[entry.caseIndex], entry.weight);
            assert.equal(worker.scrMgr.getExtra(type, 2)(entry.caseIndex)[0], entry.previewFace);
            const reference = lastLayerFaceletsToCube(entry.previewFace);
            const scramble = worker.generateSingle(type, entry.caseIndex);
            const actuals = AUFS.map((auf) => signature(applyScramble(`${scramble} ${auf}`), reference));
            assert.ok(actuals.includes(signature(reference, reference)), `${type} ${entry.id}: ${scramble}`);
            const cube = applyScramble(scramble);
            if (type === 'zbll') {
                for (const face of [1, 2, 4, 5]) assert.ok(cube[face].slice(3).every((color) => color === face), `${entry.id} preserves F2L`);
                assert.ok([1, 3, 5, 7].every((index) => cube[0][index] === 0), `${entry.id} preserves edge orientation`);
            } else {
                for (const face of [1, 4]) assert.ok(cube[face].slice(3).every((color) => color === cube[face][4]), `${entry.id} preserves Roux blocks`);
            }
        }
    }
});

test('equal-probability picking treats every selected case equally and is shared by OLL/PLL', () => {
    const ids = ['a', 'b', 'c'];
    const results = Array.from({ length: 300 }, (_, index) => pickTrainerCaseId(ids, () => (index + 0.5) / 300));
    for (const id of ids) assert.equal(results.filter((value) => value === id).length, 100);
    assert.throws(() => pickTrainerCaseId([]));
    assert.equal(createOllCaseScramble(['1', '57'], () => 0).caseId, '1');
    assert.equal(createOllCaseScramble(['1', '57'], () => 0.999).caseId, '57');
    assert.equal(createPllCaseScramble(['ua', 'h'], () => 0).caseId, 'ua');
    assert.equal(createPllCaseScramble(['ua', 'h'], () => 0.999).caseId, 'h');
});

test('worker rejects invalid case indices and malformed targeted batches', () => {
    const messages = [];
    const worker = createScrambleWorkerContext((message) => messages.push(message));
    for (const request of [
        { action: 'generate', type: 'cmll', caseIndex: -1 },
        { action: 'generate', type: 'zbll', caseIndex: 493 },
        { action: 'generate', type: '333', caseIndex: 0 },
        { action: 'generateBatch', type: 'zbll', count: 2, caseIndices: [0] },
        { action: 'generateBatch', type: 'zbll', count: 2, caseIndices: [0, null] },
    ]) {
        worker.onmessage({ data: { id: messages.length, ...request } });
        assert.equal(messages.at(-1).ok, false);
    }
});
