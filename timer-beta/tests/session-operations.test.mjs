import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessions } from '../src/features/sessions/sessions.ts';
import { createStorageHarness } from './helpers/storage-harness.mjs';

const harness = createStorageHarness();
for (const key of ['indexedDB', 'IDBKeyRange', 'localStorage', 'document']) globalThis[key] = harness[key];
const db = await import('../js/db.js');
const { sessionManager } = await import('../js/session.js');
const { settings } = await import('../js/settings.js');
const connection = await db.openDB();
const transact = connection.transaction.bind(connection);
const { localStorage, stores } = harness;
const setItem = localStorage.setItem;
const activeKey = 'cubetimer_activeSessionId';
const saved = () => JSON.parse(localStorage.getItem(activeKey));
const record = (id, order) => ({
    id, order, createdAt: order + 1, name: id, scrambleType: ['333', '444', '222'][order],
    settings: { multiPhaseCount: order + 2 },
});

async function setup(ids = ['A', 'B', 'C']) {
    connection.transaction = transact;
    localStorage.setItem = setItem;
    setItem(activeKey, '"A"');
    localStorage.removeItem('cubetimer_unsavedSolves');
    await db.replaceAllData(ids.map(record), ids.map((sessionId, index) => ({
        id: 'solve-' + sessionId, sessionId, time: 1000, timestamp: index + 1,
    })));
    harness.resetCounts();
    const manager = new sessionManager.constructor();
    await manager.init();
    const changes = [], deletions = [], updates = [], missing = [];
    manager.on('sessionChanged', id => changes.push([id, settings.get('multiPhaseCount')]));
    manager.on('sessionDeleted', event => deletions.push(event));
    manager.on('sessionUpdated', id => updates.push(id));
    manager.on('sessionMissing', event => missing.push(event.id));
    return { manager, changes, deletions, updates, missing };
}

// Intercept the next transaction at open, or delay delivery of its completion.
// A delayed read has already captured its snapshot when ready resolves.
function intercept(mode, { fail = false, sessionId = null } = {}) {
    const ready = Promise.withResolvers();
    const release = Promise.withResolvers();
    connection.transaction = (names, currentMode) => {
        if (mode !== currentMode) return transact(names, currentMode);
        if (!sessionId) connection.transaction = transact;
        if (fail) throw new Error('injected ' + mode);
        const tx = transact(names, currentMode);
        let complete;
        Object.defineProperty(tx, 'oncomplete', {
            set(fn) { complete = fn; },
            get: () => () => {
                if (sessionId && harness.reads.at(-1)?.sessionId !== sessionId) return complete();
                if (sessionId) connection.transaction = transact;
                ready.resolve();
                release.promise.then(error => {
                    if (error) tx.onabort({ target: { error } });
                    else complete();
                });
            },
        });
        return tx;
    };
    return { ready: ready.promise, finish: release.resolve };
}

function failActiveSave() {
    localStorage.setItem = (key, value) => {
        if (key === activeKey) throw new Error('quota');
        setItem(key, value);
    };
}

function assertActive(manager, id, phases) {
    assert.equal(manager.getActiveSessionId(), id);
    assert.equal(manager.getActiveSession().solvesLoaded, true);
    assert.equal(saved(), id);
    assert.equal(settings.get('multiPhaseCount'), phases);
}

test('failed activation preserves the committed session and a retry hydrates only the chosen puzzle', async () => {
    const { manager, changes } = await setup();
    intercept('readonly', { fail: true });
    await assert.rejects(manager.setActiveSession('B'), /injected/);
    assertActive(manager, 'A', 2);
    assert.deepEqual(changes, []);
    assert.equal(await manager.setActiveSession('B'), true);
    assertActive(manager, 'B', 3);
    assert.equal(manager.getActiveSessionScrambleType(), '444');
    assert.deepEqual(changes, [['B', 3]]);
    assert.deepEqual(harness.reads.map(r => r.sessionId), ['A', 'B']);
    settings.set('multiPhaseCount', 6);
    await settings.waitForPendingSessionSettingsPersistence({ throwOnError: true });
    assert.equal(stores.sessions.get('A').settings.multiPhaseCount, 2);
    const reloaded = new sessionManager.constructor();
    await reloaded.init();
    assertActive(reloaded, 'B', 6);
});

test('failed create and failed startup default never expose a phantom record', async () => {
    const { manager, changes } = await setup();
    intercept('readwrite', { fail: true });
    await assert.rejects(manager.createSession('New'), /injected/);
    assert.deepEqual(manager.getSessions().map(s => s.id), ['A', 'B', 'C']);
    assert.deepEqual(changes, []);
    assertActive(manager, 'A', 2);
    await db.replaceAllData([], []);
    const starting = new sessionManager.constructor();
    intercept('readwrite', { fail: true });
    await assert.rejects(starting.init(), /injected/);
    assert.equal(starting.getSessions().length, 0);
    assert.equal(starting.getActiveSessionId(), null);
    await starting.init();
    assert.equal(stores.sessions.has(starting.getActiveSessionId()), true);
});

test('rename publishes only durable names, handles thrown and missing writes and preserves other fields', async () => {
    const { manager, updates, missing } = await setup();
    intercept('readwrite', { fail: true });
    await assert.rejects(manager.renameSession('A', 'bad'), /injected/);
    assert.equal(manager.getActiveSession().name, 'A');
    assert.equal(stores.sessions.get('A').name, 'A');
    assert.deepEqual(updates, []);
    const gate = intercept('readwrite');
    const rename = manager.renameSession('A', 'one');
    await gate.ready;
    assert.equal(manager.getActiveSession().name, 'A');
    const later = manager.renameSession('A', 'two');
    settings.set('multiPhaseCount', 7);
    const puzzle = manager.setSessionScrambleType('A', 'pll');
    gate.finish();
    await Promise.all([rename, later, puzzle, settings.waitForPendingSessionSettingsPersistence()]);
    for (const row of [manager.getActiveSession(), stores.sessions.get('A')]) {
        assert.equal(row.name, 'two');
        assert.equal(row.settings.multiPhaseCount, 7);
        assert.equal(row.scrambleType, 'pll');
        assert.equal(row.solveCount, 1);
    }
    await db.deleteSession('A');
    assert.equal(await manager.renameSession('A', 'gone'), false);
    assert.equal(manager.getActiveSession().name, 'two');
    assert.deepEqual(missing, ['A']);
});

test('B → C → B has a single owner even if the first B snapshot arrives last', async () => {
    const { manager, changes } = await setup();
    const gate = intercept('readonly');
    const old = manager.setActiveSession('B');
    await gate.ready;
    await db.addSolve({ sessionId: 'B', id: 'peer', time: 2200, timestamp: 2 });
    const middle = manager.setActiveSession('C');
    const last = manager.setActiveSession('B');
    await last;
    gate.finish();
    const results = await Promise.all([old, middle, last]);
    assert.deepEqual(changes, [['B', 3]]);
    assert.deepEqual(results, [false, false, true]);
    assert.deepEqual(manager.getAllSolves().map(s => s.id), ['peer', 'solve-B']);
    assertActive(manager, 'B', 3);
});

test('a late read failure cannot affect the newer choice or emit a spurious error', async () => {
    const { manager, changes } = await setup();
    const gate = intercept('readonly');
    const first = manager.setActiveSession('B');
    await gate.ready;
    assert.equal(await manager.setActiveSession('C'), true);
    gate.finish(new Error('obsolete'));
    assert.equal(await first, false);
    assertActive(manager, 'C', 4);
    assert.deepEqual(changes, [['C', 4]]);
});

test('solve during a delayed read uses the displayed session, puzzle and settings', async () => {
    const { manager, changes } = await setup();
    const gate = intercept('readonly');
    const pending = manager.setActiveSession('B');
    await gate.ready;
    assertActive(manager, 'A', 2);
    const solve = manager.addSolve(1234, 'R U');
    gate.finish();
    await pending;
    await manager.waitForPendingSolvePersistence({ throwOnError: true });
    assert.equal(solve.sessionId, 'A');
    assert.equal(solve.scrambleType, '333');
    assert.ok((await db.getSolvesBySession('A')).some(s => s.id === solve.id));
    assert.deepEqual(changes, []);
});

test('failed replacement hydration prevents deletion, retries publish a hydrated successor', async () => {
    const { manager, changes, deletions } = await setup();
    stores.solves.set('old-A', { id: 'old-A', sessionId: 'A' });
    stores.solves.set('old-B', { id: 'old-B', sessionId: 'B' });
    intercept('readonly', { fail: true });
    await assert.rejects(manager.deleteSession('A'), /injected/);
    assert.ok(stores.sessions.has('A'));
    assertActive(manager, 'A', 2);
    assert.deepEqual(deletions, []);
    intercept('readwrite', { fail: true });
    await assert.rejects(manager.deleteSession('A'), /injected/);
    assertActive(manager, 'A', 2);
    assert.deepEqual(changes, []);
    assert.deepEqual(deletions, []);
    assert.equal(await manager.deleteSession('A'), true);
    assertActive(manager, 'B', 3);
    assert.deepEqual(changes, [['B', 3]]);
    assert.deepEqual(deletions, [{ id: 'A', solveIds: ['solve-A'] }]);
    assert.deepEqual(manager.getAllSolves().map(s => s.id), ['solve-B']);
    assert.equal(manager.getSessionById('C').solvesLoaded, false);
    assert.deepEqual(await db.getSolvesBySession('A'), []);
    assert.deepEqual([...stores.solves.keys()], ['old-B']);
});

test('the last session and solves survive a failed default write, then replace together', async () => {
    const { manager, changes, deletions } = await setup(['A']);
    const failPut = (names, mode) => {
        const tx = transact(names, mode);
        const store = tx.objectStore;
        tx.objectStore = name => {
            const result = store(name);
            if (name === 'sessions') result.put = result.add = () => { throw new Error('replacement'); };
            return result;
        };
        return tx;
    };
    connection.transaction = failPut;
    await assert.rejects(manager.deleteSession('A'), /replacement/);
    connection.transaction = transact;
    assert.ok(stores.sessions.has('A'));
    assertActive(manager, 'A', 2);
    assert.equal((await db.getSolvesBySession('A')).length, 1);
    assert.deepEqual(deletions, []);
    await manager.deleteSession('A');
    const replacement = manager.getActiveSessionId();
    assert.notEqual(replacement, 'A');
    assertActive(manager, replacement, 2);
    assert.deepEqual([...stores.sessions.keys()], [replacement]);
    assert.deepEqual(changes, [[replacement, 2]]);
    assert.deepEqual(deletions, [{ id: 'A', solveIds: ['solve-A'] }]);
    assert.equal(stores.sessions.get(replacement).storageRevision, 0);
    assert.equal(stores.sessions.get(replacement).chunksCanonical, true);
    assert.equal(stores.solveChunks.size, 0);
});

test('a later switch supersedes auto-selection but a durable creation survives and export waits for it', async () => {
    const { runBeforeDataExportHooks } = await import('../js/storage-kv.js');
    const { manager, changes } = await setup();
    const gate = intercept('readwrite');
    const creating = manager.createSession('Created');
    await gate.ready;
    assert.equal(manager.getSessions().length, 3);
    const barrier = runBeforeDataExportHooks();
    let exported = false;
    barrier.then(() => { exported = true; });
    await manager.setActiveSession('C');
    assert.equal(exported, false);
    gate.finish();
    const created = await creating;
    await barrier;
    assert.equal(manager.getSessionById(created.id), created);
    assert.equal(stores.sessions.get(created.id).name, 'Created');
    assert.equal(created.scrambleType, '333');
    assert.equal(created.settings.multiPhaseCount, 2);
    assertActive(manager, 'C', 4);
    assert.deepEqual(changes, [['C', 4]]);
});

test('deleting a pending target invalidates its read and prevents a stale selection or rename', async () => {
    const { manager, changes, deletions } = await setup();
    const gate = intercept('readonly');
    const selecting = manager.setActiveSession('B');
    await gate.ready;
    const deleting = manager.deleteSession('B');
    assert.equal(await manager.renameSession('B', 'stale'), false);
    await deleting;
    gate.finish();
    assert.equal(await selecting, false);
    assert.equal(await manager.setActiveSession('B'), false);
    assertActive(manager, 'A', 2);
    assert.deepEqual(changes, []);
    assert.deepEqual(deletions, [{ id: 'B', solveIds: ['solve-B'] }]);
});

test('active deletion reserves the source while loading its successor and releases it after failure', async () => {
    const { manager, deletions } = await setup();
    const gate = intercept('readonly');
    const deleting = manager.deleteSession('A');
    await gate.ready;
    assertActive(manager, 'A', 2);
    assert.throws(() => manager.addSolve(1000, 'U'), /replacement/);
    await assert.rejects(manager.createSession(), /progress/);
    await assert.rejects(manager.deleteSession('A'), /progress/);
    await assert.rejects(manager.setActiveSession('C'), /progress/);
    assert.equal(await manager.moveSolve('solve-A', 'B'), null);
    // Peer deletion between the read and the destructive transaction.
    await db.deleteSession('B');
    gate.finish();
    await assert.rejects(deleting, /replacement session/);
    assertActive(manager, 'A', 2);
    assert.deepEqual(deletions, []);
    manager.addSolve(4000, 'F');
    await manager.waitForPendingSolvePersistence({ throwOnError: true });
    assert.equal((await db.getSolvesBySession('A')).length, 2);
});

test('a session deleted in another tab cannot be activated or reported as deleted twice', async () => {
    const { manager, changes, missing, deletions } = await setup();
    await db.deleteSession('B');
    assert.equal(await manager.setActiveSession('B'), false);
    assert.equal(await manager.deleteSession('B'), false);
    assertActive(manager, 'A', 2);
    assert.deepEqual(changes, []);
    assert.deepEqual(deletions, []);
    assert.deepEqual(missing, ['B', 'B']);
});

test('preference failure blocks ordinary activation, committed creation can be retried without duplication', async () => {
    const { manager, changes } = await setup();
    failActiveSave();
    await assert.rejects(manager.setActiveSession('B'), /save/);
    assertActive(manager, 'A', 2);
    assert.deepEqual(changes, []);
    const created = await manager.createSession();
    assert.equal(manager.getActiveSessionId(), created.id);
    assert.equal(saved(), 'A');
    assert.equal(manager.getSolveSaveState().activeIdSaveFailed, true);
    await assert.rejects(manager.waitForPendingSolvePersistence({ throwOnError: true }), /not been saved/);
    localStorage.setItem = setItem;
    await manager.retryFailedSolvePersistence();
    await manager.waitForPendingSolvePersistence({ throwOnError: true });
    assertActive(manager, created.id, 2);
    assert.deepEqual(changes, [[created.id, 2]]);
    assert.equal(stores.sessions.size, 4);
});

test('post-commit view failure cannot undo deletion or skip the deletion event', async () => {
    const { manager, changes, deletions } = await setup();
    const errors = [];
    manager.on('sessionRefreshFailed', error => errors.push(error.message));
    manager.on('sessionChanged', () => { throw new Error('view'); });
    assert.equal(await manager.deleteSession('A'), true);
    assertActive(manager, 'B', 3);
    assert.equal(stores.sessions.has('A'), false);
    assert.deepEqual(changes, [['B', 3]]);
    assert.deepEqual(deletions, [{ id: 'A', solveIds: ['solve-A'] }]);
    assert.deepEqual(errors, ['view']);
});

test('recovery owns selection before consumer events and does not reread or duplicate saved solves', async () => {
    const { manager, changes } = await setup();
    await db.deleteSession('A');
    const solve = manager.addSolve(1500, 'F');
    await manager.waitForPendingSolvePersistence();
    assert.equal(manager.getSolveSaveState().recoverableCount, 1);
    const gate = intercept('readonly');
    const stale = manager.setActiveSession('B');
    await gate.ready;
    const seen = [];
    manager.on('solveMoved', () => seen.push(manager.getActiveSessionId()));
    harness.resetCounts();
    failActiveSave();
    const recovery = manager.recoverUnsavedSolves();
    await assert.rejects(manager.recoverUnsavedSolves(), /progress/);
    assert.equal(await recovery, 1);
    gate.finish();
    assert.equal(await stale, false);
    const id = manager.getActiveSessionId();
    assert.deepEqual(changes, [[id, 2]]);
    assert.deepEqual(seen, [id]);
    assert.deepEqual(harness.reads, []);
    assert.equal(manager.getSolveSaveState().activeIdSaveFailed, true);
    localStorage.setItem = setItem;
    await manager.retryFailedSolvePersistence();
    const reloaded = new sessionManager.constructor();
    await reloaded.init();
    assertActive(reloaded, id, 2);
    assert.deepEqual(reloaded.getAllSolves().map(row => row.id), [solve.id]);
    assert.equal(await reloaded.recoverUnsavedSolves(), 0);
});

test('a failed insert retried while hydration is paused stays visible exactly once', async () => {
    const { manager } = await setup();
    intercept('readwrite', { fail: true });
    const solve = manager.addSolve(5555, 'F');
    await manager.waitForPendingSolvePersistence();
    assert.equal(manager.getSolveSaveState().failedCount, 1);
    await manager.setActiveSession('B');
    const gate = intercept('readonly');
    const switching = manager.setActiveSession('A');
    await gate.ready;
    await manager.retryFailedSolvePersistence();
    gate.finish();
    await switching;
    assert.equal(manager.getAllSolves().filter(s => s.id === solve.id).length, 1);
    assert.deepEqual(manager.getAllSolves(), await db.getSolvesBySession('A'));
});

test('a late detail read cannot replace the solve list installed by activation', async () => {
    const { manager } = await setup();
    const gate = intercept('readonly');
    const details = manager.ensureSessionSolvesLoaded('B');
    await gate.ready;
    await db.addSolve({ sessionId: 'B', id: 'later', timestamp: 5000, time: 1234 });
    await manager.setActiveSession('B');
    const list = manager.getAllSolves();
    gate.finish();
    assert.equal((await details).solves, list);
    assert.deepEqual(list.map(s => s.id), ['solve-B', 'later']);
});

test('a production append during deletion is detected even without a beta revision bump', async () => {
    const regular = await import('../../js/db.js');
    const { manager, deletions } = await setup();
    const gate = intercept('readonly');
    const pending = manager.deleteSession('A');
    await gate.ready;
    const revision = stores.sessions.get('A').storageRevision;
    await regular.addSolve({ sessionId: 'A', id: 'peer', timestamp: 2000, time: 1234 });
    assert.equal(stores.sessions.get('A').storageRevision, revision);
    gate.finish();
    await assert.rejects(pending, { code: 'SESSION_CHANGED' });
    assert.deepEqual(deletions, []);
    assert.deepEqual((await db.getSolvesBySession('A')).map(s => s.id), ['solve-A', 'peer']);
    assertActive(manager, 'A', 2);
});

async function setupRetriedInsert() {
    const state = await setup();
    const { manager, changes } = state;
    intercept('readwrite', { fail: true });
    const inserted = manager.addSolve(5555, 'F');
    await manager.waitForPendingSolvePersistence();
    assert.equal(manager.getSolveSaveState().failedCount, 1);
    await manager.setActiveSession('B');
    await manager.setActiveSession('A');
    await manager.retryFailedSolvePersistence();
    assert.equal(manager.getSolveSaveState().failedCount, 0);
    assert.equal(manager.getSolveSaveState().unsavedCount, 0);
    assert.equal(manager.getActiveSession().storageDiverged, true);
    assertActive(manager, 'A', 2);
    changes.length = 0;
    harness.resetCounts();
    return { ...state, inserted };
}

for (const mutation of ['production append', 'beta edit']) {
    test(`deletion after retry rejects a ${mutation} during successor hydration`, async () => {
        const regular = await import('../../js/db.js');
        const { manager, inserted, changes, deletions } = await setupRetriedInsert();
        const source = manager.getActiveSession();
        const revision = source.storageRevision;
        const gate = intercept('readonly', { sessionId: 'B' });
        const deleting = manager.deleteSession('A');
        await gate.ready;
        assert.equal(harness.reads.at(-1).sessionId, 'B');
        if (mutation === 'production append') {
            await regular.addSolve({ sessionId: 'A', id: 'peer', timestamp: 2000, time: 1234 });
            assert.equal(stores.sessions.get('A').storageRevision, revision);
            assert.equal(stores.sessions.get('A').solveCount, 3);
        } else {
            const result = await db.updateSolve({ ...inserted, comment: 'peer edit' });
            assert.equal(result.storageRevision, revision + 1);
            assert.equal(stores.sessions.get('A').solveCount, 2);
        }
        const before = await db.getSolvesBySession('A');
        gate.finish();
        await assert.rejects(deleting, { code: 'SESSION_CHANGED' });
        assert.deepEqual(deletions, []);
        assert.deepEqual(changes, []);
        assertActive(manager, 'A', 2);
        assert.equal(manager.getActiveSession(), source);
        assert.equal(manager.isChangingSessionList(), false);
        assert.ok(stores.sessions.has('A'));
        assert.deepEqual(await db.getSolvesBySession('A'), before);
        await manager.waitForPendingSolvePersistence({ throwOnError: true });
        await manager.ensureSessionSolvesLoaded('A');
        assert.deepEqual(manager.getAllSolves(), before);
        assert.equal(await manager.deleteSession('A'), true);
        assert.equal(deletions.length, 1);
        assertActive(manager, 'B', 3);
    });
}

test('deletion after retry succeeds with an unchanged source and includes the retried solve', async () => {
    const { manager, inserted, changes, deletions } = await setupRetriedInsert();
    assert.equal(await manager.deleteSession('A'), true);
    assert.deepEqual(harness.reads.map(r => r.sessionId), ['A', 'B']);
    assert.deepEqual(deletions, [{ id: 'A', solveIds: ['solve-A', inserted.id] }]);
    assert.deepEqual(changes, [['B', 3]]);
    assertActive(manager, 'B', 3);
    assert.equal(stores.sessions.has('A'), false);
    assert.deepEqual(await db.getSolvesBySession('A'), []);
});

test('an inactive diverged session pins the revision read with its solve IDs', async () => {
    const { manager, inserted, deletions } = await setupRetriedInsert();
    await manager.setActiveSession('B');
    assert.equal(manager.getSessionById('A').storageDiverged, true);
    const gate = intercept('readonly');
    const deleting = manager.deleteSession('A');
    await gate.ready;
    await db.updateSolve({ ...inserted, comment: 'peer edit' });
    gate.finish();
    await assert.rejects(deleting, { code: 'SESSION_CHANGED' });
    assert.equal((await db.getSolvesBySession('A')).at(-1).comment, 'peer edit');
    assert.deepEqual(deletions, []);
    assertActive(manager, 'B', 3);
});

test('a missing legacy count still checks the source chunks inside the delete transaction', async () => {
    const regular = await import('../../js/db.js');
    const { manager, deletions } = await setup();
    const gate = intercept('readonly');
    const deleting = manager.deleteSession('A');
    await gate.ready;
    await regular.addSolve({ sessionId: 'A', id: 'peer', timestamp: 2000, time: 1234 });
    delete stores.sessions.get('A').solveCount;
    gate.finish();
    await assert.rejects(deleting, { code: 'SESSION_CHANGED' });
    assert.deepEqual(deletions, []);
    assert.deepEqual((await db.getSolvesBySession('A')).map(s => s.id), ['solve-A', 'peer']);
    assertActive(manager, 'A', 2);
});

test('a peer revision between two queued saves cannot become the final session deletion baseline', async () => {
    const { manager, changes, deletions } = await setup(['A']);
    const [existing] = manager.getAllSolves();
    const gate = intercept('readwrite');
    const first = manager.addSolve(4000, 'U');
    await gate.ready;
    const second = manager.addSolve(5000, 'R');
    const deleting = manager.deleteSession('A');
    await db.updateSolve({ ...existing, comment: 'peer edit' });
    gate.finish();
    await assert.rejects(deleting, { code: 'SESSION_CHANGED' });
    await manager.waitForPendingSolvePersistence({ throwOnError: true });
    assert.deepEqual([...stores.sessions.keys()], ['A']);
    const solves = await db.getSolvesBySession('A');
    assert.deepEqual(solves.map(s => s.id).sort(), [existing.id, first.id, second.id].sort());
    assert.equal(solves[0].comment, 'peer edit');
    assert.deepEqual(changes, []);
    assert.deepEqual(deletions, []);
    assertActive(manager, 'A', 2);
});

test('deleting an unloaded session keeps its known count and revision without hydrating it', async () => {
    const regular = await import('../../js/db.js');
    const { manager, changes, deletions } = await setup();
    const source = manager.getSessionById('B');
    assert.equal(source.solvesLoaded, false);
    await regular.addSolve({ sessionId: 'B', id: 'peer', timestamp: 2000, time: 1234 });
    await assert.rejects(manager.deleteSession('B'), { code: 'SESSION_CHANGED' });
    assert.equal(source.solvesLoaded, false);
    assert.deepEqual((await db.getSolvesBySession('B')).map(s => s.id), ['solve-B', 'peer']);

    const gate = intercept('readonly');
    const deleting = manager.deleteSession('C');
    await gate.ready;
    assert.equal(harness.reads.at(-1).sessionId, 'C');
    const [solve] = await db.getSolvesBySession('C');
    await db.updateSolve({ ...solve, comment: 'concurrent edit' });
    gate.finish();
    await assert.rejects(deleting, { code: 'SESSION_CHANGED' });
    assert.equal(manager.getSessionById('C').solvesLoaded, false);
    assert.equal((await db.getSolvesBySession('C'))[0].comment, 'concurrent edit');
    assert.deepEqual(changes, []);
    assert.deepEqual(deletions, []);
    assertActive(manager, 'A', 2);
});

test('a strict update barrier waits for pending metadata, selection and a just-queued solve', async () => {
    const { manager } = await setup();
    const gate = intercept('readwrite');
    const renaming = manager.renameSession('A', 'Renamed');
    await gate.ready;
    let finished = false;
    const barrier = manager.waitForPendingSolvePersistence({ throwOnError: true, includeSessions: true })
        .then(() => { finished = true; });
    const read = intercept('readonly');
    const selecting = manager.setActiveSession('B');
    await read.ready;
    assert.equal(finished, false);
    gate.finish();
    await renaming;
    const solve = manager.addSolve(4000, 'R');
    read.finish();
    assert.equal(await selecting, false);
    await barrier;
    assert.equal(manager.getSolveSaveState().unsavedCount, 0);
    assert.equal(manager.hasPendingSessionOperations(), false);
    assert.ok((await db.getSolvesBySession('A')).some(s => s.id === solve.id));
});

test('retrying failed bootstrap normalization cannot overwrite later name, puzzle or scoped settings', async () => {
    await setup();
    stores.sessions.get('A').scrambleType = 'unknown puzzle';
    const manager = new sessionManager.constructor();
    intercept('readwrite', { fail: true });
    await manager.init();
    await manager.waitForPendingSolvePersistence();
    assert.equal(manager.getSolveSaveState().failedCount, 1);
    await manager.renameSession('A', 'Renamed');
    settings.set('multiPhaseCount', 8);
    await settings.waitForPendingSessionSettingsPersistence();
    const gate = intercept('readwrite');
    const puzzle = manager.setSessionScrambleType('A', '222');
    await gate.ready;
    const retry = manager.retryFailedSolvePersistence();
    gate.finish();
    await Promise.all([puzzle, retry]);
    const reloaded = new sessionManager.constructor();
    await reloaded.init();
    assertActive(reloaded, 'A', 8);
    assert.equal(reloaded.getActiveSession().name, 'Renamed');
    assert.equal(reloaded.getActiveSessionScrambleType(), '222');
});

test('reselecting the displayed session cancels the request without reloading or publishing it', async () => {
    const { manager, changes } = await setup();
    const gate = intercept('readonly');
    const pending = manager.setActiveSession('B');
    await gate.ready;
    assert.equal(manager.getRequestedSessionId(), 'B');
    assert.equal(await manager.setActiveSession('A'), false);
    assert.equal(manager.hasPendingActivation(), false);
    gate.finish();
    assert.equal(await pending, false);
    assertActive(manager, 'A', 2);
    assert.deepEqual(changes, []);
    assert.deepEqual(harness.reads.map(r => r.sessionId), ['A', 'B']);
});

function observeSessions(manager, promptName = async () => null) {
    const states = [], notices = [];
    const feature = createSessions({
        manager, guard: () => null, searchActive: () => false,
        confirmDelete: async () => true, promptName,
        notice: message => notices.push(message),
        viewFailed: error => notices.push(error),
    });
    feature.subscribe(state => states.push(state));
    return { feature, states, notices };
}

test('projection follows real B → C → B requests, ignores late failure and cancels without a second read', async () => {
    const { manager } = await setup();
    const { feature, states, notices } = observeSessions(manager);
    const first = intercept('readonly');
    const old = feature.navigate(1);
    await first.ready;
    const middle = feature.navigate(1);
    const last = intercept('readonly');
    const current = feature.navigate(-1);
    await last.ready;
    assert.deepEqual(states.map(s => [s.activeId, s.requestedId, s.activationPending]), [
        ['A', 'A', false], ['A', 'B', true], ['A', 'C', true], ['A', 'B', true],
    ]);
    first.finish(new Error('obsolete'));
    assert.equal((await old).status, 'unchanged');
    assert.equal((await middle).status, 'unchanged');
    assert.equal(states.length, 4);
    assert.deepEqual(notices.filter(Boolean), []);
    last.finish();
    assert.equal((await current).status, 'changed');
    assert.equal(states.at(-1).activeId, 'B');
    assert.equal(states.at(-1).activationPending, false);

    const paused = intercept('readonly');
    const external = manager.setActiveSession('C');
    await paused.ready;
    assert.equal(feature.snapshot().requestedId, 'C');
    assert.equal((await feature.select('B')).status, 'unchanged');
    assert.equal(states.at(-1).activationPending, false);
    paused.finish();
    assert.equal(await external, false);
    assert.deepEqual(harness.reads.map(row => row.sessionId), ['A', 'B', 'B', 'C']);
});

test('targetless creation can lose activation, and a failed replacement releases all controls', async () => {
    const { manager } = await setup();
    const { feature, states } = observeSessions(manager);
    const gate = intercept('readwrite');
    const creating = feature.create();
    await gate.ready;
    const pending = states.at(-1);
    assert.equal(pending.requestedId, pending.activeId);
    assert.equal(pending.activationPending, true);
    assert.equal(pending.canCreate, false);
    assert.equal(pending.canDelete, false);
    assert.equal(pending.canSelect, true);
    assert.equal((await feature.create()).status, 'blocked');
    await manager.setActiveSession('B');
    assert.equal(states.at(-1).changingList, true);
    assert.equal(states.at(-1).activationPending, false);
    gate.finish();
    const result = await creating;
    assert.deepEqual(result, { status: 'created', selected: false, id: states.at(-1).sessions.at(-1).id });
    assert.equal(states.at(-1).canCreate, true);
    const replacement = intercept('readonly');
    const removing = feature.remove();
    await replacement.ready;
    assert.equal(states.at(-1).replacing, true);
    assert.equal(states.at(-1).canSelect, false);
    assert.equal((await feature.navigate(1)).status, 'blocked');
    replacement.finish(new Error('failed replacement'));
    assert.equal((await removing).status, 'failed');
    assert.equal(states.at(-1).activeId, 'B');
    assert.equal(states.at(-1).canSelect, true);
    assert.equal(states.at(-1).canDelete, true);
});

test('failed switches release intent, durable creation and retry survive a throwing renderer', async () => {
    const { manager } = await setup();
    const { feature, states, notices } = observeSessions(manager);
    failActiveSave();
    assert.equal((await feature.select('B')).status, 'failed');
    assert.equal(states.at(-1).activationPending, false);
    assert.equal(states.at(-1).activeId, 'A');
    const error = new Error('render');
    feature.subscribe(state => { if (state.activeId !== 'A') throw error; });
    const creation = await feature.create();
    assert.deepEqual(creation, { status: 'created', selected: true, id: manager.getActiveSessionId() });
    assert.ok(notices.includes(error));
    assert.equal(states.at(-1).save.activeIdSaveFailed, true);
    assert.equal(states.at(-1).changingList, false);
    localStorage.setItem = setItem;
    await feature.retrySave();
    assert.equal(states.at(-1).save.activeIdSaveFailed, false);
    assert.equal(saved(), creation.id);
    assert.equal(stores.sessions.size, 4);
});

test('external rename, lazy count correction, solve changes and recovery update detached summaries', async () => {
    const { manager } = await setup();
    const { feature, states } = observeSessions(manager);
    const original = states[0].sessions;
    assert.deepEqual(original[1], { id: 'B', name: 'B', solveCount: 1 });
    await manager.renameSession('B', 'Renamed');
    assert.equal(states.at(-1).sessions[1].name, 'Renamed');
    assert.equal(original[1].name, 'B');
    await db.addSolve({ sessionId: 'B', id: 'peer', time: 2200, timestamp: 2 });
    await manager.ensureSessionSolvesLoaded('B');
    assert.equal(states.at(-1).sessions[1].solveCount, 2);
    assert.equal(manager.getSessionById('C').solvesLoaded, false);
    await manager.moveSolve('solve-A', 'C');
    assert.deepEqual(states.at(-1).sessions.map(row => row.solveCount), [0, 2, 2]);
    await db.deleteSession('A');
    manager.addSolve(1337, 'F');
    await manager.waitForPendingSolvePersistence();
    assert.equal(states.at(-1).canRecover, true);
    assert.equal(states.at(-1).save.recoverableCount, 1);
    const recovery = feature.recover();
    assert.equal(states.at(-1).replacing, true);
    assert.deepEqual(await recovery, { status: 'recovered', count: 1 });
    const recovered = states.at(-1);
    assert.equal(recovered.replacing, false);
    assert.equal(recovered.save.failedCount, 0);
    assert.equal(recovered.canRecover, false);
    assert.deepEqual(recovered.sessions.at(-1), { id: recovered.activeId, name: 'Recovered solves', solveCount: 1 });
    assert.equal(recovered.sessions.some(row => row.id === 'A'), false);
});

test('missing activation retains its original feedback order after dismissal and stays silent when superseded', async () => {
    const { manager, missing } = await setup();
    const { feature, notices } = observeSessions(manager, async () => 'Renamed');
    await db.deleteSession('B');
    const read = intercept('readonly');
    const pending = feature.select('B');
    await read.ready;
    intercept('readwrite', { fail: true });
    assert.equal((await feature.rename()).status, 'failed');
    assert.match(notices.at(-1), /Could not rename/);
    feature.dismissNotice();
    read.finish();
    assert.equal((await pending).status, 'unchanged');
    assert.deepEqual(missing, ['B']);
    assert.equal(notices.at(-1), null);

    const stale = intercept('readonly');
    const superseded = feature.select('B');
    await stale.ready;
    assert.equal((await feature.select('C')).status, 'changed');
    stale.finish();
    assert.equal((await superseded).status, 'unchanged');
    assert.deepEqual(missing, ['B']);
    assert.equal(notices.at(-1), null);
    assert.equal((await feature.select('B')).status, 'unchanged');
    assert.match(notices.at(-1), /deleted in another tab/);
});
