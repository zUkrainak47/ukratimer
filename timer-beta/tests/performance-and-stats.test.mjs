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

test('scramble-worker generates clean valid scrambles for all 15 worker puzzle types', async () => {
    const posted = [];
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
        location: { href: 'https://ukratimer.com/timer-beta/js/scramblers/scramble-worker.js?v=test&prewarm=333' },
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

    // Verify cancel stops an in-flight batch cleanly
    posted.length = 0;
    ctx.onmessage({ data: { id: 1000, action: 'generateBatch', type: 'sq1', count: 100 } });
    ctx.onmessage({ data: { id: 1000, action: 'cancel' } });
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(posted.some((msg) => msg.id === 1000 && msg.ok === true), false);
});

test('scramble.js isolates 444/fto onto a dedicated heavy worker and silently pre-caches 444', async () => {
    const stored = new Map();
    const prevLocalStorage = globalThis.localStorage;
    const prevWindow = globalThis.window;
    const prevWorker = globalThis.Worker;

    const spawnedWorkers = [];
    const scheduledTimeouts = [];

    class FakeWorker {
        constructor(url) {
            this.url = String(url);
            this.listeners = { message: [], error: [] };
            this.messages = [];
            spawnedWorkers.push(this);
        }
        addEventListener(type, fn) {
            this.listeners[type]?.push(fn);
        }
        postMessage(msg) {
            this.messages.push(msg);
        }
        emitMessage(data) {
            for (const fn of this.listeners.message) fn({ data });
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

        // Preload on 333 spawns only the fast worker and schedules silent 444 pre-cache
        mod.preloadScrambleEngines('333');
        assert.equal(spawnedWorkers.length, 1);
        const fastWorker = spawnedWorkers[0];

        const preCacheTimer = scheduledTimeouts.find((t) => t.ms >= 2500);
        assert.ok(preCacheTimer, 'expected delayed silent 444 pre-cache timer');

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

        // Finish silent 444 pre-cache -> cached into localStorage queue & marked warmed
        const msg444 = heavyWorker.messages[0];
        heavyWorker.emitMessage({ id: msg444.id, ok: true, scramble: "Rw2 U2 R2 F2 D'" });
        await new Promise((r) => setTimeout(r, 0));

        assert.equal(mod.isScrambleTypeInitializingSolver('444'), false);
        const savedQueues = JSON.parse(stored.get('cubetimer_scrambleQueues'));
        assert.equal(savedQueues['444'].length, 1);
        assert.equal(savedQueues['444'][0], "Rw2 U2 R2 F2 D'");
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

        // 3. Delete ALL solves from s1 -> 0 chunk puts, 1 range delete
        opCounts.chunkGets = opCounts.chunkGetAlls = opCounts.chunkPuts = opCounts.chunkDeletes = 0;
        await dbMod.commitBulkSessionChanges([
            { kind: 'replace', sessionId: 's1', solves: [], startIndex: 0, sorted: true },
        ]);
        assert.equal(opCounts.chunkPuts, 0);
        assert.equal(opCounts.chunkDeletes, 1);
        assert.equal(stores.sessions.get('s1').solveCount, 0);
        assert.equal((await dbMod.getSolvesBySession('s1')).length, 0);
    } finally {
        globalThis.indexedDB = prevIndexedDB;
        globalThis.IDBKeyRange = prevIDBKeyRange;
        globalThis.localStorage = prevLocalStorage;
    }
});
