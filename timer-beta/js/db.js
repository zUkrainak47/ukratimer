import { isTrainerId } from '../src/domain/trainers.ts';
const DB_NAME = 'UkraTimerDB';
const DB_VERSION = 2;
const STORAGE_PREFIX = 'cubetimer_';
const LOCAL_STORAGE_MIGRATION_SKIPPED_KEY = STORAGE_PREFIX + 'sessions_migration_skipped_v2';
const DB_V2_READY_KEY = STORAGE_PREFIX + 'db_v2_ready';
const DAILY_STREAK_DAY_COUNTS_CACHE_KEY = STORAGE_PREFIX + 'dailyStreakDayCountsCache_v1';
export const SOLVE_CHUNK_SIZE = 512;

const DB_BLOCKED_UPGRADE_MESSAGE = 'UkraTimer needs to upgrade local storage, but another UkraTimer tab is still open. Close the other UkraTimer tabs, then reload this page.';
const CHUNK_ID_SEPARATOR = '\u0000';
const CHUNK_ID_WIDTH = 10;

let _db = null;
let _openDBPromise = null;
let _blockedUpgradeNotified = false;

function _sessionOrderValue(session) {
    return Number.isFinite(session?.order) ? session.order : Number.POSITIVE_INFINITY;
}

function _compareSessions(a, b) {
    const orderDiff = _sessionOrderValue(a) - _sessionOrderValue(b);
    if (orderDiff !== 0) return orderDiff;

    const createdAtA = Number.isFinite(a?.createdAt) ? a.createdAt : Number.POSITIVE_INFINITY;
    const createdAtB = Number.isFinite(b?.createdAt) ? b.createdAt : Number.POSITIVE_INFINITY;
    if (createdAtA !== createdAtB) return createdAtA - createdAtB;

    return String(a?.name || '').localeCompare(String(b?.name || ''));
}

function _normalizeSolveTimestamp(solve) {
    const timestamp = Number(solve?.timestamp);
    return Number.isFinite(timestamp) ? timestamp : 0;
}

function _compareSolvesByTimestamp(a, b) {
    const timeDiff = _normalizeSolveTimestamp(a) - _normalizeSolveTimestamp(b);
    if (timeDiff !== 0) return timeDiff;
    const idA = typeof a?.id === 'string' ? a.id : '';
    const idB = typeof b?.id === 'string' ? b.id : '';
    if (idA === idB) return 0;
    return idA < idB ? -1 : 1;
}

function _generateSolveId(usedIds = null) {
    let id = '';
    do {
        id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    } while (usedIds?.has(id));
    return id;
}

function _chunkId(sessionId, chunkIndex) {
    return `${sessionId}${CHUNK_ID_SEPARATOR}${String(chunkIndex).padStart(CHUNK_ID_WIDTH, '0')}`;
}

function _chunkRange(sessionId) {
    const prefix = `${sessionId}${CHUNK_ID_SEPARATOR}`;
    return IDBKeyRange.bound(prefix, `${prefix}\uffff`, false, false);
}

function _sanitizeChunkSolves(solves, sessionId) {
    return (Array.isArray(solves) ? solves : []).map((solve) => ({
        ...solve,
        sessionId,
        ...(Array.isArray(solve?.phaseSplits) ? { phaseSplits: [...solve.phaseSplits] } : {}),
    }));
}

function _sanitizeUniqueSolveForStorage(solve, sessionId, usedSolveIds) {
    const rawId = typeof solve?.id === 'string' ? solve.id : '';
    const id = rawId && !usedSolveIds.has(rawId)
        ? rawId
        : _generateSolveId(usedSolveIds);
    usedSolveIds.add(id);

    return {
        ...solve,
        id,
        sessionId,
        ...(Array.isArray(solve?.phaseSplits) ? { phaseSplits: [...solve.phaseSplits] } : {}),
    };
}

function _normalizeSolvesBySessionWithUniqueIds(sessions, solves) {
    const sessionIds = new Set(
        (Array.isArray(sessions) ? sessions : [])
            .map((session) => session?.id)
            .filter((id) => typeof id === 'string' && id),
    );
    const usedSolveIds = new Set();
    const solvesBySessionId = new Map();

    (Array.isArray(solves) ? solves : []).forEach((solve) => {
        const sessionId = typeof solve?.sessionId === 'string' && solve.sessionId ? solve.sessionId : '';
        if (!sessionId || !sessionIds.has(sessionId)) return;
        if (!solvesBySessionId.has(sessionId)) solvesBySessionId.set(sessionId, []);
        solvesBySessionId.get(sessionId).push(_sanitizeUniqueSolveForStorage(solve, sessionId, usedSolveIds));
    });

    return solvesBySessionId;
}

function _normalizeSessionIdList(value) {
    const source = value instanceof Set ? Array.from(value) : (Array.isArray(value) ? value : []);
    return source.filter((sessionId) => typeof sessionId === 'string' && sessionId);
}

function _buildSessionChunks(sessionId, solves, { sort = true } = {}) {
    const normalizedSolves = _sanitizeChunkSolves(solves, sessionId);
    if (sort) normalizedSolves.sort(_compareSolvesByTimestamp);

    const chunks = [];
    for (let start = 0; start < normalizedSolves.length; start += SOLVE_CHUNK_SIZE) {
        const chunkIndex = chunks.length;
        chunks.push({
            id: _chunkId(sessionId, chunkIndex),
            sessionId,
            chunkIndex,
            solves: normalizedSolves.slice(start, start + SOLVE_CHUNK_SIZE),
        });
    }
    return chunks;
}

function _flattenSessionChunkSolvesWithMeta(chunks, sessionId, { sort = true, clone = false, startChunkIndex = 0 } = {}) {
    if (!Array.isArray(chunks) || chunks.length === 0) {
        return { solves: [], storageChunksCanonical: true };
    }

    let totalCount = 0;
    let isDenseChunks = true;
    for (let c = 0; c < chunks.length; c += 1) {
        const chunk = chunks[c];
        const list = chunk?.solves;
        if (!Array.isArray(list)) {
            isDenseChunks = false;
            continue;
        }
        if (chunk.chunkIndex !== c + startChunkIndex) {
            isDenseChunks = false;
        }
        if (c < chunks.length - 1) {
            if (list.length !== SOLVE_CHUNK_SIZE) isDenseChunks = false;
        } else if (list.length === 0 || list.length > SOLVE_CHUNK_SIZE) {
            isDenseChunks = false;
        }
        totalCount += list.length;
    }
    if (totalCount === 0) {
        return { solves: [], storageChunksCanonical: chunks.length === 0 };
    }

    const solves = new Array(totalCount);
    let writeIndex = 0;
    let isSorted = true;
    let prevTimestamp = -Infinity;
    let prevId = '';

    for (let c = 0; c < chunks.length; c += 1) {
        const list = chunks[c]?.solves;
        if (!Array.isArray(list) || list.length === 0) continue;
        for (let i = 0; i < list.length; i += 1) {
            const raw = list[i];
            const solve = clone
                ? {
                    ...raw,
                    sessionId,
                    ...(Array.isArray(raw?.phaseSplits) ? { phaseSplits: [...raw.phaseSplits] } : {}),
                }
                : raw;
            if (!clone && solve && solve.sessionId !== sessionId) {
                solve.sessionId = sessionId;
            }
            solves[writeIndex++] = solve;

            if (isSorted) {
                const ts = _normalizeSolveTimestamp(solve);
                const id = typeof solve?.id === 'string' ? solve.id : '';
                if (ts < prevTimestamp || (ts === prevTimestamp && id < prevId)) {
                    isSorted = false;
                } else {
                    prevTimestamp = ts;
                    prevId = id;
                }
            }
        }
    }

    if (sort && !isSorted) {
        solves.sort(_compareSolvesByTimestamp);
    }
    return {
        solves,
        storageChunksCanonical: isSorted && isDenseChunks,
    };
}

function _flattenSessionChunkSolves(chunks, sessionId, options = {}) {
    return _flattenSessionChunkSolvesWithMeta(chunks, sessionId, options).solves;
}

function _getStorageRevision(session) {
    return Number.isFinite(session?.storageRevision)
        ? Math.max(0, Math.floor(session.storageRevision))
        : 0;
}

function _normalizeSessionForStorage(session, solveCount = null, {
    storageRevision = undefined,
    chunksCanonical = undefined,
} = {}) {
    const normalized = { ...(session || {}) };
    delete normalized.solves;
    delete normalized.solvesLoaded;
    delete normalized.solveById;
    delete normalized.solveIndexById;
    delete normalized.allTimestampsNonNegative;
    delete normalized.isSortedByTimestamp;
    delete normalized._filteredCache;
    delete normalized.storageChunksCanonical;
    if (Number.isFinite(solveCount)) {
        normalized.solveCount = Math.max(0, Math.floor(solveCount));
    } else if (Number.isFinite(normalized.solveCount)) {
        normalized.solveCount = Math.max(0, Math.floor(normalized.solveCount));
    }
    if (Number.isFinite(storageRevision)) {
        normalized.storageRevision = Math.max(0, Math.floor(storageRevision));
    } else {
        normalized.storageRevision = _getStorageRevision(normalized);
    }
    if (typeof chunksCanonical === 'boolean') {
        normalized.chunksCanonical = chunksCanonical;
    } else if (typeof normalized.chunksCanonical !== 'boolean') {
        delete normalized.chunksCanonical;
    }
    return normalized;
}

function _getStoreNames(db, names) {
    return names.filter((name) => db.objectStoreNames.contains(name));
}

async function _hasExistingIndexedAppData(db) {
    const storeNames = _getStoreNames(db, ['sessions', 'solveChunks', 'solves']);
    for (const storeName of storeNames) {
        if (await _countStore(db, storeName) > 0) return true;
    }
    return false;
}

function _dispatchStorageEvent(name, detail = {}) {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
    window.dispatchEvent(new CustomEvent(name, { detail }));
}

function _emitProgress(onProgress, snapshot) {
    if (typeof onProgress !== 'function') return;

    try {
        onProgress(snapshot);
    } catch (error) {
        console.warn('Storage progress callback failed:', error);
    }
}

function _notifyBlockedUpgrade() {
    if (_blockedUpgradeNotified) return;
    _blockedUpgradeNotified = true;
    console.warn(DB_BLOCKED_UPGRADE_MESSAGE);
    _dispatchStorageEvent('ukratimer:dbUpgradeBlocked', {
        databaseName: DB_NAME,
        version: DB_VERSION,
        message: DB_BLOCKED_UPGRADE_MESSAGE,
    });
}

function _attachDBLifecycleHandlers(db, onVersionChange = null) {
    db.onversionchange = () => {
        db.close();
        if (typeof onVersionChange === 'function') {
            onVersionChange();
        }
        if (_db === db) {
            _db = null;
            _openDBPromise = null;
        }
        console.warn('UkraTimer storage was closed because a newer app version requested a database upgrade.');
        _dispatchStorageEvent('ukratimer:dbVersionChange', {
            databaseName: DB_NAME,
            version: DB_VERSION,
        });
    };
}

/**
 * Open (or create/upgrade) the IndexedDB database.
 * On first run, migrates old localStorage/per-solve IndexedDB data into chunks.
 * Deduplicates concurrent calls and keeps `_db` unpublished until migrations finish.
 * @returns {Promise<IDBDatabase>}
 */
export async function openDB() {
    if (_db) return _db;
    if (_openDBPromise) return _openDBPromise;

    let closedDuringOpen = false;
    const currentOpenPromise = (async () => {
        const db = await new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, DB_VERSION);

            request.onupgradeneeded = (event) => {
                const upgradeDb = event.target.result;

                if (!upgradeDb.objectStoreNames.contains('sessions')) {
                    upgradeDb.createObjectStore('sessions', { keyPath: 'id' });
                }

                // Kept for legacy v1 migration only. New writes use solveChunks.
                if (!upgradeDb.objectStoreNames.contains('solves')) {
                    const solveStore = upgradeDb.createObjectStore('solves', { keyPath: 'id' });
                    solveStore.createIndex('sessionId', 'sessionId', { unique: false });
                }

                if (!upgradeDb.objectStoreNames.contains('solveChunks')) {
                    const chunkStore = upgradeDb.createObjectStore('solveChunks', { keyPath: 'id' });
                    chunkStore.createIndex('sessionId', 'sessionId', { unique: false });
                }
            };

            request.onblocked = _notifyBlockedUpgrade;
            request.onsuccess = (event) => {
                const openedDb = event.target.result;
                _attachDBLifecycleHandlers(openedDb, () => {
                    closedDuringOpen = true;
                    if (_openDBPromise === currentOpenPromise) {
                        _openDBPromise = null;
                    }
                });
                resolve(openedDb);
            };
            request.onerror = (event) => reject(event.target.error);
        });

        const hasLocalStorage = typeof localStorage !== 'undefined';
        const hasLegacyLocalSessions = hasLocalStorage && Boolean(localStorage.getItem(STORAGE_PREFIX + 'sessions'));
        const isAlreadyReady = hasLocalStorage && !hasLegacyLocalSessions && localStorage.getItem(DB_V2_READY_KEY) === '1';

        if (!isAlreadyReady) {
            if (hasLocalStorage) {
                await _migrateFromLocalStorage(db);
            }
            await _migrateLegacySolvesStore(db);
            await _backfillSessionSolveCounts(db);
            if (hasLocalStorage && !localStorage.getItem(STORAGE_PREFIX + 'sessions')) {
                try {
                    localStorage.setItem(DB_V2_READY_KEY, '1');
                } catch (_err) {
                    /* Ignore storage quota errors */
                }
            }
        }

        if (closedDuringOpen) {
            if (_openDBPromise === currentOpenPromise) {
                _openDBPromise = null;
            }
            throw new Error('UkraTimer storage was closed due to a database upgrade during startup.');
        }

        _db = db;
        return db;
    })().catch((error) => {
        if (_openDBPromise === currentOpenPromise) {
            _openDBPromise = null;
        }
        throw error;
    });

    _openDBPromise = currentOpenPromise;
    return currentOpenPromise;
}

// ──── Migration ────

async function _migrateFromLocalStorage(db) {
    if (typeof localStorage === 'undefined') return;
    const raw = localStorage.getItem(STORAGE_PREFIX + 'sessions');
    if (!raw) return;

    if (await _hasExistingIndexedAppData(db)) {
        if (localStorage.getItem(LOCAL_STORAGE_MIGRATION_SKIPPED_KEY) !== 'true') {
            console.warn('Skipping embedded localStorage migration because IndexedDB already contains timer data. Keeping localStorage sessions as a backup.');
            try {
                localStorage.setItem(LOCAL_STORAGE_MIGRATION_SKIPPED_KEY, 'true');
            } catch (_err) {
                /* Ignore storage quota errors */
            }
        }
        return;
    }

    try {
        localStorage.removeItem(LOCAL_STORAGE_MIGRATION_SKIPPED_KEY);
    } catch (_err) {
        /* Ignore storage errors */
    }

    let oldSessions;
    try {
        oldSessions = JSON.parse(raw);
    } catch (e) {
        console.warn('Failed to parse old sessions for migration:', e);
        return;
    }

    if (!Array.isArray(oldSessions) || oldSessions.length === 0) return;
    if (!oldSessions.some((session) => Array.isArray(session.solves))) return;

    const storeNames = _getStoreNames(db, ['sessions', 'solveChunks', 'solves']);
    const tx = db.transaction(storeNames, 'readwrite');
    const sessionStore = tx.objectStore('sessions');
    const chunkStore = tx.objectStore('solveChunks');
    const solveStore = tx.objectStoreNames.contains('solves') ? tx.objectStore('solves') : null;

    // Re-check inside the readwrite transaction to prevent another racing tab's data from being cleared.
    const existingCounts = await Promise.all(
        storeNames.map((storeName) => _requestToPromise(tx.objectStore(storeName).count())),
    );
    if (existingCounts.some((count) => count > 0)) {
        await _txComplete(tx);
        return;
    }

    console.log('Migrating embedded localStorage sessions to chunked IndexedDB...');

    sessionStore.clear();
    chunkStore.clear();
    solveStore?.clear();

    const usedSolveIds = new Set();
    oldSessions.forEach((session, index) => {
        const sessionId = typeof session?.id === 'string' && session.id ? session.id : `legacy-${index + 1}`;
        const solves = Array.isArray(session.solves) ? session.solves : [];
        const sanitizedSolves = solves.map((solve) => _sanitizeUniqueSolveForStorage(solve, sessionId, usedSolveIds));
        sessionStore.put(_normalizeSessionForStorage({
            id: sessionId,
            name: session.name,
            createdAt: session.createdAt,
            order: Number.isFinite(session.order) ? session.order : index,
            ...(typeof session.scrambleType === 'string' ? { scrambleType: session.scrambleType } : {}),
            ...(session.settings && typeof session.settings === 'object' ? { settings: session.settings } : {}),
        }, sanitizedSolves.length, { chunksCanonical: true }));
        _buildSessionChunks(sessionId, sanitizedSolves).forEach((chunk) => chunkStore.put(chunk));
    });

    await _txComplete(tx);
    try {
        localStorage.removeItem(STORAGE_PREFIX + 'sessions');
        localStorage.removeItem(LOCAL_STORAGE_MIGRATION_SKIPPED_KEY);
    } catch (_err) {
        /* Ignore storage errors */
    }
    console.log('Chunked localStorage migration complete.');
}

async function _migrateLegacySolvesStore(db) {
    if (!db.objectStoreNames.contains('solves') || !db.objectStoreNames.contains('solveChunks')) return;

    const existingChunkCount = await _countStore(db, 'solveChunks');
    if (existingChunkCount > 0) return;

    const legacySolveCount = await _countStore(db, 'solves');
    if (legacySolveCount === 0) return;

    const tx = db.transaction(['sessions', 'solves', 'solveChunks'], 'readwrite');
    const sessionStore = tx.objectStore('sessions');
    const solveStore = tx.objectStore('solves');
    const chunkStore = tx.objectStore('solveChunks');

    // Re-check inside the readwrite transaction so a concurrent tab cannot overwrite
    // migrated sessions with solveCount: 0 after the first tab clears the legacy solves store.
    const [txChunkCount, txSolveCount, sessions] = await Promise.all([
        _requestToPromise(chunkStore.count()),
        _requestToPromise(solveStore.count()),
        _requestToPromise(sessionStore.getAll()),
    ]);
    if (txChunkCount > 0 || txSolveCount === 0) {
        await _txComplete(tx);
        return;
    }

    console.log('Migrating per-solve IndexedDB records to chunked storage...');

    const solveIndex = solveStore.index('sessionId');

    for (const session of sessions) {
        const solves = await _getAllFromIndex(solveIndex, session.id);
        solves.sort(_compareSolvesByTimestamp);
        _buildSessionChunks(session.id, solves, { sort: false }).forEach((chunk) => chunkStore.put(chunk));
        sessionStore.put(_normalizeSessionForStorage(session, solves.length, { chunksCanonical: true }));
    }

    solveStore.clear();
    await _txComplete(tx);
    console.log('Chunked IndexedDB migration complete.');
}

async function _backfillSessionSolveCounts(db) {
    const sessions = await _getAll(db, 'sessions');
    const missingCountSessions = sessions.filter((session) => !Number.isFinite(session?.solveCount));
    if (missingCountSessions.length === 0) return;

    const tx = db.transaction(['sessions', 'solveChunks'], 'readwrite');
    const sessionStore = tx.objectStore('sessions');
    const chunkStore = tx.objectStore('solveChunks');

    for (const session of missingCountSessions) {
        const chunks = await _getChunksFromStore(chunkStore, session.id);
        const solveCount = chunks.reduce((count, chunk) => count + (Array.isArray(chunk.solves) ? chunk.solves.length : 0), 0);
        sessionStore.put(_normalizeSessionForStorage(session, solveCount));
    }

    await _txComplete(tx);
}

// ──── Sessions ────

export async function getAllSessions() {
    const db = await openDB();
    const sessions = await _getAll(db, 'sessions');
    sessions.sort(_compareSessions);
    return sessions;
}

/**
 * Load all session metadata and (optionally) the active session's solves
 * in a single readonly IndexedDB transaction for fast startup.
 * @param {string|null} preferredActiveSessionId
 * @returns {Promise<{ sessions: object[], activeSessionId: string|null, activeSolves: object[]|null }>}
 */
export async function loadBootstrapSessionData(preferredActiveSessionId = null) {
    const db = await openDB();
    const normalizedPreferredId = typeof preferredActiveSessionId === 'string' && preferredActiveSessionId
        ? preferredActiveSessionId
        : null;

    const tx = db.transaction(normalizedPreferredId ? ['sessions', 'solveChunks'] : ['sessions'], 'readonly');
    const sessionsPromise = _getAllFromStore(tx.objectStore('sessions'));
    const chunksPromise = normalizedPreferredId
        ? _getChunksFromStore(tx.objectStore('solveChunks'), normalizedPreferredId)
        : Promise.resolve(null);

    const [sessions, chunks] = await Promise.all([sessionsPromise, chunksPromise]);
    await _txComplete(tx);

    sessions.sort(_compareSessions);

    const matchedSession = normalizedPreferredId
        ? sessions.find((session) => session?.id === normalizedPreferredId)
        : null;

    if (!matchedSession) {
        return {
            sessions,
            activeSessionId: null,
            activeSolves: null,
            activeStorageChunksCanonical: true,
        };
    }

    const flattened = _flattenSessionChunkSolvesWithMeta(chunks, matchedSession.id);
    return {
        sessions,
        activeSessionId: matchedSession.id,
        activeSolves: flattened.solves,
        activeStorageChunksCanonical: flattened.storageChunksCanonical,
    };
}

export async function addSession(session) {
    const db = await openDB();
    const tx = db.transaction('sessions', 'readwrite');
    const solveCount = Number.isFinite(session?.solveCount) ? Math.max(0, Math.floor(session.solveCount)) : 0;
    tx.objectStore('sessions').put(_normalizeSessionForStorage(session, solveCount, {
        storageRevision: _getStorageRevision(session),
        chunksCanonical: solveCount === 0 ? true : undefined,
    }));
    return _txComplete(tx);
}

/** Save a recovery session and its solves atomically. */
export async function addSessionWithSolves(session, solves) {
    const db = await openDB();
    const tx = db.transaction(['sessions', 'solveChunks'], 'readwrite');
    const ordered = _sanitizeChunkSolves(solves, session.id).sort(_compareSolvesByTimestamp);
    tx.objectStore('sessions').put(_normalizeSessionForStorage(session, ordered.length, {
        storageRevision: 1,
        chunksCanonical: true,
    }));
    const chunkStore = tx.objectStore('solveChunks');
    _buildSessionChunks(session.id, ordered, { sort: false }).forEach((chunk) => chunkStore.put(chunk));
    await _txComplete(tx);
}

export async function updateSession(session) {
    const db = await openDB();
    const tx = db.transaction(_getStoreNames(db, ['sessions', 'solveChunks']), 'readwrite');
    const sessionStore = tx.objectStore('sessions');
    const existingSession = session?.id
        ? await _requestToPromise(sessionStore.get(session.id))
        : null;
    if (!existingSession) {
        await _txComplete(tx);
        return false;
    }
    let preservedSolveCount = null;

    if (Number.isFinite(existingSession?.solveCount)) {
        preservedSolveCount = existingSession.solveCount;
    } else if (session?.id && tx.objectStoreNames.contains('solveChunks')) {
        preservedSolveCount = await _countSolvesFromChunkStore(tx.objectStore('solveChunks'), session.id);
    }

    // Merge the caller's fields in the write transaction. An independent rename,
    // puzzle change or settings retry must not replay the rest of a stale record.
    const normalizedSession = _normalizeSessionForStorage({ ...existingSession, ...session }, null, {
        storageRevision: _getStorageRevision(existingSession),
        chunksCanonical: typeof existingSession?.chunksCanonical === 'boolean'
            ? existingSession.chunksCanonical
            : undefined,
    });
    delete normalizedSession.solveCount;
    if (Number.isFinite(preservedSolveCount)) {
        normalizedSession.solveCount = Math.max(0, Math.floor(preservedSolveCount));
    }

    sessionStore.put(normalizedSession);
    await _txComplete(tx);
    return true;
}

export async function deleteSession(sessionId, {
    createDefault = null, successor = null, expectedCount, expectedRevision,
} = {}) {
    const db = await openDB();
    const storeNames = _getStoreNames(db, ['sessions', 'solveChunks', 'solves']);
    const tx = db.transaction(storeNames, 'readwrite');
    const sessions = tx.objectStore('sessions');
    const source = await _requestToPromise(sessions.get(sessionId));
    if (!source) {
        await _txComplete(tx);
        return false;
    }
    // Regular clients can append without advancing the beta revision.
    const changed = async (row, count, revision) => {
        if (!row || (Number.isFinite(revision) && _getStorageRevision(row) !== revision)) return true;
        if (!Number.isFinite(count)) return false;
        const storedCount = Number.isFinite(row.solveCount)
            ? row.solveCount
            : await _countSolvesFromChunkStore(tx.objectStore('solveChunks'), row.id);
        return storedCount !== count;
    };
    const next = successor && await _requestToPromise(sessions.get(successor.id));
    if (await changed(source, expectedCount, expectedRevision)
        || (successor && await changed(next, successor.solveCount, successor.storageRevision))) {
        const error = new Error('The session or replacement session changed in another tab.');
        error.code = 'SESSION_CHANGED';
        throw error;
    }
    try {
        if (createDefault) {
            sessions.add(_normalizeSessionForStorage(createDefault, 0, {
                storageRevision: 0, chunksCanonical: true,
            }));
        }
        sessions.delete(sessionId);
        tx.objectStore('solveChunks').delete(_chunkRange(sessionId));

        if (tx.objectStoreNames.contains('solves')) {
            const solveStore = tx.objectStore('solves');
            const index = solveStore.index('sessionId');
            const cursorRequest = index.openCursor(IDBKeyRange.only(sessionId));
            cursorRequest.onsuccess = (event) => {
                const cursor = event.target.result;
                if (!cursor) return;
                cursor.delete();
                cursor.continue();
            };
        }
    } catch (error) {
        // A synchronous request setup error does not automatically abort IDB.
        tx.abort();
        throw error;
    }
    await _txComplete(tx);
    return true;
}

// ──── Solves ────

export async function getSolvesBySession(sessionId) {
    const db = await openDB();
    const tx = db.transaction('solveChunks', 'readonly');
    const chunks = await _getChunksFromStore(tx.objectStore('solveChunks'), sessionId);
    await _txComplete(tx);
    return _flattenSessionChunkSolves(chunks, sessionId);
}

async function _getSessionAndChunks(sessionId) {
    const db = await openDB();
    const tx = db.transaction(['sessions', 'solveChunks'], 'readonly');
    const sessionPromise = _requestToPromise(tx.objectStore('sessions').get(sessionId));
    const chunksPromise = _getChunksFromStore(tx.objectStore('solveChunks'), sessionId);
    const [session, chunks] = await Promise.all([sessionPromise, chunksPromise]);
    await _txComplete(tx);
    return { session, chunks };
}

export async function getSolvesBySessionWithMeta(sessionId) {
    const { session, chunks } = await _getSessionAndChunks(sessionId);
    const flattened = _flattenSessionChunkSolvesWithMeta(chunks, sessionId);
    return {
        sessionExists: Boolean(session),
        solves: flattened.solves,
        storageChunksCanonical: flattened.storageChunksCanonical,
        storageRevision: _getStorageRevision(session),
    };
}

export async function getLatestSolvesBySession(sessionId, limit = SOLVE_CHUNK_SIZE) {
    const db = await openDB();
    const safeLimit = Math.max(0, Math.floor(Number(limit)) || 0);
    if (safeLimit === 0) return [];

    const tx = db.transaction('solveChunks', 'readonly');
    const chunks = await _getChunksFromStore(tx.objectStore('solveChunks'), sessionId);
    await _txComplete(tx);

    return _flattenSessionChunkSolves(chunks, sessionId).slice(-safeLimit);
}

function _getSolveIdsFromChunks(chunks) {
    return chunks.flatMap((chunk) => (
        (Array.isArray(chunk.solves) ? chunk.solves : [])
            .map((solve) => solve?.id)
            .filter(Boolean)
    ));
}

export async function getSolveIdsBySession(sessionId) {
    const db = await openDB();
    const tx = db.transaction('solveChunks', 'readonly');
    const chunks = await _getChunksFromStore(tx.objectStore('solveChunks'), sessionId);
    await _txComplete(tx);
    return _getSolveIdsFromChunks(chunks);
}

export async function getSolveIdsBySessionWithMeta(sessionId) {
    const { session, chunks } = await _getSessionAndChunks(sessionId);
    return { solveIds: _getSolveIdsFromChunks(chunks), storageRevision: _getStorageRevision(session) };
}

export async function streamSolvesBySession(sessionId, callback) {
    if (typeof callback !== 'function') return;

    const db = await openDB();
    const tx = db.transaction('solveChunks', 'readonly');
    const request = tx.objectStore('solveChunks').openCursor(_chunkRange(sessionId));

    await new Promise((resolve, reject) => {
        request.onsuccess = (event) => {
            const cursor = event.target.result;
            if (!cursor) {
                resolve();
                return;
            }
            const chunk = cursor.value;
            callback(_sanitizeChunkSolves(chunk.solves, sessionId), chunk);
            cursor.continue();
        };
        request.onerror = (event) => reject(event.target.error);
    });

    await _txComplete(tx);
}

export async function getSolveCountBySession(sessionId) {
    const db = await openDB();
    const tx = db.transaction(['sessions', 'solveChunks'], 'readonly');
    const session = await _requestToPromise(tx.objectStore('sessions').get(sessionId));
    if (Number.isFinite(session?.solveCount)) {
        await _txComplete(tx);
        return Math.max(0, Math.floor(session.solveCount));
    }

    const chunks = await _getChunksFromStore(tx.objectStore('solveChunks'), sessionId);
    await _txComplete(tx);
    return chunks.reduce((count, chunk) => count + (Array.isArray(chunk.solves) ? chunk.solves.length : 0), 0);
}

export async function addSolve(solve) {
    const sessionId = typeof solve?.sessionId === 'string' && solve.sessionId ? solve.sessionId : '';
    if (!sessionId) return;

    const storedSolve = {
        ...solve,
        sessionId,
        ...(Array.isArray(solve.phaseSplits) ? { phaseSplits: [...solve.phaseSplits] } : {}),
    };

    const db = await openDB();
    const tx = db.transaction(['sessions', 'solveChunks'], 'readwrite');
    const sessionStore = tx.objectStore('sessions');
    const chunkStore = tx.objectStore('solveChunks');
    const session = await _requestToPromise(sessionStore.get(sessionId));
    if (!session) {
        await _txComplete(tx);
        return { storageRevision: null, rebuilt: false };
    }
    const hasStoredSolveCount = Number.isFinite(session?.solveCount);
    const currentCount = hasStoredSolveCount
        ? Math.max(0, Math.floor(session.solveCount))
        : await _countSolvesFromChunkStore(chunkStore, sessionId);
    const chunkIndex = Math.floor(currentCount / SOLVE_CHUNK_SIZE);
    const chunkId = _chunkId(sessionId, chunkIndex);
    const existingChunk = await _requestToPromise(chunkStore.get(chunkId));
    const chunk = existingChunk || {
        id: chunkId,
        sessionId,
        chunkIndex,
        solves: [],
    };

    chunk.solves = _sanitizeChunkSolves(chunk.solves, sessionId);
    const currentChunkOffset = currentCount % SOLVE_CHUNK_SIZE;
    let appendPositionMatchesStoredCount = false;
    if (existingChunk) {
        const lastInChunk = chunk.solves.length > 0 ? chunk.solves[chunk.solves.length - 1] : null;
        const orderOk = !lastInChunk || _compareSolvesByTimestamp(lastInChunk, storedSolve) <= 0;
        appendPositionMatchesStoredCount = orderOk
            && chunk.solves.length === currentChunkOffset
            && chunk.solves.length < SOLVE_CHUNK_SIZE;
    } else if (currentCount === 0) {
        appendPositionMatchesStoredCount = true;
    } else if (currentChunkOffset === 0 && chunkIndex > 0) {
        const previousChunk = await _requestToPromise(chunkStore.get(_chunkId(sessionId, chunkIndex - 1)));
        const prevSolves = _sanitizeChunkSolves(previousChunk?.solves, sessionId);
        const lastPrevSolve = prevSolves.length > 0 ? prevSolves[prevSolves.length - 1] : null;
        const orderOk = !lastPrevSolve || _compareSolvesByTimestamp(lastPrevSolve, storedSolve) <= 0;
        appendPositionMatchesStoredCount = orderOk && prevSolves.length === SOLVE_CHUNK_SIZE;
    }

    if (!appendPositionMatchesStoredCount) {
        const chunks = await _getChunksFromStore(chunkStore, sessionId);
        const rebuiltSolves = chunks.flatMap((entry) => _sanitizeChunkSolves(entry.solves, sessionId));
        rebuiltSolves.push(storedSolve);
        const result = await _writeSessionChunksFromIndexInTransaction(
            sessionStore,
            chunkStore,
            sessionId,
            rebuiltSolves,
            { startIndex: 0, sorted: false, allowPrefixReuse: false, existingSession: session },
        );
        await _txComplete(tx);
        return { storageRevision: result.storageRevision, rebuilt: true };
    }

    chunk.solves.push(storedSolve);
    chunkStore.put(chunk);

    const nextRevision = _getStorageRevision(session) + 1;
    if (session) {
        sessionStore.put(_normalizeSessionForStorage(session, currentCount + 1, {
            storageRevision: nextRevision,
            chunksCanonical: currentCount === 0 ? true : (typeof session.chunksCanonical === 'boolean' ? session.chunksCanonical : undefined),
        }));
    }

    await _txComplete(tx);
    return { storageRevision: nextRevision, rebuilt: false };
}

export async function updateSolve(solve, { solveIndex = null, changedFields = null } = {}) {
    const sessionId = typeof solve?.sessionId === 'string' && solve.sessionId ? solve.sessionId : '';
    if (!solve?.id || !sessionId) return { storageRevision: null };

    const storedSolve = {
        ...solve,
        sessionId,
        ...(Array.isArray(solve.phaseSplits) ? { phaseSplits: [...solve.phaseSplits] } : {}),
    };

    const db = await openDB();
    const tx = db.transaction(['sessions', 'solveChunks'], 'readwrite');
    const sessionStore = tx.objectStore('sessions');
    const chunkStore = tx.objectStore('solveChunks');
    let updated = false;
    const mergeUpdate = (existing) => {
        if (!Array.isArray(changedFields)) return storedSolve;
        const next = { ...existing };
        for (const field of changedFields) {
            if (field === 'penalty' || field === 'comment') next[field] = storedSolve[field];
        }
        return next;
    };

    // Fast O(1) single-chunk lookup when caller provides solveIndex
    if (Number.isInteger(solveIndex) && solveIndex >= 0) {
        const targetChunkId = _chunkId(sessionId, Math.floor(solveIndex / SOLVE_CHUNK_SIZE));
        const targetChunk = await _requestToPromise(chunkStore.get(targetChunkId));
        if (targetChunk && Array.isArray(targetChunk.solves)) {
            const expectedOffset = solveIndex % SOLVE_CHUNK_SIZE;
            const hitIndex = targetChunk.solves[expectedOffset]?.id === storedSolve.id
                ? expectedOffset
                : targetChunk.solves.findIndex((entry) => entry?.id === storedSolve.id);
            if (hitIndex !== -1) {
                targetChunk.solves[hitIndex] = mergeUpdate(targetChunk.solves[hitIndex]);
                chunkStore.put(targetChunk);
                updated = true;
            }
        }
    }

    if (!updated) {
        const chunks = await _getChunksFromStore(chunkStore, sessionId);

        for (const chunk of chunks) {
            const index = (Array.isArray(chunk.solves) ? chunk.solves : []).findIndex((entry) => entry?.id === storedSolve.id);
            if (index === -1) continue;
            chunk.solves[index] = mergeUpdate(chunk.solves[index]);
            chunkStore.put(chunk);
            updated = true;
            break;
        }
    }

    let nextRevision = null;
    if (updated) {
        const session = await _requestToPromise(sessionStore.get(sessionId));
        if (session) {
            nextRevision = _getStorageRevision(session) + 1;
            sessionStore.put(_normalizeSessionForStorage(session, null, {
                storageRevision: nextRevision,
                chunksCanonical: typeof session.chunksCanonical === 'boolean' ? session.chunksCanonical : undefined,
            }));
        }
    }

    await _txComplete(tx);
    return { storageRevision: nextRevision };
}

export async function updateSolves(solves, { onProgress = null, sourceSessionIds = null, sessionIds = null } = {}) {
    if (!Array.isArray(solves) || solves.length === 0) return;

    const updatesById = new Map(
        solves
            .filter((solve) => solve?.id && typeof solve.sessionId === 'string' && solve.sessionId)
            .map((solve) => {
                const sessionId = solve.sessionId;
                return [solve.id, {
                    ...solve,
                    sessionId,
                    ...(Array.isArray(solve.phaseSplits) ? { phaseSplits: [...solve.phaseSplits] } : {}),
                }];
            }),
    );
    if (updatesById.size === 0) return;

    const db = await openDB();
    const tx = db.transaction(['sessions', 'solveChunks'], 'readwrite');
    const sessionStore = tx.objectStore('sessions');
    const chunkStore = tx.objectStore('solveChunks');
    const explicitSessionIds = [
        ..._normalizeSessionIdList(sessionIds),
        ..._normalizeSessionIdList(sourceSessionIds),
    ];
    const useSessionScope = explicitSessionIds.length > 0;
    const requestedSessionIds = new Set(explicitSessionIds);
    if (useSessionScope) updatesById.forEach((solve) => requestedSessionIds.add(solve.sessionId));
    const allChunks = useSessionScope
        ? (await Promise.all(Array.from(requestedSessionIds, (sessionId) => _getChunksFromStore(chunkStore, sessionId)))).flat()
        : await _getAllFromStore(chunkStore);
    const touchedSessionIds = new Set();
    const nextSolvesBySession = new Map();
    const insertedUpdateIds = new Set();

    allChunks.sort((a, b) => String(a.id).localeCompare(String(b.id)));
    if (useSessionScope) {
        requestedSessionIds.forEach((sessionId) => {
            if (!nextSolvesBySession.has(sessionId)) nextSolvesBySession.set(sessionId, []);
        });
    }
    allChunks.forEach((chunk) => {
        const sessionId = chunk.sessionId;
        if (!nextSolvesBySession.has(sessionId)) nextSolvesBySession.set(sessionId, []);

        (Array.isArray(chunk.solves) ? chunk.solves : []).forEach((solve) => {
            const updated = updatesById.get(solve?.id);
            if (!updated) {
                nextSolvesBySession.get(sessionId).push(solve);
                return;
            }

            touchedSessionIds.add(sessionId);
            touchedSessionIds.add(updated.sessionId);
            if (!nextSolvesBySession.has(updated.sessionId)) nextSolvesBySession.set(updated.sessionId, []);
            if (!insertedUpdateIds.has(updated.id)) {
                nextSolvesBySession.get(updated.sessionId).push({
                    ...updated,
                    ...(Array.isArray(updated.phaseSplits) ? { phaseSplits: [...updated.phaseSplits] } : {}),
                });
                insertedUpdateIds.add(updated.id);
            }
        });
    });

    updatesById.forEach((solve) => {
        if (insertedUpdateIds.has(solve.id)) return;
        touchedSessionIds.add(solve.sessionId);
        if (!nextSolvesBySession.has(solve.sessionId)) nextSolvesBySession.set(solve.sessionId, []);
        nextSolvesBySession.get(solve.sessionId).push({
            ...solve,
            ...(Array.isArray(solve.phaseSplits) ? { phaseSplits: [...solve.phaseSplits] } : {}),
        });
    });

    const touchedSessionIdList = Array.from(touchedSessionIds);
    let completedSessions = 0;
    touchedSessionIdList.forEach((sessionId) => {
        if (!nextSolvesBySession.has(sessionId)) nextSolvesBySession.set(sessionId, []);
    });

    _emitProgress(onProgress, {
        completed: 0,
        total: updatesById.size,
    });

    for (const sessionId of touchedSessionIdList) {
        const nextSolves = nextSolvesBySession.get(sessionId) || [];
        await _replaceSessionChunksInTransaction(sessionStore, chunkStore, sessionId, nextSolves, {
            onProgress: ({ completedWork, totalWork }) => {
                const sessionRatio = totalWork > 0 ? completedWork / totalWork : 1;
                const completed = Math.min(
                    updatesById.size,
                    Math.round(updatesById.size * ((completedSessions + sessionRatio) / Math.max(1, touchedSessionIdList.length))),
                );
                _emitProgress(onProgress, {
                    completed,
                    total: updatesById.size,
                });
            },
        });
        completedSessions += 1;
    }

    _emitProgress(onProgress, {
        completed: updatesById.size,
        total: updatesById.size,
    });

    return _txComplete(tx);
}

export async function deleteSolve(solveId, options = {}) {
    return deleteSolves([solveId], options);
}

export async function deleteSolves(solveIds, { onProgress = null, sessionIds = null } = {}) {
    const idSet = new Set((Array.isArray(solveIds) ? solveIds : []).filter(Boolean));
    if (idSet.size === 0) return;

    const db = await openDB();
    const tx = db.transaction(['sessions', 'solveChunks'], 'readwrite');
    const sessionStore = tx.objectStore('sessions');
    const chunkStore = tx.objectStore('solveChunks');
    const scopedSessionIds = _normalizeSessionIdList(sessionIds);
    const allChunks = scopedSessionIds.length > 0
        ? (await Promise.all(scopedSessionIds.map((sessionId) => _getChunksFromStore(chunkStore, sessionId)))).flat()
        : await _getAllFromStore(chunkStore);
    const nextSolvesBySession = new Map();
    const touchedSessionIds = new Set();

    allChunks.sort((a, b) => String(a.id).localeCompare(String(b.id)));
    allChunks.forEach((chunk) => {
        const sessionId = chunk.sessionId;
        if (!nextSolvesBySession.has(sessionId)) nextSolvesBySession.set(sessionId, []);

        (Array.isArray(chunk.solves) ? chunk.solves : []).forEach((solve) => {
            if (idSet.has(solve?.id)) {
                touchedSessionIds.add(sessionId);
                return;
            }
            nextSolvesBySession.get(sessionId).push(solve);
        });
    });

    const touchedSessionIdList = Array.from(touchedSessionIds);
    let completedSessions = 0;

    _emitProgress(onProgress, {
        completed: 0,
        total: idSet.size,
    });

    for (const sessionId of touchedSessionIdList) {
        await _replaceSessionChunksInTransaction(sessionStore, chunkStore, sessionId, nextSolvesBySession.get(sessionId) || [], {
            onProgress: ({ completedWork, totalWork }) => {
                const sessionRatio = totalWork > 0 ? completedWork / totalWork : 1;
                const completed = Math.min(
                    idSet.size,
                    Math.round(idSet.size * ((completedSessions + sessionRatio) / Math.max(1, touchedSessionIdList.length))),
                );
                _emitProgress(onProgress, {
                    completed,
                    total: idSet.size,
                });
            },
        });
        completedSessions += 1;
    }

    _emitProgress(onProgress, {
        completed: idSet.size,
        total: idSet.size,
    });

    return _txComplete(tx);
}

// ──── Bulk Operations (import/export) ────

/**
 * Get all data from the database.
 * @returns {Promise<{ sessions: object[], solves: object[] }>}
 */
export async function getAllData() {
    const db = await openDB();
    const tx = db.transaction(['sessions', 'solveChunks'], 'readonly');
    const sessions = await _getAllFromStore(tx.objectStore('sessions'));
    const chunks = await _getAllFromStore(tx.objectStore('solveChunks'));
    await _txComplete(tx);

    sessions.sort(_compareSessions);
    chunks.sort((a, b) => String(a.id).localeCompare(String(b.id)));

    const solves = [];
    chunks.forEach((chunk) => {
        solves.push(..._sanitizeChunkSolves(chunk.solves, chunk.sessionId));
    });
    // Match the old per-solve objectStore.getAll() ordering, which was by
    // primary key. Merge tie-breaks for exact duplicate logical solves can
    // depend on queue order.
    solves.sort((a, b) => String(a?.id || '').localeCompare(String(b?.id || '')));

    return { sessions, solves };
}

/**
 * Read trainer solves without hydrating every session in SessionManager.
 * The chunk cursor yields between chunks and only matching solves are retained.
 * @param {'oll'|'pll'|'cmll'|'zbll'} trainerId
 * @returns {Promise<object[]>}
 */
export function getTrainerCaseSolvesFromChunk(chunk, trainerId) {
    const normalizedTrainerId = String(trainerId ?? '').trim().toLowerCase();
    if (!isTrainerId(normalizedTrainerId)) return [];

    const matchingSolves = (Array.isArray(chunk?.solves) ? chunk.solves : [])
        .filter((solve) => solve?.trainerCase?.trainerId === normalizedTrainerId);
    return _sanitizeChunkSolves(matchingSolves, chunk?.sessionId);
}

export async function getTrainerCaseSolves(trainerId) {
    const normalizedTrainerId = String(trainerId ?? '').trim().toLowerCase();
    if (!isTrainerId(normalizedTrainerId)) return [];

    const db = await openDB();
    const tx = db.transaction('solveChunks', 'readonly');
    const solves = [];
    const request = tx.objectStore('solveChunks').openCursor();

    await new Promise((resolve, reject) => {
        request.onsuccess = (event) => {
            const cursor = event.target.result;
            if (!cursor) {
                resolve();
                return;
            }

            const chunk = cursor.value;
            solves.push(...getTrainerCaseSolvesFromChunk(chunk, normalizedTrainerId));
            cursor.continue();
        };
        request.onerror = (event) => reject(event.target.error);
    });

    await _txComplete(tx);
    return solves;
}

export async function getSolveDayEntries() {
    const db = await openDB();
    const tx = db.transaction('solveChunks', 'readonly');
    const entries = [];
    const request = tx.objectStore('solveChunks').openCursor();

    await new Promise((resolve, reject) => {
        request.onsuccess = (event) => {
            const cursor = event.target.result;
            if (!cursor) {
                resolve();
                return;
            }
            const chunk = cursor.value;
            (Array.isArray(chunk.solves) ? chunk.solves : []).forEach((solve) => {
                if (!solve?.id || !Number.isFinite(solve.timestamp)) return;
                entries.push({
                    id: solve.id,
                    timestamp: solve.timestamp,
                });
            });
            cursor.continue();
        };
        request.onerror = (event) => reject(event.target.error);
    });

    await _txComplete(tx);
    return entries;
}

/**
 * Replace all data in the database (for import).
 * Clears existing data first.
 * @param {object[]} sessions
 * @param {object[]} solves
 */
export async function replaceAllData(sessions, solves, { onProgress = null } = {}) {
    const db = await openDB();
    const normalizedSessions = Array.isArray(sessions) ? sessions : [];
    const normalizedSolves = Array.isArray(solves) ? solves : [];
    const solvesBySessionId = _normalizeSolvesBySessionWithUniqueIds(normalizedSessions, normalizedSolves);

    const chunks = [];
    normalizedSessions.forEach((session) => {
        chunks.push(..._buildSessionChunks(session.id, solvesBySessionId.get(session.id) || []));
    });

    const storedSolveCount = chunks.reduce((count, chunk) => (
        count + (Array.isArray(chunk.solves) ? chunk.solves.length : 0)
    ), 0);
    const total = 1 + normalizedSessions.length + storedSolveCount;
    let completed = 0;
    const tx = db.transaction(_getStoreNames(db, ['sessions', 'solveChunks', 'solves']), 'readwrite');
    const sessionStore = tx.objectStore('sessions');
    const chunkStore = tx.objectStore('solveChunks');
    const solveStore = tx.objectStoreNames.contains('solves') ? tx.objectStore('solves') : null;

    const emitProgress = (stage) => {
        if (typeof onProgress !== 'function') return;
        onProgress({
            stage,
            completed,
            total,
        });
    };

    // Keep revisions increasing across imports so an already-open tab cannot
    // mistake replacement data for the snapshot it originally loaded.
    const previousSessions = await _getAllFromStore(sessionStore);
    const previousRevisions = new Map(previousSessions.map((session) => [session.id, _getStorageRevision(session)]));
    emitProgress('clearing');
    await _requestToPromise(sessionStore.clear());
    await _requestToPromise(chunkStore.clear());
    if (solveStore) await _requestToPromise(solveStore.clear());

    completed = 1;
    emitProgress(normalizedSessions.length > 0 ? 'sessions' : 'solves');

    normalizedSessions.forEach((session) => {
        const solveCount = solvesBySessionId.get(session.id)?.length || 0;
        const request = sessionStore.put(_normalizeSessionForStorage(session, solveCount, {
            storageRevision: (previousRevisions.get(session.id) ?? 0) + 1,
            chunksCanonical: true,
        }));
        request.onsuccess = () => {
            completed += 1;
            emitProgress(completed < (1 + normalizedSessions.length) ? 'sessions' : 'solves');
        };
    });

    chunks.forEach((chunk) => {
        const request = chunkStore.put(chunk);
        request.onsuccess = () => {
            completed += Array.isArray(chunk.solves) ? chunk.solves.length : 0;
            emitProgress('solves');
        };
    });

    await _txComplete(tx);
    if (typeof localStorage !== 'undefined') {
        try {
            localStorage.removeItem(DAILY_STREAK_DAY_COUNTS_CACHE_KEY);
        } catch (_err) {
            /* Ignore storage errors */
        }
    }
}

function _chunkTailRange(sessionId, fromChunkIndex) {
    const startId = _chunkId(sessionId, Math.max(0, fromChunkIndex));
    const prefix = `${sessionId}${CHUNK_ID_SEPARATOR}`;
    return IDBKeyRange.bound(startId, `${prefix}\uffff`, false, false);
}

function _isSortedByTimestamp(solves) {
    let prevTs = -Infinity;
    let prevId = '';
    for (let i = 0; i < solves.length; i += 1) {
        const solve = solves[i];
        const ts = _normalizeSolveTimestamp(solve);
        const id = typeof solve?.id === 'string' ? solve.id : '';
        if (ts < prevTs || (ts === prevTs && id < prevId)) {
            return false;
        }
        prevTs = ts;
        prevId = id;
    }
    return true;
}

function _storedValuesEqual(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => (
        Object.prototype.hasOwnProperty.call(b, key) && _storedValuesEqual(a[key], b[key])
    ));
}

function _operationMatchesSession(op, session) {
    return op && !op.forceFallback
        && Number.isFinite(op.expectedStorageRevision)
        && op.expectedStorageRevision === _getStorageRevision(session)
        && Number.isFinite(op.expectedPreviousCount)
        && op.expectedPreviousCount === session.solveCount;
}

// Metadata is only a hint: regular tabs can edit without changing the revision.
// Always mutate fresh records, and abandon a partial read if its layout changed.
async function _readOperationTail(chunkStore, sessionId, session, op) {
    if (!_operationMatchesSession(op, session) || !op.allowPrefixReuse || session.chunksCanonical !== true
        || !Number.isInteger(op.startIndex) || op.startIndex < 0 || op.startIndex > session.solveCount) return null;
    const startChunkIndex = Math.floor(op.startIndex / SOLVE_CHUNK_SIZE);
    const prefixSolveCount = startChunkIndex * SOLVE_CHUNK_SIZE;
    const chunks = await _getChunksFromStore(chunkStore, sessionId, startChunkIndex);
    const tail = _flattenSessionChunkSolvesWithMeta(chunks, sessionId, { sort: false, startChunkIndex });
    if (!tail.storageChunksCanonical || tail.solves.length + prefixSolveCount !== session.solveCount
        || chunks.some((chunk, index) => chunk.id !== _chunkId(sessionId, startChunkIndex + index))) return null;
    return { ...tail, prefixSolveCount, startChunkIndex };
}

function _mergeSortedSolvesWithDiff(existing, incoming) {
    const leftLen = existing.length;
    const rightLen = incoming.length;
    if (leftLen === 0) {
        return { merged: incoming, firstChangedIndex: 0 };
    }
    if (rightLen === 0) {
        return { merged: existing, firstChangedIndex: leftLen };
    }

    // Fast append path: all incoming solves are >= last existing solve
    const lastExisting = existing[leftLen - 1];
    const firstIncoming = incoming[0];
    if (_compareSolvesByTimestamp(lastExisting, firstIncoming) <= 0) {
        const merged = new Array(leftLen + rightLen);
        for (let i = 0; i < leftLen; i += 1) merged[i] = existing[i];
        for (let j = 0; j < rightLen; j += 1) merged[leftLen + j] = incoming[j];
        return { merged, firstChangedIndex: leftLen };
    }

    const merged = new Array(leftLen + rightLen);
    let li = 0;
    let ri = 0;
    let wi = 0;
    let firstChangedIndex = -1;

    while (li < leftLen && ri < rightLen) {
        if (_compareSolvesByTimestamp(existing[li], incoming[ri]) <= 0) {
            merged[wi++] = existing[li++];
        } else {
            if (firstChangedIndex === -1) firstChangedIndex = wi;
            merged[wi++] = incoming[ri++];
        }
    }
    while (li < leftLen) merged[wi++] = existing[li++];
    while (ri < rightLen) {
        if (firstChangedIndex === -1) firstChangedIndex = wi;
        merged[wi++] = incoming[ri++];
    }

    return {
        merged,
        firstChangedIndex: firstChangedIndex === -1 ? leftLen : firstChangedIndex,
    };
}

async function _writeSessionChunksFromIndexInTransaction(
    sessionStore,
    chunkStore,
    sessionId,
    solves,
    {
        startIndex = 0,
        sorted = false,
        allowPrefixReuse = true,
        existingSession = undefined,
        onProgress = null,
        prefixSolveCount = 0,
    } = {},
) {
    const session = existingSession !== undefined
        ? existingSession
        : await _requestToPromise(sessionStore.get(sessionId));
    if (!session) {
        return {
            storageRevision: null,
            chunksCanonical: false,
        };
    }

    const normalizedSolves = Array.isArray(solves) ? solves : [];
    const wasAlreadySorted = sorted || _isSortedByTimestamp(normalizedSolves);
    const orderedSolves = wasAlreadySorted
        ? normalizedSolves
        : normalizedSolves.slice().sort(_compareSolvesByTimestamp);
    const totalSolves = prefixSolveCount + orderedSolves.length;
    const nextChunkCount = Math.ceil(totalSolves / SOLVE_CHUNK_SIZE);
    const effectiveStartIndex = (wasAlreadySorted && allowPrefixReuse) ? Math.max(0, startIndex) : 0;
    const startChunkIndex = totalSolves === 0
        ? 0
        : Math.max(0, Math.min(nextChunkCount, Math.floor(effectiveStartIndex / SOLVE_CHUNK_SIZE)));
    const chunksToWrite = Math.max(0, nextChunkCount - startChunkIndex);
    const totalWork = chunksToWrite + 2; // chunk puts + 1 tail range delete + 1 session metadata put
    let completedWork = 0;

    const track = (request) => {
        if (!request || typeof onProgress !== 'function') return;
        request.onsuccess = () => {
            completedWork += 1;
            _emitProgress(onProgress, {
                completedWork,
                totalWork,
            });
        };
    };

    if (totalSolves === 0) {
        track(chunkStore.delete(_chunkRange(sessionId)));
    } else {
        for (let chunkIndex = startChunkIndex; chunkIndex < nextChunkCount; chunkIndex += 1) {
            const sliceStart = chunkIndex * SOLVE_CHUNK_SIZE - prefixSolveCount;
            const sliceEnd = Math.min(orderedSolves.length, sliceStart + SOLVE_CHUNK_SIZE);
            const chunkSolves = orderedSolves.slice(sliceStart, sliceEnd);
            for (let i = 0; i < chunkSolves.length; i += 1) {
                if (chunkSolves[i] && chunkSolves[i].sessionId !== sessionId) {
                    chunkSolves[i] = { ...chunkSolves[i], sessionId };
                }
            }
            track(chunkStore.put({
                id: _chunkId(sessionId, chunkIndex),
                sessionId,
                chunkIndex,
                solves: chunkSolves,
            }));
        }
        // Delete any stale chunks beyond the new chunk count in one O(log N) range delete
        track(chunkStore.delete(_chunkTailRange(sessionId, nextChunkCount)));
    }

    const nextRevision = _getStorageRevision(session) + 1;
    const nextChunksCanonical = startChunkIndex === 0
        ? true
        : (typeof session?.chunksCanonical === 'boolean' ? session.chunksCanonical : undefined);
    track(sessionStore.put(_normalizeSessionForStorage(session, totalSolves, {
        storageRevision: nextRevision,
        chunksCanonical: nextChunksCanonical,
    })));
    return {
        storageRevision: nextRevision,
        chunksCanonical: nextChunksCanonical === true,
    };
}

async function _mergeSolvesIntoSessionInTransaction(
    sessionStore,
    chunkStore,
    sessionId,
    incomingRaw,
    { existingSession = undefined, onProgress = null, operation = null, knownNewIds = false } = {},
) {
    const incomingList = Array.isArray(incomingRaw) ? incomingRaw : [];
    const incoming = _isSortedByTimestamp(incomingList)
        ? incomingList
        : incomingList.slice().sort(_compareSolvesByTimestamp);

    const session = existingSession !== undefined
        ? existingSession
        : await _requestToPromise(sessionStore.get(sessionId));
    if (!session) {
        return {
            storageRevision: null,
            chunksCanonical: false,
        };
    }

    const matchesExpected = (solves, prefixSolveCount = 0) => (
        _operationMatchesSession(operation, session)
        && Array.isArray(operation.solves)
        && _storedValuesEqual(solves, operation.solves.slice(prefixSolveCount))
    );

    if (incoming.length === 0) {
        return {
            storageRevision: _getStorageRevision(session),
            chunksCanonical: session?.chunksCanonical === true,
            matchesExpected: matchesExpected([]),
        };
    }

    const existingCount = Number.isFinite(session?.solveCount)
        ? Math.max(0, Math.floor(session.solveCount))
        : -1;

    if (existingCount === 0 && session?.chunksCanonical === true) {
        const result = await _writeSessionChunksFromIndexInTransaction(
            sessionStore,
            chunkStore,
            sessionId,
            incoming,
            { startIndex: 0, sorted: true, allowPrefixReuse: false, existingSession: session, onProgress },
        );
        return { ...result, matchesExpected: matchesExpected(incoming) };
    }

    if (existingCount > 0 && session?.chunksCanonical === true) {
        const lastChunkIndex = Math.floor((existingCount - 1) / SOLVE_CHUNK_SIZE);
        const lastChunk = await _requestToPromise(chunkStore.get(_chunkId(sessionId, lastChunkIndex)));
        const expectedLastChunkLen = ((existingCount - 1) % SOLVE_CHUNK_SIZE) + 1;
        if (
            lastChunk
            && Array.isArray(lastChunk.solves)
            && lastChunk.solves.length === expectedLastChunkLen
        ) {
            const lastSolve = lastChunk.solves[lastChunk.solves.length - 1];
            if (_compareSolvesByTimestamp(lastSolve, incoming[0]) < 0) {
                // Pure tail append: rewrite ONLY from lastChunkIndex onward, zero earlier reads!
                const tailSolves = lastChunk.solves.concat(incoming);
                const newTotalCount = existingCount + incoming.length;
                const totalTailChunks = Math.ceil(tailSolves.length / SOLVE_CHUNK_SIZE);
                let tailDone = 0;
                const totalTailWork = totalTailChunks + 1;
                const trackTail = (req) => {
                    if (!req || typeof onProgress !== 'function') return;
                    req.onsuccess = () => {
                        tailDone += 1;
                        onProgress({ completedWork: tailDone, totalWork: totalTailWork });
                    };
                };
                for (let offset = 0; offset < totalTailChunks; offset += 1) {
                    const chunkIdx = lastChunkIndex + offset;
                    const sliceStart = offset * SOLVE_CHUNK_SIZE;
                    const chunkSolves = tailSolves.slice(sliceStart, sliceStart + SOLVE_CHUNK_SIZE);
                    for (let i = 0; i < chunkSolves.length; i += 1) {
                        if (chunkSolves[i] && chunkSolves[i].sessionId !== sessionId) {
                            chunkSolves[i] = { ...chunkSolves[i], sessionId };
                        }
                    }
                    trackTail(chunkStore.put({
                        id: _chunkId(sessionId, chunkIdx),
                        sessionId,
                        chunkIndex: chunkIdx,
                        solves: chunkSolves,
                    }));
                }
                const nextRevision = _getStorageRevision(session) + 1;
                if (session) {
                    trackTail(sessionStore.put(_normalizeSessionForStorage(session, newTotalCount, {
                        storageRevision: nextRevision,
                        chunksCanonical: true,
                    })));
                }
                return {
                    storageRevision: nextRevision,
                    chunksCanonical: true,
                    matchesExpected: matchesExpected(tailSolves, lastChunkIndex * SOLVE_CHUNK_SIZE),
                };
            }
        }
    }

    // Transferred IDs were just removed from a source under this transaction's
    // lock, so none can be hidden in the untouched destination prefix.
    const tail = knownNewIds ? await _readOperationTail(chunkStore, sessionId, session, operation) : null;
    if (tail) {
        const previousChunk = tail.startChunkIndex > 0
            ? await _requestToPromise(chunkStore.get(_chunkId(sessionId, tail.startChunkIndex - 1)))
            : null;
        const previousSolves = previousChunk?.solves;
        if (tail.startChunkIndex === 0 || (previousSolves?.length === SOLVE_CHUNK_SIZE
            && _compareSolvesByTimestamp(previousSolves[previousSolves.length - 1], incoming[0]) <= 0)) {
            const { merged, firstChangedIndex } = _mergeSortedSolvesWithDiff(tail.solves, incoming);
            const result = await _writeSessionChunksFromIndexInTransaction(
                sessionStore, chunkStore, sessionId, merged, {
                    startIndex: tail.prefixSolveCount + firstChangedIndex,
                    prefixSolveCount: tail.prefixSolveCount,
                    sorted: true, existingSession: session, onProgress,
                },
            );
            return { ...result, matchesExpected: matchesExpected(merged, tail.prefixSolveCount) };
        }
    }

    const existingChunks = await _getChunksFromStore(chunkStore, sessionId);
    const {
        solves: existingSolves,
        storageChunksCanonical,
    } = _flattenSessionChunkSolvesWithMeta(existingChunks, sessionId, { sort: true, clone: false });

    const existingIds = new Set();
    for (let i = 0; i < existingSolves.length; i += 1) {
        if (existingSolves[i]?.id) existingIds.add(existingSolves[i].id);
    }
    const dedupedIncoming = incoming.filter((solve) => !solve?.id || !existingIds.has(solve.id));
    const { merged, firstChangedIndex } = _mergeSortedSolvesWithDiff(existingSolves, dedupedIncoming);
    const result = await _writeSessionChunksFromIndexInTransaction(
        sessionStore,
        chunkStore,
        sessionId,
        merged,
        {
            startIndex: firstChangedIndex,
            sorted: true,
            allowPrefixReuse: storageChunksCanonical,
            existingSession: session,
            onProgress,
        },
    );
    return { ...result, matchesExpected: matchesExpected(merged) };
}

/**
 * Commit one or more session solve-list changes in a single IndexedDB transaction,
 * rewriting only the changed chunk tail. Deletes and moves are applied to the
 * current stored solves: older app versions can write without bumping revisions.
 *
 * Each entry in `operations`:
 * - `{ kind: 'replace', sessionId, solves, startIndex?, sorted?, allowPrefixReuse?, expectedStorageRevision?, expectedPreviousCount?, fallbackDeletedIds?, fallbackIncomingSolves? }`
 * - `{ kind: 'mergeIntoUnloaded', sessionId, incomingSolves }`
 * With `requireAllSessions`, reject before writing if any session was deleted.
 * `fallbackUsed[id]` reports a known difference from the caller's expected
 * result, not merely that stored records were read to protect legacy edits.
 */
export async function commitBulkSessionChanges(operations, { onProgress = null, requireAllSessions = false } = {}) {
    const validOps = (Array.isArray(operations) ? operations : []).filter((op) => op?.sessionId);
    if (validOps.length === 0) return { revisions: {}, fallbackUsed: {} };

    const db = await openDB();
    const tx = db.transaction(['sessions', 'solveChunks'], 'readwrite');
    const sessionStore = tx.objectStore('sessions');
    const chunkStore = tx.objectStore('solveChunks');
    const totalOps = validOps.length;
    let completedOps = 0;
    const revisions = {};
    const fallbackUsed = {};
    const hasTransfers = validOps.some((op) => op.kind === 'mergeIntoUnloaded' || Array.isArray(op.fallbackIncomingSolves));
    const movedSolvesById = new Map();
    const transferIds = new Set(hasTransfers ? validOps.flatMap((op) => op.fallbackDeletedIds || []) : []);
    const latestIncoming = (solves, sessionId) => (Array.isArray(solves) ? solves : [])
        .filter((solve) => !transferIds.has(solve.id) || movedSolvesById.has(solve.id)).map((solve) => (
            movedSolvesById.has(solve.id)
                ? { ...movedSolvesById.get(solve.id), sessionId }
                : solve
        ));

    if (requireAllSessions) {
        // Check both sides of a move under the same transaction lock before
        // removing any source solves. Other tabs cannot delete a session midway.
        const sessionIds = [...new Set(validOps.map((op) => op.sessionId))];
        const sessions = await Promise.all(sessionIds.map((id) => _requestToPromise(sessionStore.get(id))));
        if (sessions.some((session) => !session)) {
            await _txComplete(tx);
            throw new Error('A session was deleted. Reload the page before moving solves.');
        }
    }

    _emitProgress(onProgress, { completed: 0, total: 100 });

    for (const op of validOps) {
        const reportOpProgress = ({ completedWork, totalWork }) => {
            const ratio = totalWork > 0 ? completedWork / totalWork : 1;
            const overall = Math.min(100, Math.round(((completedOps + ratio) / totalOps) * 100));
            _emitProgress(onProgress, { completed: overall, total: 100 });
        };

        if (op.kind === 'replace') {
            const existingSession = await _requestToPromise(sessionStore.get(op.sessionId));
            if (!existingSession) {
                revisions[op.sessionId] = null;
                completedOps += 1;
                continue;
            }
            if (Array.isArray(op.fallbackDeletedIds)) {
                const deleteIdSet = new Set(op.fallbackDeletedIds.filter(Boolean));
                let tail = await _readOperationTail(chunkStore, op.sessionId, existingSession, op);
                // A regular tab may have moved/deleted solves, shifting them out
                // of the hinted tail without incrementing storageRevision.
                if (tail) {
                    const missingIds = new Set(deleteIdSet);
                    for (const solve of tail.solves) {
                        missingIds.delete(solve.id);
                        if (missingIds.size === 0) break;
                    }
                    if (missingIds.size > 0) tail = null;
                }
                const prefixSolveCount = tail?.prefixSolveCount || 0;
                const existingChunks = tail ? null : await _getChunksFromStore(chunkStore, op.sessionId);
                const {
                    solves: existingSolves,
                    storageChunksCanonical,
                } = tail || _flattenSessionChunkSolvesWithMeta(existingChunks, op.sessionId, { sort: true, clone: false });
                const remaining = [];
                let firstRemovedIndex = existingSolves.length;
                for (let i = 0; i < existingSolves.length; i += 1) {
                    if (deleteIdSet.has(existingSolves[i]?.id)) {
                        if (firstRemovedIndex === existingSolves.length) firstRemovedIndex = i;
                        if (hasTransfers) movedSolvesById.set(existingSolves[i].id, existingSolves[i]);
                    } else {
                        remaining.push(existingSolves[i]);
                    }
                }
                fallbackUsed[op.sessionId] = !(_operationMatchesSession(op, existingSession)
                    && Array.isArray(op.solves)
                    && _storedValuesEqual(remaining, op.solves.slice(prefixSolveCount)));
                const result = await _writeSessionChunksFromIndexInTransaction(
                    sessionStore,
                    chunkStore,
                    op.sessionId,
                    remaining,
                    {
                        startIndex: prefixSolveCount + firstRemovedIndex,
                        prefixSolveCount,
                        sorted: true,
                        allowPrefixReuse: storageChunksCanonical,
                        existingSession,
                        onProgress: reportOpProgress,
                    },
                );
                revisions[op.sessionId] = result.storageRevision;
            } else if (Array.isArray(op.fallbackIncomingSolves)) {
                const incoming = latestIncoming(op.fallbackIncomingSolves, op.sessionId);
                const result = await _mergeSolvesIntoSessionInTransaction(
                    sessionStore,
                    chunkStore,
                    op.sessionId,
                    incoming,
                    {
                        existingSession, onProgress: reportOpProgress, operation: op,
                        knownNewIds: incoming.every((solve) => movedSolvesById.has(solve.id)),
                    },
                );
                fallbackUsed[op.sessionId] = !result.matchesExpected;
                revisions[op.sessionId] = result.storageRevision;
            } else {
                const canReusePrefix = typeof op.allowPrefixReuse === 'boolean'
                    ? (op.allowPrefixReuse && existingSession?.chunksCanonical !== false)
                    : existingSession?.chunksCanonical === true;
                const result = await _writeSessionChunksFromIndexInTransaction(
                    sessionStore,
                    chunkStore,
                    op.sessionId,
                    op.solves,
                    {
                        startIndex: op.startIndex ?? 0,
                        sorted: Boolean(op.sorted),
                        allowPrefixReuse: canReusePrefix,
                        existingSession,
                        onProgress: reportOpProgress,
                    },
                );
                revisions[op.sessionId] = result.storageRevision;
            }
        } else if (op.kind === 'mergeIntoUnloaded') {
            const result = await _mergeSolvesIntoSessionInTransaction(
                sessionStore,
                chunkStore,
                op.sessionId,
                latestIncoming(op.incomingSolves, op.sessionId),
                { onProgress: reportOpProgress },
            );
            revisions[op.sessionId] = result.storageRevision;
        }

        completedOps += 1;
    }

    await _txComplete(tx);
    _emitProgress(onProgress, { completed: 100, total: 100 });
    return { revisions, fallbackUsed };
}

// ──── Helpers ────

async function _replaceSessionChunksInTransaction(sessionStore, chunkStore, sessionId, solves, { onProgress = null } = {}) {
    await _writeSessionChunksFromIndexInTransaction(sessionStore, chunkStore, sessionId, solves, {
        startIndex: 0,
        sorted: false,
        allowPrefixReuse: false,
        onProgress,
    });
}

async function _countSolvesFromChunkStore(chunkStore, sessionId) {
    const chunks = await _getChunksFromStore(chunkStore, sessionId);
    return chunks.reduce((count, chunk) => count + (Array.isArray(chunk.solves) ? chunk.solves.length : 0), 0);
}

function _txComplete(tx) {
    return new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = (event) => reject(event.target.error);
        tx.onabort = (event) => reject(event.target.error || new Error('Transaction aborted'));
    });
}

function _requestToPromise(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = (event) => reject(event.target.error);
    });
}

function _getAll(db, storeName) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const request = tx.objectStore(storeName).getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = (event) => reject(event.target.error);
    });
}

function _countStore(db, storeName) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const request = tx.objectStore(storeName).count();
        request.onsuccess = () => resolve(request.result);
        request.onerror = (event) => reject(event.target.error);
    });
}

function _getAllFromStore(store) {
    return _requestToPromise(store.getAll());
}

function _getAllFromIndex(index, key) {
    return _requestToPromise(index.getAll(key));
}

function _getChunksFromStore(chunkStore, sessionId, startChunkIndex = 0) {
    const range = startChunkIndex === 0 ? _chunkRange(sessionId) : _chunkTailRange(sessionId, startChunkIndex);
    return _requestToPromise(chunkStore.getAll(range)).then((chunks) => {
        chunks.sort((a, b) => (a.chunkIndex - b.chunkIndex) || String(a.id).localeCompare(String(b.id)));
        return chunks;
    });
}
