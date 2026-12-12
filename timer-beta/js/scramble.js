import { load, save } from './storage-kv.js?v=2026121203';
import { inferScrambleType, normalizeSolveScrambleType } from './scramble-type.mjs?v=2026121203';
import {
    OLL_CASE_IDS,
    PLL_CASE_IDS,
    TRAINER_CASE_IDS,
    TRAINER_DEFAULT_CASE_IDS,
    TRAINER_SCRAMBLE_TYPES,
    SCRAMBLE_TYPE_TRAINERS,
    isTrainerCaseId,
    sanitizeTrainerCaseSelection,
    sanitizeOllCaseSelection,
    sanitizePllCaseSelection,
} from './trainer-case-ids.js?v=2026121203';

import { pickTrainerCaseId } from './trainer-case-picker.js?v=2026121203';
import { getWorkerTrainerCase } from './worker-trainer-cases.js?v=2026121203';

const ASSET_VERSION = '2026121203';
const SCRAMBLE_WORKER_URL = new URL(`./scramblers/scramble-worker.js?v=${ASSET_VERSION}`, import.meta.url);
const HEAVY_WORKER_SCRAMBLE_TYPES = new Set(['444', 'fto']);
const BACKGROUND_444_PRECACHE_DELAY_MS = 3500;

const _scrambleWorkers = { fast: null, heavy: null };
let _workerRequestId = 0;
const _workerPendingRequests = { fast: new Map(), heavy: new Map() };
const _warmedHeavyTypes = new Set();
let _background444PreCacheScheduled = false;
let _background444Promise = null;
let _subsetScramblersPromise = null;
let _ollCasesPromise = null;
let _pllCasesPromise = null;
const _queueFillPromises = new Map();
const _bootstrapQueueFillScheduled = new Set();
const _queueFillScheduled = new Set();
let _scrambleRequestRevision = 0;

const LEGACY_SCRAMBLE_QUEUE_STORAGE_KEY = 'scrambleQueue333';
const SCRAMBLE_QUEUES_STORAGE_KEY = 'scrambleQueues';
const SCRAMBLE_TYPE_STORAGE_KEY = 'scrambleType';
const PLL_CASE_SELECTION_STORAGE_KEY = 'pllCaseSelection';
const OLL_CASE_SELECTION_STORAGE_KEY = 'ollCaseSelection';
const SCRAMBLE_QUEUE_TARGET = 6;
const SCRAMBLE_QUEUE_MAX = 12;
const SUBSET_BOOTSTRAP_QUEUE_FILL_DELAY_MS = 280;
const CUSTOM_BATCH_SIZE = 12;
const TWO_BY_TWO_STANDARD_SCRAMBLE_TYPE = '222';
const TWO_BY_TWO_RUF_FACES = new Set(['R', 'U', 'F']);
const TWO_BY_TWO_OPPOSITE_RUF_FACE = Object.freeze({
    L: 'R',
    D: 'U',
    B: 'F',
});
const TWO_BY_TWO_DISALLOWED_FACE_ROTATION = Object.freeze({
    L: 'x',
    D: 'y',
    B: 'z',
});
const CUBE_ROTATION_FACE_MAPS = Object.freeze({
    x: Object.freeze({ U: 'F', R: 'R', F: 'D', D: 'B', L: 'L', B: 'U' }),
    "x'": Object.freeze({ U: 'B', R: 'R', F: 'U', D: 'F', L: 'L', B: 'D' }),
    x2: Object.freeze({ U: 'D', R: 'R', F: 'B', D: 'U', L: 'L', B: 'F' }),
    y: Object.freeze({ U: 'U', R: 'B', F: 'R', D: 'D', L: 'F', B: 'L' }),
    "y'": Object.freeze({ U: 'U', R: 'F', F: 'L', D: 'D', L: 'B', B: 'R' }),
    y2: Object.freeze({ U: 'U', R: 'L', F: 'B', D: 'D', L: 'R', B: 'F' }),
    z: Object.freeze({ U: 'L', R: 'U', F: 'F', D: 'R', L: 'D', B: 'B' }),
    "z'": Object.freeze({ U: 'R', R: 'D', F: 'F', D: 'L', L: 'U', B: 'B' }),
    z2: Object.freeze({ U: 'D', R: 'L', F: 'F', D: 'U', L: 'R', B: 'B' }),
});
const IDENTITY_FACE_MAP = Object.freeze({ U: 'U', R: 'R', F: 'F', D: 'D', L: 'L', B: 'B' });
const CUBE_FACE_NAMES = Object.freeze(['U', 'R', 'F', 'D', 'L', 'B']);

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
    { id: 'll', menuLabel: 'OLL', buttonLabel: 'OLL', generator: 'trainer' },
    { id: 'cmll', menuLabel: 'CMLL', buttonLabel: 'CMLL', generator: 'worker' },
    { id: 'pll', menuLabel: 'PLL', buttonLabel: 'PLL', generator: 'trainer' },
    { id: 'zbll', menuLabel: 'ZBLL', buttonLabel: 'ZBLL', generator: 'worker' },
    { id: 'lsll', menuLabel: 'LSLL', buttonLabel: 'LSLL', generator: 'worker' },
    { id: '222cll', menuLabel: 'CLL', buttonLabel: 'CLL', generator: 'custom' },
    { id: '222eg1', menuLabel: 'EG1', buttonLabel: 'EG1', generator: 'custom' },
    { id: '222eg2', menuLabel: 'EG2', buttonLabel: 'EG2', generator: 'custom' },
    { id: 'pyrl4e', menuLabel: 'L4E', buttonLabel: 'L4E', generator: 'custom' },
]);

const SCRAMBLE_TYPE_SET = new Set(SCRAMBLE_TYPE_OPTIONS.map((option) => option.id));
const WORKER_SCRAMBLE_TYPES = new Set(
    SCRAMBLE_TYPE_OPTIONS
        .filter((option) => option.generator === 'worker')
        .map((option) => option.id),
);
const SCRAMBLE_QUEUE_TYPES = Object.freeze(SCRAMBLE_TYPE_OPTIONS.map((option) => option.id));
const SCRAMBLE_QUEUE_TYPE_SET = new Set(SCRAMBLE_QUEUE_TYPES);
const DEFERRED_QUEUE_FILL_TYPES = new Set(SCRAMBLE_QUEUE_TYPES.filter((type) => type !== '333'));
const CUSTOM_SUBSET_SCRAMBLE_TYPES = new Set(
    SCRAMBLE_TYPE_OPTIONS
        .filter((option) => option.generator === 'custom')
        .map((option) => option.id),
);

let _scrambleType = sanitizeScrambleType(load(SCRAMBLE_TYPE_STORAGE_KEY, '333'));
let _pllCaseSelection = sanitizePllCaseSelection(load(PLL_CASE_SELECTION_STORAGE_KEY, PLL_CASE_IDS));
let _ollCaseSelection = sanitizeOllCaseSelection(load(OLL_CASE_SELECTION_STORAGE_KEY, OLL_CASE_IDS));
const _caseSelectionRevisions = { ll: 0, pll: 0, cmll: 0, zbll: 0 };
const _workerTrainerSelections = Object.fromEntries(['cmll', 'zbll'].map((id) => [id, sanitizeTrainerCaseSelection(id, load(`${id}CaseSelection`, TRAINER_DEFAULT_CASE_IDS[id]))]));
const _legacy333ScrambleQueue = sanitizeScrambleQueue(load(LEGACY_SCRAMBLE_QUEUE_STORAGE_KEY, []));
const _scrambleQueues = sanitizeScrambleQueues(load(SCRAMBLE_QUEUES_STORAGE_KEY, null), _legacy333ScrambleQueue);

let _currentScramble = null;
let _prevScramble = null;
let _isViewingPrev = false;

function sanitizeScrambleQueue(value, type = null) {
    if (!Array.isArray(value)) return [];
    // Restores replace selections but leave device-local queues intact.
    const trainerId = SCRAMBLE_TYPE_TRAINERS[type];
    const selected = trainerId ? new Set(getTrainerCaseSelection(trainerId)) : null;
    return value
        .map((entry) => normalizeGeneratedScrambleEntryForType(type, entry))
        .filter((entry) => entry && (!selected || selected.has(entry.caseId)))
        .slice(0, SCRAMBLE_QUEUE_MAX);
}

function sanitizeScrambleQueues(value, legacy333Queue = []) {
    const queues = Object.fromEntries(SCRAMBLE_QUEUE_TYPES.map((type) => [type, []]));

    if (value && typeof value === 'object' && !Array.isArray(value)) {
        SCRAMBLE_QUEUE_TYPES.forEach((type) => {
            queues[type] = sanitizeScrambleQueue(value[type], type);
        });
    }

    if (queues['333'].length === 0 && legacy333Queue.length > 0) {
        queues['333'] = [...legacy333Queue];
    }

    return queues;
}

function sanitizeScrambleType(value) {
    const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
    return SCRAMBLE_TYPE_SET.has(normalized) ? normalized : '333';
}

function normalizeScrambleText(value) {
    return String(value ?? '')
        .replace(/[`´‘’′]/g, "'")
        .replace(/\s+/g, ' ')
        .trim();
}

function normalizeGeneratedScrambleEntryForType(type, value) {
    const normalizedType = sanitizeScrambleType(type);
    const rawText = typeof value === 'string' ? value : value?.text;
    if (typeof rawText !== 'string' || !rawText.trim()) return null;

    const text = normalizeGeneratedScrambleForType(normalizedType, rawText);
    const rawCaseId = String(value?.caseId ?? '').trim().toLowerCase();
    const trainerId = SCRAMBLE_TYPE_TRAINERS[normalizedType];
    if (trainerId) {
        return isTrainerCaseId(trainerId, rawCaseId) ? { text, caseId: rawCaseId } : null;
    }
    return text;
}

function getGeneratedScrambleText(value) {
    return typeof value === 'string' ? value : String(value?.text ?? '');
}

function invertMoveModifier(modifier = '') {
    if (modifier === '2') return '2';
    if (modifier === "'") return '';
    return "'";
}

function getRotationToken(axis, modifier = '') {
    return `${axis}${modifier}`;
}

function composeFaceMaps(outerMap, innerMap) {
    return Object.fromEntries(CUBE_FACE_NAMES.map((face) => [face, outerMap[innerMap[face]]]));
}

function translateTwoByTwoRulfToRuf(scramble) {
    const normalized = normalizeScrambleText(scramble);
    if (!normalized) return '';

    const outputTokens = [];
    let orientationMap = IDENTITY_FACE_MAP;

    for (const token of normalized.split(' ')) {
        const match = token.match(/^([URFDLB])([2']?)$/);
        if (!match) return normalized;

        const [, face, modifier] = match;
        const mappedFace = orientationMap[face];

        if (TWO_BY_TWO_RUF_FACES.has(mappedFace)) {
            outputTokens.push(`${mappedFace}${modifier}`);
            continue;
        }

        const outputFace = TWO_BY_TWO_OPPOSITE_RUF_FACE[mappedFace];
        const rotationAxis = TWO_BY_TWO_DISALLOWED_FACE_ROTATION[mappedFace];
        if (!outputFace || !rotationAxis) return normalized;

        outputTokens.push(`${outputFace}${modifier}`);

        const rotationToken = getRotationToken(rotationAxis, invertMoveModifier(modifier));
        const rotationMap = CUBE_ROTATION_FACE_MAPS[rotationToken];
        if (!rotationMap) return normalized;
        orientationMap = composeFaceMaps(rotationMap, orientationMap);
    }

    return outputTokens.join(' ');
}

function normalizeGeneratedScrambleForType(type, scramble) {
    const normalized = normalizeScrambleText(scramble);
    return sanitizeScrambleType(type) === TWO_BY_TWO_STANDARD_SCRAMBLE_TYPE
        ? translateTwoByTwoRulfToRuf(normalized)
        : normalized;
}

function createAbortError() {
    const error = new Error('Scramble generation aborted.');
    error.name = 'AbortError';
    return error;
}

function throwIfBatchGenerationAborted(signal) {
    if (signal?.aborted) {
        throw createAbortError();
    }
}

function reportBatchGenerationProgress(onProgress, completed, total) {
    if (typeof onProgress === 'function') {
        onProgress({ completed, total });
    }
}

function getScrambleQueue(type) {
    const normalizedType = sanitizeScrambleType(type);
    return SCRAMBLE_QUEUE_TYPE_SET.has(normalizedType) ? _scrambleQueues[normalizedType] : [];
}

function persistScrambleQueues() {
    const queuesToSave = {};

    SCRAMBLE_QUEUE_TYPES.forEach((type) => {
        queuesToSave[type] = getScrambleQueue(type).slice(0, SCRAMBLE_QUEUE_MAX);
    });

    save(SCRAMBLE_QUEUES_STORAGE_KEY, queuesToSave);
    save(LEGACY_SCRAMBLE_QUEUE_STORAGE_KEY, queuesToSave['333']);
}

function persistScrambleType() {
    save(SCRAMBLE_TYPE_STORAGE_KEY, _scrambleType);
}

// ──── Local Self-Hosted Web Worker Scrambler Engine (Fast + Dedicated Heavy Pools) ────

const FAST_WORKER_REQUEST_TIMEOUT_MS = 20000;
const HEAVY_WORKER_REQUEST_TIMEOUT_MS = 60000;

function getWorkerPoolKey(type) {
    return HEAVY_WORKER_SCRAMBLE_TYPES.has(sanitizeScrambleType(type)) ? 'heavy' : 'fast';
}

function terminateScrambleWorker(poolKey, error = null) {
    const worker = _scrambleWorkers[poolKey];
    _scrambleWorkers[poolKey] = null;
    if (poolKey === 'heavy') {
        _warmedHeavyTypes.clear();
    }
    if (worker) {
        try {
            worker.terminate?.();
        } catch (_err) {
            /* Ignore worker termination failures */
        }
    }

    const pendingMap = _workerPendingRequests[poolKey];
    const pending = Array.from(pendingMap.values());
    pendingMap.clear();

    if (error) {
        pending.forEach((entry) => {
            entry.cleanup?.();
            entry.reject(error);
        });
    }
}

function createWorkerMessageHandler(poolKey, worker) {
    return (event) => {
        if (_scrambleWorkers[poolKey] !== worker) return;
        const data = event.data || {};
        const pendingMap = _workerPendingRequests[poolKey];
        const entry = pendingMap.get(data.id);
        if (!entry) return;

        if (data.progress) {
            entry.resetTimeout?.();
            if (typeof entry.onProgress === 'function') {
                entry.onProgress(data.progress);
            }
            return;
        }

        pendingMap.delete(data.id);
        entry.cleanup?.();

        if (data.ok) {
            if (poolKey === 'heavy' && entry.type) {
                _warmedHeavyTypes.add(entry.type);
            }
            entry.resolve(data);
        } else {
            entry.reject(new Error(data.error || 'Scramble worker error.'));
        }
    };
}

function createWorkerErrorHandler(poolKey, worker) {
    return (event) => {
        if (_scrambleWorkers[poolKey] !== worker) return;
        const message = event?.message || 'Scramble worker crashed.';
        terminateScrambleWorker(poolKey, new Error(message));
    };
}

function getOrCreateScrambleWorker(poolKey = 'fast') {
    const normalizedPool = poolKey === 'heavy' ? 'heavy' : 'fast';
    if (_scrambleWorkers[normalizedPool]) return _scrambleWorkers[normalizedPool];

    if (typeof Worker !== 'function') {
        throw new Error('Web Workers are unavailable in this runtime.');
    }

    // Adopt early pre-warmed worker started from index.html if it matches this pool
    let worker;
    if (
        typeof window !== 'undefined'
        && window.__ukraScrambleWorker instanceof Worker
        && (window.__ukraScrambleWorkerKind || 'fast') === normalizedPool
    ) {
        worker = window.__ukraScrambleWorker;
        delete window.__ukraScrambleWorker;
        delete window.__ukraScrambleWorkerKind;
    } else {
        worker = new Worker(SCRAMBLE_WORKER_URL);
    }

    _scrambleWorkers[normalizedPool] = worker;
    worker.addEventListener('message', createWorkerMessageHandler(normalizedPool, worker));
    const errorHandler = createWorkerErrorHandler(normalizedPool, worker);
    worker.addEventListener('error', errorHandler);
    worker.addEventListener('messageerror', errorHandler);
    return worker;
}

function postWorkerRequest(payload, { signal = null, onProgress = null, timeoutMs = null } = {}) {
    throwIfBatchGenerationAborted(signal);
    const poolKey = getWorkerPoolKey(payload.type);
    const worker = getOrCreateScrambleWorker(poolKey);
    const pendingMap = _workerPendingRequests[poolKey];
    const id = ++_workerRequestId;
    const effectiveTimeoutMs = Number.isFinite(timeoutMs) && timeoutMs > 0
        ? timeoutMs
        : (poolKey === 'heavy' ? HEAVY_WORKER_REQUEST_TIMEOUT_MS : FAST_WORKER_REQUEST_TIMEOUT_MS);

    return new Promise((resolve, reject) => {
        let timeoutId = null;

        const clearRequestTimeout = () => {
            if (timeoutId != null) {
                clearTimeout(timeoutId);
                timeoutId = null;
            }
        };

        const handleAbort = () => {
            pendingMap.delete(id);
            cleanup();
            try {
                worker.postMessage({ action: 'cancel', id });
            } catch (_err) {
                /* Ignore if worker already terminated */
            }
            reject(createAbortError());
        };

        const cleanup = () => {
            clearRequestTimeout();
            if (signal) {
                signal.removeEventListener('abort', handleAbort);
            }
        };

        const armTimeout = () => {
            clearRequestTimeout();
            timeoutId = setTimeout(() => {
                timeoutId = null;
                if (!pendingMap.has(id) || _scrambleWorkers[poolKey] !== worker) return;
                terminateScrambleWorker(poolKey, new Error('Scramble worker timed out.'));
            }, effectiveTimeoutMs);
            timeoutId?.unref?.();
        };

        if (signal) {
            signal.addEventListener('abort', handleAbort, { once: true });
        }

        armTimeout();
        pendingMap.set(id, {
            resolve,
            reject,
            onProgress,
            cleanup,
            resetTimeout: armTimeout,
            type: sanitizeScrambleType(payload.type),
        });

        try {
            worker.postMessage({ ...payload, id });
        } catch (error) {
            pendingMap.delete(id);
            cleanup();
            reject(error);
        }
    });
}

async function createWorkerScramble(type, caseIndex = null) {
    const normalizedType = sanitizeScrambleType(type);
    if (normalizedType === '444' && _background444Promise) {
        const inFlight = _background444Promise;
        _background444Promise = null;
        try {
            const preCached = await inFlight;
            if (preCached) return preCached;
        } catch (_err) {
            /* Fall through to fresh request */
        }
    }
    const response = await postWorkerRequest({ action: 'generate', type: normalizedType, ...(caseIndex != null ? { caseIndex } : {}) });
    return normalizeGeneratedScrambleForType(normalizedType, response.scramble);
}

async function createWorkerScrambleBatch(type, count, { signal = null, onProgress = null, useCaseSelection = false } = {}) {
    const trainerId = SCRAMBLE_TYPE_TRAINERS[type];
    const allowedIds = trainerId ? (useCaseSelection ? getTrainerCaseSelection(trainerId) : TRAINER_CASE_IDS[trainerId]) : null;
    const caseIndices = allowedIds ? Array.from({ length: count }, () => getWorkerTrainerCase(type, pickTrainerCaseId(allowedIds)).caseIndex) : null;
    const response = await postWorkerRequest(
        { action: 'generateBatch', type, count, ...(caseIndices ? { caseIndices } : {}) },
        {
            signal,
            onProgress: ({ completed, total }) => reportBatchGenerationProgress(onProgress, completed, total),
        },
    );
    throwIfBatchGenerationAborted(signal);
    const rawList = Array.isArray(response.scrambles) ? response.scrambles : [];
    return rawList.map((scramble) => normalizeGeneratedScrambleForType(type, scramble));
}

async function loadSubsetScramblers() {
    if (!_subsetScramblersPromise) {
        _subsetScramblersPromise = import(`./subset-scramblers.js?v=${ASSET_VERSION}`).catch((error) => {
            _subsetScramblersPromise = null;
            throw error;
        });
    }
    return _subsetScramblersPromise;
}

async function loadOllCasesModule() {
    if (!_ollCasesPromise) {
        _ollCasesPromise = import(`./oll-cases.js?v=${ASSET_VERSION}`).catch((error) => {
            _ollCasesPromise = null;
            throw error;
        });
    }
    return _ollCasesPromise;
}

async function loadPllCasesModule() {
    if (!_pllCasesPromise) {
        _pllCasesPromise = import(`./pll-cases.js?v=${ASSET_VERSION}`).catch((error) => {
            _pllCasesPromise = null;
            throw error;
        });
    }
    return _pllCasesPromise;
}

// ──── Scramble Queue Management ────

function takeQueuedScramble(type) {
    const queue = getScrambleQueue(type);
    if (queue.length === 0) return null;

    const scramble = queue.shift();
    persistScrambleQueues();
    scheduleQueueFill(type);
    return scramble;
}

async function fillScrambleQueue(type) {
    const normalizedType = sanitizeScrambleType(type);
    if (!SCRAMBLE_QUEUE_TYPE_SET.has(normalizedType)) return null;

    const existingPromise = _queueFillPromises.get(normalizedType);
    if (existingPromise) return existingPromise;

    const caseSelectionRevision = _caseSelectionRevisions[normalizedType];
    const fillPromise = (async () => {
        try {
            const queue = getScrambleQueue(normalizedType);
            while (queue.length < SCRAMBLE_QUEUE_TARGET && normalizedType === _scrambleType) {
                const scramble = await createScrambleForType(normalizedType);
                if (caseSelectionRevision != null
                    && caseSelectionRevision !== _caseSelectionRevisions[normalizedType]) return;
                queue.push(scramble);
                persistScrambleQueues();
                if (queue.length < SCRAMBLE_QUEUE_TARGET && normalizedType === _scrambleType) {
                    await yieldQueueFillTurn(normalizedType);
                }
            }
        } catch (e) {
            console.error(`Failed to prefill ${normalizedType} scramble queue:`, e);
        } finally {
            _queueFillPromises.delete(normalizedType);
            if (caseSelectionRevision != null
                && caseSelectionRevision !== _caseSelectionRevisions[normalizedType]
                && _scrambleType === normalizedType) {
                scheduleQueueFill(normalizedType);
            }
        }
    })();

    _queueFillPromises.set(normalizedType, fillPromise);
    return fillPromise;
}

function scheduleQueueFill(type = _scrambleType) {
    const normalizedType = sanitizeScrambleType(type);
    if (!SCRAMBLE_QUEUE_TYPE_SET.has(normalizedType)) return;

    if (
        getScrambleQueue(normalizedType).length >= SCRAMBLE_QUEUE_TARGET
        || _queueFillPromises.has(normalizedType)
        || _queueFillScheduled.has(normalizedType)
    ) {
        return;
    }

    const run = () => {
        _queueFillScheduled.delete(normalizedType);

        if (
            normalizedType !== _scrambleType
            || getScrambleQueue(normalizedType).length >= SCRAMBLE_QUEUE_TARGET
            || _queueFillPromises.has(normalizedType)
        ) {
            return;
        }

        void fillScrambleQueue(normalizedType);
    };

    const shouldDefer = DEFERRED_QUEUE_FILL_TYPES.has(normalizedType);
    if (!shouldDefer) {
        run();
        return;
    }

    _queueFillScheduled.add(normalizedType);
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(run, { timeout: 600 });
        return;
    }

    window.setTimeout(run, 60);
}

function yieldQueueFillTurn(type) {
    if (!DEFERRED_QUEUE_FILL_TYPES.has(type)) {
        return Promise.resolve();
    }

    return new Promise((resolve) => {
        if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
            window.requestIdleCallback(() => resolve(), { timeout: 120 });
            return;
        }

        window.setTimeout(resolve, 0);
    });
}

function yieldBatchGenerationTurn() {
    return new Promise((resolve) => {
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
            window.requestAnimationFrame(() => resolve());
            return;
        }

        window.setTimeout(resolve, 0);
    });
}

function scheduleBootstrapQueueFill(type = _scrambleType) {
    const normalizedType = sanitizeScrambleType(type);
    if (!SCRAMBLE_QUEUE_TYPE_SET.has(normalizedType) || _bootstrapQueueFillScheduled.has(normalizedType)) return;

    _bootstrapQueueFillScheduled.add(normalizedType);

    const run = () => {
        const flush = () => {
            _bootstrapQueueFillScheduled.delete(normalizedType);
            scheduleQueueFill(normalizedType);
        };

        if (DEFERRED_QUEUE_FILL_TYPES.has(normalizedType) && typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
            window.requestIdleCallback(flush, { timeout: 1400 });
            return;
        }

        flush();
    };

    if (DEFERRED_QUEUE_FILL_TYPES.has(normalizedType)) {
        window.setTimeout(run, SUBSET_BOOTSTRAP_QUEUE_FILL_DELAY_MS);
        return;
    }

    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(run, { timeout: 800 });
        return;
    }

    window.setTimeout(run, 150);
}

async function generateNextScrambleForType(type) {
    const normalizedType = sanitizeScrambleType(type);
    const cachedScramble = takeQueuedScramble(normalizedType);
    if (cachedScramble) {
        return cachedScramble;
    }

    const scramble = await createScrambleForType(normalizedType);
    scheduleQueueFill(normalizedType);
    return scramble;
}

async function createScrambleForType(type, { ignoreCaseSelection = false } = {}) {
    const normalizedType = sanitizeScrambleType(type);
    if (normalizedType === 'll') {
        const { createOllCaseScramble } = await loadOllCasesModule();
        return createOllCaseScramble(ignoreCaseSelection ? OLL_CASE_IDS : _ollCaseSelection);
    }
    if (normalizedType === 'pll') {
        const { createPllCaseScramble } = await loadPllCasesModule();
        return createPllCaseScramble(ignoreCaseSelection ? PLL_CASE_IDS : _pllCaseSelection);
    }
    if (normalizedType === 'cmll' || normalizedType === 'zbll') {
        const allowedIds = ignoreCaseSelection ? TRAINER_CASE_IDS[normalizedType] : getTrainerCaseSelection(normalizedType);
        const caseId = pickTrainerCaseId(allowedIds);
        const { caseIndex } = getWorkerTrainerCase(normalizedType, caseId);
        return { text: await createWorkerScramble(normalizedType, caseIndex), caseId };
    }
    if (WORKER_SCRAMBLE_TYPES.has(normalizedType)) {
        return createWorkerScramble(normalizedType);
    }
    if (CUSTOM_SUBSET_SCRAMBLE_TYPES.has(normalizedType)) {
        const { createSubsetScramble } = await loadSubsetScramblers();
        return createSubsetScramble(normalizedType);
    }
    throw new Error(`Unsupported scramble type: ${type}`);
}

function getActiveScrambleEntry() {
    return _isViewingPrev ? _prevScramble : _currentScramble;
}

function resetScrambleHistory() {
    _currentScramble = null;
    _prevScramble = null;
    _isViewingPrev = false;
}

function pushScrambleEntry(entry) {
    // History follows the scramble being used, including repeated attempts.
    _prevScramble = getActiveScrambleEntry();
    _currentScramble = entry;
    _isViewingPrev = false;
}

function pushNewScramble(scrambleValue, type = _scrambleType, isManual = false) {
    const entryType = sanitizeScrambleType(type);
    const normalizedEntry = isManual
        ? { text: String(scrambleValue ?? ''), caseId: null }
        : normalizeGeneratedScrambleEntryForType(entryType, scrambleValue);

    pushScrambleEntry({
        text: getGeneratedScrambleText(normalizedEntry),
        caseId: normalizedEntry && typeof normalizedEntry === 'object' ? normalizedEntry.caseId : null,
        isManual,
        type: entryType,
    });
}

export function getSelectedScrambleType() {
    return _scrambleType;
}

export function getCurrentScrambleType() {
    return getActiveScrambleEntry()?.type ?? _scrambleType;
}

export function setScrambleType(type) {
    const nextType = sanitizeScrambleType(type);
    if (nextType === _scrambleType) return false;

    _scrambleRequestRevision += 1;
    _scrambleType = nextType;
    persistScrambleType();
    resetScrambleHistory();
    return true;
}

export function getPllCaseSelection() {
    return [..._pllCaseSelection];
}

export function setPllCaseSelection(caseIds) {
    const nextSelection = sanitizePllCaseSelection(caseIds);
    if (nextSelection.length === _pllCaseSelection.length
        && nextSelection.every((caseId, index) => caseId === _pllCaseSelection[index])) {
        return false;
    }

    _pllCaseSelection = nextSelection;
    if (_scrambleType === 'pll') _scrambleRequestRevision += 1;
    _caseSelectionRevisions.pll += 1;
    save(PLL_CASE_SELECTION_STORAGE_KEY, _pllCaseSelection);
    getScrambleQueue('pll').length = 0;
    persistScrambleQueues();
    if (_scrambleType === 'pll') scheduleQueueFill('pll');
    return true;
}

export function getOllCaseSelection() {
    return [..._ollCaseSelection];
}

export function setOllCaseSelection(caseIds) {
    const nextSelection = sanitizeOllCaseSelection(caseIds);
    if (nextSelection.length === _ollCaseSelection.length
        && nextSelection.every((caseId, index) => caseId === _ollCaseSelection[index])) {
        return false;
    }

    _ollCaseSelection = nextSelection;
    if (_scrambleType === 'll') _scrambleRequestRevision += 1;
    _caseSelectionRevisions.ll += 1;
    save(OLL_CASE_SELECTION_STORAGE_KEY, _ollCaseSelection);
    getScrambleQueue('ll').length = 0;
    persistScrambleQueues();
    if (_scrambleType === 'll') scheduleQueueFill('ll');
    return true;
}

export function getTrainerCaseSelection(trainerId) {
    if (trainerId === 'oll') return getOllCaseSelection();
    if (trainerId === 'pll') return getPllCaseSelection();
    return [...(_workerTrainerSelections[trainerId] || [])];
}

export function setTrainerCaseSelection(trainerId, caseIds) {
    if (trainerId === 'oll') return setOllCaseSelection(caseIds);
    if (trainerId === 'pll') return setPllCaseSelection(caseIds);
    const next = sanitizeTrainerCaseSelection(trainerId, caseIds);
    const previous = _workerTrainerSelections[trainerId];
    if (next.length === previous.length && next.every((id, index) => id === previous[index])) return false;
    _workerTrainerSelections[trainerId] = next;
    const type = TRAINER_SCRAMBLE_TYPES[trainerId];
    if (_scrambleType === type) _scrambleRequestRevision += 1;
    _caseSelectionRevisions[type] += 1;
    save(`${trainerId}CaseSelection`, next);
    getScrambleQueue(type).length = 0;
    persistScrambleQueues();
    if (_scrambleType === type) scheduleQueueFill(type);
    return true;
}

export async function getScramble() {
    const type = _scrambleType;
    const requestRevision = ++_scrambleRequestRevision;
    let scramble;
    try {
        scramble = await generateNextScrambleForType(type);
    } catch (error) {
        if (requestRevision !== _scrambleRequestRevision || type !== _scrambleType) return null;
        throw error;
    }
    if (requestRevision !== _scrambleRequestRevision || type !== _scrambleType) return null;
    pushNewScramble(scramble, type, false);
    return _currentScramble?.text ?? '';
}

export async function generateScrambleForType(type, { ignoreCaseSelection = false } = {}) {
    if (ignoreCaseSelection) {
        return getGeneratedScrambleText(await createScrambleForType(type, { ignoreCaseSelection: true }));
    }
    return getGeneratedScrambleText(await generateNextScrambleForType(type));
}

async function createCustomSubsetScrambleBatch(type, count, { signal = null, onProgress = null } = {}) {
    const { createSubsetScramble } = await loadSubsetScramblers();
    const scrambles = [];

    while (scrambles.length < count) {
        throwIfBatchGenerationAborted(signal);
        const batchSize = Math.min(CUSTOM_BATCH_SIZE, count - scrambles.length);
        for (let index = 0; index < batchSize; index += 1) {
            scrambles.push(createSubsetScramble(type));
        }

        throwIfBatchGenerationAborted(signal);
        reportBatchGenerationProgress(onProgress, scrambles.length, count);

        if (scrambles.length < count) {
            await yieldBatchGenerationTurn();
        }
    }

    return scrambles;
}

async function createCaseTrainerScrambleBatch(type, count, {
    signal = null,
    onProgress = null,
    useCaseSelection = false,
} = {}) {
    const scrambles = [];
    const allowedCaseIds = type === 'll'
        ? (useCaseSelection ? _ollCaseSelection : OLL_CASE_IDS)
        : (useCaseSelection ? _pllCaseSelection : PLL_CASE_IDS);
    const { createOllCaseScramble, createPllCaseScramble } = type === 'll'
        ? await loadOllCasesModule()
        : await loadPllCasesModule();

    while (scrambles.length < count) {
        throwIfBatchGenerationAborted(signal);
        const batchSize = Math.min(CUSTOM_BATCH_SIZE, count - scrambles.length);
        for (let index = 0; index < batchSize; index += 1) {
            scrambles.push(type === 'll'
                ? createOllCaseScramble(allowedCaseIds).text
                : createPllCaseScramble(allowedCaseIds).text);
        }

        throwIfBatchGenerationAborted(signal);
        reportBatchGenerationProgress(onProgress, scrambles.length, count);
        if (scrambles.length < count) await yieldBatchGenerationTurn();
    }

    return scrambles;
}

export async function generateScrambleBatchForType(type, count, {
    signal = null,
    onProgress = null,
    useCaseSelection = false,
} = {}) {
    const normalizedType = typeof type === 'string' ? type.trim().toLowerCase() : '';
    const total = Math.max(0, Math.min(999, Number.parseInt(count, 10) || 0));

    if (!SCRAMBLE_TYPE_SET.has(normalizedType)) {
        throw new Error(`Unsupported scramble type: ${type}`);
    }

    if (total === 0) {
        return [];
    }

    reportBatchGenerationProgress(onProgress, 0, total);

    if (normalizedType === 'll' || normalizedType === 'pll') {
        return createCaseTrainerScrambleBatch(normalizedType, total, { signal, onProgress, useCaseSelection });
    }

    if (WORKER_SCRAMBLE_TYPES.has(normalizedType)) {
        return createWorkerScrambleBatch(normalizedType, total, { signal, onProgress, useCaseSelection });
    }

    if (CUSTOM_SUBSET_SCRAMBLE_TYPES.has(normalizedType)) {
        return createCustomSubsetScrambleBatch(normalizedType, total, { signal, onProgress });
    }

    throw new Error(`Unsupported scramble type: ${type}`);
}

export function getPrevScramble() {
    if (_prevScramble && !_isViewingPrev) {
        _isViewingPrev = true;
        return _prevScramble.text;
    }
    return null;
}

export function hasPrevScramble() {
    return _prevScramble !== null && !_isViewingPrev;
}

export function isViewingPreviousScramble() {
    return _isViewingPrev;
}

export async function getNextScramble() {
    if (_isViewingPrev && _currentScramble) {
        _isViewingPrev = false;
        return _currentScramble.text;
    }
    return getScramble();
}

export function getCurrentScramble() {
    return getActiveScrambleEntry()?.text ?? '';
}

export function getSolveScrambleType(solve, preferredType = '333') {
    const recordedType = normalizeSolveScrambleType(solve?.scrambleType);
    if (recordedType) return recordedType;
    const trainerType = TRAINER_SCRAMBLE_TYPES[solve?.trainerCase?.trainerId];
    if (typeof trainerType === 'string') return trainerType;
    return inferScrambleType(solve?.scramble, preferredType);
}

export function retrySolveScramble(solve, type = getSolveScrambleType(solve)) {
    if (!SCRAMBLE_TYPE_SET.has(type) || !String(solve?.scramble ?? '').trim()) return false;
    setScrambleType(type);
    _scrambleRequestRevision += 1;
    const trainerId = SCRAMBLE_TYPE_TRAINERS[type];
    const caseId = trainerId && solve.trainerCase?.trainerId === trainerId && isTrainerCaseId(trainerId, solve.trainerCase.caseId)
        ? solve.trainerCase.caseId : null;
    // Imported trainer scrambles may have no case ID. Retry the original text
    // directly instead of passing it through generated-scramble normalization.
    // A typed time also sets solve.isManual. Valid trainer metadata identifies
    // a generated scramble even when its original time was entered manually.
    pushScrambleEntry({ text: solve.scramble, caseId, type, isManual: Boolean(solve.isManual) && !caseId });
    return true;
}

export function setCurrentScramble(scrambleStr) {
    _scrambleRequestRevision += 1;
    const nextText = String(scrambleStr ?? '');
    const active = getActiveScrambleEntry();
    const entryType = active?.type ?? _scrambleType;

    if (_isViewingPrev) {
        pushNewScramble(nextText, entryType, true);
    } else if (_currentScramble) {
        _currentScramble.text = nextText;
        _currentScramble.caseId = null;
        _currentScramble.isManual = true;
        _currentScramble.type = entryType;
    } else {
        pushNewScramble(nextText, entryType, true);
    }
}

export function getCurrentTrainerCase() {
    const active = getActiveScrambleEntry();
    if (!active?.caseId || active.isManual) return null;
    const trainerId = SCRAMBLE_TYPE_TRAINERS[active.type];
    if (trainerId) return { trainerId, caseId: active.caseId };
    return null;
}

export function isCurrentScrambleManual() {
    const active = getActiveScrambleEntry();
    return active ? active.isManual : false;
}

export function isScrambleTypeInitializingSolver(type = _scrambleType) {
    const normalizedType = sanitizeScrambleType(type);
    return HEAVY_WORKER_SCRAMBLE_TYPES.has(normalizedType)
        && !_warmedHeavyTypes.has(normalizedType)
        && getScrambleQueue(normalizedType).length === 0;
}

function scheduleBackground444PreCache() {
    if (_background444PreCacheScheduled) return;
    if (typeof Worker !== 'function' || typeof window === 'undefined') return;
    if (getScrambleQueue('444').length > 0) return;

    _background444PreCacheScheduled = true;

    const run = () => {
        if (
            getScrambleQueue('444').length > 0
            || _queueFillPromises.has('444')
            || _scrambleType === '444'
            || _background444Promise
        ) {
            return;
        }

        if (typeof document !== 'undefined' && document.body?.classList?.contains('solving')) {
            window.setTimeout(scheduleRun, 1500);
            return;
        }

        const requestPromise = postWorkerRequest({ action: 'generate', type: '444' })
            .then((response) => normalizeGeneratedScrambleForType('444', response.scramble))
            .catch(() => null);

        _background444Promise = requestPromise;

        void requestPromise.then((scramble) => {
            const wasConsumed = _background444Promise !== requestPromise;
            if (!wasConsumed) {
                _background444Promise = null;
            }
            if (!wasConsumed && scramble && getScrambleQueue('444').length === 0) {
                getScrambleQueue('444').push(scramble);
                persistScrambleQueues();
            }
            // Release the heavy worker's pruning tables once the scramble is cached if the user isn't on a heavy event
            if (
                !HEAVY_WORKER_SCRAMBLE_TYPES.has(_scrambleType)
                && _workerPendingRequests.heavy.size === 0
            ) {
                terminateScrambleWorker('heavy');
            }
        });
    };

    const scheduleRun = () => {
        if (typeof window.requestIdleCallback === 'function') {
            window.requestIdleCallback(run, { timeout: 2500 });
            return;
        }
        run();
    };

    window.setTimeout(scheduleRun, BACKGROUND_444_PRECACHE_DELAY_MS);
}

export function preloadScrambleEngines(type = _scrambleType, { preCache444 = false } = {}) {
    const normalizedType = sanitizeScrambleType(type);
    if (typeof Worker !== 'function') {
        return Promise.resolve();
    }

    if (WORKER_SCRAMBLE_TYPES.has(normalizedType)) {
        try {
            const poolKey = getWorkerPoolKey(normalizedType);
            const worker = getOrCreateScrambleWorker(poolKey);
            if (getScrambleQueue(normalizedType).length === 0) {
                worker.postMessage({ action: 'prewarm', type: normalizedType });
            }
        } catch (error) {
            console.warn('Unable to preload scramble worker during startup.', error);
        }
    }

    if (preCache444) {
        scheduleBackground444PreCache();
    }
    return Promise.resolve();
}

function bootstrapInitialScrambleFromCache() {
    const queue = getScrambleQueue(_scrambleType);
    if (queue.length === 0) {
        return;
    }

    const cachedScramble = queue.shift();
    persistScrambleQueues();
    pushNewScramble(cachedScramble, _scrambleType, false);
    scheduleBootstrapQueueFill(_scrambleType);
}

bootstrapInitialScrambleFromCache();
