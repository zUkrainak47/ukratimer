import { isTrainerId } from '../src/domain/trainers.ts';
import * as db from './db.js';
import { load, registerBeforeDataExportHook, save } from './storage-kv.js';
import { generateId, EventEmitter, getStartOfToday, getStartOfWeek, getStartOfMonth, normalizePhaseCount, parseCustomStatsFilter } from './utils.js';
import { settings, SETTING_SCOPE_GLOBAL } from './settings.js';
import { normalizeSolveScrambleType } from '../src/domain/scrambles.ts';

const DEFAULT_SCRAMBLE_TYPE = '333';
const LEGACY_SCRAMBLE_TYPE_STORAGE_KEY = 'scrambleType';
const BULK_OPERATION_YIELD_INTERVAL = 2000;

function sanitizeSessionScrambleType(value) {
    return normalizeSolveScrambleType(value) ?? DEFAULT_SCRAMBLE_TYPE;
}

function getLegacyScrambleTypeFallback() {
    return sanitizeSessionScrambleType(load(LEGACY_SCRAMBLE_TYPE_STORAGE_KEY, DEFAULT_SCRAMBLE_TYPE));
}

function normalizeSolveTimestamp(solve) {
    const ts = Number(solve?.timestamp);
    return Number.isFinite(ts) ? ts : 0;
}

function compareSolvesByTimestamp(a, b) {
    const timeDiff = normalizeSolveTimestamp(a) - normalizeSolveTimestamp(b);
    if (timeDiff !== 0) return timeDiff;
    const idA = typeof a?.id === 'string' ? a.id : '';
    const idB = typeof b?.id === 'string' ? b.id : '';
    if (idA === idB) return 0;
    return idA < idB ? -1 : 1;
}

function findSolveInsertIndex(solves, solve) {
    let low = 0;
    let high = solves.length;

    while (low < high) {
        const mid = Math.floor((low + high) / 2);
        if (compareSolvesByTimestamp(solves[mid], solve) <= 0) {
            low = mid + 1;
        } else {
            high = mid;
        }
    }

    return low;
}

function invalidateSolveIndexes(session) {
    if (!session) return;
    session.solveById = null;
    session.solveIndexById = null;
    session._filteredCache = null;
}

function rebuildSolveIndexes(session) {
    if (!session || !Array.isArray(session.solves)) return;

    const solveById = new Map();
    const solveIndexById = new Map();
    const solves = session.solves;
    for (let index = 0; index < solves.length; index += 1) {
        const solve = solves[index];
        if (!solve?.id) continue;
        solveById.set(solve.id, solve);
        solveIndexById.set(solve.id, index);
    }
    session.solveById = solveById;
    session.solveIndexById = solveIndexById;
}

function computeSessionTimestampMeta(solves) {
    let allNonNegative = true;
    let isSorted = true;
    let prevTs = -Infinity;
    let prevId = '';
    for (let i = 0; i < solves.length; i += 1) {
        const solve = solves[i];
        const ts = solve?.timestamp;
        if (!(ts >= 0)) {
            allNonNegative = false;
            isSorted = false;
            break;
        }
        const id = typeof solve?.id === 'string' ? solve.id : '';
        if (ts < prevTs || (ts === prevTs && id < prevId)) {
            isSorted = false;
        } else {
            prevTs = ts;
            prevId = id;
        }
    }
    return { allNonNegative, isSorted };
}

function setSessionSolves(session, solves, solvesLoaded = true, { storageChunksCanonical = undefined } = {}) {
    if (!session) return;
    session.solves = Array.isArray(solves) ? solves : [];
    session.solveCount = session.solves.length;
    session.solvesLoaded = solvesLoaded;
    const meta = computeSessionTimestampMeta(session.solves);
    session.allTimestampsNonNegative = meta.allNonNegative;
    session.isSortedByTimestamp = meta.isSorted;
    if (typeof storageChunksCanonical === 'boolean') {
        session.storageChunksCanonical = storageChunksCanonical;
    }
    invalidateSolveIndexes(session);
}

function indexSessionSolve(session, solve, index = null) {
    if (!session || !solve?.id) return;
    session._filteredCache = null;
    if (!(solve.timestamp >= 0)) {
        session.allTimestampsNonNegative = false;
        session.isSortedByTimestamp = false;
        session.storageChunksCanonical = false;
    } else if (session.isSortedByTimestamp && session.solves.length >= 2) {
        const prevSolve = session.solves[session.solves.length - 2];
        if (compareSolvesByTimestamp(prevSolve, solve) > 0) {
            session.isSortedByTimestamp = false;
            session.storageChunksCanonical = false;
        }
    }
    if (session.solveById instanceof Map && session.solveIndexById instanceof Map) {
        session.solveById.set(solve.id, solve);
        session.solveIndexById.set(
            solve.id,
            Number.isInteger(index) ? index : Math.max(0, session.solves.length - 1),
        );
    }
}

function findFirstTimestampIndex(solves, cutoff) {
    let lo = 0;
    let hi = solves.length;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (solves[mid].timestamp < cutoff) {
            lo = mid + 1;
        } else {
            hi = mid;
        }
    }
    return lo;
}

function getIndexedSolveEntry(session, solveId) {
    if (!session || !solveId) return null;
    if (!(session.solveById instanceof Map) || !(session.solveIndexById instanceof Map)) {
        rebuildSolveIndexes(session);
    }
    const solve = session.solveById?.get(solveId);
    const index = session.solveIndexById?.get(solveId);
    if (!solve || !Number.isInteger(index)) return null;
    return { solve, index };
}

function cloneSolveForPersistence(solve) {
    if (!solve || typeof solve !== 'object') return solve;

    return {
        ...solve,
        ...(Array.isArray(solve.phaseSplits) ? { phaseSplits: [...solve.phaseSplits] } : {}),
        ...(solve.trainerCase && typeof solve.trainerCase === 'object'
            ? { trainerCase: { ...solve.trainerCase } }
            : {}),
    };
}

function waitForNextFrame() {
    return new Promise((resolve) => {
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
            window.requestAnimationFrame(() => resolve());
            return;
        }

        setTimeout(resolve, 0);
    });
}

function mergeSolvesByTimestampFast(left, right) {
    const leftLen = left.length;
    const rightLen = right.length;
    if (leftLen === 0) {
        return { merged: right.slice(), firstChangedIndex: 0 };
    }
    if (rightLen === 0) {
        return { merged: left, firstChangedIndex: leftLen };
    }

    // Fast pure-append path when all moved solves are >= last target solve
    if (compareSolvesByTimestamp(left[leftLen - 1], right[0]) <= 0) {
        const merged = new Array(leftLen + rightLen);
        for (let i = 0; i < leftLen; i += 1) merged[i] = left[i];
        for (let j = 0; j < rightLen; j += 1) merged[leftLen + j] = right[j];
        return { merged, firstChangedIndex: leftLen };
    }

    const merged = new Array(leftLen + rightLen);
    let leftIndex = 0;
    let rightIndex = 0;
    let writeIndex = 0;
    let firstChangedIndex = -1;

    while (leftIndex < leftLen && rightIndex < rightLen) {
        if (compareSolvesByTimestamp(left[leftIndex], right[rightIndex]) <= 0) {
            merged[writeIndex++] = left[leftIndex++];
        } else {
            if (firstChangedIndex === -1) firstChangedIndex = writeIndex;
            merged[writeIndex++] = right[rightIndex++];
        }
    }

    while (leftIndex < leftLen) merged[writeIndex++] = left[leftIndex++];
    while (rightIndex < rightLen) {
        if (firstChangedIndex === -1) firstChangedIndex = writeIndex;
        merged[writeIndex++] = right[rightIndex++];
    }

    return {
        merged,
        firstChangedIndex: firstChangedIndex === -1 ? leftLen : firstChangedIndex,
    };
}

class SessionManager extends EventEmitter {
    constructor() {
        super();
        /** @type {{ id: string, name: string, createdAt: number, order: number, scrambleType: string, settings: object, solveCount: number, solves: object[] }[]} */
        this._sessions = [];
        this._activeId = null;
        this._activation = null;
        this._listChange = null;
        this._reservedSessionId = null;
        this._pendingDeletion = null;
        this._metadataWrites = new Map();
        this._pendingSessionOperations = new Set();
        this._activeIdSaveFailed = false;
        this._ready = false;
        this._pendingSolvePersistence = new Set();
        this._failedSolvePersistence = new Map();
        this._deletedUnsavedSolveIds = new Set();
        this._skippedDeletedSolveIds = new Set();
        const recoverySolves = load('unsavedSolves', []);
        this._recoverySessionMetadata = new Map();
        this._unsavedSolves = new Map((Array.isArray(recoverySolves) ? recoverySolves : [])
            .filter((solve) => solve?.id && solve?.sessionId && Number.isFinite(solve.time) && Number.isFinite(solve.timestamp))
            .map(({ recoverySession, ...solve }) => {
                if (recoverySession) this._recoverySessionMetadata.set(solve.sessionId, recoverySession);
                return [solve.id, solve];
            }));
        this._hasRecoveryBackup = this._unsavedSolves.size > 0;
        this._persistenceChain = Promise.resolve();
        this._solveMutationGeneration = 0;
        this._statsMutationGeneration = 0;
        registerBeforeDataExportHook(() => this.waitForPendingSolvePersistence({ includeSessions: true }));
    }

    _getNextSessionOrder() {
        if (this._sessions.length === 0) return 0;
        return this._sessions.reduce((maxOrder, session) => {
            const order = Number.isFinite(session.order) ? session.order : -1;
            return Math.max(maxOrder, order);
        }, -1) + 1;
    }

    /**
     * Initialize the session manager by loading data from IndexedDB.
     * Must be called (and awaited) before any other methods.
     */
    async init() {
        const savedActiveId = load('activeSessionId', null);
        const {
            sessions: dbSessions,
            activeSessionId: preloadedActiveId,
            activeSolves: preloadedActiveSolves,
            activeStorageChunksCanonical,
        } = await db.loadBootstrapSessionData(savedActiveId);

        const legacyScrambleType = getLegacyScrambleTypeFallback();
        const solveCounts = await Promise.all(
            dbSessions.map((session) => (
                Number.isFinite(session?.solveCount)
                    ? Math.max(0, Math.floor(session.solveCount))
                    : db.getSolveCountBySession(session.id)
            )),
        );
        const sessionsToBackfill = [];

        // Build in-memory session objects (metadata + empty solves array)
        this._sessions = dbSessions.map((s, index) => {
            const normalizedSessionSettings = settings.normalizeSessionSettings(s.settings);
            const nextScrambleType = sanitizeSessionScrambleType(s.scrambleType ?? legacyScrambleType);
            const order = Number.isFinite(s.order) ? s.order : 0;

            const session = {
                id: s.id,
                name: s.name,
                createdAt: s.createdAt,
                order,
                scrambleType: nextScrambleType,
                settings: normalizedSessionSettings,
                solveCount: solveCounts[index] ?? 0,
                storageRevision: Number.isFinite(s.storageRevision) ? Math.max(0, Math.floor(s.storageRevision)) : 0,
                storageChunksCanonical: typeof s.chunksCanonical === 'boolean' ? s.chunksCanonical : null,
                storageDiverged: false,
                solves: [],
                solvesLoaded: false,
                solveById: null,
                solveIndexById: null,
                allTimestampsNonNegative: true,
                isSortedByTimestamp: true,
                _filteredCache: null,
            };
            if (
                s.scrambleType !== nextScrambleType
                || (s.settings && typeof s.settings === 'object'
                    && JSON.stringify(normalizedSessionSettings) !== JSON.stringify(s.settings))
            ) {
                sessionsToBackfill.push(session);
            }
            return session;
        });

        if (sessionsToBackfill.length > 0) {
            // Retry behind any in-flight puzzle edit, using current fields
            // instead of replaying the startup snapshot.
            const backfill = ({ id, scrambleType, settings }) => db.updateSession({ id, scrambleType, settings });
            this._enqueueSolvePersistence(
                () => Promise.all(sessionsToBackfill.map(session => this._editSession(session, backfill))),
                { warningMessage: 'Could not persist session metadata backfill:' },
            );
        }

        if (this._sessions.length === 0) {
            const initial = this._newSession('Session 1', legacyScrambleType);
            await db.addSession(this._serializeSession(initial));
            this._sessions.push(initial);
        }

        // Hydrate solves for the active session (using preloaded bootstrap data if matched)
        const activeSession = this.getSessionById(savedActiveId) || this._sessions[0];
        if (preloadedActiveId === activeSession.id && Array.isArray(preloadedActiveSolves)) {
            setSessionSolves(activeSession, preloadedActiveSolves, true, {
                storageChunksCanonical: activeStorageChunksCanonical === true,
            });
        } else if (!activeSession.solvesLoaded && !await this._loadSolvesFor(activeSession.id)) {
            throw new Error('The initial session is no longer available.');
        }
        this._activeId = activeSession.id;
        this._activeIdSaveFailed = this._activeId !== savedActiveId && !save('activeSessionId', this._activeId);
        this._connectSessionSettings();
        if (this._unsavedSolves.size > 0) {
            // A previous attempt may have committed just before the page closed.
            const storedIds = new Set((await db.getAllData()).solves.map((solve) => solve.id));
            for (const [id, solve] of this._unsavedSolves) {
                if (storedIds.has(id)) {
                    this._unsavedSolves.delete(id);
                    continue;
                }
                const session = this.getSessionById(solve.sessionId);
                if (session) {
                    session.storageDiverged = true;
                    session.storageChunksCanonical = false;
                    if (session.solvesLoaded && !session.solves.some((existing) => existing.id === id)) {
                        setSessionSolves(session, session.solves.concat(solve).sort(compareSolvesByTimestamp), true, { storageChunksCanonical: false });
                    } else if (!session.solvesLoaded) {
                        session.solveCount += 1;
                    }
                }
                this._persistAddedSolve(session || { id: solve.sessionId, storageRevision: 0 }, solve);
            }
            await this.waitForPendingSolvePersistence();
            this._persistUnsavedSolves();
        }
        this._ready = true;
    }

    _connectSessionSettings() {
        settings.configureSessionSettingsPersistence(async (sessionId, nextSettings, { reconcileKeys = [] } = {}) => {
            const session = this.getSessionById(sessionId);
            if (!session) return;
            const nextStoredSettings = settings.normalizeSessionSettings(session.settings);
            const normalizedNextSettings = settings.normalizeSessionSettings(nextSettings);
            const normalizedReconcileKeys = Array.from(new Set(
                (Array.isArray(reconcileKeys) ? reconcileKeys : [])
                    .filter((key) => settings.canScopeSetting(key)),
            ));

            normalizedReconcileKeys.forEach((key) => {
                if (Object.prototype.hasOwnProperty.call(normalizedNextSettings, key)) {
                    nextStoredSettings[key] = normalizedNextSettings[key];
                    return;
                }
                delete nextStoredSettings[key];
            });

            session.settings = nextStoredSettings;
            if (!(await this._persistSessionMetadata({ id: sessionId, settings: nextStoredSettings }))) return;
            this._notifySession('sessionUpdated', sessionId);
        });
        settings.configureSessionScopePersistence(async (keys, scope, { activeSessionId, clearState } = {}) => {
            if (scope !== SETTING_SCOPE_GLOBAL) return;
            await this._clearSessionSettingOverrides(keys, { skipSessionId: activeSessionId || null, clearState });
        });
        settings.setActiveSessionContext(this._activeId, this.getActiveSession()?.settings || {});
    }

    async _clearSessionSettingOverrides(keys, { skipSessionId = null, clearState = {} } = {}) {
        const uniqueKeys = Array.from(new Set(
            (Array.isArray(keys) ? keys : []).filter((key) => typeof key === 'string' && key),
        ));
        if (uniqueKeys.length === 0) return;

        // Retain the original targets: retries must still write after memory was cleared.
        if (!clearState.sessionIds) {
            clearState.sessionIds = new Set(this._sessions
                .filter((session) => session && session.id !== skipSessionId && uniqueKeys.some(
                    (key) => Object.prototype.hasOwnProperty.call(session.settings || {}, key),
                ))
                .map((session) => session.id));
        }

        const pendingUpdates = [];
        this._sessions.forEach((session) => {
            if (!session || !clearState.sessionIds.has(session.id)) return;

            const nextSettings = settings.normalizeSessionSettings(session.settings);
            uniqueKeys.forEach((key) => {
                delete nextSettings[key];
            });

            session.settings = nextSettings;
            pendingUpdates.push(
                this._persistSessionMetadata({ id: session.id, settings: nextSettings }).then((updated) => {
                    if (updated) this._notifySession('sessionUpdated', session.id);
                }),
            );
        });

        await Promise.all(pendingUpdates);
    }

    // Echo the optional caller token only on sessionMissing. It never determines
    // activation ownership, and existing listeners still receive the same detail.
    async _loadSolvesFor(sessionId, isCurrent = () => true, origin) {
        const session = this.getSessionById(sessionId);
        if (!session) return false;
        while (true) {
            await this.waitForPendingSolvePersistence();
            if (!isCurrent() || this.getSessionById(sessionId) !== session) return false;
            if (this._pendingSolvePersistence.size) continue;
            const generationBeforeRead = this._solveMutationGeneration;
            // Snapshot failed edits/deletions: a retry can finish while this read is in flight.
            const failedSolveUpdates = new Map();
            const failedSolveDeletes = new Set();
            for (const operation of this._failedSolvePersistence.keys()) {
                if (operation.solveUpdate?.sessionId === sessionId) {
                    failedSolveUpdates.set(operation.solveId, cloneSolveForPersistence(operation.solveUpdate));
                }
                if (operation.isSolveDelete && operation.sessionIds?.includes(sessionId)) {
                    failedSolveDeletes.add(operation.solveId);
                }
            }
            const {
                sessionExists,
                solves: storedSolves,
                storageChunksCanonical,
                storageRevision,
            } = await db.getSolvesBySessionWithMeta(sessionId);
            if (!isCurrent() || this.getSessionById(sessionId) !== session) return false;
            if (this._solveMutationGeneration !== generationBeforeRead) {
                continue;
            }
            if (!sessionExists) {
                // Keep the existing in-memory copy, including recoverable solves.
                this.emit('sessionMissing', { id: sessionId, name: session.name }, origin);
                return false;
            }
            let hasFailedSolveUpdates = false;
            let solves = failedSolveUpdates.size > 0
                ? storedSolves.map((solve) => {
                    const update = failedSolveUpdates.get(solve.id);
                    if (!update) return solve;
                    hasFailedSolveUpdates = true;
                    return update;
                })
                : storedSolves;
            const unsaved = Array.from(this._unsavedSolves.values()).filter((solve) => solve.sessionId === sessionId);
            if (unsaved.length > 0) {
                const byId = new Map(solves.map((solve) => [solve.id, solve]));
                unsaved.forEach((solve) => byId.set(solve.id, solve));
                solves = Array.from(byId.values()).sort(compareSolvesByTimestamp);
            }
            let hasFailedSolveDeletes = false;
            if (failedSolveDeletes.size > 0) {
                const previousCount = solves.length;
                solves = solves.filter((solve) => !failedSolveDeletes.has(solve.id));
                hasFailedSolveDeletes = solves.length !== previousCount;
            }
            session.storageRevision = storageRevision;
            session.storageDiverged = unsaved.length > 0 || hasFailedSolveUpdates || hasFailedSolveDeletes;
            const previousCount = session.solveCount;
            setSessionSolves(session, solves, true, { storageChunksCanonical: !session.storageDiverged && storageChunksCanonical });
            this._statsMutationGeneration += 1;
            if (session.solveCount !== previousCount) this._notifySession('sessionStateChanged', 'summaries');
            return true;
        }
    }

    _serializeSession(session) {
        return {
            id: session.id,
            name: session.name,
            createdAt: session.createdAt,
            order: session.order,
            scrambleType: sanitizeSessionScrambleType(session.scrambleType),
            settings: settings.normalizeSessionSettings(session.settings),
            solveCount: Number.isFinite(session.solveCount) ? session.solveCount : 0,
        };
    }

    async _persistSessionMetadata(fields, origin) {
        const updated = await db.updateSession(fields);
        const session = this.getSessionById(fields.id);
        if (!session) return false;
        if (updated === false) {
            this.emit('sessionMissing', { id: session.id, name: session.name }, origin);
            return false;
        }
        return true;
    }

    _newSession(name, scrambleType, order = this._getNextSessionOrder()) {
        return {
            id: generateId(),
            name,
            createdAt: Date.now(),
            order,
            scrambleType: sanitizeSessionScrambleType(scrambleType),
            settings: settings.getSessionSettingsForNewSession(),
            solveCount: 0,
            storageRevision: 0,
            storageChunksCanonical: true,
            storageDiverged: false,
            solves: [],
            solvesLoaded: true,
            solveById: null,
            solveIndexById: null,
            allTimestampsNonNegative: true,
            isSortedByTimestamp: true,
            _filteredCache: null,
        };
    }

    // --- Session CRUD ---

    getSessionSummaries() {
        return this._sessions.map(({ id, name, solveCount }) => ({ id, name, solveCount }));
    }

    getSessions() {
        return this._sessions.map((s) => ({
            id: s.id,
            name: s.name,
            createdAt: s.createdAt,
            order: s.order,
            scrambleType: s.scrambleType,
            settings: settings.filterSessionSettingsByActiveScopes(s.settings),
            solveCount: s.solveCount,
        }));
    }

    getActiveSession() {
        return this._sessions.find(s => s.id === this._activeId);
    }

    getActiveSessionId() {
        return this._activeId;
    }

    getSessionById(id) {
        return this._sessions.find((session) => session.id === id) || null;
    }

    getActiveSessionScrambleType() {
        return this.getActiveSession()?.scrambleType ?? getLegacyScrambleTypeFallback();
    }

    async ensureSessionSolvesLoaded(id) {
        const session = this.getSessionById(id);
        if (!session) return null;
        if (!session.solvesLoaded || session.storageDiverged) {
            // A foreground activation may have installed a newer list while
            // this lazy detail read was in flight.
            const previous = session.solves;
            await this._loadSolvesFor(id, () => session.solves === previous || session.storageDiverged);
        }
        return session.solvesLoaded && this.getSessionById(id) === session ? session : null;
    }

    getRequestedSessionId() {
        return this._activation?.id ?? this._activeId;
    }

    hasPendingActivation() {
        return this._activation !== null;
    }

    cancelPendingActivation() {
        if (!this._activation) return;
        this._activation = null;
        this._notifySession('sessionStateChanged', 'controls');
    }

    isReplacingSession() {
        return this._listChange === 'delete' || this._listChange === 'recover';
    }

    isChangingSessionList() {
        return this._listChange !== null;
    }

    hasPendingSessionOperations() {
        return this._pendingSessionOperations.size > 0;
    }

    async _trackSessionOperation(operation) {
        this._pendingSessionOperations.add(operation);
        try {
            return await operation;
        } finally {
            this._pendingSessionOperations.delete(operation);
        }
    }

    async _changeSessionList(kind, action) {
        if (this._listChange) throw new Error('Another session operation is in progress.');
        this._listChange = kind;
        try {
            const operation = this._trackSessionOperation(action());
            // Creation has now reserved activation, even though its ID is still unknown.
            this._notifySession('sessionStateChanged', 'controls');
            return await operation;
        } finally {
            this._listChange = null;
            this._reservedSessionId = null;
            this._notifySession('sessionStateChanged', 'controls');
        }
    }

    // View errors after a durable write must not trigger a retry of the write.
    _notifySession(event, payload) {
        try {
            this.emit(event, payload);
        } catch (error) {
            this.emit('sessionRefreshFailed', error);
        }
    }

    // Preference failure can prevent an ordinary switch. Once IndexedDB has
    // committed a list change, the new session must remain usable for retry.
    _commitActiveSession(session, { durable = false } = {}) {
        const saved = save('activeSessionId', session.id);
        if (!saved && !durable) throw new Error('Could not save the selected session.');
        const previousFailure = this._activeIdSaveFailed;
        this._activeIdSaveFailed = !saved;
        this._activeId = session.id;
        let contextError;
        try {
            settings.setActiveSessionContext(session.id, session.settings);
        } catch (error) {
            contextError = error;
        }
        this._notifySession('sessionChanged', session.id);
        if (contextError) this.emit('sessionRefreshFailed', contextError);
        if (previousFailure || !saved) this._notifySession('saveStateChanged');
    }

    async setActiveSession(id, origin) {
        if (!this.getSessionById(id)) return false;
        if (this.isReplacingSession()) throw new Error('Session replacement is in progress.');
        if (this._activation && id === this._activeId) {
            this.cancelPendingActivation();
            return false;
        }
        const request = { id, origin };
        this._activation = request;
        const operation = this._trackSessionOperation(this._activate(request));
        this._notifySession('sessionStateChanged', 'controls');
        return operation;
    }

    async _activate(request) {
        const current = () => this._activation === request;
        try {
            const loaded = await this._loadSolvesFor(request.id, current, request.origin);
            if (!current()) return false;
            if (!loaded) {
                this.cancelPendingActivation();
                return false;
            }
        } catch (error) {
            if (!current()) return false;
            this.cancelPendingActivation();
            throw error;
        }
        this._activation = null;
        try {
            this._commitActiveSession(this.getSessionById(request.id));
        } catch (error) {
            this._notifySession('sessionStateChanged', 'controls');
            throw error;
        }
        return true;
    }

    createSession(name) {
        return this._changeSessionList('create', async () => {
            const request = {};
            this._activation = request;
            try {
                const session = this._newSession(name || `Session ${this._sessions.length + 1}`, this.getActiveSessionScrambleType());
                await db.addSession(this._serializeSession(session));
                this._sessions.push(session);
                if (this._activation === request) this._commitActiveSession(session, { durable: true });
                else this._notifySession('sessionStateChanged', 'summaries');
                return session;
            } finally {
                if (this._activation === request) this.cancelPendingActivation();
            }
        });
    }

    // Only order edits to the same session. Settings have their own replay queue.
    async _editSession(session, edit) {
        if (!session) return false;
        const { id } = session;
        const previous = this._metadataWrites.get(id);
        const run = async () => {
            if (this._reservedSessionId === id || (previous && this.getSessionById(id) !== session)) return false;
            return edit(session);
        };
        const write = previous ? previous.then(run, run) : run();
        this._metadataWrites.set(id, write);
        try {
            return await this._trackSessionOperation(write);
        } finally {
            if (this._metadataWrites.get(id) === write) this._metadataWrites.delete(id);
        }
    }

    renameSession(id, name, origin) {
        return this._editSession(this.getSessionById(id), async session => {
            if (!await this._persistSessionMetadata({ id, name }, origin)) return false;
            session.name = name;
            this._notifySession('sessionStateChanged', 'summaries');
            this._notifySession('sessionUpdated', id);
            return true;
        });
    }

    setSessionScrambleType(id, scrambleType, { shouldApply = null } = {}) {
        return this._editSession(this.getSessionById(id), async session => {
            const nextType = sanitizeSessionScrambleType(scrambleType);
            if (session.scrambleType === nextType || (shouldApply && !shouldApply())) return false;
            if (!await this._persistSessionMetadata({ id, scrambleType: nextType })) return false;
            if (shouldApply && !shouldApply()) {
                // A cancelled retry must restore its own write before the next
                // puzzle selection runs, even if it selects the same type.
                try {
                    await this._persistSessionMetadata({ id, scrambleType: session.scrambleType });
                } catch (error) {
                    session.scrambleType = nextType;
                    this._notifySession('sessionUpdated', id);
                    this.emit('sessionRefreshFailed', error);
                    throw error;
                }
                return false;
            }
            session.scrambleType = nextType;
            this._notifySession('sessionUpdated', id);
            return true;
        });
    }

    async _prepareSessionDeletion(session, active) {
        const { id, solveCount, storageRevision } = session;
        const pendingWrites = this._pendingSolvePersistence.size > 0;
        // A stale inactive detail cache has no authoritative list. Only use
        // storage as the starting point if this is the very first read.
        if (!active && session.solvesLoaded && session.storageDiverged && !pendingWrites) {
            const stored = await db.getSolveIdsBySessionWithMeta(id);
            return {
                solveIds: stored.solveIds,
                expectedCount: stored.solveIds.length,
                expectedRevision: stored.storageRevision,
            };
        }

        // The count already includes optimistic local edits. Only their own
        // committed revision increments may advance the deletion baseline.
        const source = { id, storageRevision };
        if (pendingWrites) {
            this._pendingDeletion = source;
            try {
                await this.waitForPendingSolvePersistence();
            } finally {
                this._pendingDeletion = null;
            }
        }
        const solveIds = session.solvesLoaded && !session.storageDiverged
            ? session.solves.map(solve => solve?.id).filter(Boolean)
            : await db.getSolveIdsBySession(id);
        return { solveIds, expectedCount: solveCount, expectedRevision: source.storageRevision };
    }

    deleteSession(id, origin) {
        return this._changeSessionList('delete', async () => {
            const deleted = this.getSessionById(id);
            if (!deleted) return false;
            this._reservedSessionId = id;
            const active = this._activeId === id;
            if (active || this._activation?.id === id) this.cancelPendingActivation();
            const { solveIds, expectedCount, expectedRevision } = await this._prepareSessionDeletion(deleted, active);

            // Never make removal durable while the next session could still fail to load.
            const successor = active ? this._sessions.find(session => session !== deleted) : null;
            if (successor && !await this._loadSolvesFor(successor.id, undefined, origin)) return false;
            const initial = active && !successor ? this._newSession('Session 1', deleted.scrambleType, 0) : null;
            const removed = await this._enqueueSolvePersistence(() => db.deleteSession(id, {
                expectedCount,
                expectedRevision,
                successor: successor && {
                    id: successor.id, solveCount: successor.solveCount, storageRevision: successor.storageRevision,
                },
                createDefault: initial && this._serializeSession(initial),
            }), {
                retryOnFailure: false,
                sessionIds: [id],
                warningMessage: 'Could not persist session solve deletion:',
            });
            if (!removed) {
                this.emit('sessionMissing', { id, name: deleted.name }, origin);
                return false;
            }

            this._sessions = this._sessions.filter(session => session !== deleted);
            if (initial) this._sessions.push(initial);
            this._markSolveDataMutation({ affectsStats: active });
            try {
                if (active) this._commitActiveSession(successor || initial, { durable: true });
                else this._notifySession('sessionStateChanged', 'summaries');
            } finally {
                this._notifySession('sessionDeleted', { id, solveIds });
            }
            return true;
        });
    }

    async waitForPendingSolvePersistence({ throwOnError = false, includeSessions = false } = {}) {
        // Hydration itself waits for solves. Only outer export/reload barriers
        // should also wait for session work, otherwise a read waits on itself.
        while (this._pendingSolvePersistence.size || (includeSessions && this._pendingSessionOperations.size)) {
            const pending = Array.from(this._pendingSolvePersistence);
            if (includeSessions) pending.push(...this._pendingSessionOperations);
            await Promise.allSettled(pending);
        }
        if (throwOnError && (this._failedSolvePersistence.size > 0 || this._activeIdSaveFailed)) {
            throw new Error('Some changes have not been saved. Retry saving before reloading.');
        }
    }

    getSolveSaveState() {
        const missingIds = new Set(Array.from(this._failedSolvePersistence.values())
            .filter((error) => error?.code === 'SESSION_DELETED').map((error) => error.sessionId));
        const recoverableCount = Array.from(this._unsavedSolves.values()).filter((solve) => missingIds.has(solve.sessionId)).length;
        return {
            failedCount: this._failedSolvePersistence.size,
            activeIdSaveFailed: this._activeIdSaveFailed,
            unsavedCount: this._unsavedSolves.size,
            recoverableCount,
            missingSession: recoverableCount > 0,
        };
    }

    _persistUnsavedSolves() {
        if (!this._hasRecoveryBackup && this._unsavedSolves.size === 0) return;
        save('unsavedSolves', Array.from(this._unsavedSolves.values(), (solve) => {
            const session = this.getSessionById(solve.sessionId) || this._recoverySessionMetadata.get(solve.sessionId);
            return {
                ...cloneSolveForPersistence(solve),
                recoverySession: { scrambleType: session?.scrambleType, settings: session?.settings },
            };
        }));
        this._hasRecoveryBackup = this._unsavedSolves.size > 0;
    }

    async retryFailedSolvePersistence() {
        if (this._activeIdSaveFailed) {
            this._activeIdSaveFailed = !save('activeSessionId', this._activeId);
            this.emit('saveStateChanged');
        }
        const retry = this._enqueueSolvePersistence(async () => {
            const failedDeletedSessionErrors = new Map();
            let firstDeferredError = null;
            for (const operation of Array.from(this._failedSolvePersistence.keys())) {
                if (!this._failedSolvePersistence.has(operation)) continue;
                const deletedSessionId = operation.sessionIds?.find((id) => failedDeletedSessionErrors.has(id));
                if (deletedSessionId) {
                    this._failedSolvePersistence.set(operation, failedDeletedSessionErrors.get(deletedSessionId));
                    this.emit('saveStateChanged');
                    continue;
                }
                try {
                    const result = await operation.taskFn();
                    this._failedSolvePersistence.delete(operation);
                    // Retrying an insert removes it from the unsaved overlay.
                    // A read begun before the retry must fetch the new revision.
                    this._markSolveDataMutation({ affectsStats: false });
                    operation.onPersisted?.(result);
                } catch (error) {
                    this._failedSolvePersistence.set(operation, error);
                    if (error?.code === 'SESSION_DELETED') {
                        if (error.sessionId) failedDeletedSessionErrors.set(error.sessionId, error);
                        if (!firstDeferredError) firstDeferredError = error;
                        continue;
                    }
                    throw error;
                } finally {
                    this.emit('saveStateChanged');
                }
            }
            if (firstDeferredError) throw firstDeferredError;
        }, { retryOnFailure: false, allowFailed: true });
        await retry;
        if (this._activeIdSaveFailed) throw new Error('Could not save the selected session.');
    }

    recoverUnsavedSolves() {
        return this._changeSessionList('recover', () => this._enqueueSolvePersistence(async () => {
            const deletedSessionIds = new Set(Array.from(this._failedSolvePersistence.values())
                .filter((error) => error?.code === 'SESSION_DELETED')
                .map((error) => error.sessionId));
            const first = Array.from(this._unsavedSolves.values()).find((solve) => deletedSessionIds.has(solve.sessionId));
            if (!first) return 0;
            this.cancelPendingActivation();
            const originalSessionId = first.sessionId;
            this._reservedSessionId = originalSessionId;
            // Recover one original session at a time so different puzzle types stay separate.
            const originals = Array.from(this._unsavedSolves.values()).filter((solve) => solve.sessionId === originalSessionId);
            const source = this.getSessionById(originalSessionId) || this._recoverySessionMetadata.get(originalSessionId);
            const session = {
                id: generateId(), name: 'Recovered solves', createdAt: Date.now(),
                order: this._getNextSessionOrder(),
                scrambleType: source?.scrambleType || DEFAULT_SCRAMBLE_TYPE,
                settings: settings.normalizeSessionSettings(source?.settings || {}),
                storageRevision: 0, storageDiverged: false,
            };
            const copies = originals.map((solve) => ({ ...cloneSolveForPersistence(solve), sessionId: session.id }));
            copies.sort(compareSolvesByTimestamp);
            await db.addSessionWithSolves(this._serializeSession(session), copies);
            this._sessions = this._sessions.filter((existing) => existing.id !== originalSessionId);
            const recoveredIds = new Set(originals.map((solve) => solve.id));
            for (const existing of this._sessions) {
                const remaining = existing.solves.filter((solve) => !recoveredIds.has(solve.id));
                if (remaining.length !== existing.solves.length) setSessionSolves(existing, remaining, existing.solvesLoaded);
            }
            for (const solve of originals) {
                solve.sessionId = session.id;
                this._unsavedSolves.delete(solve.id);
            }
            this._persistUnsavedSolves();
            for (const [operation, error] of this._failedSolvePersistence) {
                const matchesSolve = recoveredIds.has(operation.solveId);
                const matchesDeletedSession = error?.code === 'SESSION_DELETED'
                    && error.sessionId === originalSessionId
                    && Array.isArray(operation.sessionIds)
                    && operation.sessionIds.every((id) => id === originalSessionId);
                if (matchesSolve || matchesDeletedSession) {
                    this._failedSolvePersistence.delete(operation);
                }
            }
            session.storageRevision = 1;
            setSessionSolves(session, copies, true, { storageChunksCanonical: true });
            this._sessions.push(session);
            this._markSolveDataMutation();
            this._commitActiveSession(session, { durable: true });
            this._notifySession('solvesRecovered', originals);
            this._notifySession('solveMoved', { solves: originals, toSessionId: session.id });
            originals.forEach((solve) => this._notifySession('solvePersisted', solve));
            this._notifySession('saveStateChanged');
            return originals.length;
        }, { retryOnFailure: false, allowFailed: true }));
    }

    async getTrainerCaseSolvesSnapshot(trainerId) {
        await this.waitForPendingSolvePersistence();
        return db.getTrainerCaseSolves(trainerId);
    }

    getSolveMutationGeneration() {
        return this._solveMutationGeneration;
    }

    getStatsMutationGeneration() {
        return this._statsMutationGeneration;
    }

    _markSolveDataMutation({ affectsStats = true } = {}) {
        this._solveMutationGeneration += 1;
        if (affectsStats) {
            this._statsMutationGeneration += 1;
        }
        return this._solveMutationGeneration;
    }

    _findBlockingPersistenceError(sessionIds = null) {
        if (this._failedSolvePersistence.size === 0) return null;
        const normalizedIds = Array.isArray(sessionIds) && sessionIds.length > 0
            ? new Set(sessionIds.filter(Boolean))
            : null;
        for (const [operation, error] of this._failedSolvePersistence) {
            if (error?.code !== 'SESSION_DELETED') return error;
            if (!normalizedIds) return error;
            if (error.sessionId && normalizedIds.has(error.sessionId)) return error;
            if (Array.isArray(operation.sessionIds) && operation.sessionIds.some((id) => normalizedIds.has(id))) {
                return error;
            }
        }
        return null;
    }

    _enqueueSolvePersistence(taskFn, {
        onPersisted = null, warningMessage = 'Could not persist solve change:',
        retryOnFailure = true, allowFailed = false, solveId = null, sessionIds = null,
        solveUpdate = null, isSolveDelete = false,
        skipIfDeletedUnsaved = false, skipIfSkippedDeleted = false, isSolveInsert = false,
    } = {}) {
        const normalizedSessionIds = Array.isArray(sessionIds)
            ? sessionIds.filter(Boolean)
            : null;
        const operation = { taskFn, onPersisted, solveId, solveUpdate, isSolveDelete, sessionIds: normalizedSessionIds };
        const run = this._persistenceChain.then(async () => {
            if (skipIfDeletedUnsaved && solveId && (this._deletedUnsavedSolveIds.has(solveId) || this._skippedDeletedSolveIds.has(solveId))) {
                // Only skipping an insert proves that no persisted solve needs deleting.
                if (isSolveInsert) {
                    this._deletedUnsavedSolveIds.delete(solveId);
                    this._skippedDeletedSolveIds.add(solveId);
                }
                return { skippedDeleted: true };
            }
            if (skipIfSkippedDeleted && solveId && this._skippedDeletedSolveIds.has(solveId)) {
                this._skippedDeletedSolveIds.delete(solveId);
                this._deletedUnsavedSolveIds.delete(solveId);
                return { skippedDeleted: true };
            }
            try {
                if (!allowFailed) {
                    const blockingError = this._findBlockingPersistenceError(normalizedSessionIds);
                    if (blockingError) {
                        throw blockingError;
                    }
                }
                return await taskFn();
            } catch (error) {
                if (retryOnFailure) {
                    this._failedSolvePersistence.set(operation, error);
                    this._persistUnsavedSolves();
                    this.emit('saveStateChanged');
                }
                throw error;
            }
        });
        this._persistenceChain = run.catch(() => {});
        return this._trackSolvePersistence(run, { onPersisted, warningMessage });
    }

    _trackSolvePersistence(persistence, { onPersisted = null, warningMessage = 'Could not persist solve change:' } = {}) {
        if (!persistence || typeof persistence.then !== 'function') return persistence;

        this._pendingSolvePersistence.add(persistence);
        persistence.then((result) => {
            if (typeof onPersisted === 'function') onPersisted(result);
        }).catch((error) => {
            console.warn(warningMessage, error);
        }).finally(() => {
            this._pendingSolvePersistence.delete(persistence);
        });

        return persistence;
    }

    // --- Solve CRUD ---

    addSolve(time, scramble, isManual = false, penalty = null, {
        phaseSplits = null,
        phaseCount = null,
        trainerCase = null,
        scrambleType = null,
    } = {}) {
        if (this.isReplacingSession()) throw new Error('Wait for session replacement before recording a solve.');
        this.cancelPendingActivation();
        const session = this.getActiveSession();
        this._markSolveDataMutation();
        const normalizedPhaseSplits = Array.isArray(phaseSplits)
            ? phaseSplits
                .map((value) => Math.round(Number(value)))
                .filter((value) => Number.isFinite(value) && value >= 0)
                .slice(0, 10)
            : [];
        const solve = {
            id: generateId(),
            sessionId: this._activeId,
            time: Math.round(time),
            scramble,
            scrambleType: sanitizeSessionScrambleType(scrambleType ?? session.scrambleType),
            isManual,
            penalty,
            timestamp: Date.now(),
        };
        if (normalizedPhaseSplits.length > 1) {
            solve.phaseSplits = normalizedPhaseSplits;
            solve.phaseCount = normalizePhaseCount(phaseCount, normalizedPhaseSplits.length);
        }
        const trainerId = String(trainerCase?.trainerId ?? '').trim().toLowerCase();
        const caseId = String(trainerCase?.caseId ?? '').trim().toLowerCase();
        if (isTrainerId(trainerId) && caseId) {
            solve.trainerCase = {
                trainerId,
                caseId,
            };
        }
        session.solves.push(solve);
        session.solveCount += 1;
        indexSessionSolve(session, solve, session.solves.length - 1);
        this._unsavedSolves.set(solve.id, solve);
        if (this._hasRecoveryBackup) this._persistUnsavedSolves();
        this._persistAddedSolve(session, solve);
        this.emit('solveAdded', solve);
        return solve;
    }

    _recordSolveRevision(session, revision) {
        if (!Number.isFinite(revision)) return;
        const source = this._pendingDeletion;
        // A gap includes another writer. Keep the older expectation so the
        // delete transaction rejects even after further local saves succeed.
        if (source?.id === session.id && revision === source.storageRevision + 1) {
            source.storageRevision = revision;
        }
        session.storageRevision = revision;
    }

    _persistAddedSolve(session, solve) {
        const persistedSolve = cloneSolveForPersistence(solve);
        this._enqueueSolvePersistence(async () => {
            if (this._deletedUnsavedSolveIds.has(solve.id)) {
                this._deletedUnsavedSolveIds.delete(solve.id);
                this._skippedDeletedSolveIds.add(solve.id);
                return { skippedDeleted: true };
            }
            const expectedNextRevision = session.storageRevision + 1;
            let result;
            try {
                result = await db.addSolve(persistedSolve);
            } catch (error) {
                if (this._deletedUnsavedSolveIds.has(solve.id)) {
                    this._deletedUnsavedSolveIds.delete(solve.id);
                    this._skippedDeletedSolveIds.add(solve.id);
                    return { skippedDeleted: true };
                }
                throw error;
            }
            if (Number.isFinite(result?.storageRevision)) {
                if (result.storageRevision !== expectedNextRevision) {
                    session.storageDiverged = true;
                    session.storageChunksCanonical = false;
                }
                this._recordSolveRevision(session, result.storageRevision);
            } else {
                if (this._deletedUnsavedSolveIds.has(solve.id)) {
                    this._deletedUnsavedSolveIds.delete(solve.id);
                    this._skippedDeletedSolveIds.add(solve.id);
                    return { skippedDeleted: true };
                }
                session.storageDiverged = true;
                session.storageChunksCanonical = false;
                const error = new Error('This session was deleted in another tab. Save the unsaved solves in a new session.');
                error.code = 'SESSION_DELETED';
                error.sessionId = session.id;
                throw error;
            }
            if (result?.rebuilt && session.isSortedByTimestamp !== false && !session.storageDiverged) {
                session.storageChunksCanonical = true;
            }
            this._unsavedSolves.delete(solve.id);
            if (this._hasRecoveryBackup) this._persistUnsavedSolves();
            this.emit('saveStateChanged');
            return result;
        }, {
            solveId: solve.id,
            sessionIds: [session.id],
            skipIfDeletedUnsaved: true,
            isSolveInsert: true,
            onPersisted: (result) => {
                if (Number.isFinite(result?.storageRevision) && !this._deletedUnsavedSolveIds.has(solve.id)) {
                    this.emit('solvePersisted', solve);
                }
            },
            warningMessage: 'Could not persist solve:',
        });
    }

    _findSolveLocation(solveId) {
        for (const session of this._sessions) {
            const indexed = getIndexedSolveEntry(session, solveId);
            if (indexed) {
                return {
                    session,
                    index: indexed.index,
                    solve: indexed.solve,
                };
            }
        }

        return null;
    }

    togglePenalty(solveId, penalty) {
        const location = this._findSolveLocation(solveId);
        const solve = location?.solve;
        let session = location?.session;
        if (!solve || !session || session.id === this._reservedSessionId) return null;
        this._markSolveDataMutation();
        solve.penalty = solve.penalty === penalty ? null : penalty;
        if (this._unsavedSolves.has(solveId)) this._persistUnsavedSolves();
        const persistedSolve = cloneSolveForPersistence(solve);
        const solveIndex = location.index;
        this._enqueueSolvePersistence(async () => {
            if (this._deletedUnsavedSolveIds.has(solveId) || this._skippedDeletedSolveIds.has(solveId)) {
                return { skippedDeleted: true };
            }
            session = this._findSolveLocation(solveId)?.session || session;
            persistedSolve.sessionId = session.id;
            const expectedNextRevision = session.storageRevision + 1;
            const result = await db.updateSolve(persistedSolve, { solveIndex, changedFields: ['penalty'] });
            if (Number.isFinite(result?.storageRevision)) {
                if (result.storageRevision !== expectedNextRevision) {
                    session.storageDiverged = true;
                    session.storageChunksCanonical = false;
                }
                this._recordSolveRevision(session, result.storageRevision);
            } else {
                session.storageDiverged = true;
                session.storageChunksCanonical = false;
            }
            return result;
        }, {
            solveId,
            sessionIds: [session.id],
            solveUpdate: persistedSolve,
            skipIfDeletedUnsaved: true,
            warningMessage: 'Could not persist solve penalty:',
        });
        this.emit('solveUpdated', solve, {
            affectsStats: true,
            solveIndex: location.index,
            changedFields: ['penalty'],
        });
        return solve;
    }

    setSolveComment(solveId, comment) {
        const location = this._findSolveLocation(solveId);
        const solve = location?.solve;
        let session = location?.session;
        if (!solve || !session || session.id === this._reservedSessionId) return;
        this._markSolveDataMutation({ affectsStats: false });
        solve.comment = comment;
        if (this._unsavedSolves.has(solveId)) this._persistUnsavedSolves();
        const persistedSolve = cloneSolveForPersistence(solve);
        const solveIndex = location.index;
        this._enqueueSolvePersistence(async () => {
            if (this._deletedUnsavedSolveIds.has(solveId) || this._skippedDeletedSolveIds.has(solveId)) {
                return { skippedDeleted: true };
            }
            session = this._findSolveLocation(solveId)?.session || session;
            persistedSolve.sessionId = session.id;
            const expectedNextRevision = session.storageRevision + 1;
            const result = await db.updateSolve(persistedSolve, { solveIndex, changedFields: ['comment'] });
            if (Number.isFinite(result?.storageRevision)) {
                if (result.storageRevision !== expectedNextRevision) {
                    session.storageDiverged = true;
                    session.storageChunksCanonical = false;
                }
                this._recordSolveRevision(session, result.storageRevision);
            } else {
                session.storageDiverged = true;
                session.storageChunksCanonical = false;
            }
            return result;
        }, {
            solveId,
            sessionIds: [session.id],
            solveUpdate: persistedSolve,
            skipIfDeletedUnsaved: true,
            warningMessage: 'Could not persist solve comment:',
        });
        this.emit('solveUpdated', solve, {
            affectsStats: false,
            solveIndex: location.index,
            changedFields: ['comment'],
        });
    }

    deleteSolve(solveId) {
        const location = this._findSolveLocation(solveId);
        const session = location?.session;
        if (!session || session.id === this._reservedSessionId) return;
        const solveIndex = location.index;
        if (solveIndex < 0) return;
        if (this._unsavedSolves.has(solveId)
            && Array.from(this._failedSolvePersistence.keys()).some((operation) => operation.solveId === solveId)) {
            this._markSolveDataMutation();
            session.solves.splice(solveIndex, 1);
            session.solveCount = session.solves.length;
            invalidateSolveIndexes(session);
            this._unsavedSolves.delete(solveId);
            this._persistUnsavedSolves();
            for (const [operation] of this._failedSolvePersistence) {
                if (operation.solveId === solveId) this._failedSolvePersistence.delete(operation);
            }
            this.emit('saveStateChanged');
            this.emit('solveDeleted', solveId);
            return;
        }
        const wasUnsavedInFlight = this._unsavedSolves.has(solveId);
        if (wasUnsavedInFlight) {
            this._deletedUnsavedSolveIds.add(solveId);
            this._unsavedSolves.delete(solveId);
            this._persistUnsavedSolves();
        }
        const previousCount = session.solves.length;
        const canReusePrefix = session.storageChunksCanonical === true && session.isSortedByTimestamp !== false;
        this._markSolveDataMutation();
        session.solves.splice(solveIndex, 1);
        session.solveCount = session.solves.length;
        invalidateSolveIndexes(session);
        const solvesSnapshot = session.solves.slice();
        const isSorted = session.isSortedByTimestamp !== false;
        this._enqueueSolvePersistence(async () => {
            if (wasUnsavedInFlight && this._skippedDeletedSolveIds.has(solveId)) {
                this._skippedDeletedSolveIds.delete(solveId);
                this._deletedUnsavedSolveIds.delete(solveId);
                return { skippedDeleted: true };
            }
            this._deletedUnsavedSolveIds.delete(solveId);
            const result = await db.commitBulkSessionChanges([
                {
                    kind: 'replace',
                    sessionId: session.id,
                    solves: solvesSnapshot,
                    startIndex: solveIndex,
                    sorted: isSorted,
                    allowPrefixReuse: canReusePrefix,
                    forceFallback: session.storageDiverged === true,
                    expectedStorageRevision: session.storageRevision,
                    expectedPreviousCount: previousCount,
                    fallbackDeletedIds: [solveId],
                },
            ]);
            this._recordSolveRevision(session, result?.revisions?.[session.id]);
            if (result?.fallbackUsed?.[session.id]) {
                session.storageDiverged = true;
                session.storageChunksCanonical = false;
            } else {
                session.storageChunksCanonical = true;
            }
            return result;
        }, {
            solveId,
            sessionIds: [session.id],
            isSolveDelete: true,
            skipIfSkippedDeleted: wasUnsavedInFlight,
            warningMessage: 'Could not persist solve deletion:',
        });
        this.emit('solveDeleted', solveId);
    }

    async moveSolve(solveId, targetSessionId) {
        const location = this._findSolveLocation(solveId);
        const sourceSession = location?.session;
        const targetSession = this._sessions.find((session) => session.id === targetSessionId);

        if (!sourceSession || !targetSession || sourceSession.id === targetSession.id) return null;
        if (sourceSession.id === this._reservedSessionId || targetSessionId === this._reservedSessionId) return null;

        const sourceIndex = location.index;
        if (sourceIndex === -1) return null;
        this._markSolveDataMutation();

        const previousSourceCount = sourceSession.solves.length;
        const previousSourceCanonical = sourceSession.storageChunksCanonical;
        const previousTargetCount = targetSession.solveCount;
        const previousTargetCanonical = targetSession.storageChunksCanonical;
        const previousTargetAllNonNegative = targetSession.allTimestampsNonNegative;
        const previousTargetSorted = targetSession.isSortedByTimestamp;
        const sourceCanReusePrefix = sourceSession.storageChunksCanonical === true && sourceSession.isSortedByTimestamp !== false;
        const targetCanReusePrefix = targetSession.storageChunksCanonical === true && targetSession.isSortedByTimestamp !== false;

        const [solve] = sourceSession.solves.splice(sourceIndex, 1);
        const shouldSyncTargetSolves = Boolean(
            targetSession.solvesLoaded || (targetSession.solveCount === 0 && !targetSession.storageDiverged),
        );
        const wasTargetSolvesLoaded = targetSession.solvesLoaded;

        sourceSession.solveCount = sourceSession.solves.length;
        targetSession.solveCount += 1;
        solve.sessionId = targetSession.id;

        let insertIndex = 0;
        if (shouldSyncTargetSolves) {
            targetSession.solvesLoaded = true;
            if (targetSession.isSortedByTimestamp === false) {
                targetSession.solves.sort(compareSolvesByTimestamp);
                const sortedMeta = computeSessionTimestampMeta(targetSession.solves);
                targetSession.allTimestampsNonNegative = sortedMeta.allNonNegative;
                targetSession.isSortedByTimestamp = sortedMeta.isSorted;
            }
            insertIndex = findSolveInsertIndex(targetSession.solves, solve);
            targetSession.solves.splice(insertIndex, 0, solve);
            if (!(solve.timestamp >= 0)) {
                targetSession.allTimestampsNonNegative = false;
                targetSession.isSortedByTimestamp = false;
                targetSession.storageChunksCanonical = false;
            }
        }
        invalidateSolveIndexes(sourceSession);
        if (shouldSyncTargetSolves) invalidateSolveIndexes(targetSession);

        const sourceSnapshot = sourceSession.solves.slice();
        const targetSnapshot = shouldSyncTargetSolves ? targetSession.solves.slice() : null;
        const movedSolveCopy = cloneSolveForPersistence(solve);
        const sourceSorted = sourceSession.isSortedByTimestamp !== false;
        const targetSorted = targetSession.isSortedByTimestamp !== false;

        try {
            const movePersistence = this._enqueueSolvePersistence(async () => {
                const dbOps = [
                    {
                        kind: 'replace',
                        sessionId: sourceSession.id,
                        solves: sourceSnapshot,
                        startIndex: sourceIndex,
                        sorted: sourceSorted,
                        allowPrefixReuse: sourceCanReusePrefix,
                        forceFallback: sourceSession.storageDiverged === true,
                        expectedStorageRevision: sourceSession.storageRevision,
                        expectedPreviousCount: previousSourceCount,
                        fallbackDeletedIds: [solveId],
                    },
                    shouldSyncTargetSolves
                        ? {
                            kind: 'replace',
                            sessionId: targetSession.id,
                            solves: targetSnapshot,
                            startIndex: insertIndex,
                            sorted: targetSorted,
                            allowPrefixReuse: targetCanReusePrefix && wasTargetSolvesLoaded,
                            forceFallback: targetSession.storageDiverged === true,
                            expectedStorageRevision: targetSession.storageRevision,
                            expectedPreviousCount: previousTargetCount,
                            fallbackIncomingSolves: [movedSolveCopy],
                        }
                        : {
                            kind: 'mergeIntoUnloaded',
                            sessionId: targetSession.id,
                            incomingSolves: [movedSolveCopy],
                        },
                ];
                const result = await db.commitBulkSessionChanges(dbOps, { requireAllSessions: true });
                this._recordSolveRevision(sourceSession, result?.revisions?.[sourceSession.id]);
                this._recordSolveRevision(targetSession, result?.revisions?.[targetSession.id]);
                if (result?.fallbackUsed?.[sourceSession.id]) {
                    sourceSession.storageDiverged = true;
                    sourceSession.storageChunksCanonical = false;
                } else {
                    sourceSession.storageChunksCanonical = true;
                }
                if (shouldSyncTargetSolves) {
                    if (result?.fallbackUsed?.[targetSession.id]) {
                        targetSession.storageDiverged = true;
                        targetSession.storageChunksCanonical = false;
                    } else {
                        targetSession.storageChunksCanonical = true;
                    }
                }
                return result;
            }, {
                retryOnFailure: false,
                sessionIds: [sourceSession.id, targetSession.id],
                warningMessage: 'Could not persist solve move:',
            });
            await movePersistence;
        } catch (error) {
            solve.sessionId = sourceSession.id;
            sourceSession.solves.splice(sourceIndex, 0, solve);
            sourceSession.solveCount = previousSourceCount;
            sourceSession.storageChunksCanonical = previousSourceCanonical;
            targetSession.solveCount = previousTargetCount;
            targetSession.storageChunksCanonical = previousTargetCanonical;
            targetSession.allTimestampsNonNegative = previousTargetAllNonNegative;
            targetSession.isSortedByTimestamp = previousTargetSorted;

            if (shouldSyncTargetSolves) {
                targetSession.solvesLoaded = wasTargetSolvesLoaded;
                targetSession.solves = targetSession.solves.filter((entry) => entry.id !== solve.id);
            }
            invalidateSolveIndexes(sourceSession);
            if (shouldSyncTargetSolves) invalidateSolveIndexes(targetSession);

            this._notifySession('sessionStateChanged', 'summaries');
            throw error;
        }

        this.emit('solveMoved', {
            solve,
            solves: [solve],
            fromSessionId: sourceSession.id,
            toSessionId: targetSession.id,
        });

        return solve;
    }

    async bulkDeleteSolves(solveIds, { onProgress = null } = {}) {
        const session = this.getActiveSession();
        if (!session || session.id === this._reservedSessionId) return 0;

        const solveIdSet = solveIds instanceof Set ? solveIds : new Set(solveIds);
        if (solveIdSet.size === 0) return 0;

        const previousSolves = session.solves;
        const previousSolveCount = session.solveCount;
        const n = previousSolves.length;
        const deletedSolveIds = [];
        const remainingSolves = [];
        let firstRemovedIndex = -1;

        // Single tight O(N) pass — ~2-4ms for 100k solves (no O(K*N) splice, no artificial rAF sleeps)
        for (let index = 0; index < n; index += 1) {
            const solve = previousSolves[index];
            if (solveIdSet.has(solve.id)) {
                if (firstRemovedIndex === -1) firstRemovedIndex = index;
                deletedSolveIds.push(solve.id);
            } else {
                remainingSolves.push(solve);
            }
        }

        if (deletedSolveIds.length === 0) return 0;

        const reportProgress = (snapshot) => {
            if (typeof onProgress !== 'function') return;
            onProgress({
                action: 'delete',
                selectedCount: deletedSolveIds.length,
                totalWork: deletedSolveIds.length,
                ...snapshot,
            });
        };

        const previousCanonical = session.storageChunksCanonical;
        const canReusePrefix = session.storageChunksCanonical === true && session.isSortedByTimestamp !== false;
        this._markSolveDataMutation();
        session.solves = remainingSolves;
        session.solveCount = remainingSolves.length;
        invalidateSolveIndexes(session);

        const solvesSnapshot = remainingSolves.slice();
        const isSorted = session.isSortedByTimestamp !== false;

        try {
            reportProgress({
                phase: 'writing',
                completed: 0,
                total: deletedSolveIds.length,
                processed: 0,
                percent: 10,
            });

            const deletePersistence = this._enqueueSolvePersistence(async () => {
                const result = await db.commitBulkSessionChanges([
                    {
                        kind: 'replace',
                        sessionId: session.id,
                        solves: solvesSnapshot,
                        startIndex: firstRemovedIndex,
                        sorted: isSorted,
                        allowPrefixReuse: canReusePrefix,
                        forceFallback: session.storageDiverged === true,
                        expectedStorageRevision: session.storageRevision,
                        expectedPreviousCount: previousSolveCount,
                        fallbackDeletedIds: deletedSolveIds,
                    },
                ], {
                    onProgress: ({ completed, total }) => {
                        const ratio = total > 0 ? completed / total : 1;
                        reportProgress({
                            phase: 'writing',
                            completed: Math.round(deletedSolveIds.length * ratio),
                            total: deletedSolveIds.length,
                            processed: Math.round(deletedSolveIds.length * ratio),
                            percent: 10 + Math.round(ratio * 90),
                        });
                    },
                });
                this._recordSolveRevision(session, result?.revisions?.[session.id]);
                if (result?.fallbackUsed?.[session.id]) {
                    session.storageDiverged = true;
                    session.storageChunksCanonical = false;
                } else {
                    session.storageChunksCanonical = true;
                }
                return result;
            }, {
                retryOnFailure: false,
                sessionIds: [session.id],
                warningMessage: 'Could not persist bulk solve deletion:',
            });
            await deletePersistence;
        } catch (error) {
            session.solves = previousSolves;
            session.solveCount = previousSolveCount;
            session.storageChunksCanonical = previousCanonical;
            invalidateSolveIndexes(session);
            this._notifySession('sessionStateChanged', 'summaries');
            throw error;
        }

        reportProgress({
            phase: 'complete',
            completed: deletedSolveIds.length,
            total: deletedSolveIds.length,
            processed: deletedSolveIds.length,
            percent: 100,
        });

        this.emit('solveDeleted', deletedSolveIds);
        return deletedSolveIds.length;
    }

    async bulkMoveSolves(solveIds, targetSessionId, { onProgress = null } = {}) {
        const sourceSession = this.getActiveSession();
        const targetSession = this._sessions.find((session) => session.id === targetSessionId);

        if (!sourceSession || !targetSession || sourceSession.id === targetSession.id) return 0;
        if (sourceSession.id === this._reservedSessionId || targetSessionId === this._reservedSessionId) return 0;

        const solveIdSet = solveIds instanceof Set ? solveIds : new Set(solveIds);
        if (solveIdSet.size === 0) return 0;

        const previousSourceSolves = sourceSession.solves;
        const previousSourceSolveCount = sourceSession.solveCount;
        const previousTargetSolves = targetSession.solves;
        const previousTargetSolveCount = targetSession.solveCount;
        const previousTargetSolvesLoaded = targetSession.solvesLoaded;

        const n = previousSourceSolves.length;
        const remainingSolves = [];
        const movedSolves = [];
        let firstRemovedIndex = -1;

        // Single tight O(N) pass — ~2-4ms for 100k solves (no O(K*N) splice, no artificial rAF sleeps)
        for (let index = 0; index < n; index += 1) {
            const solve = previousSourceSolves[index];
            if (solveIdSet.has(solve.id)) {
                if (firstRemovedIndex === -1) firstRemovedIndex = index;
                movedSolves.push(solve);
            } else {
                remainingSolves.push(solve);
            }
        }

        if (movedSolves.length === 0) return 0;

        const reportProgress = (snapshot) => {
            if (typeof onProgress !== 'function') return;
            onProgress({
                action: 'move',
                selectedCount: movedSolves.length,
                targetSessionId: targetSession.id,
                targetSessionName: targetSession.name,
                totalWork: movedSolves.length,
                ...snapshot,
            });
        };

        const previousSourceCanonical = sourceSession.storageChunksCanonical;
        const previousTargetCanonical = targetSession.storageChunksCanonical;
        const previousTargetAllNonNegative = targetSession.allTimestampsNonNegative;
        const previousTargetSorted = targetSession.isSortedByTimestamp;
        const sourceCanReusePrefix = sourceSession.storageChunksCanonical === true && sourceSession.isSortedByTimestamp !== false;
        const targetCanReusePrefix = targetSession.storageChunksCanonical === true && targetSession.isSortedByTimestamp !== false;

        this._markSolveDataMutation();
        const shouldSyncTargetSolves = Boolean(
            targetSession.solvesLoaded || (targetSession.solveCount === 0 && !targetSession.storageDiverged),
        );

        sourceSession.solves = remainingSolves;
        sourceSession.solveCount = remainingSolves.length;
        targetSession.solveCount += movedSolves.length;

        for (let i = 0; i < movedSolves.length; i += 1) {
            movedSolves[i].sessionId = targetSession.id;
        }
        invalidateSolveIndexes(sourceSession);

        let firstInsertedIndex = 0;
        if (shouldSyncTargetSolves) {
            targetSession.solvesLoaded = true;
            const targetSolvesSorted = targetSession.isSortedByTimestamp !== false
                ? targetSession.solves
                : targetSession.solves.slice().sort(compareSolvesByTimestamp);
            const movedSolvesSorted = sourceSession.isSortedByTimestamp !== false
                ? movedSolves
                : movedSolves.slice().sort(compareSolvesByTimestamp);
            const mergeResult = mergeSolvesByTimestampFast(targetSolvesSorted, movedSolvesSorted);
            firstInsertedIndex = targetSession.isSortedByTimestamp !== false
                ? mergeResult.firstChangedIndex
                : 0;
            setSessionSolves(targetSession, mergeResult.merged, true);
        }

        const sourceSnapshot = remainingSolves.slice();
        const targetSnapshot = shouldSyncTargetSolves ? targetSession.solves.slice() : null;
        const movedIds = movedSolves.map((solve) => solve.id);
        const movedCopies = movedSolves.map((solve) => cloneSolveForPersistence(solve));
        const sourceSorted = sourceSession.isSortedByTimestamp !== false;
        const targetSorted = targetSession.isSortedByTimestamp !== false;

        try {
            reportProgress({
                phase: 'writing',
                completed: 0,
                total: movedSolves.length,
                processed: 0,
                percent: 10,
            });

            const movePersistence = this._enqueueSolvePersistence(async () => {
                const dbOps = [
                    {
                        kind: 'replace',
                        sessionId: sourceSession.id,
                        solves: sourceSnapshot,
                        startIndex: firstRemovedIndex,
                        sorted: sourceSorted,
                        allowPrefixReuse: sourceCanReusePrefix,
                        forceFallback: sourceSession.storageDiverged === true,
                        expectedStorageRevision: sourceSession.storageRevision,
                        expectedPreviousCount: previousSourceSolveCount,
                        fallbackDeletedIds: movedIds,
                    },
                    shouldSyncTargetSolves
                        ? {
                            kind: 'replace',
                            sessionId: targetSession.id,
                            solves: targetSnapshot,
                            startIndex: firstInsertedIndex,
                            sorted: targetSorted,
                            allowPrefixReuse: targetCanReusePrefix && previousTargetSolvesLoaded,
                            forceFallback: targetSession.storageDiverged === true,
                            expectedStorageRevision: targetSession.storageRevision,
                            expectedPreviousCount: previousTargetSolveCount,
                            fallbackIncomingSolves: movedCopies,
                        }
                        : {
                            kind: 'mergeIntoUnloaded',
                            sessionId: targetSession.id,
                            incomingSolves: movedCopies,
                        },
                ];

                const result = await db.commitBulkSessionChanges(dbOps, {
                    requireAllSessions: true,
                    onProgress: ({ completed, total }) => {
                        const ratio = total > 0 ? completed / total : 1;
                        reportProgress({
                            phase: 'writing',
                            completed: Math.round(movedSolves.length * ratio),
                            total: movedSolves.length,
                            processed: Math.round(movedSolves.length * ratio),
                            percent: 10 + Math.round(ratio * 90),
                        });
                    },
                });
                this._recordSolveRevision(sourceSession, result?.revisions?.[sourceSession.id]);
                this._recordSolveRevision(targetSession, result?.revisions?.[targetSession.id]);
                if (result?.fallbackUsed?.[sourceSession.id]) {
                    sourceSession.storageDiverged = true;
                    sourceSession.storageChunksCanonical = false;
                } else {
                    sourceSession.storageChunksCanonical = true;
                }
                if (shouldSyncTargetSolves) {
                    if (result?.fallbackUsed?.[targetSession.id]) {
                        targetSession.storageDiverged = true;
                        targetSession.storageChunksCanonical = false;
                    } else {
                        targetSession.storageChunksCanonical = true;
                    }
                }
                return result;
            }, {
                retryOnFailure: false,
                sessionIds: [sourceSession.id, targetSession.id],
                warningMessage: 'Could not persist bulk solve move:',
            });
            await movePersistence;
        } catch (error) {
            sourceSession.solves = previousSourceSolves;
            sourceSession.solveCount = previousSourceSolveCount;
            sourceSession.storageChunksCanonical = previousSourceCanonical;
            targetSession.solves = previousTargetSolves;
            targetSession.solveCount = previousTargetSolveCount;
            targetSession.solvesLoaded = previousTargetSolvesLoaded;
            targetSession.storageChunksCanonical = previousTargetCanonical;
            targetSession.allTimestampsNonNegative = previousTargetAllNonNegative;
            targetSession.isSortedByTimestamp = previousTargetSorted;

            for (let i = 0; i < movedSolves.length; i += 1) {
                movedSolves[i].sessionId = sourceSession.id;
            }
            invalidateSolveIndexes(sourceSession);
            if (shouldSyncTargetSolves) invalidateSolveIndexes(targetSession);

            this._notifySession('sessionStateChanged', 'summaries');
            throw error;
        }

        reportProgress({
            phase: 'complete',
            completed: movedSolves.length,
            total: movedSolves.length,
            processed: movedSolves.length,
            percent: 100,
        });

        this.emit('solveMoved', {
            solveIds: movedSolves.map((solve) => solve.id),
            solves: movedSolves,
            fromSessionId: sourceSession.id,
            toSessionId: targetSession.id,
        });

        return movedSolves.length;
    }

    /**
     * Get solves for the active session, filtered by current stats filter.
     * Always returns oldest-first order.
     * @returns {object[]}
     */
    getFilteredSolves() {
        return this.getFilteredSolvesForSessionId(this._activeId);
    }

    getFilteredSolvesForSessionId(sessionId) {
        const session = this.getSessionById(sessionId);
        if (!session) return [];

        const solves = session.solves;
        if (solves.length === 0) return solves;

        const filter = settings.get('statsFilter');
        let cutoff = 0;

        switch (filter) {
            case 'today':
                cutoff = getStartOfToday();
                break;
            case 'week':
                cutoff = getStartOfWeek();
                break;
            case 'month':
                cutoff = getStartOfMonth();
                break;
            case 'custom': {
                const customDuration = settings.get('customFilterDuration');
                const customFilter = parseCustomStatsFilter(customDuration);
                if (customFilter?.mode === 'count') {
                    const count = customFilter.solveCount;
                    if (count >= solves.length) return solves;
                    const cacheKey = `count:${count}:${this._solveMutationGeneration}`;
                    if (session._filteredCache?.key === cacheKey) {
                        return session._filteredCache.result;
                    }
                    const result = solves.slice(-count);
                    session._filteredCache = { key: cacheKey, result };
                    return result;
                }
                if (customFilter?.mode === 'duration') {
                    cutoff = Date.now() - customFilter.durationMs;
                }
                break;
            }
            default: // 'all'
                cutoff = 0;
        }

        if (cutoff === 0 && session.allTimestampsNonNegative !== false) {
            return solves;
        }

        if (filter !== 'custom') {
            const cacheKey = `${filter}:${cutoff}:${this._solveMutationGeneration}`;
            if (session._filteredCache?.key === cacheKey) {
                return session._filteredCache.result;
            }

            const result = session.isSortedByTimestamp !== false
                ? solves.slice(findFirstTimestampIndex(solves, cutoff))
                : solves.filter((s) => s.timestamp >= cutoff);
            session._filteredCache = { key: cacheKey, result };
            return result;
        }

        return session.isSortedByTimestamp !== false
            ? solves.slice(findFirstTimestampIndex(solves, cutoff))
            : solves.filter((s) => s.timestamp >= cutoff);
    }

    /**
     * Get ALL solves for the active session (unfiltered).
     * @returns {object[]}
     */
    getAllSolves() {
        const session = this.getActiveSession();
        return session ? session.solves : [];
    }
}

export const sessionManager = new SessionManager();
