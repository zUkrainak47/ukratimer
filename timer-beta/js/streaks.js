import * as db from './db.js?v=2026121203';

const DAY_COUNTS_CACHE_KEY = 'cubetimer_dailyStreakDayCountsCache_v1';

// Fast local-day boundary cache: avoids constructing Date objects & string padding
// on consecutive chronological solve timestamps in the same local calendar day.
const DAY_KEY_TZ_RECHECK_MS = 60000;
let _cachedDayStartMs = NaN;
let _cachedDayEndMs = NaN;
let _cachedDayKey = '';
let _cachedDayTzOffset = NaN;
let _cachedDayCheckedAt = 0;

function resetDayKeyCache() {
    _cachedDayStartMs = NaN;
    _cachedDayEndMs = NaN;
    _cachedDayKey = '';
    _cachedDayTzOffset = NaN;
    _cachedDayCheckedAt = 0;
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
            resetDayKeyCache();
        }
    });
}

export function toDayKey(timestamp) {
    if (timestamp >= _cachedDayStartMs && timestamp < _cachedDayEndMs) {
        const now = Date.now();
        if ((now - _cachedDayCheckedAt) < DAY_KEY_TZ_RECHECK_MS) {
            return _cachedDayKey;
        }
        if (new Date(_cachedDayStartMs).getTimezoneOffset() === _cachedDayTzOffset) {
            _cachedDayCheckedAt = now;
            return _cachedDayKey;
        }
        resetDayKeyCache();
    }

    const date = new Date(timestamp);
    const year = date.getFullYear();
    const monthIndex = date.getMonth();
    const dayNum = date.getDate();

    const startDate = new Date(year, monthIndex, dayNum);
    const startMs = startDate.getTime();
    const endMs = new Date(year, monthIndex, dayNum + 1).getTime();
    const month = monthIndex < 9 ? `0${monthIndex + 1}` : String(monthIndex + 1);
    const day = dayNum < 10 ? `0${dayNum}` : String(dayNum);
    const key = `${year}-${month}-${day}`;

    if (timestamp >= startMs && timestamp < endMs) {
        _cachedDayStartMs = startMs;
        _cachedDayEndMs = endMs;
        _cachedDayKey = key;
        _cachedDayTzOffset = startDate.getTimezoneOffset();
        _cachedDayCheckedAt = Date.now();
    }

    return key;
}

export function dayKeyToTimestamp(dayKey) {
    const [year, month, day] = String(dayKey).split('-').map(Number);
    return new Date(year, (month || 1) - 1, day || 1).getTime();
}

export function shiftDayKey(dayKey, amount) {
    const [year, month, day] = String(dayKey).split('-').map(Number);
    const date = new Date(year, (month || 1) - 1, day || 1);
    date.setDate(date.getDate() + amount);
    return toDayKey(date.getTime());
}

export function normalizeDailyStreakGoal(value, fallback = 0) {
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue)) return fallback;

    const normalized = Math.max(0, Math.floor(numericValue));
    return normalized;
}

function getSolveDayKey(solve) {
    return solve && Number.isFinite(solve.timestamp) ? toDayKey(solve.timestamp) : '';
}

function cloneSolve(solve) {
    if (!solve || typeof solve !== 'object') return solve;

    return {
        ...solve,
        ...(Array.isArray(solve.phaseSplits) ? { phaseSplits: [...solve.phaseSplits] } : {}),
    };
}

function incrementDayCount(dayCounts, dayKey) {
    if (!dayKey) return;
    dayCounts.set(dayKey, (dayCounts.get(dayKey) || 0) + 1);
}

function decrementDayCount(dayCounts, dayKey) {
    if (!dayKey) return;

    const nextCount = (dayCounts.get(dayKey) || 0) - 1;
    if (nextCount > 0) {
        dayCounts.set(dayKey, nextCount);
    } else {
        dayCounts.delete(dayKey);
    }
}

function loadCachedDayCounts() {
    if (typeof localStorage === 'undefined') return null;
    try {
        const raw = localStorage.getItem(DAY_COUNTS_CACHE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
        const map = new Map();
        for (const [key, count] of Object.entries(parsed)) {
            if (typeof key === 'string' && Number.isFinite(count) && count > 0) {
                map.set(key, Math.floor(count));
            }
        }
        return map;
    } catch (_err) {
        return null;
    }
}

export function clearCachedDayCounts() {
    if (typeof dailyStreakStore !== 'undefined' && dailyStreakStore) {
        dailyStreakStore._cancelScheduledPersistDayCounts();
    }
    if (typeof localStorage === 'undefined') return;
    try {
        localStorage.removeItem(DAY_COUNTS_CACHE_KEY);
    } catch (_err) {
        /* Ignore storage errors */
    }
}

function saveCachedDayCounts(dayCounts) {
    if (typeof localStorage === 'undefined') return;
    try {
        const obj = {};
        dayCounts.forEach((count, key) => {
            if (count > 0) obj[key] = count;
        });
        localStorage.setItem(DAY_COUNTS_CACHE_KEY, JSON.stringify(obj));
    } catch (_err) {
        /* Ignore storage quota errors */
    }
}

function computeDailyStreakStateFromDayCounts(dayCounts, goal, now = Date.now()) {
    const normalizedGoal = normalizeDailyStreakGoal(goal);
    const todayKey = toDayKey(now);

    if (normalizedGoal === 0) {
        return {
            disabled: true,
            goal: 0,
            currentStreak: 0,
            todayCount: 0,
            progressRatio: 0,
            progressPercent: 0,
            remainingToday: 0,
            goalMetToday: false,
            yesterdayMetGoal: false,
            isAtRisk: false,
            hasActiveStreak: false,
            todayKey,
        };
    }

    const todayCount = dayCounts.get(todayKey) || 0;
    const yesterdayKey = shiftDayKey(todayKey, -1);
    const goalMetToday = todayCount >= normalizedGoal;
    const yesterdayMetGoal = (dayCounts.get(yesterdayKey) || 0) >= normalizedGoal;
    const anchorKey = goalMetToday ? todayKey : yesterdayKey;

    let currentStreak = 0;
    let cursorKey = anchorKey;
    while ((dayCounts.get(cursorKey) || 0) >= normalizedGoal) {
        currentStreak += 1;
        cursorKey = shiftDayKey(cursorKey, -1);
    }

    const remainingToday = Math.max(0, normalizedGoal - todayCount);
    const progressRatio = normalizedGoal > 0 ? Math.min(1, todayCount / normalizedGoal) : 0;

    return {
        disabled: false,
        goal: normalizedGoal,
        currentStreak,
        todayCount,
        progressRatio,
        progressPercent: Math.round(progressRatio * 100),
        remainingToday,
        goalMetToday,
        yesterdayMetGoal,
        isAtRisk: !goalMetToday && currentStreak > 0 && yesterdayMetGoal,
        hasActiveStreak: currentStreak > 0,
        todayKey,
    };
}

export function computeDailyStreakState(solves, goal, now = Date.now()) {
    const dayCounts = new Map();

    (Array.isArray(solves) ? solves : []).forEach((solve) => {
        incrementDayCount(dayCounts, getSolveDayKey(solve));
    });

    return computeDailyStreakStateFromDayCounts(dayCounts, goal, now);
}

export class DailyStreakStore {
    constructor() {
        this._solves = new Map();
        this._solveDayKeys = new Map();
        const cachedDayCounts = loadCachedDayCounts();
        this._dayCounts = cachedDayCounts || new Map();
        this._hasDayCounts = cachedDayCounts !== null;
        this._solvesHydrated = false;
        this._dayEntriesLoaded = false;
        this._hydratePromise = null;
        this._initPromise = null;
        this._inFlightRecorders = new Set();
        this._preInitMutations = [];
        this._persistTimer = 0;
        this._trackingEnabled = true;
        this._changeListeners = new Set();
    }

    onChange(listener) {
        if (typeof listener !== 'function') return () => {};
        this._changeListeners.add(listener);
        return () => {
            this._changeListeners.delete(listener);
        };
    }

    _emitChange() {
        this._changeListeners.forEach((listener) => {
            try {
                listener(this);
            } catch (error) {
                console.warn('DailyStreakStore change listener failed:', error);
            }
        });
    }

    setTrackingEnabled(enabled) {
        const nextEnabled = Boolean(enabled);
        if (this._trackingEnabled === nextEnabled) return;
        this._trackingEnabled = nextEnabled;
        if (!nextEnabled && !this._dayEntriesLoaded && !this._solvesHydrated && this._inFlightRecorders.size === 0) {
            this._preInitMutations.length = 0;
        }
    }

    _shouldIgnoreUnloadedMutation() {
        return !this._trackingEnabled
            && !this._dayEntriesLoaded
            && !this._solvesHydrated
            && this._inFlightRecorders.size === 0;
    }

    _recordMutation(mutation) {
        if (!this._dayEntriesLoaded && !this._solvesHydrated) {
            this._preInitMutations.push(mutation);
        }
        this._inFlightRecorders.forEach((log) => {
            log.push(mutation);
        });
    }

    _replayMutations(mutations) {
        for (let i = 0; i < mutations.length; i += 1) {
            const mutation = mutations[i];
            if (mutation.type === 'upsert') {
                this._upsertSolveInternal(mutation.solve);
            } else if (mutation.type === 'update') {
                this._updateExistingSolveInternal(mutation.solve);
            } else if (mutation.type === 'move') {
                this._updateMovedSolvesInternal(mutation.solves);
            } else if (mutation.type === 'delete') {
                for (let j = 0; j < mutation.solveIds.length; j += 1) {
                    const solveId = mutation.solveIds[j];
                    if (!solveId) continue;
                    const prevDayKey = this._solveDayKeys.get(solveId);
                    if (prevDayKey) {
                        decrementDayCount(this._dayCounts, prevDayKey);
                        this._solveDayKeys.delete(solveId);
                    }
                    this._solves.delete(solveId);
                }
            }
        }
    }

    _cancelScheduledPersistDayCounts() {
        if (!this._persistTimer) return;
        if (typeof window !== 'undefined' && typeof window.clearTimeout === 'function') {
            window.clearTimeout(this._persistTimer);
        }
        this._persistTimer = 0;
    }

    _schedulePersistDayCounts() {
        if (typeof window === 'undefined' || typeof window.setTimeout !== 'function') {
            saveCachedDayCounts(this._dayCounts);
            return;
        }
        if (this._persistTimer) return;
        this._persistTimer = window.setTimeout(() => {
            this._persistTimer = 0;
            saveCachedDayCounts(this._dayCounts);
        }, 250);
    }

    async init({ force = false } = {}) {
        if (!force && this._dayEntriesLoaded) return this;
        while (this._initPromise) {
            await this._initPromise;
            if (!force) return this;
        }

        const replayLog = force ? [] : this._preInitMutations.slice();
        this._inFlightRecorders.add(replayLog);

        const currentPromise = db.getSolveDayEntries()
            .then((entries) => {
                this._inFlightRecorders.delete(replayLog);
                // Only overwrite if no concurrent full hydration completed with newer data
                if (!this._solvesHydrated || force) {
                    this.replaceDayEntries(entries, { persist: false });
                    this._replayMutations(replayLog);
                    saveCachedDayCounts(this._dayCounts);
                    this._emitChange();
                } else {
                    this._dayEntriesLoaded = true;
                    this._preInitMutations.length = 0;
                }
                return this;
            })
            .finally(() => {
                this._inFlightRecorders.delete(replayLog);
                if (this._initPromise === currentPromise) {
                    this._initPromise = null;
                }
            });
        this._initPromise = currentPromise;
        return currentPromise;
    }

    replaceDayEntries(entries, { persist = true } = {}) {
        this._cancelScheduledPersistDayCounts();
        this._solves.clear();
        this._solveDayKeys.clear();
        this._dayCounts.clear();
        this._solvesHydrated = false;
        this._dayEntriesLoaded = true;
        this._hasDayCounts = true;
        this._preInitMutations.length = 0;

        if (Array.isArray(entries)) {
            for (let i = 0; i < entries.length; i += 1) {
                const entry = entries[i];
                if (!entry?.id || !Number.isFinite(entry.timestamp)) continue;
                const dayKey = toDayKey(entry.timestamp);
                this._solveDayKeys.set(entry.id, dayKey);
                incrementDayCount(this._dayCounts, dayKey);
            }
        }

        if (persist) saveCachedDayCounts(this._dayCounts);
    }

    replaceAll(solves, { persist = true } = {}) {
        this._cancelScheduledPersistDayCounts();
        this._solves.clear();
        this._solveDayKeys.clear();
        this._dayCounts.clear();
        this._solvesHydrated = true;
        this._dayEntriesLoaded = true;
        this._hasDayCounts = true;
        this._preInitMutations.length = 0;

        if (Array.isArray(solves)) {
            for (let i = 0; i < solves.length; i += 1) {
                this._upsertSolveInternal(solves[i]);
            }
        }

        if (persist) saveCachedDayCounts(this._dayCounts);
    }

    async ensureSolvesHydrated({ force = false } = {}) {
        if (!force && this._solvesHydrated) return this;
        while (this._hydratePromise) {
            await this._hydratePromise;
            if (!force) return this;
        }

        const replayLog = force ? [] : this._preInitMutations.slice();
        this._inFlightRecorders.add(replayLog);

        const currentPromise = db.getAllData()
            .then(({ solves }) => {
                this._inFlightRecorders.delete(replayLog);
                this.replaceAll(solves, { persist: false });
                this._replayMutations(replayLog);
                saveCachedDayCounts(this._dayCounts);
                this._emitChange();
                return this;
            })
            .finally(() => {
                this._inFlightRecorders.delete(replayLog);
                if (this._hydratePromise === currentPromise) {
                    this._hydratePromise = null;
                }
            });
        this._hydratePromise = currentPromise;
        return currentPromise;
    }

    _upsertSolveInternal(solve) {
        if (!solve?.id) return;

        const previousDayKey = this._solveDayKeys.get(solve.id);
        decrementDayCount(this._dayCounts, previousDayKey);

        const nextDayKey = getSolveDayKey(solve);
        if (nextDayKey) {
            this._solveDayKeys.set(solve.id, nextDayKey);
            incrementDayCount(this._dayCounts, nextDayKey);
        } else {
            this._solveDayKeys.delete(solve.id);
        }

        if (this._solvesHydrated) {
            const storedSolve = cloneSolve(solve);
            this._solves.set(storedSolve.id, storedSolve);
        }
    }

    _updateExistingSolveInternal(solve) {
        if (!solve?.id) return;
        // Updating penalty/comment on an existing solve never changes its timestamp;
        // only update solves already tracked so we never double-count or fabricate phantom counts.
        if (this._solveDayKeys.has(solve.id)) {
            this._upsertSolveInternal(solve);
            return;
        }
        if (this._solvesHydrated && this._solves.has(solve.id)) {
            const storedSolve = cloneSolve(solve);
            this._solves.set(storedSolve.id, storedSolve);
        }
    }

    _updateMovedSolvesInternal(solves) {
        if (!this._solvesHydrated || !Array.isArray(solves) || solves.length === 0) return;
        for (let i = 0; i < solves.length; i += 1) {
            const solve = solves[i];
            if (!solve?.id) continue;
            const existing = this._solves.get(solve.id);
            if (existing) {
                existing.sessionId = solve.sessionId;
            }
        }
    }

    upsertSolve(solve) {
        if (!solve?.id || this._shouldIgnoreUnloadedMutation()) return;
        const copy = cloneSolve(solve);
        this._recordMutation({ type: 'upsert', solve: copy });
        this._upsertSolveInternal(copy);
        this._schedulePersistDayCounts();
    }

    updateSolve(solve) {
        if (!solve?.id || this._shouldIgnoreUnloadedMutation()) return;
        const copy = cloneSolve(solve);
        this._recordMutation({ type: 'update', solve: copy });
        this._updateExistingSolveInternal(copy);
    }

    updateMovedSolves(solves) {
        // Moving solves between sessions never changes timestamps or daily counts;
        // only update cached solve copies if full solve hydration is active.
        if (!Array.isArray(solves) || solves.length === 0 || this._shouldIgnoreUnloadedMutation()) return;
        const copies = solves.map((solve) => (solve?.id ? { id: solve.id, sessionId: solve.sessionId } : null)).filter(Boolean);
        if (copies.length === 0) return;
        this._recordMutation({ type: 'move', solves: copies });
        this._updateMovedSolvesInternal(copies);
    }

    deleteSolve(solveIdOrIds) {
        if (this._shouldIgnoreUnloadedMutation()) return;
        const solveIds = (Array.isArray(solveIdOrIds) ? solveIdOrIds : [solveIdOrIds]).filter(Boolean);
        if (solveIds.length === 0) return;
        let unknownDeleted = false;
        this._recordMutation({ type: 'delete', solveIds: solveIds.slice() });

        for (let i = 0; i < solveIds.length; i += 1) {
            const solveId = solveIds[i];
            const prevDayKey = this._solveDayKeys.get(solveId);
            if (prevDayKey) {
                decrementDayCount(this._dayCounts, prevDayKey);
                this._solveDayKeys.delete(solveId);
            } else if (!this._dayEntriesLoaded) {
                unknownDeleted = true;
            }
            this._solves.delete(solveId);
        }

        if (unknownDeleted) {
            this._dayEntriesLoaded = false;
            void this.init().catch(() => {});
            return;
        }
        this._schedulePersistDayCounts();
    }

    getSolves() {
        return Array.from(this._solves.values(), cloneSolve);
    }

    getState(goal, now = Date.now()) {
        const state = computeDailyStreakStateFromDayCounts(this._dayCounts, goal, now);
        return { ...state, loading: !state.disabled && !this._hasDayCounts };
    }
}

export const dailyStreakStore = new DailyStreakStore();
