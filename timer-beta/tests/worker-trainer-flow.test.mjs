import test from 'node:test';
import assert from 'node:assert/strict';
import { createStorageHarness } from './helpers/storage-harness.mjs';
import { ScrambleWorkerHarness } from './helpers/scramble-worker-harness.mjs';
import { DEFAULT_ZBLL_CASE_IDS, CMLL_CASE_IDS } from '../src/domain/trainers.ts';
const harness = createStorageHarness();
for (const key of ['indexedDB', 'IDBKeyRange', 'localStorage', 'document']) globalThis[key] = harness[key];
const idleCallbacks = [];
globalThis.window = { setTimeout, clearTimeout, requestIdleCallback: (callback) => { idleCallbacks.push(callback); } };
globalThis.Worker = ScrambleWorkerHarness;
localStorage.setItem('cubetimer_scrambleQueues', JSON.stringify({ cmll: ['R U'], zbll: ['F2 U2'] }));
const scramble = await import('../js/scramble.js');
const db = await import('../js/db.js');
const { sessionManager } = await import('../js/session.js');
const { exportAll, importAll, exportCsTimer, importCsTimer } = await import('../js/storage.js');
const settle = () => new Promise(setImmediate);

test('CMLL/ZBLL generation, selection changes, retries, queues, and selected-case batches use the chosen cases', async () => {
    assert.deepEqual(scramble.getTrainerCaseSelection('cmll'), [...CMLL_CASE_IDS]);
    assert.deepEqual(scramble.getTrainerCaseSelection('zbll'), [...DEFAULT_ZBLL_CASE_IDS]);
    for (const [type, first, second] of [['cmll', 'h-1', 'o-diag'], ['zbll', 'u1-1', 'h4-8']]) {
        scramble.setScrambleType(type);
        scramble.setTrainerCaseSelection(type, [first.toUpperCase(), 'invalid']);
        const initial = await scramble.getScramble();
        assert.match(initial, /\S/);
        assert.notEqual(initial, 'R U');
        assert.notEqual(initial, 'F2 U2');
        assert.deepEqual(scramble.getCurrentTrainerCase(), { trainerId: type, caseId: first });
        const stale = scramble.getScramble();
        scramble.setTrainerCaseSelection(type, [second]);
        assert.equal(await stale, null);
        const current = await scramble.getScramble();
        assert.deepEqual(scramble.getCurrentTrainerCase(), { trainerId: type, caseId: second });
        assert.equal(scramble.getPrevScramble(), initial);
        assert.deepEqual(scramble.getCurrentTrainerCase(), { trainerId: type, caseId: first });
        assert.equal(await scramble.getNextScramble(), current);
        const solve = { scramble: initial, trainerCase: { trainerId: type, caseId: first }, isManual: true };
        assert.equal(scramble.retrySolveScramble(solve), true);
        assert.equal(scramble.getCurrentScramble(), initial);
        assert.deepEqual(scramble.getCurrentTrainerCase(), solve.trainerCase);
        scramble.setCurrentScramble('R U');
        assert.equal(scramble.getCurrentTrainerCase(), null);
        const progress = [];
        const batch = await scramble.generateScrambleBatchForType(type, 4, { useCaseSelection: true, onProgress: (value) => progress.push(value) });
        assert.equal(batch.length, 4);
        const request = ScrambleWorkerHarness.instances[0].requests.filter((entry) => entry.action === 'generateBatch').at(-1);
        assert.equal(new Set(request.caseIndices).size, 1);
        assert.equal(progress.at(-1).completed, 4);
        assert.equal(JSON.parse(localStorage.getItem(`cubetimer_${type}CaseSelection`))[0], second);
    }
});

test('changing selection discards a pending queue fill and persisted queues retain case identities after reload', async () => {
    scramble.setScrambleType('cmll');
    scramble.setTrainerCaseSelection('cmll', ['h-1']);
    await scramble.getScramble();
    // Start queued background work, then invalidate it before the worker reply.
    for (const callback of idleCallbacks.splice(0)) callback();
    scramble.setTrainerCaseSelection('cmll', ['l-2']);
    await settle();
    assert.deepEqual(JSON.parse(localStorage.getItem('cubetimer_scrambleQueues')).cmll, []);
    await scramble.getScramble();
    for (const callback of idleCallbacks.splice(0)) callback();
    await settle();
    const queued = JSON.parse(localStorage.getItem('cubetimer_scrambleQueues')).cmll;
    assert.ok(queued.length > 0);
    assert.ok(queued.every((entry) => entry.caseId === 'l-2'));
    const reloaded = await import('../js/scramble.js?trainer-reload');
    assert.deepEqual(reloaded.getCurrentTrainerCase(), { trainerId: 'cmll', caseId: 'l-2' });
});

test('CMLL/ZBLL solves, stats, and selections survive native and csTimer rewrite/merge backups', async () => {
    scramble.setTrainerCaseSelection('cmll', ['l-2']);
    scramble.setTrainerCaseSelection('zbll', ['h4-8']);
    await db.replaceAllData([{ id: 'source', name: 'Trainer', createdAt: 1, order: 0, scrambleType: 'cmll', settings: {} }], []);
    const manager = new sessionManager.constructor();
    await manager.init();
    for (const [time, type, id] of [[1000, 'cmll', 'l-2'], [2000, 'zbll', 'h4-8']]) {
        manager.addSolve(time, 'R U R\' U\'', false, null, { scrambleType: type, trainerCase: { trainerId: type, caseId: id } });
    }
    await manager.waitForPendingSolvePersistence({ throwOnError: true });
    const verify = async () => {
        const { solves } = await db.getAllData();
        assert.equal(solves.length, 2);
        for (const [type, id] of [['cmll', 'l-2'], ['zbll', 'h4-8']]) {
            const entries = await db.getTrainerCaseSolves(type);
            assert.equal(entries.length, 1);
            assert.deepEqual(entries[0].trainerCase, { trainerId: type, caseId: id });
            assert.equal(entries[0].scrambleType, type);
            assert.deepEqual(JSON.parse(localStorage.getItem(`cubetimer_${type}CaseSelection`)), [id]);
        }
    };
    await verify();
    const backup = await exportAll();
    await importAll(backup);
    await verify();
    await importAll(backup, { mode: 'merge' });
    await verify();
    const csBackup = await exportCsTimer();
    const metadata = JSON.parse(csBackup.properties.ukraTimerMeta);
    assert.deepEqual(metadata.trainerSelections.cmllCaseSelection, ['l-2']);
    assert.deepEqual(metadata.trainerSelections.zbllCaseSelection, ['h4-8']);
    for (const mode of ['rewrite', 'merge']) {
        localStorage.setItem('cubetimer_cmllCaseSelection', '["h-1"]');
        await importCsTimer(csBackup, { mode });
        await verify();
    }
});

test('restoring a selection rejects stale queued cases before first display and preserves eligible entries', async () => {
    await db.replaceAllData([{ id: 'source', name: 'Trainer', createdAt: 1, order: 0, scrambleType: '333', settings: {} }], []);
    localStorage.setItem('cubetimer_activeSessionId', JSON.stringify('source'));
    const cases = [
        ['oll', 'll', '1', '57'], ['pll', 'pll', 'ua', 'h'],
        ['cmll', 'cmll', 'h-1', 'l-2'], ['zbll', 'zbll', 'u1-1', 'h4-8'],
    ];
    const backup = await exportAll();
    const csBackup = await exportCsTimer();
    for (const [trainerId, type, oldId, newId] of cases) {
        const key = trainerId + 'CaseSelection';
        backup[key] = [newId];
        backup.scrambleType = type;
        backup.sessions[0].scrambleType = type;
        const metadata = JSON.parse(csBackup.properties.ukraTimerMeta);
        metadata.trainerSelections[key] = [newId];
        csBackup.properties.ukraTimerMeta = JSON.stringify(metadata);
        csBackup.properties.scrType = trainerId;
        csBackup.properties.sessionData = JSON.stringify({ 1: { name: 'Trainer', opt: { scrType: trainerId } } });
        delete csBackup.properties.scrFlt;
        for (const [format, restore, data] of [['native', importAll, backup], ['cs', importCsTimer, csBackup]]) {
            for (const mode of ['rewrite', 'merge']) {
                localStorage.setItem('cubetimer_' + key, JSON.stringify([oldId]));
                localStorage.setItem('cubetimer_scrambleQueues', JSON.stringify({
                    [type]: [
                        { text: 'R U', caseId: oldId }, { text: 'R2', caseId: newId },
                        { text: 'F U', caseId: oldId }, { text: 'F2', caseId: newId },
                    ],
                }));
                await restore(data, { mode });
                const fresh = await import(`../js/scramble.js?restore-${type}-${format}-${mode}`);
                assert.deepEqual(fresh.getTrainerCaseSelection(trainerId), [newId]);
                assert.deepEqual(fresh.getCurrentTrainerCase(), { trainerId, caseId: newId });
                assert.equal(fresh.getCurrentScramble(), 'R2');
                assert.equal(await fresh.getScramble(), 'F2');
            }
        }
    }
});
