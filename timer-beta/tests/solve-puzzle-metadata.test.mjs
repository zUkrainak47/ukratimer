import test from 'node:test';
import assert from 'node:assert/strict';
import { createStorageHarness } from './helpers/storage-harness.mjs';

const harness = createStorageHarness();
for (const key of ['indexedDB', 'IDBKeyRange', 'localStorage', 'document']) globalThis[key] = harness[key];
globalThis.window = { setTimeout, clearTimeout, requestIdleCallback() {} };
const db = await import('../js/db.js?v=2026121001');
const { sessionManager } = await import('../js/session.js');
const { exportAll, importAll, exportCsTimer, importCsTimer } = await import('../js/storage.js');
const { getSolveScrambleType, retrySolveScramble, getSelectedScrambleType, getCurrentTrainerCase } = await import('../js/scramble.js');

test('recorded puzzles survive persistence, native backups, and csTimer round trips in a mixed session', async (t) => {
    await db.replaceAllData([{ id: 'source', name: 'Mixed', createdAt: 1, order: 0, scrambleType: '333', settings: {} }], []);
    const manager = new sessionManager.constructor();
    await manager.init();
    manager.addSolve(1000, "R U2 F'", false, null, { scrambleType: '222' });
    manager.addSolve(2000, "Rw U Rw'", false, '+2', { scrambleType: '444' });
    manager.addSolve(3000, 'R U'); // Defaults to the active session puzzle.
    manager.addSolve(4000, "R U R' U'", true, 'DNF', {
        scrambleType: 'pll', trainerCase: { trainerId: 'pll', caseId: 'ua' },
        phaseSplits: [1500, 2500], phaseCount: 2,
    });
    await manager.waitForPendingSolvePersistence({ throwOnError: true });
    await db.addSolve({ id: 'legacy', sessionId: 'source', timestamp: 1000, time: 5000, scramble: 'F2', penalty: null });

    const assertPuzzles = async () => {
        const { solves } = await db.getAllData();
        assert.equal(solves.length, 5);
        const byTime = new Map(solves.map(solve => [solve.time, solve]));
        for (const [time, type] of [[1000, '222'], [2000, '444'], [3000, '333'], [4000, 'pll']]) {
            assert.equal(byTime.get(time).scrambleType, type);
            assert.equal(getSolveScrambleType(byTime.get(time), 'sq1'), type);
        }
        assert.equal(Object.hasOwn(byTime.get(5000), 'scrambleType'), false, 'do not invent recorded metadata for old solves');
        assert.equal(byTime.get(2000).penalty, '+2');
        assert.equal(byTime.get(4000).penalty, 'DNF');
        assert.deepEqual(byTime.get(4000).trainerCase, { trainerId: 'pll', caseId: 'ua' });
        assert.deepEqual(byTime.get(4000).phaseSplits, [1500, 2500]);
        assert.equal(retrySolveScramble(byTime.get(1000)), true);
        assert.equal(getSelectedScrambleType(), '222');
        assert.equal(retrySolveScramble(byTime.get(4000)), true);
        assert.deepEqual(getCurrentTrainerCase(), { trainerId: 'pll', caseId: 'ua' });
    };

    await t.test('new solves persist their puzzle and retries prefer it over the current puzzle', assertPuzzles);
    const backup = await exportAll();
    await t.test('native backup rewrite and merge retain puzzle metadata', async () => {
        await importAll(backup);
        await assertPuzzles();
        await importAll(backup, { mode: 'merge' });
        await assertPuzzles();
    });

    const csData = await exportCsTimer();
    await t.test('csTimer standard solve arrays stay unchanged and metadata carries each puzzle separately', () => {
        for (const entry of csData.session1) assert.equal(entry.length, 4);
        const metadata = JSON.parse(csData.properties.ukraTimerMeta);
        assert.equal(metadata.version, 4);
        assert.equal(metadata.sessions[0].scrambleType, '333');
        assert.equal(Object.keys(metadata.sessions[0].solveScrambleTypes).length, 4);
        assert.equal(csData.session1.find(entry => entry[0][1] === 2000)[0][0], 2000);
        assert.equal(csData.session1.find(entry => entry[0][1] === 4000)[0][0], -1);
    });
    await t.test('csTimer rewrite and merge restore solve puzzles, trainer cases, penalties, and phases', async () => {
        await importCsTimer(csData);
        await assertPuzzles();
        await importCsTimer(csData, { mode: 'merge' });
        await assertPuzzles();
    });
    await t.test('merging csTimer data without extra metadata preserves known puzzle metadata', async () => {
        const plain = structuredClone(csData);
        delete plain.properties.ukraTimerMeta;
        await importCsTimer(plain, { mode: 'merge' });
        await assertPuzzles();
    });
    await t.test('plain and older csTimer files still import using the existing fallback', async () => {
        for (const metadataVersion of [null, 3]) {
            const older = structuredClone(csData);
            if (metadataVersion === null) delete older.properties.ukraTimerMeta;
            else {
                const metadata = JSON.parse(older.properties.ukraTimerMeta);
                metadata.version = metadataVersion;
                delete metadata.sessions[0].solveScrambleTypes;
                older.properties.ukraTimerMeta = JSON.stringify(metadata);
            }
            await importCsTimer(older);
            const { solves } = await db.getAllData();
            assert.equal(solves.length, 5);
            assert.ok(solves.every(solve => !Object.hasOwn(solve, 'scrambleType')));
            const cubeSolve = solves.find(solve => solve.time === 1000);
            assert.equal(getSolveScrambleType(cubeSolve, '222'), '222');
            if (metadataVersion === 3) {
                assert.equal(getSolveScrambleType(solves.find(solve => solve.time === 4000), '333'), 'pll');
            }
        }
    });
});

test('cancelling a puzzle change after IndexedDB commits restores the stored session puzzle', async () => {
    await db.replaceAllData([{ id: 'source', name: 'Mixed', createdAt: 1, order: 0, scrambleType: '333', settings: {} }], []);
    harness.localStorage.setItem('cubetimer_activeSessionId', '"source"');
    const manager = new sessionManager.constructor();
    await manager.init();
    const persist = manager._persistSessionMetadata.bind(manager);
    let committed, resume;
    const didCommit = new Promise(resolve => { committed = resolve; });
    const gate = new Promise(resolve => { resume = resolve; });
    manager._persistSessionMetadata = async (session) => {
        const result = await persist(session);
        committed();
        await gate;
        return result;
    };
    let available = true;
    const pending = manager.setSessionScrambleType('source', '444', { shouldApply: () => available });
    await didCommit;
    assert.equal((await db.getAllData()).sessions[0].scrambleType, '444');
    available = false;
    resume();
    assert.equal(await pending, false);
    assert.equal(manager.getActiveSessionScrambleType(), '333');
    assert.equal((await db.getAllData()).sessions[0].scrambleType, '333');
});
