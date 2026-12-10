import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import {
    StatsCache,
    buildRollingBestFlags,
    buildRollingStatValues,
    computeAll,
    parseRollingStatType,
    rollingStatAt,
} from '../js/stats.js';
import { toDayKey } from '../js/streaks.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const scramblersDir = path.resolve(__dirname, '../js/scramblers');

function naiveRollingStatAt(times, index, config) {
    if (index < config.windowSize - 1) return null;
    const window = times.slice(index - config.windowSize + 1, index + 1);
    if (config.kind === 'mo') {
        if (window.some((t) => t === Infinity)) return Infinity;
        return window.reduce((a, b) => a + b, 0) / window.length;
    }
    const dnfs = window.filter((t) => t === Infinity).length;
    if (dnfs > config.trim) return Infinity;
    const sorted = [...window].sort((a, b) => a - b);
    const trimmed = sorted.slice(config.trim, sorted.length - config.trim);
    return trimmed.reduce((a, b) => a + b, 0) / trimmed.length;
}

function makeSeededSolves(count) {
    let seed = 1337;
    const nextRand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
    };

    const solves = [];
    const baseTs = Date.UTC(2026, 0, 1);
    for (let i = 0; i < count; i += 1) {
        const r = nextRand();
        const penalty = r < 0.06 ? 'DNF' : (r < 0.14 ? '+2' : null);
        // Include repeated exact times to stress tie-handling in Fenwick & binary search
        const time = 7000 + Math.floor(nextRand() * 120) * 50;
        const solve = {
            id: `s_${i}`,
            time,
            penalty,
            timestamp: baseTs + i * 30000,
        };
        if (i % 50 === 0) {
            solve.phaseSplits = [2000, 3000, 2000];
        }
        solves.push(solve);
    }
    return solves;
}

test('StatsCache matches naive reference across mo3, ao5, ao12, ao25, ao100 with DNFs, +2s, ties, and append()', () => {
    const allSolves = makeSeededSolves(260);
    const initialSolves = allSolves.slice(0, 220);
    const cache = new StatsCache();
    cache.rebuild(initialSolves);

    assert.equal(cache.matchesSolves(initialSolves), true);
    assert.equal(cache.getMaxPhaseCount(), 3);

    const statTypes = ['mo3', 'ao5', 'ao12', 'ao25', 'ao100'];

    // Verify full rebuild parity
    const times220 = cache.getTimes();
    for (const statType of statTypes) {
        const config = parseRollingStatType(statType);
        const series = cache.getRollingStatValues(statType);
        const flags = cache.getRollingStatNewBestFlags(statType);
        const summary = cache.getRollingStatSummary(statType);

        let expectedBest = Infinity;
        let expectedBestIdx = -1;
        for (let i = 0; i < times220.length; i += 1) {
            const expected = naiveRollingStatAt(times220, i, config);
            if (expected === null || expected === Infinity) {
                assert.equal(series[i], expected, `${statType} mismatch at ${i}`);
                assert.equal(flags[i], false, `${statType} flag mismatch at ${i}`);
            } else {
                assert.ok(Math.abs(series[i] - expected) < 1e-9, `${statType} mismatch at ${i}: ${series[i]} vs ${expected}`);
                const isBest = expected < expectedBest;
                if (isBest) {
                    expectedBest = expected;
                    expectedBestIdx = i;
                }
                assert.equal(flags[i], isBest, `${statType} best flag mismatch at ${i}`);
            }
        }
        assert.equal(summary.index, expectedBestIdx, `${statType} bestIndex mismatch`);
        if (expectedBestIdx >= 0) {
            assert.ok(Math.abs(summary.value - expectedBest) < 1e-9);
        }
    }

    // Incrementally append remaining 40 solves and verify parity again
    for (let i = 220; i < allSolves.length; i += 1) {
        cache.append(allSolves[i]);
    }
    const times260 = cache.getTimes();
    for (const statType of statTypes) {
        const config = parseRollingStatType(statType);
        const series = cache.getRollingStatValues(statType);
        const summary = cache.getRollingStatSummary(statType);
        const direct = buildRollingStatValues(times260, config);
        const directBest = buildRollingBestFlags(direct);

        assert.equal(series.length, times260.length);
        for (let i = 0; i < times260.length; i += 1) {
            const expected = naiveRollingStatAt(times260, i, config);
            if (expected === null || expected === Infinity) {
                assert.equal(series[i], expected);
                assert.equal(direct[i], expected);
            } else {
                assert.ok(Math.abs(series[i] - expected) < 1e-9);
                assert.ok(Math.abs(direct[i] - expected) < 1e-9);
            }
        }
        assert.deepEqual(cache.getRollingStatNewBestFlags(statType), directBest.flags);
        if (summary.value != null) {
            assert.ok(Math.abs(summary.value - directBest.rollingBest) < 1e-9);
        }
    }

    // Verify computeAll() and rollingStatAt() parity
    const computed = computeAll(allSolves);
    const stats = cache.getStats();
    assert.equal(computed.count, stats.count);
    assert.ok(Math.abs(computed.sessionMean - stats.sessionMean) < 1e-9);
    assert.equal(computed.best.time, stats.best.time);
    assert.ok(Math.abs(computed.best.ao5 - stats.best.ao5) < 1e-9);
    assert.ok(Math.abs(computed.best.ao12 - stats.best.ao12) < 1e-9);
    assert.ok(Math.abs(computed.best.ao100 - stats.best.ao100) < 1e-9);
    assert.ok(Math.abs(rollingStatAt(times260, times260.length - 1, 'ao100') - stats.current.ao100) < 1e-9);

    // Multi-step catchup: append 8 solves without reading ao5/ao12/ao100 in between
    const extraSolves = makeSeededSolves(268).slice(260);
    const all268 = allSolves.concat(extraSolves);
    for (const s of extraSolves) cache.append(s);
    for (const statType of statTypes) {
        const expected = new StatsCache();
        expected.rebuild(all268);
        assert.deepEqual(cache.getRollingStatValues(statType), expected.getRollingStatValues(statType));
        assert.deepEqual(cache.getRollingStatNewBestFlags(statType), expected.getRollingStatNewBestFlags(statType));
        assert.deepEqual(cache.getRollingStatSummary(statType), expected.getRollingStatSummary(statType));
    }

    // In-place updateAt(): last solve +2, record-holder DNF, and middle solve penalty toggle
    const mutable = all268.map((s) => ({ ...s }));
    cache.rebuild(mutable);
    for (const statType of statTypes) cache.getRollingStatValues(statType); // warm all series

    const editCases = [
        { idx: mutable.length - 1, penalty: '+2' },
        { idx: mutable.length - 1, penalty: 'DNF' },
        { idx: cache.getBestTimeIndex(), penalty: 'DNF' },
        { idx: 120, penalty: '+2' },
        { idx: 120, penalty: null },
    ];
    for (const { idx, penalty } of editCases) {
        mutable[idx] = { ...mutable[idx], penalty };
        assert.equal(cache.updateAt(idx, mutable[idx]), true);
        const ref = new StatsCache();
        ref.rebuild(mutable);
        assert.equal(cache.getBestTime(), ref.getBestTime());
        assert.equal(cache.getBestTimeIndex(), ref.getBestTimeIndex());
        assert.equal(cache.getValidCount(), ref.getValidCount());
        assert.equal(cache.getValidSum(), ref.getValidSum());
        assert.deepEqual(cache.getNewBestFlags(), ref.getNewBestFlags());
        for (const statType of statTypes) {
            assert.deepEqual(cache.getRollingStatValues(statType), ref.getRollingStatValues(statType));
            assert.deepEqual(cache.getRollingStatNewBestFlags(statType), ref.getRollingStatNewBestFlags(statType));
            assert.deepEqual(cache.getRollingStatSummary(statType), ref.getRollingStatSummary(statType));
        }
    }
});

test('toDayKey fast day-boundary cache matches Date formatting across midnight and year boundaries', () => {
    const timestamps = [
        new Date(2026, 0, 1, 0, 0, 0).getTime(),
        new Date(2026, 0, 1, 23, 59, 59, 999).getTime(),
        new Date(2026, 0, 2, 0, 0, 0, 0).getTime(),
        new Date(2026, 2, 29, 1, 30, 0).getTime(),
        new Date(2026, 2, 29, 3, 30, 0).getTime(),
        new Date(2026, 9, 25, 2, 30, 0).getTime(),
        new Date(2026, 11, 31, 23, 59, 59).getTime(),
        new Date(2027, 0, 1, 0, 0, 0).getTime(),
    ];

    for (const ts of timestamps) {
        const d = new Date(ts);
        const expected = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        assert.equal(toDayKey(ts), expected);
    }
});

function createScrambleWorkerContext(posted) {
    const ctx = vm.createContext({
        console,
        URL,
        Math,
        Date,
        Array,
        Object,
        Number,
        String,
        Boolean,
        RegExp,
        Error,
        TypeError,
        Int32Array,
        Uint32Array,
        Uint8Array,
        Uint16Array,
        Float64Array,
        Int8Array,
        Int16Array,
        parseInt,
        parseFloat,
        isNaN,
        isFinite,
        encodeURIComponent,
        setTimeout,
        clearTimeout,
        crypto: globalThis.crypto,
        location: { href: 'https://ukratimer.com/timer-beta/js/scramblers/scramble-worker.js?v=test' },
        postMessage: (msg) => posted.push(msg),
        importScripts: (...urls) => {
            for (const url of urls) {
                const file = String(url).split('?')[0];
                const src = fs.readFileSync(path.join(scramblersDir, file), 'utf8');
                vm.runInContext(src, ctx, { filename: file });
            }
        },
    });
    ctx.self = ctx;
    const workerSrc = fs.readFileSync(path.join(scramblersDir, 'scramble-worker.js'), 'utf8');
    vm.runInContext(workerSrc, ctx, { filename: 'scramble-worker.js' });
    return ctx;
}

test('scramble-worker generates clean valid scrambles for all 13 fast/medium worker puzzle types', async () => {
    const posted = [];
    const ctx = createScrambleWorkerContext(posted);
    ctx.onmessage({ data: { action: 'prewarm', type: '333' } });

    const types = ['333', '222', '555', '666', '777', 'pyram', 'minx', 'skewb', 'sq1', 'clock', 'cmll', 'zbll', 'lsll'];
    for (let i = 0; i < types.length; i += 1) {
        const type = types[i];
        posted.length = 0;
        ctx.onmessage({ data: { id: i + 1, action: 'generate', type } });
        assert.equal(posted.length, 1, `expected 1 reply for ${type}`);
        assert.equal(posted[0].ok, true, `worker failed for ${type}: ${posted[0].error}`);
        const s = posted[0].scramble;
        assert.equal(typeof s, 'string');
        assert.ok(s.length > 4, `empty scramble for ${type}`);
        assert.ok(!s.includes('`'), `backtick leaked in ${type}: ${s}`);
        assert.ok(!s.includes('<span'), `HTML leaked in ${type}: ${s}`);
    }

    // Verify chunked batch generation + progress events (including sq1)
    posted.length = 0;
    ctx.onmessage({ data: { id: 999, action: 'generateBatch', type: 'sq1', count: 25 } });
    await new Promise((resolve) => {
        const poll = () => {
            if (posted.some((msg) => msg.id === 999 && msg.ok === true)) return resolve();
            setTimeout(poll, 10);
        };
        poll();
    });
    const finalReply = posted.find((msg) => msg.id === 999 && msg.ok === true);
    assert.equal(finalReply.scrambles.length, 25);
    assert.ok(posted.some((msg) => msg.id === 999 && msg.progress?.completed === 25));

    // Verify cancel stops an in-flight batch cleanly and late cancel does not leak
    posted.length = 0;
    ctx.onmessage({ data: { id: 1000, action: 'generateBatch', type: 'sq1', count: 100 } });
    ctx.onmessage({ data: { id: 1000, action: 'cancel' } });
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(posted.some((msg) => msg.id === 1000 && msg.ok === true), false);
    ctx.onmessage({ data: { id: 999, action: 'cancel' } });
    assert.equal(Object.keys(vm.runInContext('_cancelledBatchIds', ctx)).length, 0);
});

test('scramble-worker generates clean valid scrambles for heavy 444 and fto puzzle types', () => {
    const posted = [];
    const ctx = createScrambleWorkerContext(posted);

    for (const [index, type] of ['fto', '444'].entries()) {
        posted.length = 0;
        ctx.onmessage({ data: { id: index + 1, action: 'generate', type } });
        assert.equal(posted.length, 1, `expected 1 reply for ${type}`);
        assert.equal(posted[0].ok, true, `worker failed for ${type}: ${posted[0].error}`);
        const s = posted[0].scramble;
        assert.equal(typeof s, 'string');
        assert.ok(s.length > 4, `empty scramble for ${type}`);
        assert.ok(!s.includes('`'), `backtick leaked in ${type}: ${s}`);
        assert.ok(!s.includes('<span'), `HTML leaked in ${type}: ${s}`);
    }
});

test('scramble.js isolates 444/fto onto a dedicated heavy worker, gates 444 pre-cache, terminates crashed/idle workers, and recovers from timeouts', async () => {
    const stored = new Map();
    const prevLocalStorage = globalThis.localStorage;
    const prevWindow = globalThis.window;
    const prevWorker = globalThis.Worker;

    const spawnedWorkers = [];
    const scheduledTimeouts = [];

    class FakeWorker {
        constructor(url) {
            this.url = String(url);
            this.listeners = { message: [], error: [], messageerror: [] };
            this.messages = [];
            this.terminated = false;
            spawnedWorkers.push(this);
        }
        addEventListener(type, fn) {
            this.listeners[type]?.push(fn);
        }
        postMessage(msg) {
            this.messages.push(msg);
        }
        terminate() {
            this.terminated = true;
        }
        emitMessage(data) {
            for (const fn of this.listeners.message) fn({ data });
        }
        emitError(message = 'worker failed') {
            for (const fn of this.listeners.error) fn({ message });
        }
    }

    globalThis.localStorage = {
        getItem: (k) => (stored.has(k) ? stored.get(k) : null),
        setItem: (k, v) => stored.set(k, String(v)),
        removeItem: (k) => stored.delete(k),
    };
    globalThis.Worker = FakeWorker;
    globalThis.window = {
        setTimeout: (fn, ms) => {
            scheduledTimeouts.push({ fn, ms });
            return scheduledTimeouts.length;
        },
        clearTimeout: () => {},
        requestIdleCallback: (fn) => {
            fn();
            return 1;
        },
    };

    try {
        const mod = await import(`../js/scramble.js?workerPoolTest=${Date.now()}`);

        assert.equal(mod.isScrambleTypeInitializingSolver('444'), true);
        assert.equal(mod.isScrambleTypeInitializingSolver('333'), false);

        // Preload on 333 without preCache444 spawns only the fast worker and does NOT schedule 444 pre-cache
        mod.preloadScrambleEngines('333');
        assert.equal(spawnedWorkers.length, 1);
        const fastWorker = spawnedWorkers[0];
        assert.equal(scheduledTimeouts.find((t) => t.ms >= 2500), undefined, '333-only users must not schedule 444 pre-cache');

        // Explicit preCache444 (when a 444 session exists) schedules the delayed background pre-cache
        mod.preloadScrambleEngines('333', { preCache444: true });
        const preCacheTimer = scheduledTimeouts.find((t) => t.ms >= 2500);
        assert.ok(preCacheTimer, 'expected delayed silent 444 pre-cache timer when preCache444 is enabled');

        // Trigger background 444 pre-cache: spawns a SECOND (dedicated heavy) worker
        preCacheTimer.fn();
        assert.equal(spawnedWorkers.length, 2);
        const heavyWorker = spawnedWorkers[1];
        assert.equal(heavyWorker.messages[0].type, '444');

        // While heavy worker is busy initializing 444, fast worker still answers 333 immediately
        const req333 = mod.generateScrambleForType('333');
        const msg333 = fastWorker.messages.find((m) => m.action === 'generate' && m.type === '333');
        assert.ok(msg333);
        fastWorker.emitMessage({ id: msg333.id, ok: true, scramble: "R U R' U'" });
        assert.equal(await req333, "R U R' U'");

        // Finish silent 444 pre-cache -> cached into localStorage queue & idle heavy worker terminated
        const msg444 = heavyWorker.messages[0];
        heavyWorker.emitMessage({ id: msg444.id, ok: true, scramble: "Rw2 U2 R2 F2 D'" });
        await new Promise((r) => setTimeout(r, 0));

        assert.equal(mod.isScrambleTypeInitializingSolver('444'), false);
        assert.equal(heavyWorker.terminated, true, 'idle heavy worker should be terminated after caching 444 scramble');
        const savedQueues = JSON.parse(stored.get('cubetimer_scrambleQueues'));
        assert.equal(savedQueues['444'].length, 1);
        assert.equal(savedQueues['444'][0], "Rw2 U2 R2 F2 D'");

        // Error on fast worker terminates it and stale errors from the dead worker cannot clobber its replacement
        const failingReq = mod.generateScrambleForType('333');
        fastWorker.emitError('boom');
        await assert.rejects(failingReq, /boom/);
        assert.equal(fastWorker.terminated, true);

        const nextReq = mod.generateScrambleForType('333');
        assert.equal(spawnedWorkers.length, 3);
        const replacementFastWorker = spawnedWorkers[2];
        fastWorker.emitError('late stale error');
        assert.equal(replacementFastWorker.terminated, false, 'stale error must not kill replacement worker');
        const nextMsg = replacementFastWorker.messages.find((m) => m.action === 'generate' && m.type === '333');
        replacementFastWorker.emitMessage({ id: nextMsg.id, ok: true, scramble: "U R F'" });
        assert.equal(await nextReq, "U R F'");
    } finally {
        globalThis.localStorage = prevLocalStorage;
        globalThis.window = prevWindow;
        globalThis.Worker = prevWorker;
    }
});

test('db.commitBulkSessionChanges only rewrites chunks at or after firstChangedIndex and fast-appends unloaded targets', async () => {
    const prevIndexedDB = globalThis.indexedDB;
    const prevIDBKeyRange = globalThis.IDBKeyRange;
    const prevLocalStorage = globalThis.localStorage;

    const stores = {
        sessions: new Map(),
        solveChunks: new Map(),
        solves: new Map(),
    };
    const opCounts = { chunkGets: 0, chunkGetAlls: 0, chunkPuts: 0, chunkDeletes: 0 };

    globalThis.IDBKeyRange = {
        bound(lower, upper) {
            return { lower, upper };
        },
    };
    globalThis.localStorage = {
        getItem: (k) => (k === 'cubetimer_db_v2_ready' ? '1' : null),
        setItem: () => {},
        removeItem: () => {},
    };

    function makeReq(result) {
        const req = { result, onsuccess: null, onerror: null };
        queueMicrotask(() => req.onsuccess?.({ target: req }));
        return req;
    }

    function makeStore(name) {
        const map = stores[name];
        return {
            get(key) {
                if (name === 'solveChunks') opCounts.chunkGets += 1;
                return makeReq(map.has(key) ? structuredClone(map.get(key)) : undefined);
            },
            getAll(range) {
                if (name === 'solveChunks') opCounts.chunkGetAlls += 1;
                const vals = [];
                for (const [k, v] of map.entries()) {
                    if (!range || (k >= range.lower && k <= range.upper)) {
                        vals.push(structuredClone(v));
                    }
                }
                return makeReq(vals);
            },
            put(val) {
                if (name === 'solveChunks') opCounts.chunkPuts += 1;
                map.set(val.id, structuredClone(val));
                return makeReq(val.id);
            },
            delete(keyOrRange) {
                if (name === 'solveChunks') opCounts.chunkDeletes += 1;
                if (keyOrRange && typeof keyOrRange === 'object' && 'lower' in keyOrRange) {
                    for (const k of Array.from(map.keys())) {
                        if (k >= keyOrRange.lower && k <= keyOrRange.upper) map.delete(k);
                    }
                } else {
                    map.delete(keyOrRange);
                }
                return makeReq(undefined);
            },
            count() {
                return makeReq(map.size);
            },
        };
    }

    const fakeDb = {
        objectStoreNames: { contains: (n) => n in stores },
        transaction(names) {
            const tx = {
                objectStoreNames: { contains: (n) => (Array.isArray(names) ? names : [names]).includes(n) },
                objectStore: (n) => makeStore(n),
                oncomplete: null,
                onerror: null,
                onabort: null,
            };
            setTimeout(() => tx.oncomplete?.(), 0);
            return tx;
        },
        close() {},
    };

    globalThis.indexedDB = {
        open() {
            const req = { result: fakeDb, onupgradeneeded: null, onblocked: null, onsuccess: null, onerror: null };
            queueMicrotask(() => req.onsuccess?.({ target: req }));
            return req;
        },
    };

    try {
        const dbMod = await import(`../js/db.js?bulkTest=${Date.now()}`);
        const makeRangeSolves = (sessionId, start, count, baseTs = 1000) => Array.from({ length: count }, (_, idx) => ({
            id: `${sessionId}_${start + idx}`,
            sessionId,
            time: 10000 + idx,
            penalty: null,
            timestamp: baseTs + (start + idx) * 100,
        }));

        // Seed s1 with 2500 solves (5 chunks: 0..4) and s2 with 1000 solves (2 chunks: 0..1)
        const s1Solves = makeRangeSolves('s1', 0, 2500, 1000);
        const s2Solves = makeRangeSolves('s2', 0, 1000, 1000);
        stores.sessions.set('s1', { id: 's1', name: 'S1', order: 0, solveCount: 2500 });
        stores.sessions.set('s2', { id: 's2', name: 'S2', order: 1, solveCount: 1000 });
        await dbMod.commitBulkSessionChanges([
            { kind: 'replace', sessionId: 's1', solves: s1Solves, startIndex: 0, sorted: true },
            { kind: 'replace', sessionId: 's2', solves: s2Solves, startIndex: 0, sorted: true },
        ]);

        // 1. Delete last 1000 solves from s1 (keeping 0..1499 -> chunks 0,1 unchanged; chunk 2 truncated; chunks 3,4 range-deleted)
        opCounts.chunkGets = opCounts.chunkGetAlls = opCounts.chunkPuts = opCounts.chunkDeletes = 0;
        const remaining = s1Solves.slice(0, 1500);
        await dbMod.commitBulkSessionChanges([
            { kind: 'replace', sessionId: 's1', solves: remaining, startIndex: 1500, sorted: true },
        ]);
        assert.equal(opCounts.chunkGetAlls, 0, 'replace should not read existing chunks');
        assert.equal(opCounts.chunkPuts, 1, 'only chunk 2 should be rewritten (chunks 0 and 1 untouched)');
        assert.equal(stores.sessions.get('s1').solveCount, 1500);
        assert.equal((await dbMod.getSolvesBySession('s1')).length, 1500);

        // 2. Tail-append 600 newer solves into unloaded s2 (1000 solves in chunks 0..1) without reading chunk 0!
        opCounts.chunkGets = opCounts.chunkGetAlls = opCounts.chunkPuts = opCounts.chunkDeletes = 0;
        const newerSolves = makeRangeSolves('s2', 2000, 600, 500000);
        await dbMod.commitBulkSessionChanges([
            { kind: 'mergeIntoUnloaded', sessionId: 's2', incomingSolves: newerSolves },
        ]);
        assert.equal(opCounts.chunkGetAlls, 0, 'tail append into unloaded target should not scan all chunks');
        assert.equal(opCounts.chunkGets, 1, 'should peek only the last chunk');
        assert.equal(opCounts.chunkPuts, 3, 'should write only tail chunks 1, 2, 3 (chunk 0 untouched)');
        assert.equal(stores.sessions.get('s2').solveCount, 1600);
        assert.equal((await dbMod.getSolvesBySession('s2')).length, 1600);

        // 2b. Re-merging the exact last solve must NOT duplicate it via tail-append fast path
        const lastOfS2 = newerSolves[newerSolves.length - 1];
        await dbMod.commitBulkSessionChanges([
            { kind: 'mergeIntoUnloaded', sessionId: 's2', incomingSolves: [lastOfS2] },
        ]);
        assert.equal((await dbMod.getSolvesBySession('s2')).length, 1600, 'duplicate tail solve must be deduplicated');

        // 3. Delete ALL solves from s1 -> 0 chunk puts, 1 range delete
        opCounts.chunkGets = opCounts.chunkGetAlls = opCounts.chunkPuts = opCounts.chunkDeletes = 0;
        await dbMod.commitBulkSessionChanges([
            { kind: 'replace', sessionId: 's1', solves: [], startIndex: 0, sorted: true },
        ]);
        assert.equal(opCounts.chunkPuts, 0);
        assert.equal(opCounts.chunkDeletes, 1);
        assert.equal(stores.sessions.get('s1').solveCount, 0);
        assert.equal((await dbMod.getSolvesBySession('s1')).length, 0);

        // 4. Multi-tab safety: stale delete/move fallback preserves solves added by another tab
        const s3Solves = [
            { id: 'a', sessionId: 's3', time: 10000, penalty: null, timestamp: 1000 },
            { id: 'b', sessionId: 's3', time: 11000, penalty: null, timestamp: 2000 },
        ];
        stores.sessions.set('s3', { id: 's3', name: 'S3', order: 2, solveCount: 2 });
        const seeded = await dbMod.commitBulkSessionChanges([
            { kind: 'replace', sessionId: 's3', solves: s3Solves, startIndex: 0, sorted: true },
        ]);
        const tab1Revision = seeded.revisions.s3;
        // Another tab adds solve 'c' directly to IndexedDB
        await dbMod.addSolve({ id: 'c', sessionId: 's3', time: 9500, penalty: null, timestamp: 3000 });
        // Tab 1 (with stale in-memory [a, b]) deletes 'a'
        const deleteRes = await dbMod.commitBulkSessionChanges([
            {
                kind: 'replace',
                sessionId: 's3',
                solves: [s3Solves[1]],
                startIndex: 0,
                sorted: true,
                expectedStorageRevision: tab1Revision,
                expectedPreviousCount: 2,
                fallbackDeletedIds: ['a'],
            },
        ]);
        assert.equal(deleteRes.fallbackUsed.s3, true, 'should detect stale revision and use ID-based fallback');
        const afterTab1Delete = await dbMod.getSolvesBySession('s3');
        assert.deepEqual(afterTab1Delete.map((s) => s.id), ['b', 'c'], 'solve c added by another tab must be preserved');

        // 5. Out-of-order stored chunks: addSolve with an earlier timestamp keeps chunks sorted,
        //    AND pre-existing out-of-order chunks force full rewrite on tail delete (no lost or duplicate solves)
        const s4Solves = makeRangeSolves('s4', 0, 600, 100000);
        stores.sessions.set('s4', { id: 's4', name: 'S4', order: 3, solveCount: 600 });
        await dbMod.commitBulkSessionChanges([
            { kind: 'replace', sessionId: 's4', solves: s4Solves, startIndex: 0, sorted: true },
        ]);
        // Adding an earlier-timestamped solve must rebuild sorted instead of appending out of order
        await dbMod.addSolve({ id: 'early_added', sessionId: 's4', time: 9000, penalty: null, timestamp: 500 });
        const afterEarlyAdd = await dbMod.getSolvesBySessionWithMeta('s4');
        assert.equal(afterEarlyAdd.storageChunksCanonical, true);
        assert.equal(afterEarlyAdd.solves[0].id, 'early_added');
        assert.equal(afterEarlyAdd.solves.length, 601);

        // Simulate legacy pre-existing out-of-order chunks on disk (early solve physically in chunk 1)
        const legacyS5Solves = makeRangeSolves('s5', 0, 600, 100000);
        const legacyEarly = { id: 'legacy_early', sessionId: 's5', time: 8000, penalty: null, timestamp: 100 };
        stores.sessions.set('s5', { id: 's5', name: 'S5', order: 4, solveCount: 601 });
        stores.solveChunks.set('s5\u00000000000000', {
            id: 's5\u00000000000000',
            sessionId: 's5',
            chunkIndex: 0,
            solves: legacyS5Solves.slice(0, 512),
        });
        stores.solveChunks.set('s5\u00000000000001', {
            id: 's5\u00000000000001',
            sessionId: 's5',
            chunkIndex: 1,
            solves: [...legacyS5Solves.slice(512), legacyEarly],
        });
        const loadedS5 = await dbMod.getSolvesBySessionWithMeta('s5');
        assert.equal(loadedS5.storageChunksCanonical, false, 'out-of-order chunks on disk must be flagged non-canonical');
        assert.equal(loadedS5.solves[0].id, 'legacy_early');
        // Delete last solve (index 600, in chunk 1): must rewrite from chunk 0 so legacy_early is NOT lost and solve 511 is NOT duplicated
        const afterTailDelete = loadedS5.solves.slice(0, 600);
        await dbMod.commitBulkSessionChanges([
            {
                kind: 'replace',
                sessionId: 's5',
                solves: afterTailDelete,
                startIndex: 600,
                sorted: true,
                allowPrefixReuse: loadedS5.storageChunksCanonical,
            },
        ]);
        const reloadedS5 = await dbMod.getSolvesBySessionWithMeta('s5');
        assert.equal(reloadedS5.storageChunksCanonical, true);
        assert.equal(reloadedS5.solves.length, 600);
        assert.equal(reloadedS5.solves[0].id, 'legacy_early', 'earlier solve must not be lost');
        assert.equal(new Set(reloadedS5.solves.map((s) => s.id)).size, 600, 'must have zero duplicate solves');
    } finally {
        fakeDb.onversionchange?.();
        globalThis.indexedDB = prevIndexedDB;
        globalThis.IDBKeyRange = prevIDBKeyRange;
        globalThis.localStorage = prevLocalStorage;
    }
});

test('DailyStreakStore preserves concurrent mutations during init() and avoids double-counting updateSolve before init()', async () => {
    const prevIndexedDB = globalThis.indexedDB;
    const prevIDBKeyRange = globalThis.IDBKeyRange;
    const prevLocalStorage = globalThis.localStorage;
    const prevWindow = globalThis.window;

    const todayTs = new Date(2026, 5, 15, 12, 0, 0).getTime();
    const todayKey = toDayKey(todayTs);
    const storedLs = new Map([
        ['cubetimer_db_v2_ready', '1'],
        ['cubetimer_dailyStreakDayCountsCache_v1', JSON.stringify({ [todayKey]: 1 })],
    ]);

    const chunkEntries = [
        {
            id: 's1\u00000000000000',
            sessionId: 's1',
            chunkIndex: 0,
            solves: [{ id: 's_existing', sessionId: 's1', time: 10000, penalty: null, timestamp: todayTs }],
        },
    ];

    let releaseCursor = null;
    const cursorPaused = new Promise((resolve) => {
        releaseCursor = resolve;
    });

    globalThis.localStorage = {
        getItem: (k) => (storedLs.has(k) ? storedLs.get(k) : null),
        setItem: (k, v) => storedLs.set(k, String(v)),
        removeItem: (k) => storedLs.delete(k),
    };
    globalThis.window = undefined;
    globalThis.IDBKeyRange = {
        bound: (lower, upper) => ({ lower, upper }),
        only: (value) => ({ only: value }),
    };

    const fakeDb = {
        objectStoreNames: { contains: (n) => n === 'solveChunks' || n === 'sessions' },
        transaction() {
            const tx = {
                objectStore: () => ({
                    openCursor() {
                        const req = { result: null, onsuccess: null, onerror: null };
                        let idx = 0;
                        const emitNext = () => {
                            if (idx < chunkEntries.length) {
                                const value = structuredClone(chunkEntries[idx++]);
                                req.result = {
                                    value,
                                    continue: () => {
                                        cursorPaused.then(() => {
                                            req.result = null;
                                            req.onsuccess?.({ target: req });
                                        });
                                    },
                                };
                                req.onsuccess?.({ target: req });
                            } else {
                                req.result = null;
                                req.onsuccess?.({ target: req });
                            }
                        };
                        queueMicrotask(emitNext);
                        return req;
                    },
                }),
                oncomplete: null,
                onerror: null,
                onabort: null,
            };
            cursorPaused.then(() => setTimeout(() => tx.oncomplete?.(), 0));
            return tx;
        },
        close() {},
    };

    globalThis.indexedDB = {
        open() {
            const req = { result: fakeDb, onupgradeneeded: null, onblocked: null, onsuccess: null, onerror: null };
            queueMicrotask(() => req.onsuccess?.({ target: req }));
            return req;
        },
    };

    try {
        const streaksMod = await import(`../js/streaks.js?raceTest=${Date.now()}`);
        const store = new streaksMod.DailyStreakStore();

        // 1. Editing an existing solve (e.g. toggling +2) before init() must NOT double-count today
        store.updateSolve({ id: 's_existing', sessionId: 's1', time: 10000, penalty: '+2', timestamp: todayTs });
        assert.equal(store.getState(1, todayTs).todayCount, 1);

        // 2. Start background init() (which reads only [s_existing] before pausing)
        const initPromise = store.init();
        await new Promise((r) => setTimeout(r, 10));

        // While init() is in flight, add a new solve today -> todayCount becomes 2
        store.upsertSolve({ id: 's_concurrent', sessionId: 's1', time: 9500, penalty: null, timestamp: todayTs + 5000 });
        assert.equal(store.getState(1, todayTs).todayCount, 2);

        // Let init() finish with stale snapshot [s_existing] -> replay must keep todayCount === 2!
        releaseCursor();
        await initPromise;
        assert.equal(store.getState(1, todayTs).todayCount, 2);

        // 3. Disabled tracking mode must not accumulate _preInitMutations or scan IDB on deleteSolve
        let cursorCalls = 0;
        const origTx = fakeDb.transaction.bind(fakeDb);
        fakeDb.transaction = (...args) => {
            cursorCalls += 1;
            return origTx(...args);
        };
        const disabledStore = new streaksMod.DailyStreakStore();
        disabledStore.setTrackingEnabled(false);
        disabledStore.upsertSolve({ id: 's_off_1', sessionId: 's1', time: 10000, penalty: null, timestamp: todayTs });
        disabledStore.updateSolve({ id: 's_off_1', sessionId: 's1', time: 10000, penalty: '+2', timestamp: todayTs });
        disabledStore.deleteSolve('s_unknown_old');
        assert.equal(disabledStore._preInitMutations.length, 0);
        assert.equal(cursorCalls, 0);
    } finally {
        fakeDb.onversionchange?.();
        globalThis.indexedDB = prevIndexedDB;
        globalThis.IDBKeyRange = prevIDBKeyRange;
        globalThis.localStorage = prevLocalStorage;
        globalThis.window = prevWindow;
    }
});

test('openDB deduplicates concurrent callers, waits for migration, and clears streak cache on replaceAllData', async () => {
    const prevIndexedDB = globalThis.indexedDB;
    const prevIDBKeyRange = globalThis.IDBKeyRange;
    const prevLocalStorage = globalThis.localStorage;

    const storedLs = new Map([
        ['cubetimer_dailyStreakDayCountsCache_v1', JSON.stringify({ '2026-01-01': 9 })],
    ]);
    const stores = {
        sessions: new Map([['s1', { id: 's1', name: 'S1', order: 0 }]]),
        solveChunks: new Map(),
        solves: new Map([
            ['old_1', { id: 'old_1', sessionId: 's1', time: 9000, penalty: null, timestamp: 1000 }],
        ]),
    };
    let openCalls = 0;

    globalThis.IDBKeyRange = {
        bound: (lower, upper) => ({ lower, upper }),
        only: (value) => ({ only: value }),
    };
    globalThis.localStorage = {
        getItem: (k) => (storedLs.has(k) ? storedLs.get(k) : null),
        setItem: (k, v) => storedLs.set(k, String(v)),
        removeItem: (k) => storedLs.delete(k),
    };

    function makeReq(result, delayMs = 0) {
        const req = { result, onsuccess: null, onerror: null };
        if (delayMs > 0) setTimeout(() => req.onsuccess?.({ target: req }), delayMs);
        else queueMicrotask(() => req.onsuccess?.({ target: req }));
        return req;
    }

    function makeStore(name) {
        const map = stores[name];
        return {
            get: (k) => makeReq(map.has(k) ? structuredClone(map.get(k)) : undefined),
            getAll: (range) => {
                const vals = [];
                for (const [k, v] of map.entries()) {
                    if (!range || (k >= range.lower && k <= range.upper)) vals.push(structuredClone(v));
                }
                return makeReq(vals, name === 'sessions' ? 10 : 0);
            },
            put: (v) => { map.set(v.id, structuredClone(v)); return makeReq(v.id); },
            clear: () => { map.clear(); return makeReq(undefined); },
            count: () => makeReq(map.size),
            index: () => ({
                getAll: (sessionId) => makeReq(
                    Array.from(map.values()).filter((v) => v.sessionId === sessionId).map((v) => structuredClone(v)),
                ),
            }),
        };
    }

    const fakeDb = {
        objectStoreNames: { contains: (n) => n in stores },
        transaction(names) {
            const tx = {
                objectStoreNames: { contains: (n) => (Array.isArray(names) ? names : [names]).includes(n) },
                objectStore: (n) => makeStore(n),
                oncomplete: null,
                onerror: null,
                onabort: null,
            };
            setTimeout(() => tx.oncomplete?.(), 15);
            return tx;
        },
        close() {},
    };

    globalThis.indexedDB = {
        open() {
            openCalls += 1;
            const req = { result: fakeDb, onupgradeneeded: null, onblocked: null, onsuccess: null, onerror: null };
            setTimeout(() => req.onsuccess?.({ target: req }), 5);
            return req;
        },
    };

    try {
        const dbMod = await import(`../js/db.js?openRaceTest=${Date.now()}`);
        // Launch two concurrent openDB() calls while migration is still running
        const [dbA, dbB] = await Promise.all([dbMod.openDB(), dbMod.openDB()]);
        assert.equal(openCalls, 1, 'concurrent openDB calls must share one indexedDB.open');
        assert.equal(dbA, dbB);
        // Both callers must see migrated chunks and chunksCanonical === true
        assert.equal(stores.solveChunks.size, 1);
        assert.equal(stores.sessions.get('s1').chunksCanonical, true);

        // replaceAllData must invalidate stale streak day-counts cache
        await dbMod.replaceAllData(
            [{ id: 's2', name: 'S2', order: 0 }],
            [{ id: 'new_1', sessionId: 's2', time: 8000, penalty: null, timestamp: 2000 }],
        );
        assert.equal(storedLs.has('cubetimer_dailyStreakDayCountsCache_v1'), false);
    } finally {
        fakeDb.onversionchange?.();
        globalThis.indexedDB = prevIndexedDB;
        globalThis.IDBKeyRange = prevIDBKeyRange;
        globalThis.localStorage = prevLocalStorage;
    }
});

test('index.html, manifest.webmanifest, and sw.js keep canonical worker URL, unversioned precached assets, and safe SW activation', () => {
    const html = fs.readFileSync(path.resolve(__dirname, '../index.html'), 'utf8');
    const sw = fs.readFileSync(path.resolve(__dirname, '../sw.js'), 'utf8');
    const manifest = fs.readFileSync(path.resolve(__dirname, '../manifest.webmanifest'), 'utf8');

    // Early boot worker URL must match SW precache (no &prewarm= query param) and clean up on error
    assert.ok(!html.includes('&prewarm='), 'early boot worker URL should not include &prewarm= query param');
    assert.ok(html.includes("postMessage({ action: 'prewarm', type })"), 'early boot worker should prewarm via postMessage');
    assert.ok(html.includes("addEventListener('error'"), 'early boot worker should clear reference on error');

    // Font preloads and PWA icons must not append ?v= since sw.js precaches them unversioned
    assert.ok(!/\.woff2\?v=/.test(html), 'font preload URLs should not append ?v=');
    assert.ok(!/pwa-icon[^"]*\?v=/.test(html), 'PWA icon URLs in index.html should match unversioned SW precache');
    assert.ok(!/pwa-icon[^"]*\?v=/.test(manifest), 'PWA icon URLs in manifest.webmanifest should match unversioned SW precache');

    // Inline overlay FOUC guard must include visibility: hidden, and modal/settings CSS must delay visibility on close
    const styleStart = html.indexOf('.modal-overlay:not(.active)');
    const styleEnd = html.indexOf('</style>', styleStart);
    assert.ok(html.slice(styleStart, styleEnd).includes('visibility: hidden'), 'inline overlay guard should set visibility: hidden');
    // Dialogs are available as soon as the app initializes, including before window.load.
    const activeHtml = html.replace(/<noscript>[\s\S]*?<\/noscript>/g, '');
    for (const sheet of ['modal', 'settings']) {
        const links = [...activeHtml.matchAll(/<link\b[^>]*>/g)]
            .map(([tag]) => tag)
            .filter((tag) => tag.includes(`css/${sheet}.css?`));
        assert.ok(links.some((tag) => /\brel="stylesheet"/.test(tag) && !/\bmedia=|\bonload=/.test(tag)),
            `${sheet} styles must be ready before dialog interactions are enabled`);
    }
    const modalCss = fs.readFileSync(path.resolve(__dirname, '../css/modal.css'), 'utf8');
    const settingsCss = fs.readFileSync(path.resolve(__dirname, '../css/settings.css'), 'utf8');
    const baseCss = fs.readFileSync(path.resolve(__dirname, '../css/base.css'), 'utf8');
    assert.ok(/\.modal-overlay\s*\{[^}]*visibility\s+0s\s+linear\s+200ms/s.test(modalCss), 'modal.css must delay visibility transition on close');
    assert.ok(/\.settings-overlay\s*\{[^}]*visibility\s+0s\s+linear\s+200ms/s.test(settingsCss), 'settings.css must delay visibility transition on close');
    assert.ok(/^\.btn-action\s*\{/m.test(baseCss), 'base.css must define shared .btn-action base styles');

    // SW precache should retain Roboto Mono Latin and Cyrillic/Latin-ext font subsets for offline PWA fidelity
    assert.ok(sw.includes('./resources/fonts/L0x5DF4xlVMF-BfR8bXMIjhLq3-cXbKD.woff2'), 'sw.js should precache Roboto Mono Latin');
    assert.ok(sw.includes('./resources/fonts/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa0ZL7W0Q5n-wU.woff2'), 'sw.js should precache Inter Cyrillic');
    assert.ok(sw.includes('./resources/fonts/tDbv2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKwBNntkaToggR7BYRbKPxTcwgknk-6nFg.woff2'), 'sw.js should precache JetBrains Mono Cyrillic');

    // SW install must not unconditionally skipWaiting() while update toast manages reload
    const installBlock = sw.slice(sw.indexOf("addEventListener('install'"), sw.indexOf("addEventListener('activate'"));
    assert.ok(!installBlock.includes('skipWaiting'), 'SW install should wait for user reload instead of calling skipWaiting()');
});

test('Daily Activity Calendar stays open on first hydration when dailyStreakGoal is 0', () => {
    const appSource = fs.readFileSync(path.resolve(__dirname, '../js/app.js'), 'utf8');
    const updateDailyStreakUiSource = appSource.slice(
        appSource.indexOf('function updateDailyStreakUI()'),
        appSource.indexOf('function updateDelta('),
    );
    const modalSource = fs.readFileSync(path.resolve(__dirname, '../js/daily-streak-modal.js'), 'utf8');

    let closedModal = false;
    let refreshedModal = 0;
    let closedMobilePopup = 0;
    const cardEl = { hidden: false };
    const mobileControlEl = { hidden: false };

    const context = vm.createContext({
        document: {
            querySelectorAll: (selector) => (selector === '[data-daily-streak-card]' ? [cardEl] : []),
            querySelector: () => null,
        },
        getEl: (id) => (id === 'daily-streak-mobile-control' ? mobileControlEl : null),
        settings: { get: () => 0 },
        dailyStreakStore: { getState: () => ({ disabled: true }) },
        closeDailyStreakMobilePopup: () => { closedMobilePopup += 1; },
        closeDailyStreakModal: () => { closedModal = true; },
        refreshDailyStreakModal: () => { refreshedModal += 1; },
        formatDailyStreakMobileProgressText: () => '',
        isMobileTimerPanelActive: () => false,
    });
    vm.runInContext(updateDailyStreakUiSource, context);
    context.updateDailyStreakUI();

    assert.equal(cardEl.hidden, true);
    assert.equal(mobileControlEl.hidden, true);
    assert.equal(closedMobilePopup, 1);
    assert.equal(closedModal, false, 'updateDailyStreakUI must not close the Daily Activity Calendar when dailyStreakGoal is 0');
    assert.equal(refreshedModal, 1, 'updateDailyStreakUI should refresh the calendar instead of closing it');
    assert.ok(
        /export async function refreshDailyStreakModal\(\)\s*\{\s*if \(!isDailyStreakModalOpen\(\) \|\| _openPromise\) return;/.test(modalSource),
        'refreshDailyStreakModal must skip redundant renders while showDailyStreakModal is hydrating',
    );
});

test('cold streaks show a loading state until complete counts arrive, including an immediate solve', async () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../js/streaks.js'), 'utf8')
        .replace(/^import .*\n/, '').replace(/^export /gm, '');
    const appSource = fs.readFileSync(path.resolve(__dirname, '../js/app.js'), 'utf8');
    const renderSource = appSource.slice(appSource.indexOf('function updateDailyStreakUI()'), appSource.indexOf('function updateDelta('));
    const elements = Object.fromEntries(['count', 'label', 'progress', 'fire', 'mobile', 'button', 'mobileCount'].map((key) => [key, {
        textContent: '', hidden: false, attributes: {}, classList: { toggle() {} },
        setAttribute(name, value) { this.attributes[name] = value; },
    }]));
    const card = {
        hidden: false, setAttribute() {},
        querySelector: (selector) => ({
            '[data-daily-streak-count]': elements.count,
            '[data-daily-streak-count-label]': elements.label,
            '[data-daily-streak-progress-count]': elements.progress,
            '[data-daily-streak-fire]': elements.fire,
        })[selector],
    };
    let finishRead;
    const read = new Promise((resolve) => { finishRead = resolve; });
    const context = vm.createContext({
        console,
        db: { getSolveDayEntries: () => read },
        localStorage: { getItem: () => null, setItem() {} },
        document: {
            addEventListener() {},
            querySelectorAll: () => [card],
            querySelector: () => elements.mobileCount,
        },
        getEl: (id) => id === 'daily-streak-mobile-control' ? elements.mobile : elements.button,
        settings: { get: () => 3 },
        closeDailyStreakMobilePopup() {}, refreshDailyStreakModal() {},
        isMobileTimerPanelActive: () => true,
        formatDailyStreakMobileProgressText: () => '3 / 3',
    });
    vm.runInContext(`${source}\n${renderSource}\nglobalThis.store = dailyStreakStore;`, context);
    const { store } = context;
    store.onChange(() => context.updateDailyStreakUI());
    context.updateDailyStreakUI();
    assert.equal(store.getState(3).loading, true);
    assert.equal(elements.count.textContent, 'Loading…');
    assert.equal(elements.mobileCount.textContent, '', 'the loading spinner replaces the mobile count');
    assert.equal(elements.button.attributes['aria-busy'], 'true');
    const now = Date.now();
    store.upsertSolve({ id: 'new', timestamp: now, time: 10000 });
    context.updateDailyStreakUI();
    assert.equal(elements.count.textContent, 'Loading…', 'a partial count must not replace the loading state');
    const hydration = store.init();
    finishRead([{ id: 'a', timestamp: now }, { id: 'b', timestamp: now }]);
    await hydration;
    assert.equal(store.getState(3).loading, false);
    assert.equal(store.getState(3).todayCount, 3);
    assert.equal(elements.count.textContent, '1');
    assert.equal(elements.progress.textContent, '3 / 3');
    assert.equal(elements.label.hidden, false);
    assert.equal(elements.button.attributes['aria-busy'], 'false');
});

test('SessionManager detects multi-tab revision jump during addSolve/togglePenalty so subsequent delete preserves other-tab solves', async () => {
    const prevIndexedDB = globalThis.indexedDB;
    const prevIDBKeyRange = globalThis.IDBKeyRange;
    const prevLocalStorage = globalThis.localStorage;
    const prevDocument = globalThis.document;

    globalThis.document = {
        body: {
            classList: {
                toggle() {},
                add() {},
                remove() {},
            },
        },
        documentElement: {
            style: {
                setProperty() {},
            },
        },
        querySelector() { return null; },
    };

    const storedLs = new Map([
        ['cubetimer_db_v2_ready', '1'],
        ['cubetimer_activeSessionId', JSON.stringify('s1')],
    ]);
    const stores = {
        sessions: new Map([
            ['s1', { id: 's1', name: 'S1', createdAt: 1, order: 0, scrambleType: '333', settings: {}, solveCount: 2, storageRevision: 1, chunksCanonical: true }],
        ]),
        solveChunks: new Map([
            ['s1\u00000000000000', {
                id: 's1\u00000000000000',
                sessionId: 's1',
                chunkIndex: 0,
                solves: [
                    { id: 'a', sessionId: 's1', time: 10000, penalty: null, timestamp: 1000 },
                    { id: 'b', sessionId: 's1', time: 11000, penalty: null, timestamp: 2000 },
                ],
            }],
        ]),
        solves: new Map(),
    };

    globalThis.IDBKeyRange = {
        bound: (lower, upper) => ({ lower, upper }),
        only: (value) => ({ only: value }),
    };
    globalThis.localStorage = {
        getItem: (k) => (storedLs.has(k) ? storedLs.get(k) : null),
        setItem: (k, v) => storedLs.set(k, String(v)),
        removeItem: (k) => storedLs.delete(k),
    };

    function makeReq(result) {
        const req = { result, onsuccess: null, onerror: null };
        queueMicrotask(() => req.onsuccess?.({ target: req }));
        return req;
    }

    function makeStore(name) {
        const map = stores[name];
        return {
            get: (k) => makeReq(map.has(k) ? structuredClone(map.get(k)) : undefined),
            getAll: (range) => {
                const vals = [];
                for (const [k, v] of map.entries()) {
                    if (!range || (k >= range.lower && k <= range.upper)) vals.push(structuredClone(v));
                }
                return makeReq(vals);
            },
            put: (v) => { map.set(v.id, structuredClone(v)); return makeReq(v.id); },
            delete: (keyOrRange) => {
                if (keyOrRange && typeof keyOrRange === 'object' && 'lower' in keyOrRange) {
                    for (const k of Array.from(map.keys())) {
                        if (k >= keyOrRange.lower && k <= keyOrRange.upper) map.delete(k);
                    }
                } else {
                    map.delete(keyOrRange);
                }
                return makeReq(undefined);
            },
            count: () => makeReq(map.size),
        };
    }

    const fakeDb = {
        objectStoreNames: { contains: (n) => n in stores },
        transaction(names) {
            const tx = {
                objectStoreNames: { contains: (n) => (Array.isArray(names) ? names : [names]).includes(n) },
                objectStore: (n) => makeStore(n),
                oncomplete: null,
                onerror: null,
                onabort: null,
            };
            setTimeout(() => tx.oncomplete?.(), 0);
            return tx;
        },
        close() {},
    };

    globalThis.indexedDB = {
        open() {
            const req = { result: fakeDb, onupgradeneeded: null, onblocked: null, onsuccess: null, onerror: null };
            queueMicrotask(() => req.onsuccess?.({ target: req }));
            return req;
        },
    };

    try {
        const sessionMod = await import(`../js/session.js?multiTabRevTest=${Date.now()}`);
        const dbMod = await import('../js/db.js?v=2026120905');
        const sm = sessionMod.sessionManager;
        await sm.init();

        // Simulate Tab 2 deleting 'b' and adding 'c' (same count = 2, but revision bumped 1 -> 3)
        await dbMod.commitBulkSessionChanges([
            {
                kind: 'replace',
                sessionId: 's1',
                solves: [
                    { id: 'a', sessionId: 's1', time: 10000, penalty: null, timestamp: 1000 },
                    { id: 'c', sessionId: 's1', time: 9500, penalty: null, timestamp: 3000 },
                ],
                startIndex: 0,
                sorted: true,
            },
        ]);
        await dbMod.addSolve({ id: 'c2', sessionId: 's1', time: 9600, penalty: null, timestamp: 3500 });
        await dbMod.commitBulkSessionChanges([
            {
                kind: 'replace',
                sessionId: 's1',
                solves: [
                    { id: 'a', sessionId: 's1', time: 10000, penalty: null, timestamp: 1000 },
                    { id: 'c', sessionId: 's1', time: 9500, penalty: null, timestamp: 3000 },
                ],
                startIndex: 0,
                sorted: true,
            },
        ]);

        // Tab 1 adds solve 'd' — IDB revision jumps past expectedNextRevision (2 -> 5)
        const added = sm.addSolve(9000, "R U R' U'");
        await sm.waitForPendingSolvePersistence();
        assert.equal(sm.getActiveSession().storageDiverged, true, 'addSolve must flag storageDiverged on revision jump');

        // Tab 1 deletes 'a' — must use ID-based fallback so 'b' is NOT resurrected and 'c' is preserved
        sm.deleteSolve('a');
        await sm.waitForPendingSolvePersistence();

        const finalSolves = await dbMod.getSolvesBySession('s1');
        assert.deepEqual(finalSolves.map((s) => s.id), ['c', added.id]);
    } finally {
        fakeDb.onversionchange?.();
        globalThis.indexedDB = prevIndexedDB;
        globalThis.IDBKeyRange = prevIDBKeyRange;
        globalThis.localStorage = prevLocalStorage;
        globalThis.document = prevDocument;
    }
});

test('SessionManager.setActiveSession, ensureSessionSolvesLoaded, and deleteSession wait for paused solve persistence without stale solves or orphaned chunks', async () => {
    const prevIndexedDB = globalThis.indexedDB;
    const prevIDBKeyRange = globalThis.IDBKeyRange;
    const prevLocalStorage = globalThis.localStorage;
    const prevDocument = globalThis.document;

    globalThis.document = {
        body: {
            classList: {
                toggle() {},
                add() {},
                remove() {},
            },
        },
        documentElement: {
            style: {
                setProperty() {},
            },
        },
        querySelector() { return null; },
    };

    const storedLs = new Map([
        ['cubetimer_db_v2_ready', '1'],
        ['cubetimer_activeSessionId', JSON.stringify('s1')],
    ]);
    const stores = {
        sessions: new Map([
            ['s1', { id: 's1', name: 'S1', createdAt: 1, order: 0, scrambleType: '333', settings: {}, solveCount: 1, storageRevision: 1, chunksCanonical: true }],
            ['s2', { id: 's2', name: 'S2', createdAt: 2, order: 1, scrambleType: '333', settings: {}, solveCount: 1, storageRevision: 1, chunksCanonical: true }],
            ['s3', { id: 's3', name: 'S3', createdAt: 3, order: 2, scrambleType: '333', settings: {}, solveCount: 1, storageRevision: 1, chunksCanonical: true }],
        ]),
        solveChunks: new Map([
            ['s1\u00000000000000', {
                id: 's1\u00000000000000',
                sessionId: 's1',
                chunkIndex: 0,
                solves: [{ id: 'a', sessionId: 's1', time: 10000, penalty: null, timestamp: 1000 }],
            }],
            ['s2\u00000000000000', {
                id: 's2\u00000000000000',
                sessionId: 's2',
                chunkIndex: 0,
                solves: [{ id: 'b', sessionId: 's2', time: 11000, penalty: null, timestamp: 2000 }],
            }],
            ['s3\u00000000000000', {
                id: 's3\u00000000000000',
                sessionId: 's3',
                chunkIndex: 0,
                solves: [{ id: 'c', sessionId: 's3', time: 12000, penalty: null, timestamp: 3000 }],
            }],
        ]),
        solves: new Map(),
    };

    globalThis.IDBKeyRange = {
        bound: (lower, upper) => ({ lower, upper }),
        only: (value) => ({ only: value }),
    };
    globalThis.localStorage = {
        getItem: (k) => (storedLs.has(k) ? storedLs.get(k) : null),
        setItem: (k, v) => storedLs.set(k, String(v)),
        removeItem: (k) => storedLs.delete(k),
    };

    function makeReq(result, gatePromise = null) {
        const req = { result, onsuccess: null, onerror: null };
        const fire = () => queueMicrotask(() => req.onsuccess?.({ target: req }));
        if (gatePromise) {
            gatePromise.then(fire);
        } else {
            fire();
        }
        return req;
    }

    function makeStore(name, gatePromise = null) {
        const map = stores[name];
        return {
            get: (k) => makeReq(map.has(k) ? structuredClone(map.get(k)) : undefined, gatePromise),
            getAll: (range) => {
                const vals = [];
                for (const [k, v] of map.entries()) {
                    if (!range || (k >= range.lower && k <= range.upper)) vals.push(structuredClone(v));
                }
                return makeReq(vals, gatePromise);
            },
            put: (v) => { map.set(v.id, structuredClone(v)); return makeReq(v.id, gatePromise); },
            delete: (keyOrRange) => {
                if (keyOrRange && typeof keyOrRange === 'object' && 'lower' in keyOrRange) {
                    for (const k of Array.from(map.keys())) {
                        if (k >= keyOrRange.lower && k <= keyOrRange.upper) map.delete(k);
                    }
                } else {
                    map.delete(keyOrRange);
                }
                return makeReq(undefined, gatePromise);
            },
            count: () => makeReq(map.size, gatePromise),
            index: () => ({
                openCursor: () => makeReq(null, gatePromise),
            }),
            openCursor: (range) => {
                const entries = Array.from(map.entries())
                    .filter(([k]) => !range || (k >= range.lower && k <= range.upper))
                    .map(([k, v]) => ({ key: k, value: structuredClone(v) }));
                let idx = 0;
                const req = { result: null, onsuccess: null, onerror: null };
                const advance = () => {
                    queueMicrotask(() => {
                        if (idx >= entries.length) {
                            req.result = null;
                            req.onsuccess?.({ target: req });
                            return;
                        }
                        const current = entries[idx];
                        idx += 1;
                        req.result = {
                            key: current.key,
                            value: current.value,
                            delete: () => { map.delete(current.key); },
                            continue: advance,
                        };
                        req.onsuccess?.({ target: req });
                    });
                };
                advance();
                return req;
            },
        };
    }

    let pauseNextWriteGate = null;
    const armWritePause = () => {
        let release;
        const promise = new Promise((resolve) => {
            release = resolve;
        });
        pauseNextWriteGate = { promise, release };
        return () => {
            if (pauseNextWriteGate?.release === release) {
                pauseNextWriteGate = null;
            }
            release();
        };
    };

    const fakeDb = {
        objectStoreNames: { contains: (n) => n in stores },
        transaction(names, mode = 'readonly') {
            const storeList = Array.isArray(names) ? names : [names];
            const shouldPause = mode === 'readwrite' && storeList.includes('solveChunks') && pauseNextWriteGate;
            const gatePromise = shouldPause ? pauseNextWriteGate.promise : null;
            if (shouldPause) pauseNextWriteGate = null;

            const tx = {
                objectStoreNames: { contains: (n) => storeList.includes(n) },
                objectStore: (n) => makeStore(n, gatePromise),
                oncomplete: null,
                onerror: null,
                onabort: null,
            };
            const finishTx = () => setTimeout(() => tx.oncomplete?.(), 0);
            if (gatePromise) {
                gatePromise.then(finishTx);
            } else {
                finishTx();
            }
            return tx;
        },
        close() {},
    };

    globalThis.indexedDB = {
        open() {
            const req = { result: fakeDb, onupgradeneeded: null, onblocked: null, onsuccess: null, onerror: null };
            queueMicrotask(() => req.onsuccess?.({ target: req }));
            return req;
        },
    };

    try {
        const sessionMod = await import(`../js/session.js?lifecycleRaceTest=${Date.now()}`);
        const dbMod = await import('../js/db.js?v=2026120905');
        const sm = sessionMod.sessionManager;
        await sm.init();

        // 1. addSolve + immediate switch away and back via setActiveSession()
        const releaseAdd = armWritePause();
        const added = sm.addSolve(9100, "R U R' U'");
        assert.deepEqual(sm.getSessionById('s1').solves.map((s) => s.id), ['a', added.id]);

        let switchSettled = false;
        const switchBackPromise = (async () => {
            await sm.setActiveSession('s2');
            await sm.setActiveSession('s1');
            switchSettled = true;
        })();

        await new Promise((r) => setTimeout(r, 20));
        assert.equal(switchSettled, false, 'setActiveSession must wait for paused addSolve persistence');
        assert.deepEqual(sm.getSessionById('s1').solves.map((s) => s.id), ['a', added.id]);

        releaseAdd();
        await switchBackPromise;
        assert.equal(switchSettled, true);
        assert.deepEqual(sm.getActiveSession().solves.map((s) => s.id), ['a', added.id]);

        // 2. deleteSolve + immediate ensureSessionSolvesLoaded() / setActiveSession()
        const releaseDeleteSolve = armWritePause();
        sm.deleteSolve(added.id);
        const s1 = sm.getSessionById('s1');
        s1.solvesLoaded = false;

        let ensureSettled = false;
        const ensurePromise = sm.ensureSessionSolvesLoaded('s1').then((sess) => {
            ensureSettled = true;
            return sess;
        });

        await new Promise((r) => setTimeout(r, 20));
        assert.equal(ensureSettled, false, 'ensureSessionSolvesLoaded must wait for paused deleteSolve persistence');

        releaseDeleteSolve();
        await ensurePromise;
        assert.deepEqual(sm.getSessionById('s1').solves.map((s) => s.id), ['a']);

        // An edit skipped after an in-flight insert succeeds must not skip the DB deletion.
        for (const edit of [
            (id) => sm.togglePenalty(id, '+2'),
            (id) => sm.togglePenalty(id, 'DNF'),
            (id) => sm.setSolveComment(id, 'Discard this solve'),
        ]) {
            const releasePendingAdd = armWritePause();
            const pendingSolve = sm.addSolve(9300, 'R U');
            try {
                await new Promise((resolve) => setImmediate(resolve));
                assert.equal(pauseNextWriteGate, null, 'the insert must have entered its DB transaction');
                edit(pendingSolve.id);
                sm.deleteSolve(pendingSolve.id);
            } finally {
                releasePendingAdd();
            }
            await sm.waitForPendingSolvePersistence({ throwOnError: true });
            assert.equal(sm.getAllSolves().some((solve) => solve.id === pendingSolve.id), false);
            assert.equal((await dbMod.getSolvesBySession('s1')).some((solve) => solve.id === pendingSolve.id), false,
                'an edited, deleted solve must not reappear after loading persisted data');
        }

        const neverInserted = sm.addSolve(9400, 'U R');
        sm.togglePenalty(neverInserted.id, '+2');
        sm.deleteSolve(neverInserted.id);
        await sm.waitForPendingSolvePersistence({ throwOnError: true });
        assert.deepEqual((await dbMod.getSolvesBySession('s1')).map((solve) => solve.id), ['a'],
            'editing and deleting before the insert starts must still skip both insert and deletion');

        // 3. deleteSession() immediately after addSolve() leaves zero orphaned solveChunks
        await sm.setActiveSession('s3');
        const releaseAddBeforeDelete = armWritePause();
        const trainerSolve = sm.addSolve(8500, "U R U' R'", false, null, {
            trainerCase: { trainerId: 'oll', caseId: 'oll-1' },
        });

        let deleteSessionSettled = false;
        const deleteSessionPromise = sm.deleteSession('s3').then(() => {
            deleteSessionSettled = true;
        });

        await new Promise((r) => setTimeout(r, 20));
        assert.equal(deleteSessionSettled, false, 'deleteSession must wait for paused addSolve persistence');

        releaseAddBeforeDelete();
        await deleteSessionPromise;

        assert.equal(stores.sessions.has('s3'), false);
        assert.deepEqual(await dbMod.getSolvesBySession('s3'), []);
        const orphanedChunkKeys = Array.from(stores.solveChunks.keys()).filter((k) => k.startsWith('s3\u0000'));
        assert.deepEqual(orphanedChunkKeys, [], 'deleted session must leave zero solveChunks');

        const allData = await dbMod.getAllData();
        assert.equal(allData.solves.some((s) => s.sessionId === 's3' || s.id === trainerSolve.id), false);
        const dayEntries = await dbMod.getSolveDayEntries();
        assert.equal(dayEntries.some((entry) => entry.id === trainerSolve.id), false);
        const trainerSolves = await dbMod.getTrainerCaseSolves('oll');
        assert.equal(trainerSolves.some((s) => s.id === trainerSolve.id), false);

        // 4. Direct db.addSolve() on a missing/deleted session must not create orphaned solveChunks
        const directRes = await dbMod.addSolve({
            id: 'orphan_direct',
            sessionId: 'deleted_session',
            time: 5000,
            penalty: null,
            timestamp: 9999,
        });
        assert.equal(directRes.storageRevision, null);
        assert.equal(Array.from(stores.solveChunks.keys()).some((k) => k.startsWith('deleted_session\u0000')), false);
    } finally {
        fakeDb.onversionchange?.();
        globalThis.indexedDB = prevIndexedDB;
        globalThis.IDBKeyRange = prevIDBKeyRange;
        globalThis.localStorage = prevLocalStorage;
        globalThis.document = prevDocument;
    }
});

test('commitBulkSessionChanges skips deleted sessions without orphaned solveChunks, and SessionManager covers togglePenalty/move/bulk/switch races', async () => {
    const prevIndexedDB = globalThis.indexedDB;
    const prevIDBKeyRange = globalThis.IDBKeyRange;
    const prevLocalStorage = globalThis.localStorage;
    const prevDocument = globalThis.document;

    globalThis.document = {
        body: {
            classList: {
                toggle() {},
                add() {},
                remove() {},
            },
        },
        documentElement: {
            style: {
                setProperty() {},
            },
        },
        querySelector() { return null; },
    };

    const storedLs = new Map([
        ['cubetimer_db_v2_ready', '1'],
        ['cubetimer_activeSessionId', JSON.stringify('s1')],
    ]);
    const stores = {
        sessions: new Map([
            ['s1', {
                id: 's1',
                name: 'S1',
                createdAt: 1,
                order: 0,
                scrambleType: '333',
                settings: { multiPhaseCount: 1 },
                solveCount: 3,
                storageRevision: 1,
                chunksCanonical: true,
            }],
            ['s2', {
                id: 's2',
                name: 'S2',
                createdAt: 2,
                order: 1,
                scrambleType: '333',
                settings: { multiPhaseCount: 2 },
                solveCount: 1,
                storageRevision: 1,
                chunksCanonical: true,
            }],
            ['s3', {
                id: 's3',
                name: 'S3',
                createdAt: 3,
                order: 2,
                scrambleType: '333',
                settings: { multiPhaseCount: 4 },
                solveCount: 1,
                storageRevision: 1,
                chunksCanonical: true,
            }],
        ]),
        solveChunks: new Map([
            ['s1\u00000000000000', {
                id: 's1\u00000000000000',
                sessionId: 's1',
                chunkIndex: 0,
                solves: [
                    { id: 'a', sessionId: 's1', time: 10000, penalty: null, timestamp: 1000 },
                    { id: 'b', sessionId: 's1', time: 11000, penalty: null, timestamp: 2000 },
                    { id: 'c', sessionId: 's1', time: 12000, penalty: null, timestamp: 3000 },
                ],
            }],
            ['s2\u00000000000000', {
                id: 's2\u00000000000000',
                sessionId: 's2',
                chunkIndex: 0,
                solves: [
                    { id: 't2_1', sessionId: 's2', time: 15000, penalty: null, timestamp: 1500 },
                ],
            }],
            ['s3\u00000000000000', {
                id: 's3\u00000000000000',
                sessionId: 's3',
                chunkIndex: 0,
                solves: [
                    { id: 't3_1', sessionId: 's3', time: 16000, penalty: null, timestamp: 1600 },
                ],
            }],
        ]),
        solves: new Map(),
    };

    globalThis.IDBKeyRange = {
        bound: (lower, upper) => ({ lower, upper }),
        only: (value) => ({ only: value }),
    };
    globalThis.localStorage = {
        getItem: (k) => (storedLs.has(k) ? storedLs.get(k) : null),
        setItem: (k, v) => storedLs.set(k, String(v)),
        removeItem: (k) => storedLs.delete(k),
    };

    function makeReq(result, gatePromise = null) {
        const req = { result, onsuccess: null, onerror: null };
        const fire = () => queueMicrotask(() => req.onsuccess?.({ target: req }));
        if (gatePromise) {
            gatePromise.then(fire);
        } else {
            fire();
        }
        return req;
    }

    function makeStore(name, gatePromise = null) {
        const map = stores[name];
        return {
            get: (k) => makeReq(map.has(k) ? structuredClone(map.get(k)) : undefined, gatePromise),
            getAll: (range) => {
                const vals = [];
                for (const [k, v] of map.entries()) {
                    if (!range || (k >= range.lower && k <= range.upper)) vals.push(structuredClone(v));
                }
                return makeReq(vals, gatePromise);
            },
            put: (v) => { map.set(v.id, structuredClone(v)); return makeReq(v.id, gatePromise); },
            delete: (keyOrRange) => {
                if (keyOrRange && typeof keyOrRange === 'object' && 'lower' in keyOrRange) {
                    for (const k of Array.from(map.keys())) {
                        if (k >= keyOrRange.lower && k <= keyOrRange.upper) map.delete(k);
                    }
                } else {
                    map.delete(keyOrRange);
                }
                return makeReq(undefined, gatePromise);
            },
            count: () => makeReq(map.size, gatePromise),
            openCursor: (range) => {
                const entries = Array.from(map.entries())
                    .filter(([k]) => !range || (k >= range.lower && k <= range.upper))
                    .map(([k, v]) => ({ key: k, value: structuredClone(v) }));
                let idx = 0;
                const req = { result: null, onsuccess: null, onerror: null };
                const advance = () => {
                    const fire = () => {
                        if (idx >= entries.length) {
                            req.result = null;
                            req.onsuccess?.({ target: req });
                            return;
                        }
                        const current = entries[idx];
                        idx += 1;
                        req.result = {
                            key: current.key,
                            value: current.value,
                            delete: () => { map.delete(current.key); },
                            continue: advance,
                        };
                        req.onsuccess?.({ target: req });
                    };
                    if (gatePromise) {
                        gatePromise.then(() => queueMicrotask(fire));
                    } else {
                        queueMicrotask(fire);
                    }
                };
                advance();
                return req;
            },
        };
    }

    let pauseNextWriteGate = null;
    const armWritePause = () => {
        let release;
        const promise = new Promise((resolve) => {
            release = resolve;
        });
        pauseNextWriteGate = { promise, release };
        return () => {
            if (pauseNextWriteGate?.release === release) {
                pauseNextWriteGate = null;
            }
            release();
        };
    };

    const fakeDb = {
        objectStoreNames: { contains: (n) => n in stores },
        transaction(names, mode = 'readonly') {
            const storeList = Array.isArray(names) ? names : [names];
            const shouldPause = mode === 'readwrite' && storeList.includes('solveChunks') && pauseNextWriteGate;
            const gatePromise = shouldPause ? pauseNextWriteGate.promise : null;
            if (shouldPause) pauseNextWriteGate = null;

            const tx = {
                objectStoreNames: { contains: (n) => storeList.includes(n) },
                objectStore: (n) => makeStore(n, gatePromise),
                oncomplete: null,
                onerror: null,
                onabort: null,
            };
            const finishTx = () => setTimeout(() => tx.oncomplete?.(), 0);
            if (gatePromise) {
                gatePromise.then(finishTx);
            } else {
                finishTx();
            }
            return tx;
        },
        close() {},
    };

    globalThis.indexedDB = {
        open() {
            const req = { result: fakeDb, onupgradeneeded: null, onblocked: null, onsuccess: null, onerror: null };
            queueMicrotask(() => req.onsuccess?.({ target: req }));
            return req;
        },
    };

    try {
        const sessionMod = await import(`../js/session.js?bulkAndSwitchTest=${Date.now()}`);
        const settingsMod = await import('../js/settings.js?v=2026120905');
        const dbMod = await import('../js/db.js?v=2026120905');
        const sm = sessionMod.sessionManager;
        await sm.init();

        // 1. commitBulkSessionChanges on deleted sessions must not write orphaned solveChunks
        const orphanTrainerSolve = {
            id: 'orphan_bulk_trainer',
            sessionId: 'missing_session',
            time: 7000,
            penalty: null,
            timestamp: 9000,
            trainerCase: { trainerId: 'pll', caseId: 'T' },
        };
        const orphanRes = await dbMod.commitBulkSessionChanges([
            {
                kind: 'replace',
                sessionId: 'missing_session',
                solves: [orphanTrainerSolve],
                expectedStorageRevision: 0,
                startIndex: 0,
                sorted: true,
            },
            {
                kind: 'replace',
                sessionId: 'missing_session_fallback',
                solves: [orphanTrainerSolve],
                expectedStorageRevision: 2,
                fallbackIncomingSolves: [{ ...orphanTrainerSolve, sessionId: 'missing_session_fallback' }],
            },
            {
                kind: 'mergeIntoUnloaded',
                sessionId: 'missing_session_unloaded',
                incomingSolves: [{ ...orphanTrainerSolve, sessionId: 'missing_session_unloaded' }],
            },
        ]);
        assert.equal(orphanRes.revisions.missing_session, null);
        assert.equal(orphanRes.revisions.missing_session_fallback, null);
        assert.equal(orphanRes.revisions.missing_session_unloaded, null);
        assert.equal(
            Array.from(stores.solveChunks.keys()).some((k) => k.startsWith('missing_session')),
            false,
            'deleted/missing sessions must never receive solveChunks',
        );
        assert.equal((await dbMod.getSolveDayEntries()).some((entry) => entry.id === orphanTrainerSolve.id), false);
        assert.equal((await dbMod.getTrainerCaseSolves('pll')).some((solve) => solve.id === orphanTrainerSolve.id), false);

        // 2. togglePenalty detects multi-tab revision jump, then bulkDeleteSolves preserves Tab 2's solve
        await dbMod.commitBulkSessionChanges([
            {
                kind: 'replace',
                sessionId: 's1',
                solves: [
                    { id: 'a', sessionId: 's1', time: 10000, penalty: null, timestamp: 1000 },
                    { id: 'b', sessionId: 's1', time: 11000, penalty: null, timestamp: 2000 },
                    { id: 'tab2_x', sessionId: 's1', time: 12500, penalty: null, timestamp: 4000 },
                ],
                startIndex: 0,
                sorted: true,
            },
        ]);
        await dbMod.addSolve({ id: 'tab2_y', sessionId: 's1', time: 13000, penalty: null, timestamp: 4500 });
        sm.togglePenalty('a', '+2');
        await sm.waitForPendingSolvePersistence();
        assert.equal(sm.getActiveSession().storageDiverged, true, 'togglePenalty must flag storageDiverged on revision jump');

        const deletedCount = await sm.bulkDeleteSolves(['b', 'c']);
        assert.equal(deletedCount, 2);
        const s1AfterBulkDelete = await dbMod.getSolvesBySession('s1');
        assert.deepEqual(
            s1AfterBulkDelete.map((s) => s.id),
            ['a', 'tab2_x', 'tab2_y'],
            'bulkDeleteSolves after togglePenalty divergence must preserve Tab 2 solves',
        );
        assert.equal(s1AfterBulkDelete.find((s) => s.id === 'a')?.penalty, '+2');

        // 3. moveSolve into unloaded target (mergeIntoUnloaded) and bulkMoveSolves into loaded target
        // s2 is unloaded right now (solvesLoaded === false, solveCount === 1)
        const localMove1 = sm.addSolve(8800, "R U R'");
        await sm.waitForPendingSolvePersistence();
        assert.equal(sm.getSessionById('s2').solvesLoaded, false);
        await sm.moveSolve(localMove1.id, 's2');
        assert.deepEqual(
            (await dbMod.getSolvesBySession('s2')).map((s) => s.id),
            ['t2_1', localMove1.id],
        );

        // Ensure s3 is loaded, then bulkMoveSolves into loaded s3 while Tab 2 also wrote to s3
        await sm.ensureSessionSolvesLoaded('s3');
        await dbMod.addSolve({ id: 'tab2_s3', sessionId: 's3', time: 17000, penalty: null, timestamp: 5000 });
        const localMove2 = sm.addSolve(8900, "U R U'");
        const localMove3 = sm.addSolve(9050, "F R F'");
        await sm.waitForPendingSolvePersistence();

        const movedCount = await sm.bulkMoveSolves([localMove2.id, localMove3.id], 's3');
        assert.equal(movedCount, 2);
        const expectedMovedIds = [localMove2, localMove3]
            .sort((x, y) => (x.timestamp - y.timestamp) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))
            .map((s) => s.id);
        assert.deepEqual(
            (await dbMod.getSolvesBySession('s3')).map((s) => s.id),
            ['t3_1', 'tab2_s3', ...expectedMovedIds],
            'bulkMoveSolves into diverged loaded target must merge without dropping Tab 2 solves',
        );

        // 4. Failed single/bulk moves preserve disk and memory for both target load states.
        const localMoveToDeleted = sm.addSolve(9150, "L U L'");
        const secondMoveToDeleted = sm.addSolve(9250, "F U F'");
        await sm.waitForPendingSolvePersistence();
        const sourceSolvesBefore = structuredClone(sm.getAllSolves());
        let failedMoveEvents = 0;
        sm.on('solveMoved', () => { failedMoveEvents += 1; });

        for (const targetId of ['s2', 's3']) {
            const target = sm.getSessionById(targetId);
            assert.equal(target.solvesLoaded, targetId === 's3');
            const targetSolvesBefore = structuredClone(target.solves);
            const targetCountBefore = target.solveCount;
            stores.sessions.delete(targetId);
            for (const key of stores.solveChunks.keys()) {
                if (key.startsWith(`${targetId}\u0000`)) stores.solveChunks.delete(key);
            }
            const storedBefore = structuredClone(stores);

            for (const move of [
                () => sm.moveSolve(localMoveToDeleted.id, targetId),
                () => sm.bulkMoveSolves([localMoveToDeleted.id, secondMoveToDeleted.id], targetId),
            ]) {
                await assert.rejects(move, /session was deleted/i);
                await sm.waitForPendingSolvePersistence();
                assert.deepEqual(stores, storedBefore, 'a rejected move must not write either session');
                assert.deepEqual(sm.getAllSolves(), sourceSolvesBefore, 'source solves must be restored in memory');
                assert.deepEqual(target.solves, targetSolvesBefore, 'target solves must be restored in memory');
                assert.equal(target.solveCount, targetCountBefore);
                assert.equal(target.solvesLoaded, targetId === 's3');
            }
        }
        assert.equal(failedMoveEvents, 0, 'rejected moves must not report success');

        // Restore s3 so the following successful session switch still checks its settings.
        await dbMod.addSession({
            id: 's3', name: 'S3', createdAt: 3, order: 2, scrambleType: '333',
            settings: { multiPhaseCount: 4 }, solveCount: 0,
        });

        // 5. Rapid setActiveSession switches (s1 -> s2_live -> s3) must not apply stale s2_live context
        stores.sessions.set('s2', {
            id: 's2',
            name: 'S2',
            createdAt: 2,
            order: 1,
            scrambleType: '333',
            settings: { multiPhaseCount: 2 },
            solveCount: 0,
            storageRevision: 1,
            chunksCanonical: true,
        });
        const emittedSessionChanges = [];
        sm.on('sessionChanged', (id) => emittedSessionChanges.push(id));

        const releaseWrite = armWritePause();
        sm.addSolve(9200, "R' U' R");
        const switchToS2 = sm.setActiveSession('s2');
        const switchToS3 = sm.setActiveSession('s3');
        releaseWrite();
        await Promise.all([switchToS2, switchToS3]);

        assert.equal(sm.getActiveSessionId(), 's3');
        assert.deepEqual(emittedSessionChanges, ['s3']);
        assert.equal(settingsMod.settings.get('multiPhaseCount'), 4);
    } finally {
        fakeDb.onversionchange?.();
        globalThis.indexedDB = prevIndexedDB;
        globalThis.IDBKeyRange = prevIDBKeyRange;
        globalThis.localStorage = prevLocalStorage;
        globalThis.document = prevDocument;
    }
});

test('app.js initializes custom theme background image eagerly during init() rather than deferring to lazy settings panel', () => {
    const appSource = fs.readFileSync(path.resolve(__dirname, '../js/app.js'), 'utf8');
    const initStart = appSource.indexOf('async function init() {');
    const initEnd = appSource.indexOf('\nfunction ', initStart + 1);
    const initBody = appSource.slice(initStart, initEnd);

    assert.ok(initBody.includes('initThemeBackgroundImage();'), 'init() must call initThemeBackgroundImage() eagerly');
    assert.ok(appSource.indexOf('const reconcileBackgroundImageState = async') < appSource.indexOf('function initSettingsPanel()'), 'reconcileBackgroundImageState must be defined outside initSettingsPanel()');
    assert.ok(appSource.indexOf('const applyBackgroundImage = ()') < appSource.indexOf('function initSettingsPanel()'), 'applyBackgroundImage must be defined outside initSettingsPanel()');
});

test('CMLL preview mapping conjugates x/x\' rotations so Roux F2B white blocks stay on D face', async () => {
    const appSource = fs.readFileSync(path.resolve(__dirname, '../js/app.js'), 'utf8');
    const faceMapStart = appSource.indexOf('const yellowTopPreviewFaceMap =');
    const faceMapEnd = appSource.indexOf('});', faceMapStart) + 3;
    const fnStart = appSource.indexOf('function mapScrambleForPreview(');
    const fnEnd = appSource.indexOf('\nfunction getScramblePreviewButtonCanvas', fnStart);
    const previewMapCtx = vm.createContext({
        YELLOW_TOP_PREVIEW_TYPES: new Set(['ll', 'pll', 'zbll', 'lsll', 'cmll']),
        supportsCubePreview: () => true,
        getCurrentScrambleType: () => 'cmll',
    });
    vm.runInContext(`${appSource.slice(faceMapStart, faceMapEnd)}\n${appSource.slice(fnStart, fnEnd)}`, previewMapCtx);

    const { applyScramble } = await import('../js/cube-display.js');
    const posted = [];
    const workerCtx = createScrambleWorkerContext(posted);

    let sawX = 0;
    let sawXPrime = 0;
    let sawX2 = 0;
    for (let i = 0; i < 60; i += 1) {
        posted.length = 0;
        workerCtx.onmessage({ data: { id: i + 1, action: 'generate', type: 'cmll' } });
        assert.equal(posted[0].ok, true);
        const scramble = posted[0].scramble;
        if (/\bx$/.test(scramble)) sawX += 1;
        if (/\bx'$/.test(scramble)) sawXPrime += 1;
        if (/\bx2$/.test(scramble)) sawX2 += 1;

        const mapped = previewMapCtx.mapScrambleForPreview(scramble, 'cmll');
        const faces = applyScramble(mapped, 'yellow-top', 3);
        // Yellow-top solved F2B has white (color index 0) on D-face left/right columns (indices 0,2,3,5,6,8)
        const dFace = faces[3];
        for (const idx of [0, 2, 3, 5, 6, 8]) {
            assert.equal(dFace[idx], 0, `CMLL scramble "${scramble}" mapped to "${mapped}" flipped F2B off D face`);
        }
    }
    assert.ok(sawX > 0 && sawXPrime > 0 && sawX2 > 0, 'expected CMLL sample to cover x, x\', and x2 rotations');
});

test('StatsCache.getRollingStatValueAt avoids eager series builds, handles NaN/OOB safely, and graph.js skips 0x0 renders', async () => {
    const { StatsCache, mo3At, buildRollingStatSeries, parseRollingStatType } = await import('../js/stats.js');
    const solves = Array.from({ length: 120 }, (_, i) => ({
        id: `s-${i}`,
        time: 10000 + ((i * 37) % 900),
        penalty: null,
        timestamp: 1700000000000 + i * 1000,
    }));
    const cache = new StatsCache();
    cache.rebuild(solves);

    // Single-point lookup must return exact value without populating _rollingSeries
    const v50 = cache.getRollingStatValueAt('ao100', 110);
    assert.equal(Number.isFinite(v50), true);
    assert.equal(cache._rollingSeries.has('ao100'), false, 'getRollingStatValueAt must not eagerly build full series');

    // Out-of-bounds mo3At returns null, and NaN inputs do not poison Fenwick series
    assert.equal(mo3At([1000, 2000, 3000], 3), null);
    const nanTimes = Array.from({ length: 105 }, (_, i) => (i === 1 ? NaN : 10000 + i * 10));
    const nanSeries = buildRollingStatSeries(nanTimes, parseRollingStatType('ao100'));
    assert.equal(Number.isFinite(nanSeries.values[104]), true);

    // Hidden 0x0 graph canvas must return early without forcing StatsCache to build rolling series
    const prevDocument = globalThis.document;
    const prevWindow = globalThis.window;
    const prevResizeObserver = globalThis.ResizeObserver;
    const prevGetComputedStyle = globalThis.getComputedStyle;
    const prevDpr = globalThis.devicePixelRatio;
    const prevLocalStorage = globalThis.localStorage;
    try {
        globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
        globalThis.devicePixelRatio = 1;
        globalThis.ResizeObserver = class { observe() {} disconnect() {} };
        globalThis.getComputedStyle = () => ({ getPropertyValue: () => '#fff' });
        globalThis.window = {
            matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
            addEventListener() {},
        };
        globalThis.document = {
            documentElement: {},
            getElementById: () => null,
            querySelector: () => null,
            addEventListener() {},
        };
        const graphMod = await import(`../js/graph.js?hiddenGraphTest=${Date.now()}`);
        let drawCalls = 0;
        const hiddenCanvas = {
            width: 0,
            height: 0,
            clientWidth: 0,
            clientHeight: 0,
            parentElement: {},
            addEventListener() {},
            getContext: () => ({
                setTransform() { drawCalls += 1; },
                clearRect() { drawCalls += 1; },
            }),
        };
        graphMod.initGraph(hiddenCanvas);
        graphMod.updateGraphData(solves, cache);
        assert.equal(drawCalls, 0, 'hidden 0x0 canvas must not draw');
        assert.equal(cache._rollingSeries.size, 0, 'hidden 0x0 canvas must not eagerly build StatsCache rolling series');
    } finally {
        globalThis.document = prevDocument;
        globalThis.window = prevWindow;
        globalThis.ResizeObserver = prevResizeObserver;
        globalThis.getComputedStyle = prevGetComputedStyle;
        globalThis.devicePixelRatio = prevDpr;
        globalThis.localStorage = prevLocalStorage;
    }
});

test('db.updateSession skips deleted sessions, SessionManager handles storageDiverged/deleted addSolve, and DailyStreakStore cancels persist timers & rejects unknown updates', async (t) => {
    const prevIndexedDB = globalThis.indexedDB;
    const prevIDBKeyRange = globalThis.IDBKeyRange;
    const prevLocalStorage = globalThis.localStorage;
    const prevWindow = globalThis.window;
    const prevDocument = globalThis.document;

    const storedLs = new Map();
    const timers = new Map();
    let nextTimerId = 1;
    let failWrites = false;
    let failSessionWritesFor = null;
    let writeTransactionError = null;
    const stores = {
        sessions: new Map(),
        solveChunks: new Map(),
        solves: new Map(),
    };

    function createStoreObj(name, tx) {
        const map = stores[name];
        const makeReq = (fn) => {
            const req = { onsuccess: null, onerror: null, result: undefined };
            tx._pending += 1;
            queueMicrotask(() => {
                try {
                    req.result = fn();
                    req.onsuccess?.({ target: req });
                } catch (err) {
                    req.error = err;
                    req.onerror?.({ target: req });
                    tx.onerror?.({ target: { error: err } });
                } finally {
                    tx._finishOne();
                }
            });
            return req;
        };
        return {
            get: (key) => makeReq(() => structuredClone(map.get(key))),
            getAll: (range) => makeReq(() => {
                const entries = Array.from(map.entries()).sort(([a], [b]) => (a < b ? -1 : (a > b ? 1 : 0)));
                return entries
                    .filter(([k]) => !range || (k >= range.lower && k <= range.upper))
                    .map(([, v]) => structuredClone(v));
            }),
            count: () => makeReq(() => map.size),
            put: (val) => makeReq(() => {
                if (failWrites || (name === 'sessions' && val.id === failSessionWritesFor)) {
                    throw new DOMException('Storage full', 'QuotaExceededError');
                }
                map.set(val.id, structuredClone(val));
                return val.id;
            }),
            delete: (keyOrRange) => makeReq(() => {
                if (keyOrRange && typeof keyOrRange === 'object' && 'lower' in keyOrRange) {
                    for (const k of Array.from(map.keys())) {
                        if (k >= keyOrRange.lower && k <= keyOrRange.upper) map.delete(k);
                    }
                } else {
                    map.delete(keyOrRange);
                }
            }),
            clear: () => makeReq(() => { map.clear(); }),
            index: () => ({
                getAll: (sessionId) => makeReq(() => Array.from(map.values())
                    .filter((v) => v.sessionId === sessionId)
                    .map((v) => structuredClone(v))),
                openCursor: (range) => {
                    const req = { onsuccess: null, onerror: null, result: null };
                    const matching = Array.from(map.entries())
                        .filter(([, v]) => !range || v.sessionId === range.lower);
                    let idx = 0;
                    const step = () => {
                        tx._pending += 1;
                        queueMicrotask(() => {
                            if (idx < matching.length) {
                                const [k, v] = matching[idx++];
                                req.result = {
                                    value: structuredClone(v),
                                    delete: () => map.delete(k),
                                    continue: step,
                                };
                            } else {
                                req.result = null;
                            }
                            req.onsuccess?.({ target: req });
                            tx._finishOne();
                        });
                    };
                    step();
                    return req;
                },
            }),
        };
    }

    const fakeDb = {
        objectStoreNames: { contains: (n) => Object.prototype.hasOwnProperty.call(stores, n) },
        close() {},
        transaction(names, mode) {
            if (mode === 'readwrite' && writeTransactionError) throw writeTransactionError;
            const nameList = Array.isArray(names) ? names : [names];
            const tx = {
                objectStoreNames: { contains: (n) => nameList.includes(n) },
                oncomplete: null,
                onerror: null,
                onabort: null,
                _pending: 0,
                _completed: false,
                _finishOne() {
                    this._pending -= 1;
                    if (this._pending === 0 && !this._completed) {
                        this._completed = true;
                        setTimeout(() => this.oncomplete?.(), 0);
                    }
                },
                objectStore: (n) => createStoreObj(n, tx),
            };
            setTimeout(() => {
                if (tx._pending === 0 && !tx._completed) {
                    tx._completed = true;
                    tx.oncomplete?.();
                }
            }, 0);
            return tx;
        },
    };

    globalThis.IDBKeyRange = {
        bound: (lower, upper) => ({ lower, upper }),
        only: (value) => ({ lower: value, upper: value }),
    };
    globalThis.indexedDB = {
        open: () => {
            const req = { onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null, result: fakeDb };
            queueMicrotask(() => req.onsuccess?.({ target: req }));
            return req;
        },
    };
    globalThis.localStorage = {
        getItem: (k) => (storedLs.has(k) ? storedLs.get(k) : null),
        setItem: (k, v) => storedLs.set(k, String(v)),
        removeItem: (k) => storedLs.delete(k),
    };
    globalThis.window = {
        setTimeout: (fn) => {
            const id = nextTimerId++;
            timers.set(id, fn);
            return id;
        },
        clearTimeout: (id) => timers.delete(id),
    };
    globalThis.document = {
        documentElement: { style: { setProperty() {}, removeProperty() {} }, dataset: {} },
        body: { classList: { toggle() {}, add() {}, remove() {} } },
        querySelector: () => null,
        addEventListener() {},
    };

    try {
        storedLs.set('cubetimer_db_v2_ready', '1');
        const dbMod = await import(`../js/db.js?v=2026120905`);
        const sessionMod = await import(`../js/session.js?divergedRegression=${Date.now()}`);
        const streaksMod = await import(`../js/streaks.js?streakRegression=${Date.now()}`);

        await dbMod.addSession({ id: 's1', name: 'S1', createdAt: 1, order: 0, scrambleType: '333', solveCount: 0 });
        await dbMod.addSession({ id: 's2', name: 'S2', createdAt: 2, order: 1, scrambleType: '333', solveCount: 0 });

        // db.updateSession must NOT resurrect a deleted session
        await dbMod.deleteSession('s2');
        await dbMod.updateSession({ id: 's2', name: 'Resurrected?', createdAt: 2, order: 1, scrambleType: '333' });
        assert.equal(stores.sessions.has('s2'), false, 'updateSession must not resurrect deleted sessions');

        // Re-add s2 with a solve and test SessionManager storageDiverged handling
        await dbMod.addSession({ id: 's2', name: 'S2', createdAt: 2, order: 1, scrambleType: '333', solveCount: 0 });
        await dbMod.addSolve({ id: 'sol-a', sessionId: 's2', time: 10000, scramble: 'R', timestamp: 1000 });

        const sm = sessionMod.sessionManager;
        await sm.init();
        await sm.ensureSessionSolvesLoaded('s2');
        assert.equal(sm.getSessionById('s2').solves.length, 1);

        // Simulate cross-tab add on s2 + mark storageDiverged
        await dbMod.addSolve({ id: 'sol-b', sessionId: 's2', time: 11000, scramble: 'U', timestamp: 2000 });
        sm.getSessionById('s2').storageDiverged = true;

        // ensureSessionSolvesLoaded must reload diverged sessions
        await sm.ensureSessionSolvesLoaded('s2');
        assert.equal(sm.getSessionById('s2').solves.length, 2, 'ensureSessionSolvesLoaded must reload when storageDiverged is true');

        // deleteSession must read DB solve IDs when storageDiverged is true
        await dbMod.addSolve({ id: 'sol-c', sessionId: 's2', time: 12000, scramble: 'F', timestamp: 3000 });
        sm.getSessionById('s2').storageDiverged = true;
        let deletedEvent = null;
        sm.on('sessionDeleted', (payload) => { deletedEvent = payload; });
        await sm.deleteSession('s2');
        assert.deepEqual(deletedEvent.solveIds.sort(), ['sol-a', 'sol-b', 'sol-c']);

        // addSolve on a session deleted in another tab must set storageDiverged and NOT emit solvePersisted
        let persistedEvents = 0;
        sm.on('solvePersisted', () => { persistedEvents += 1; });
        stores.sessions.delete('s1');
        sm.getSessionById('s1').scrambleType = '444';
        const orphan = sm.addSolve(9500, "R U R'", false, null, { phaseSplits: [4000, 5500], phaseCount: 2 });
        await sm.waitForPendingSolvePersistence();
        assert.equal(persistedEvents, 0, 'addSolve on deleted session must not emit solvePersisted');
        assert.equal(sm.getSessionById('s1').storageDiverged, true);

        sm.togglePenalty(orphan.id, '+2');
        sm.setSolveComment(orphan.id, 'Keep this solve');
        const secondOrphan = sm.addSolve(10000, 'F U');
        await sm.waitForPendingSolvePersistence();
        await assert.rejects(sm.waitForPendingSolvePersistence({ throwOnError: true }), /not been saved/);
        await sm.ensureSessionSolvesLoaded('s1');
        assert.equal(sm.getAllSolves().some((solve) => solve.id === orphan.id), true, 'refresh must retain the rejected solve');
        const recoveryBackup = storedLs.get('cubetimer_unsavedSolves');
        assert.equal(JSON.parse(recoveryBackup)[0].comment, 'Keep this solve');

        // Reload restores the recovery bucket; saving it writes each solve once with all edits intact.
        const reloadedMod = await import(`../js/session.js?reloadRecovery=${Date.now()}`);
        const reloaded = reloadedMod.sessionManager;
        await reloaded.init();
        assert.equal(reloaded.getSolveSaveState().unsavedCount, 2);
        failWrites = true;
        await assert.rejects(reloaded.recoverUnsavedSolves(), /Storage full/);
        assert.equal(reloaded.getSolveSaveState().unsavedCount, 2, 'failed recovery must retain every unsaved solve');
        failWrites = false;
        assert.equal(await reloaded.recoverUnsavedSolves(), 2);
        await reloaded.waitForPendingSolvePersistence({ throwOnError: true });
        const recovered = (await dbMod.getAllData()).solves.filter((solve) => solve.id === orphan.id);
        assert.equal(recovered.length, 1);
        assert.equal(recovered[0].penalty, '+2');
        assert.equal(recovered[0].comment, 'Keep this solve');
        assert.deepEqual(recovered[0].phaseSplits, [4000, 5500]);
        assert.equal(reloaded.getActiveSession().name, 'Recovered solves');
        assert.equal(reloaded.getActiveSession().scrambleType, '444', 'reload recovery must preserve the original puzzle');
        const expectedOrder = [orphan, secondOrphan].sort((a, b) => (a.timestamp - b.timestamp) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map((solve) => solve.id);
        assert.deepEqual(reloaded.getAllSolves().map((solve) => solve.id), expectedOrder);
        assert.equal(await reloaded.recoverUnsavedSolves(), 0, 'repeat recovery must not duplicate solves');

        // A stale local backup after a successful recovery must be deduplicated across sessions on reload.
        storedLs.set('cubetimer_unsavedSolves', recoveryBackup);
        const dedupMod = await import(`../js/session.js?dedupRecovery=${Date.now()}`);
        const retryManager = dedupMod.sessionManager;
        await retryManager.init();
        assert.equal(retryManager.getSolveSaveState().unsavedCount, 0);
        assert.equal((await dbMod.getAllData()).solves.filter((solve) => solve.id === orphan.id).length, 1);

        // A transient write failure blocks strict checks; retry preserves queued adds and later edits in order.
        failWrites = true;
        const retryFirst = retryManager.addSolve(12000, 'R U');
        const retrySecond = retryManager.addSolve(13000, 'F U');
        retryManager.togglePenalty(retryFirst.id, '+2');
        retryManager.setSolveComment(retryFirst.id, 'Latest edit');
        await retryManager.waitForPendingSolvePersistence();
        await assert.rejects(retryManager.waitForPendingSolvePersistence({ throwOnError: true }), /not been saved/);
        failWrites = false;
        await retryManager.retryFailedSolvePersistence();
        await retryManager.waitForPendingSolvePersistence({ throwOnError: true });
        const retrySolves = (await dbMod.getAllData()).solves;
        assert.equal(retrySolves.filter((solve) => solve.id === retryFirst.id).length, 1);
        assert.equal(retrySolves.filter((solve) => solve.id === retrySecond.id).length, 1);
        assert.equal(retrySolves.find((solve) => solve.id === retryFirst.id).penalty, '+2');
        assert.equal(retrySolves.find((solve) => solve.id === retryFirst.id).comment, 'Latest edit');
        assert.equal(retryManager.getSolveSaveState().failedCount, 0);

        await t.test('failed solve edits survive session switches, retry, and an unrelated chunk rewrite', async () => {
            const originalSessionId = retryManager.getActiveSessionId();
            const otherSession = await retryManager.createSession('Other session');
            await retryManager.setActiveSession(originalSessionId);
            const unrelated = retryManager.addSolve(16000, 'L U');
            await retryManager.waitForPendingSolvePersistence({ throwOnError: true });

            failWrites = true;
            retryManager.togglePenalty(retryFirst.id, 'DNF');
            retryManager.setSolveComment(retrySecond.id, 'First failed comment');
            retryManager.setSolveComment(retrySecond.id, 'Retain this failed edit');
            await retryManager.waitForPendingSolvePersistence();
            failWrites = false;

            // Repeated reads must retain the latest failed snapshot until it is retried.
            for (let i = 0; i < 2; i += 1) {
                await retryManager.setActiveSession(otherSession.id);
                await retryManager.setActiveSession(originalSessionId);
            }
            const afterSwitch = retryManager.getAllSolves().map((solve) => ({ ...solve }));
            await retryManager.retryFailedSolvePersistence();
            await retryManager.waitForPendingSolvePersistence({ throwOnError: true });
            const afterRetry = retryManager.getAllSolves().map((solve) => ({ ...solve }));

            retryManager.deleteSolve(unrelated.id);
            await retryManager.waitForPendingSolvePersistence({ throwOnError: true });
            const storedSolves = await dbMod.getSolvesBySession(originalSessionId);
            for (const [stage, solves] of [['switch', afterSwitch], ['retry', afterRetry], ['chunk rewrite', storedSolves]]) {
                assert.equal(solves.find((solve) => solve.id === retryFirst.id).penalty, 'DNF', `penalty must survive ${stage}`);
                assert.equal(solves.find((solve) => solve.id === retrySecond.id).comment, 'Retain this failed edit',
                    `latest comment must survive ${stage}`);
            }
        });

        await t.test('failed persisted solve deletions stay hidden across session switches and retries', async () => {
            const originalSessionId = retryManager.getActiveSessionId();
            const otherSession = await retryManager.createSession('Deletion retry switch');
            await retryManager.setActiveSession(originalSessionId);
            const deleted = retryManager.addSolve(9000, 'R U');
            retryManager.addSolve(14000, 'F U');
            await retryManager.waitForPendingSolvePersistence({ throwOnError: true });

            writeTransactionError = new DOMException('Temporary database failure', 'UnknownError');
            retryManager.deleteSolve(deleted.id);
            await retryManager.waitForPendingSolvePersistence();
            const failedCount = retryManager.getSolveSaveState().failedCount;
            const storedBeforeRetry = await dbMod.getSolvesBySession(originalSessionId);
            writeTransactionError = null;

            for (let i = 0; i < 2; i += 1) {
                await retryManager.setActiveSession(otherSession.id);
                await retryManager.setActiveSession(originalSessionId);
            }
            const idsAfterSwitch = retryManager.getAllSolves().map((solve) => solve.id);
            const countAfterSwitch = retryManager.getActiveSession().solveCount;
            await retryManager.retryFailedSolvePersistence();
            await retryManager.waitForPendingSolvePersistence({ throwOnError: true });

            const storedAfterRetry = await dbMod.getSolvesBySession(originalSessionId);
            const expectedIds = storedAfterRetry.map((solve) => solve.id);
            assert.equal(failedCount, 1, 'the persisted deletion must actually fail before retry');
            assert.equal(storedBeforeRetry.some((solve) => solve.id === deleted.id), true);
            assert.equal(expectedIds.includes(deleted.id), false, 'retry must remove the solve from storage');
            assert.deepEqual(idsAfterSwitch, expectedIds, 'session switches must retain the pending deletion');
            assert.equal(countAfterSwitch, expectedIds.length);
            assert.deepEqual(retryManager.getAllSolves().map((solve) => solve.id), expectedIds);
            assert.equal(retryManager.getActiveSession().solveCount, expectedIds.length);
            assert.equal(retryManager.getSolveSaveState().failedCount, 0);

            await retryManager.setActiveSession(otherSession.id);
            await retryManager.setActiveSession(originalSessionId);
            assert.deepEqual(retryManager.getAllSolves().map((solve) => solve.id), expectedIds);
        });

        // A retry discovering a deleted session must replace older errors on skipped edits too.
        failWrites = true;
        const unsavedBeforeDeletion = retryManager.addSolve(14000, 'R F');
        retryManager.togglePenalty(retryFirst.id, 'DNF');
        await retryManager.waitForPendingSolvePersistence();
        failWrites = false;
        await dbMod.deleteSession(retryManager.getActiveSessionId());
        await assert.rejects(retryManager.retryFailedSolvePersistence(), { code: 'SESSION_DELETED' });
        assert.equal(await retryManager.recoverUnsavedSolves(), 1);
        await retryManager.waitForPendingSolvePersistence({ throwOnError: true });
        assert.equal(retryManager.getSolveSaveState().failedCount, 0,
            'recovering a deleted session must also clear edits skipped during retry');
        assert.equal((await dbMod.getAllData()).solves.some((solve) => solve.id === unsavedBeforeDeletion.id), true);
        const afterRecovery = retryManager.addSolve(15000, 'F R');
        await retryManager.waitForPendingSolvePersistence({ throwOnError: true });
        assert.equal((await dbMod.getAllData()).solves.some((solve) => solve.id === afterRecovery.id), true,
            'a stale error must not block new saves after recovery');

        // Settings failures remain visible even after settling; retries replay later writes as well.
        const { settings: settingsStore } = await import('../js/settings.js?v=2026120905');
        for (const action of ['global', 'reset']) {
            await t.test(`failed session-scope clears persist on retry after ${action}`, async () => {
                settingsStore.setSettingScope('multiPhaseCount', 'session');
                const originalSessionId = retryManager.getActiveSessionId();
                const otherSession = await retryManager.createSession(`Scope retry ${action}`);
                settingsStore.set('multiPhaseCount', 3);
                await settingsStore.waitForPendingSessionSettingsPersistence({ throwOnError: true });
                await retryManager.setActiveSession(originalSessionId);
                settingsStore.set('multiPhaseCount', 2);
                await settingsStore.waitForPendingSessionSettingsPersistence({ throwOnError: true });

                failSessionWritesFor = otherSession.id;
                if (action === 'global') {
                    settingsStore.setSettingScope('multiPhaseCount', 'global');
                } else {
                    settingsStore.reset();
                }
                await settingsStore.waitForPendingSessionSettingsPersistence();
                assert.equal(settingsStore.hasSessionSettingsSaveFailure(), true);
                assert.equal(otherSession.settings.multiPhaseCount, undefined, 'clear is already applied in memory');
                assert.equal(stores.sessions.get(otherSession.id).settings.multiPhaseCount, 3);

                await assert.rejects(settingsStore.retryFailedSessionSettingsPersistence(), { name: 'QuotaExceededError' });
                assert.equal(settingsStore.hasSessionSettingsSaveFailure(), true, 'a failed retry must retain the error');
                failSessionWritesFor = null;
                await settingsStore.retryFailedSessionSettingsPersistence();
                await settingsStore.waitForPendingSessionSettingsPersistence({ throwOnError: true });
                const storedSession = (await dbMod.getAllSessions()).find((session) => session.id === otherSession.id);
                assert.equal(storedSession.settings.multiPhaseCount, undefined,
                    'retry must clear the stored override even though memory already has no override');
                assert.equal(settingsStore.hasSessionSettingsSaveFailure(), false);
                await retryManager.setActiveSession(otherSession.id);
                settingsStore.setSettingScope('multiPhaseCount', 'session');
                await settingsStore.waitForPendingSessionSettingsPersistence({ throwOnError: true });
                assert.equal(settingsStore.get('multiPhaseCount'), action === 'global' ? 2 : 1,
                    'the previous per-session value must not return');
            });
        }

        await t.test('scope-clear retries preserve later overrides and current session metadata', async () => {
            settingsStore.setSettingScope('multiPhaseCount', 'session');
            const originalSessionId = retryManager.getActiveSessionId();
            const otherSession = await retryManager.createSession('Later scope changes');
            settingsStore.set('multiPhaseCount', 3);
            await settingsStore.waitForPendingSessionSettingsPersistence({ throwOnError: true });
            await retryManager.setActiveSession(originalSessionId);

            failSessionWritesFor = otherSession.id;
            settingsStore.setSettingScope('multiPhaseCount', 'global');
            await settingsStore.waitForPendingSessionSettingsPersistence();
            assert.equal(settingsStore.hasSessionSettingsSaveFailure(), true);
            failSessionWritesFor = null;

            settingsStore.setSettingScope('multiPhaseCount', 'session');
            await retryManager.setActiveSession(otherSession.id);
            settingsStore.set('multiPhaseCount', 4);
            await settingsStore.waitForPendingSessionSettingsPersistence();
            await retryManager.renameSession(otherSession.id, 'Retain this name');
            // This session did not exist when the failed clear was requested.
            const newSession = await retryManager.createSession('Created after failed clear');
            await settingsStore.waitForPendingSessionSettingsPersistence();

            await settingsStore.retryFailedSessionSettingsPersistence();
            await settingsStore.waitForPendingSessionSettingsPersistence({ throwOnError: true });
            const storedSessions = await dbMod.getAllSessions();
            const storedOther = storedSessions.find((session) => session.id === otherSession.id);
            const storedNew = storedSessions.find((session) => session.id === newSession.id);
            assert.equal(storedOther.settings.multiPhaseCount, 4, 'later successful overrides must be replayed after the clear');
            assert.equal(otherSession.settings.multiPhaseCount, 4);
            assert.equal(storedOther.name, 'Retain this name', 'retry must serialize current metadata');
            assert.equal(storedNew.settings.multiPhaseCount, 4, 'an earlier clear must not target newly created sessions');
            assert.equal(newSession.settings.multiPhaseCount, 4);
            assert.equal(settingsStore.get('multiPhaseCount'), 4);
        });

        let settingsUnavailable = true;
        let storedValue = 0;
        await settingsStore._trackPendingSessionPersistence(() => {
            if (settingsUnavailable) throw new Error('Settings storage unavailable');
            storedValue = 1;
        });
        await settingsStore._trackPendingSessionPersistence(() => { storedValue = 2; });
        await settingsStore.waitForPendingSessionSettingsPersistence();
        await assert.rejects(settingsStore.waitForPendingSessionSettingsPersistence({ throwOnError: true }), /not been saved/);
        settingsUnavailable = false;
        await settingsStore.retryFailedSessionSettingsPersistence();
        await settingsStore.waitForPendingSessionSettingsPersistence({ throwOnError: true });
        assert.equal(storedValue, 2, 'retrying an older settings snapshot must preserve the newer change');

        await t.test('settings save and export barriers wait for retry replay and later queued changes', async () => {
            let retrying = false;
            let releaseReplay;
            const replayGate = new Promise((resolve) => { releaseReplay = resolve; });
            let startReplay;
            const replayStarted = new Promise((resolve) => { startReplay = resolve; });
            await settingsStore._trackPendingSessionPersistence(() => {
                if (!retrying) throw new Error('Temporary settings failure');
                storedValue = 1;
            });
            await settingsStore._trackPendingSessionPersistence(async () => {
                if (retrying) {
                    startReplay();
                    await replayGate;
                }
                storedValue = 2;
            });
            retrying = true;
            const retry = settingsStore.retryFailedSessionSettingsPersistence();
            await replayStarted;
            assert.equal(storedValue, 1, 'retry is still restoring the newer snapshot');

            let saveFinished = false;
            let exportFinished = false;
            const save = settingsStore.waitForPendingSessionSettingsPersistence({ throwOnError: true })
                .then(() => { saveFinished = true; });
            const { runBeforeDataExportHooks } = await import('../js/storage-kv.js?v=2026120905');
            const exportBarrier = runBeforeDataExportHooks().then(() => { exportFinished = true; });
            await settingsStore._trackPendingSessionPersistence(() => { storedValue = 3; });
            await new Promise(setImmediate);
            const saveFinishedEarly = saveFinished;
            const exportFinishedEarly = exportFinished;

            releaseReplay();
            await Promise.all([retry, save, exportBarrier]);
            assert.equal(saveFinishedEarly, false, 'reload must wait for active retry writes');
            assert.equal(exportFinishedEarly, false, 'export must wait for active retry writes');
            assert.equal(storedValue, 3, 'a change queued during retry must remain the latest value');
        });

        await t.test('settings save barriers settle and retain the error when a retry fails', async () => {
            let attempts = 0;
            let releaseRetry;
            const retryGate = new Promise((resolve) => { releaseRetry = resolve; });
            let startRetry;
            const retryStarted = new Promise((resolve) => { startRetry = resolve; });
            await settingsStore._trackPendingSessionPersistence(async () => {
                attempts += 1;
                if (attempts === 2) {
                    startRetry();
                    await retryGate;
                }
                if (attempts < 3) throw new Error('Settings still unavailable');
            });
            const retryRejected = assert.rejects(settingsStore.retryFailedSessionSettingsPersistence(), /still unavailable/);
            await retryStarted;
            const saveRejected = assert.rejects(
                settingsStore.waitForPendingSessionSettingsPersistence({ throwOnError: true }), /not been saved/,
            );
            const nonStrictSave = settingsStore.waitForPendingSessionSettingsPersistence();
            releaseRetry();
            await Promise.all([retryRejected, saveRejected, nonStrictSave]);
            assert.equal(settingsStore.hasSessionSettingsSaveFailure(), true);
            await settingsStore.retryFailedSessionSettingsPersistence();
            await settingsStore.waitForPendingSessionSettingsPersistence({ throwOnError: true });
        });

        await t.test('imports advance revisions and stale deletes and penalty edits preserve imported values', async () => {
            const session = await retryManager.createSession('Import safety');
            const removed = retryManager.addSolve(10000, 'R');
            const kept = retryManager.addSolve(12000, 'U');
            await retryManager.waitForPendingSolvePersistence({ throwOnError: true });
            const previousRevision = session.storageRevision;
            const data = await dbMod.getAllData();
            const replacement = data.solves.map((solve) => solve.id === kept.id ? { ...solve, time: 18000 } : solve);
            await dbMod.replaceAllData(data.sessions, replacement);
            assert.ok(stores.sessions.get(session.id).storageRevision > previousRevision);
            retryManager.deleteSolve(removed.id);
            await retryManager.waitForPendingSolvePersistence({ throwOnError: true });
            retryManager.togglePenalty(kept.id, '+2');
            await retryManager.waitForPendingSolvePersistence({ throwOnError: true });
            const stored = await dbMod.getSolvesBySession(session.id);
            assert.equal(stored.length, 1);
            assert.equal(stored[0].time, 18000, 'stale operations must not restore the pre-import time');
            assert.equal(stored[0].penalty, '+2');
            const afterWrites = stores.sessions.get(session.id).storageRevision;
            const nextData = await dbMod.getAllData();
            await dbMod.replaceAllData(nextData.sessions, nextData.solves);
            assert.ok(stores.sessions.get(session.id).storageRevision > afterWrites, 'repeat imports must remain monotonic');
        });

        await t.test('legacy writes without revision bumps survive new deletes, edits, and moves', async () => {
            const source = await retryManager.createSession('Legacy source');
            const removed = retryManager.addSolve(10000, 'R');
            const moved = retryManager.addSolve(12000, 'U');
            await retryManager.waitForPendingSolvePersistence({ throwOnError: true });
            const target = await retryManager.createSession('Legacy target');
            const targetSolve = retryManager.addSolve(13000, 'F');
            await retryManager.waitForPendingSolvePersistence({ throwOnError: true });
            await retryManager.setActiveSession(source.id);
            const legacyEdit = (sessionId, solveId, fields) => {
                const chunk = Array.from(stores.solveChunks.values()).find((entry) => entry.sessionId === sessionId && entry.solves.some((solve) => solve.id === solveId));
                Object.assign(chunk.solves.find((solve) => solve.id === solveId), fields);
            };
            const unchangedRevision = stores.sessions.get(source.id).storageRevision;
            legacyEdit(source.id, moved.id, { penalty: '+2', comment: 'Keep legacy comment' });
            assert.equal(stores.sessions.get(source.id).storageRevision, unchangedRevision);
            retryManager.deleteSolve(removed.id);
            await retryManager.waitForPendingSolvePersistence({ throwOnError: true });
            let stored = (await dbMod.getSolvesBySession(source.id))[0];
            assert.equal(stored.penalty, '+2');
            assert.equal(stored.comment, 'Keep legacy comment');
            retryManager.togglePenalty(moved.id, 'DNF');
            await retryManager.waitForPendingSolvePersistence({ throwOnError: true });
            stored = (await dbMod.getSolvesBySession(source.id))[0];
            assert.equal(stored.penalty, 'DNF');
            assert.equal(stored.comment, 'Keep legacy comment', 'penalty updates must patch only the penalty');
            legacyEdit(source.id, moved.id, { time: 15000 });
            legacyEdit(target.id, targetSolve.id, { comment: 'Keep target comment' });
            await retryManager.moveSolve(moved.id, target.id);
            const targetSolves = await dbMod.getSolvesBySession(target.id);
            assert.equal(targetSolves.find((solve) => solve.id === moved.id).time, 15000, 'moves must transfer the latest stored source solve');
            assert.equal(targetSolves.find((solve) => solve.id === moved.id).comment, 'Keep legacy comment');
            assert.equal(targetSolves.find((solve) => solve.id === targetSolve.id).comment, 'Keep target comment');
        });

        await t.test('missing sessions report metadata failures without recreating the session', async () => {
            const session = await retryManager.createSession('Deleted elsewhere');
            const previousType = session.scrambleType;
            const missing = [];
            retryManager.on('sessionMissing', (detail) => missing.push(detail));
            await dbMod.deleteSession(session.id);
            assert.equal(await retryManager.renameSession(session.id, 'Unsaved name'), false);
            assert.equal(session.name, 'Deleted elsewhere');
            assert.equal(await retryManager.setSessionScrambleType(session.id, previousType === '444' ? '333' : '444'), false);
            assert.equal(session.scrambleType, previousType);
            settingsStore.set('multiPhaseCount', 2);
            await settingsStore.waitForPendingSessionSettingsPersistence();
            assert.ok(missing.length >= 3, 'rename, puzzle, and settings writes must report the missing session');
            assert.ok(missing.every((detail) => detail.id === session.id));
            assert.equal(stores.sessions.has(session.id), false);
        });

        // DailyStreakStore: unknown solve update must not fabricate a day count, and replaceAll cancels pending persist timer
        const store = streaksMod.dailyStreakStore;
        store.setTrackingEnabled(true);
        store.replaceDayEntries([{ id: 'known-1', timestamp: 1700000000000 }], { persist: true });
        store.updateSolve({ id: 'unknown-deleted', timestamp: 1700000000000, time: 9000 });
        const dayKey = streaksMod.toDayKey(1700000000000);
        assert.equal(store._dayCounts.get(dayKey), 1, 'updateSolve for unknown ID must not inflate day count');

        // Pending _persistTimer must be cancelled by replaceAll(..., { persist: false })
        store.upsertSolve({ id: 'known-2', timestamp: 1700000001000, time: 8000 });
        assert.equal(timers.size, 1);
        store.replaceAll([], { persist: false });
        assert.equal(timers.size, 0, 'replaceAll must cancel pending _persistTimer');
    } finally {
        fakeDb.onversionchange?.();
        globalThis.indexedDB = prevIndexedDB;
        globalThis.IDBKeyRange = prevIDBKeyRange;
        globalThis.localStorage = prevLocalStorage;
        globalThis.window = prevWindow;
        globalThis.document = prevDocument;
    }
});

test('SessionManager isolates SESSION_DELETED failures, preserves unloaded recovery counts, drops deleted in-flight solves, and notifies DailyStreakStore on early delete', async (t) => {
    const prevIndexedDB = globalThis.indexedDB;
    const prevIDBKeyRange = globalThis.IDBKeyRange;
    const prevLocalStorage = globalThis.localStorage;
    const prevWindow = globalThis.window;
    const prevDocument = globalThis.document;

    const storedLs = new Map();
    let failWrites = false;
    const stores = {
        sessions: new Map(),
        solveChunks: new Map(),
        solves: new Map(),
    };

    function createStoreObj(name, tx) {
        const map = stores[name];
        const makeReq = (fn) => {
            const req = { onsuccess: null, onerror: null, result: undefined };
            tx._pending += 1;
            queueMicrotask(() => {
                try {
                    req.result = fn();
                    req.onsuccess?.({ target: req });
                } catch (err) {
                    req.error = err;
                    req.onerror?.({ target: req });
                    tx.onerror?.({ target: { error: err } });
                } finally {
                    tx._finishOne();
                }
            });
            return req;
        };
        return {
            get: (key) => makeReq(() => structuredClone(map.get(key))),
            getAll: (range) => makeReq(() => {
                const entries = Array.from(map.entries()).sort(([a], [b]) => (a < b ? -1 : (a > b ? 1 : 0)));
                return entries
                    .filter(([k]) => !range || (k >= range.lower && k <= range.upper))
                    .map(([, v]) => structuredClone(v));
            }),
            count: () => makeReq(() => map.size),
            put: (val) => makeReq(() => {
                if (failWrites) throw new DOMException('Storage full', 'QuotaExceededError');
                map.set(val.id, structuredClone(val));
                return val.id;
            }),
            delete: (keyOrRange) => makeReq(() => {
                if (keyOrRange && typeof keyOrRange === 'object' && 'lower' in keyOrRange) {
                    for (const k of Array.from(map.keys())) {
                        if (k >= keyOrRange.lower && k <= keyOrRange.upper) map.delete(k);
                    }
                } else {
                    map.delete(keyOrRange);
                }
            }),
            clear: () => makeReq(() => { map.clear(); }),
            openCursor: () => {
                const req = { onsuccess: null, onerror: null, result: null };
                const entries = Array.from(map.entries());
                let idx = 0;
                const step = () => {
                    tx._pending += 1;
                    queueMicrotask(() => {
                        if (idx < entries.length) {
                            const [k, v] = entries[idx++];
                            req.result = {
                                value: structuredClone(v),
                                delete: () => map.delete(k),
                                continue: step,
                            };
                        } else {
                            req.result = null;
                        }
                        req.onsuccess?.({ target: req });
                        tx._finishOne();
                    });
                };
                step();
                return req;
            },
            index: () => ({
                getAll: (sessionId) => makeReq(() => Array.from(map.values())
                    .filter((v) => v.sessionId === sessionId)
                    .map((v) => structuredClone(v))),
                openCursor: (range) => {
                    const req = { onsuccess: null, onerror: null, result: null };
                    const matching = Array.from(map.entries())
                        .filter(([, v]) => !range || v.sessionId === range.lower);
                    let idx = 0;
                    const step = () => {
                        tx._pending += 1;
                        queueMicrotask(() => {
                            if (idx < matching.length) {
                                const [k, v] = matching[idx++];
                                req.result = {
                                    value: structuredClone(v),
                                    delete: () => map.delete(k),
                                    continue: step,
                                };
                            } else {
                                req.result = null;
                            }
                            req.onsuccess?.({ target: req });
                            tx._finishOne();
                        });
                    };
                    step();
                    return req;
                },
            }),
        };
    }

    const fakeDb = {
        objectStoreNames: { contains: (n) => Object.prototype.hasOwnProperty.call(stores, n) },
        close() {},
        transaction(names) {
            const nameList = Array.isArray(names) ? names : [names];
            const tx = {
                objectStoreNames: { contains: (n) => nameList.includes(n) },
                oncomplete: null,
                onerror: null,
                onabort: null,
                _pending: 0,
                _completed: false,
                _finishOne() {
                    this._pending -= 1;
                    if (this._pending === 0 && !this._completed) {
                        this._completed = true;
                        setTimeout(() => this.oncomplete?.(), 0);
                    }
                },
                objectStore: (n) => createStoreObj(n, tx),
            };
            setTimeout(() => {
                if (tx._pending === 0 && !tx._completed) {
                    tx._completed = true;
                    tx.oncomplete?.();
                }
            }, 0);
            return tx;
        },
    };

    globalThis.IDBKeyRange = {
        bound: (lower, upper) => ({ lower, upper }),
        only: (value) => ({ lower: value, upper: value }),
    };
    globalThis.indexedDB = {
        open: () => {
            const req = { onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null, result: fakeDb };
            queueMicrotask(() => req.onsuccess?.({ target: req }));
            return req;
        },
    };
    globalThis.localStorage = {
        getItem: (k) => (storedLs.has(k) ? storedLs.get(k) : null),
        setItem: (k, v) => storedLs.set(k, String(v)),
        removeItem: (k) => storedLs.delete(k),
    };
    globalThis.window = {
        setTimeout: (fn, ms) => setTimeout(fn, ms),
        clearTimeout: (id) => clearTimeout(id),
    };
    globalThis.document = {
        documentElement: { style: { setProperty() {}, removeProperty() {} }, dataset: {} },
        body: { classList: { toggle() {}, add() {}, remove() {} } },
        querySelector: () => null,
        addEventListener() {},
    };

    try {
        storedLs.set('cubetimer_db_v2_ready', '1');
        const dbMod = await import('../js/db.js?v=2026120905');
        await dbMod.addSession({ id: 'active-s', name: 'Active', createdAt: 1, order: 0, scrambleType: '333', solveCount: 0 });
        await dbMod.addSession({ id: 'unloaded-s', name: 'Unloaded', createdAt: 2, order: 1, scrambleType: '333', solveCount: 0 });
        await dbMod.addSolve({ id: 'active-1', sessionId: 'active-s', time: 9000, scramble: 'R', timestamp: 1700000001000 });

        // 1. Seed unsavedSolves with BOTH a deleted session solve AND an unloaded-session solve
        storedLs.set('cubetimer_activeSessionId', JSON.stringify('active-s'));
        storedLs.set('cubetimer_unsavedSolves', JSON.stringify([
            { id: 'deleted-1', sessionId: 'gone-s', time: 8000, scramble: 'U', timestamp: 1700000002000, recoverySession: { scrambleType: '444' } },
            { id: 'unloaded-1', sessionId: 'unloaded-s', time: 7500, scramble: 'F', timestamp: 1700000003000 },
        ]));

        const smMod = await import(`../js/session.js?unloadedAndIsolation=${Date.now()}`);
        const sm = smMod.sessionManager;
        await sm.init();

        // Intact unloaded session must NOT be blocked by gone-s's SESSION_DELETED error,
        // and its in-memory solveCount must reflect the recovered solve.
        assert.equal(sm.getSessionById('unloaded-s').solveCount, 1, 'unloaded session solveCount must include recovered solves');
        assert.equal((await dbMod.getSolvesBySession('unloaded-s')).map((s) => s.id).join(','), 'unloaded-1');

        // Moving a solve into unloaded-s must NOT drop the recovered solve in memory or DB.
        await sm.moveSolve('active-1', 'unloaded-s');
        await sm.ensureSessionSolvesLoaded('unloaded-s');
        assert.deepEqual(
            sm.getSessionById('unloaded-s').solves.map((s) => s.id),
            ['active-1', 'unloaded-1'],
            'moving into a previously-empty recovered session must keep recovered solves',
        );

        // 2. While gone-s has a SESSION_DELETED failure, adding a solve in active-s must still succeed immediately.
        const healthySolve = sm.addSolve(10500, 'R U');
        await sm.waitForPendingSolvePersistence();
        assert.equal((await dbMod.getSolvesBySession('active-s')).some((s) => s.id === healthySolve.id), true);

        // Recovering gone-s must clear all failed persistence state cleanly.
        assert.equal(await sm.recoverUnsavedSolves(), 1);
        assert.equal(sm.getSolveSaveState().failedCount, 0);
        await sm.waitForPendingSolvePersistence({ throwOnError: true });

        // 3. Deleting a solve while its addSolve is still in-flight and failing must NOT wedge failures or resurrect it.
        failWrites = true;
        const ephemeral = sm.addSolve(11111, 'L D');
        sm.deleteSolve(ephemeral.id);
        await sm.waitForPendingSolvePersistence();
        assert.equal(sm.getSolveSaveState().failedCount, 0, 'deleted in-flight solve must not leave failed persistence ops');
        assert.equal(sm.getSolveSaveState().unsavedCount, 0, 'deleted in-flight solve must not stay in unsavedSolves');
        assert.equal(JSON.parse(storedLs.get('cubetimer_unsavedSolves') || '[]').some((s) => s.id === ephemeral.id), false);
        failWrites = false;

        // 4. DailyStreakStore.deleteSolve() before init() must fire onChange once background init() finishes with updated count.
        const streaksMod = await import(`../js/streaks.js?earlyDeleteNotify=${Date.now()}`);
        const dayKey = streaksMod.toDayKey(1700000001000);
        storedLs.set('cubetimer_dailyStreakDayCountsCache_v1', JSON.stringify({ [dayKey]: 3 }));
        const freshStore = new streaksMod.DailyStreakStore();
        assert.equal(freshStore._dayCounts.get(dayKey), 3);

        let changeCount = 0;
        let resolvedAfterDelete;
        const notified = new Promise((resolve) => { resolvedAfterDelete = resolve; });
        freshStore.onChange(() => {
            changeCount += 1;
            resolvedAfterDelete();
        });

        freshStore.deleteSolve('active-1');
        await notified;
        assert.equal(changeCount, 1, 'DailyStreakStore must notify listeners after unknown delete triggers init()');
        // DB has active-1 (deleted in replay), unloaded-1, deleted-1 (recovered), healthySolve; check active-1 was excluded.
        assert.equal(freshStore._solveDayKeys.has('active-1'), false);

        // 5. StatsCache.matchesSolves rejects in-place array mutations when version mismatches or no version is passed.
        const { StatsCache } = await import('../js/stats.js?v=2026120905');
        const arr = [
            { id: 'a', time: 10000, penalty: null },
            { id: 'b', time: 11000, penalty: null },
            { id: 'c', time: 12000, penalty: null },
        ];
        const cache = new StatsCache();
        cache.rebuild(arr, 1);
        assert.equal(cache.matchesSolves(arr, 1), true);
        assert.equal(cache.matchesSolves(arr, 2), false, 'version mismatch must invalidate O(1) ref fast-path');
        // In-place swap of middle element preserving length and ends
        arr[1] = { id: 'x', time: 5000, penalty: null };
        assert.equal(cache.matchesSolves(arr), false, 'without version token, matchesSolves must detect in-place mutation');

        const { importAll, importSessionCsv, importCsTimer } = await import('../js/storage.js?v=2026120905');
        const recoveryBackup = JSON.stringify([{
            id: 'stale-pre-import', sessionId: 'rewrite-session', time: 9000, scramble: 'R', timestamp: 1000,
        }]);
        const backup = {
            sessions: [{ id: 'rewrite-session', name: 'Imported', createdAt: 1, order: 0, scrambleType: '333', solves: [] }],
        };
        const csv = 'Puzzle;Category;Time(millis);Date(millis);Scramble;Penalty;Comment\n333;Imported;10000;1700000000000;R U;0;';
        const csTimer = { properties: { sessionN: 1 }, session1: [[[0, 10000], 'R U', '', 1700000000]] };
        for (const [source, importData] of [
            ['backup', (mode) => importAll(backup, { mode })],
            ['csv', (mode) => importSessionCsv(csv, { mode })],
            ['cstimer', (mode) => importCsTimer(csTimer, { mode })],
        ]) {
            for (const mode of ['rewrite', 'merge']) {
                await t.test(`${source} ${mode} handles pre-import recovery data`, async () => {
                    storedLs.set('cubetimer_unsavedSolves', recoveryBackup);
                    await importData(mode);
                    if (mode === 'merge') {
                        assert.equal(storedLs.get('cubetimer_unsavedSolves'), recoveryBackup,
                            'Merge must preserve unsaved solves omitted from the persisted dataset');
                    } else {
                        assert.equal(storedLs.has('cubetimer_unsavedSolves'), false);
                        const reloadMod = await import(`../js/session.js?rewriteRecovery=${source}-${Date.now()}`);
                        await reloadMod.sessionManager.init();
                        assert.equal(reloadMod.sessionManager.getSolveSaveState().unsavedCount, 0);
                        assert.equal((await dbMod.getAllData()).solves.some((solve) => solve.id === 'stale-pre-import'), false,
                            'Rewrite must not replay old recovery data on reload');
                    }
                });
            }
        }
        await t.test('failed Rewrite preserves recovery data', async () => {
            storedLs.set('cubetimer_unsavedSolves', recoveryBackup);
            failWrites = true;
            try {
                await assert.rejects(importAll(backup, { mode: 'rewrite' }), /Storage full/);
            } finally {
                failWrites = false;
            }
            assert.equal(storedLs.get('cubetimer_unsavedSolves'), recoveryBackup);
        });
    } finally {
        fakeDb.onversionchange?.();
        globalThis.indexedDB = prevIndexedDB;
        globalThis.IDBKeyRange = prevIDBKeyRange;
        globalThis.localStorage = prevLocalStorage;
        globalThis.window = prevWindow;
        globalThis.document = prevDocument;
    }
});
