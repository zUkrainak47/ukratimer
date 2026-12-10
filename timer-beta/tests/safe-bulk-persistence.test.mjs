import test from 'node:test';
import assert from 'node:assert/strict';

// Both real DB implementations share this isolated store. Record the actual
// chunks returned, so a tail write cannot disguise a full-session read.
function createStorageHarness() {
    const stores = { sessions: new Map(), solveChunks: new Map(), solves: new Map() };
    const reads = [], writes = [];
    const storage = new Map([['cubetimer_db_v2_ready', '1'], ['cubetimer_activeSessionId', '"source"']]);
    const inRange = (key, range) => !range || (key >= range.lower && key <= range.upper);
    const database = {
        objectStoreNames: { contains: (name) => name in stores },
        close() {},
        transaction(names) {
            const tx = {
                objectStoreNames: { contains: (name) => [names].flat().includes(name) },
                objectStore(name) {
                    const records = stores[name];
                    const request = (callback) => {
                        const req = {};
                        queueMicrotask(() => {
                            req.result = callback();
                            req.onsuccess?.({ target: req });
                        });
                        return req;
                    };
                    const recordRead = (rows) => {
                        if (name === 'solveChunks') reads.push(...rows.map((row) => ({ sessionId: row.sessionId, chunkIndex: row.chunkIndex })));
                        return structuredClone(rows);
                    };
                    return {
                        get: (key) => request(() => recordRead(records.has(key) ? [records.get(key)] : [])[0]),
                        getAll: (range) => request(() => recordRead([...records.entries()]
                            .filter(([key]) => inRange(key, range)).sort(([a], [b]) => a < b ? -1 : 1).map(([, row]) => row))),
                        count: () => request(() => records.size),
                        put: (row) => request(() => {
                            if (name === 'solveChunks') writes.push({ sessionId: row.sessionId, chunkIndex: row.chunkIndex });
                            records.set(row.id, structuredClone(row));
                            return row.id;
                        }),
                        clear: () => request(() => records.clear()),
                        delete: (keyOrRange) => request(() => {
                            if (typeof keyOrRange === 'object') {
                                [...records.keys()].filter((key) => inRange(key, keyOrRange)).forEach((key) => records.delete(key));
                            } else records.delete(keyOrRange);
                        }),
                    };
                },
            };
            // All requests and dependent requests settle in microtasks first.
            setTimeout(() => tx.oncomplete?.(), 0);
            return tx;
        },
    };
    return {
        reads, writes, stores,
        indexedDB: {
            open() {
                const request = { result: database };
                queueMicrotask(() => request.onsuccess?.({ target: request }));
                return request;
            },
        },
        IDBKeyRange: { bound: (lower, upper) => ({ lower, upper }) },
        localStorage: {
            getItem: (key) => storage.get(key) ?? null,
            setItem: (key, value) => storage.set(key, String(value)),
            removeItem: (key) => storage.delete(key),
        },
        document: {
            body: { classList: { toggle() {}, add() {}, remove() {} } },
            documentElement: { style: { setProperty() {} } },
            querySelector: () => null,
        },
        resetCounts() { reads.length = writes.length = 0; },
    };
}

test('safe chunk-tail operations through SessionManager preserve regular-version writes', async (t) => {
    const harness = createStorageHarness();
    const globals = ['indexedDB', 'IDBKeyRange', 'localStorage', 'document'];
    const previous = globals.map((key) => globalThis[key]);
    globals.forEach((key) => { globalThis[key] = harness[key]; });
    try {
        const beta = await import('../js/db.js?v=2026120905');
        const regular = await import('../../js/db.js');
        const { sessionManager } = await import('../js/session.js');
        const makeSolves = (sessionId, count) => Array.from({ length: count }, (_, index) => ({
            id: `${sessionId}_${index}`, sessionId, time: 10000 + index,
            timestamp: 1000 + index * 100, penalty: null,
        }));
        const setup = async (sourceCount = 2100, targetCount = 1900) => {
            const source = makeSolves('source', sourceCount), target = makeSolves('target', targetCount);
            await beta.replaceAllData([
                { id: 'source', name: 'Source', createdAt: 1, order: 0, scrambleType: '333', settings: {} },
                { id: 'target', name: 'Target', createdAt: 2, order: 1, scrambleType: '333', settings: {} },
            ], source.concat(target));
            harness.localStorage.setItem('cubetimer_activeSessionId', '"source"');
            const manager = new sessionManager.constructor();
            await manager.init();
            await manager.ensureSessionSolvesLoaded('target');
            harness.resetCounts();
            return { manager, source, target };
        };

        await t.test('ordinary deletes and moves read only affected tails and do not force loaded sessions to reload', async () => {
            const { manager } = await setup();
            manager.deleteSolve('source_2099');
            await manager.waitForPendingSolvePersistence({ throwOnError: true });
            assert.deepEqual(harness.reads, [{ sessionId: 'source', chunkIndex: 4 }]);
            assert.deepEqual(harness.writes, [{ sessionId: 'source', chunkIndex: 4 }]);
            assert.equal(manager.getSessionById('source').storageDiverged, false);
            harness.resetCounts();
            await manager.ensureSessionSolvesLoaded('source');
            assert.equal(harness.reads.length, 0);

            await manager.moveSolve('source_2098', 'target');
            assert.deepEqual(harness.reads, [
                { sessionId: 'source', chunkIndex: 4 }, { sessionId: 'target', chunkIndex: 3 },
            ]);
            for (const id of ['source', 'target']) {
                assert.equal(manager.getSessionById(id).storageDiverged, false);
                assert.equal(manager.getSessionById(id).storageChunksCanonical, true);
            }
            harness.resetCounts();
            await manager.ensureSessionSolvesLoaded('target');
            assert.equal(harness.reads.length, 0, 'the detail modal must reuse an already-loaded destination');

            await manager.bulkMoveSolves(['source_1600', 'source_1700'], 'target');
            assert.ok(harness.reads.every(({ chunkIndex }) => chunkIndex >= 2), 'middle moves must leave earlier chunks unread');
            assert.equal(manager.getSessionById('target').storageDiverged, false);
            assert.equal(manager.getSessionById('source').storageDiverged, false);
            assert.deepEqual(await beta.getSolvesBySession('target'), manager.getSessionById('target').solves);
            assert.deepEqual(await beta.getSolvesBySession('source'), manager.getAllSolves());
        });

        await t.test('deleting a tail preserves regular-tab penalty/comment edits in both the tail and untouched prefix', async () => {
            const { manager, source } = await setup(2000, 0);
            const revision = harness.stores.sessions.get('source').storageRevision;
            await regular.updateSolve({ ...source[1997], penalty: '+2', comment: 'Keep tail edit', trainerCase: { trainerId: 'oll', caseId: '1' } });
            await regular.updateSolve({ ...source[1], penalty: 'DNF', comment: 'Keep prefix edit' });
            assert.equal(harness.stores.sessions.get('source').storageRevision, revision);
            harness.resetCounts();
            manager.deleteSolve('source_1999');
            await manager.waitForPendingSolvePersistence({ throwOnError: true });
            assert.deepEqual(harness.reads, [{ sessionId: 'source', chunkIndex: 3 }]);
            assert.equal(manager.getSessionById('source').storageDiverged, true, 'a real retained-tail edit still invalidates stale memory');
            const stored = await beta.getSolvesBySession('source');
            assert.equal(stored.find((solve) => solve.id === 'source_1997').penalty, '+2');
            assert.equal(stored.find((solve) => solve.id === 'source_1997').comment, 'Keep tail edit');
            assert.equal(stored.find((solve) => solve.id === 'source_1997').trainerCase.caseId, '1');
            assert.equal(stored.find((solve) => solve.id === 'source_1').penalty, 'DNF');
            await manager.ensureSessionSolvesLoaded('source');
            assert.deepEqual(manager.getAllSolves(), stored);
        });

        for (const bulk of [false, true]) {
            await t.test(`${bulk ? 'bulk' : 'single'} move transfers fresh source edits and preserves destination edits`, async () => {
                const { manager, source, target } = await setup(2000, 1900);
                const index = bulk ? 1700 : 1999;
                await regular.updateSolve({ ...source[index], time: 17000, penalty: '+2', comment: 'Latest source' });
                await regular.updateSolve({ ...target[1701], penalty: 'DNF', comment: 'Latest destination' });
                harness.resetCounts();
                if (bulk) await manager.bulkMoveSolves([source[index].id, source[index + 1].id], 'target');
                else await manager.moveSolve(source[index].id, 'target');
                assert.ok(harness.reads.every(({ chunkIndex }) => chunkIndex >= 2));
                const stored = await beta.getSolvesBySession('target');
                const moved = stored.find((solve) => solve.id === source[index].id);
                assert.equal(moved.time, 17000);
                assert.equal(moved.penalty, '+2');
                assert.equal(moved.comment, 'Latest source');
                assert.equal(stored.find((solve) => solve.id === target[1701].id).comment, 'Latest destination');
                assert.equal(stored.find((solve) => solve.id === target[1701].id).penalty, 'DNF');
                assert.equal((await beta.getSolvesBySession('source')).some((solve) => solve.id === moved.id), false);
                assert.equal(new Set(stored.map((solve) => solve.id)).size, stored.length);
            });
        }

        for (const action of ['delete', 'move']) {
            await t.test(`a regular-tab reorder without a revision/count change makes ${action} locate the actual source record`, async () => {
                const { manager, source } = await setup(2000, 1900);
                const revision = harness.stores.sessions.get('source').storageRevision;
                await regular.updateSolves([{ ...source[1999], timestamp: 0, comment: 'Moved earlier by regular' }], { sourceSessionIds: ['source'] });
                assert.equal(harness.stores.sessions.get('source').storageRevision, revision);
                assert.equal(harness.stores.sessions.get('source').solveCount, source.length);
                if (action === 'delete') {
                    manager.deleteSolve(source[1999].id);
                    await manager.waitForPendingSolvePersistence({ throwOnError: true });
                } else await manager.moveSolve(source[1999].id, 'target');
                const storedSource = await beta.getSolvesBySession('source');
                assert.equal(storedSource.length, 1999);
                assert.equal(storedSource.some((solve) => solve.id === source[1999].id), false);
                if (action === 'move') {
                    const storedTarget = await beta.getSolvesBySession('target');
                    assert.equal(storedTarget[0].id, source[1999].id);
                    assert.equal(storedTarget[0].comment, 'Moved earlier by regular');
                    assert.equal(storedTarget[0].timestamp, 0);
                }
            });
        }

        await t.test('moving a solve already deleted by a regular tab cannot resurrect it', async () => {
            const { manager, source } = await setup(2000, 1900);
            await regular.deleteSolves([source[1999].id], { sessionIds: ['source'] });
            await manager.moveSolve(source[1999].id, 'target');
            const data = await beta.getAllData();
            assert.equal(data.solves.some((solve) => solve.id === source[1999].id), false);
        });

        await t.test('tail deletions crossing chunk boundaries keep dense chunks and correct counts, including an empty session', async () => {
            const { manager } = await setup(2049, 0);
            manager.deleteSolve('source_2048');
            await manager.waitForPendingSolvePersistence({ throwOnError: true });
            assert.equal(harness.writes.length, 0, 'removing the sole final-chunk solve only deletes that chunk');
            harness.resetCounts();
            await manager.bulkDeleteSolves(Array.from({ length: 1024 }, (_, index) => `source_${1024 + index}`));
            assert.ok(harness.reads.every(({ chunkIndex }) => chunkIndex >= 2));
            assert.equal(harness.writes.length, 0);
            assert.equal(await beta.getSolveCountBySession('source'), 1024);
            assert.equal((await beta.getSolvesBySessionWithMeta('source')).storageChunksCanonical, true);
            await manager.bulkDeleteSolves(manager.getAllSolves().map((solve) => solve.id));
            assert.deepEqual(await beta.getSolvesBySession('source'), []);
            assert.equal(await beta.getSolveCountBySession('source'), 0);
            assert.equal(manager.getSessionById('source').storageDiverged, false);
        });
    } finally {
        globals.forEach((key, index) => {
            if (previous[index] === undefined) delete globalThis[key];
            else globalThis[key] = previous[index];
        });
    }
});
