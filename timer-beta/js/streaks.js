import * as db from './db.js?v=2026120904';

const DAY_COUNTS_CACHE_KEY = 'cubetimer_dailyStreakDayCountsCache_v1';

// Fast local-day boundary cache: avoids constructing Date objects & string padding
// on consecutive chronological solve timestamps in the same local calendar day.
let _cachedDayStartMs = NaN;
let _cachedDayEndMs = NaN;
let _cachedDayKey = '';

export function toDayKey(timestamp) {
    if (timestamp >= _cachedDayStartMs && timestamp < _cachedDayEndMs) {
        return _cachedDayKey;
    }

    const date = new Date(timestamp);
    const year = date.getFullYear();
    const monthIndex = date.getMonth();
    const dayNum = date.getDate();

    const startMs = new Date(year, monthIndex, dayNum).getTime();
    const endMs = new Date(year, monthIndex, dayNum + 1).getTime();
    const month = monthIndex < 9 ? `0${monthIndex + 1}` : String(monthIndex + 1);
    const day = dayNum < 10 ? `0${dayNum}` : String(dayNum);
    const key = `${year}-${month}-${day}`;

    if (timestamp >= startMs && timestamp < endMs) {
        _cachedDayStartMs = startMs;
        _cachedDayEndMs = endMs;
        _cachedDayKey = key;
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
        this._dayCounts = loadCachedDayCounts() || new Map();
        this._solvesHydrated = false;
        this._dayEntriesLoaded = false;
        this._hydratePromise = null;
        this._initPromise = null;
        this._mutationSeq = 0;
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
        if (this._initPromise) {
            await this._initPromise;
            if (!force) return this;
        }

        const startMutationSeq = this._mutationSeq;
        this._initPromise = db.getSolveDayEntries()
            .then((entries) => {
                // Only overwrite if no concurrent full hydration completed with newer data
                if (!this._solvesHydrated || force) {
                    this.replaceDayEntries(entries);
                }
                this._dayEntriesLoaded = true;
                // If mutations happened while reading IDB, schedule a quiet follow-up reconcile
                if (this._mutationSeq !== startMutationSeq) {
                    this._dayEntriesLoaded = false;
                }
                return this;
            })
            .finally(() => {
                this._initPromise = null;
            });
        return this._initPromise;
    }

    replaceDayEntries(entries) {
        this._solves.clear();
        this._solveDayKeys.clear();
        this._dayCounts.clear();
        this._solvesHydrated = false;
        this._dayEntriesLoaded = true;

        if (Array.isArray(entries)) {
            for (let i = 0; i < entries.length; i += 1) {
                const entry = entries[i];
                if (!entry?.id || !Number.isFinite(entry.timestamp)) continue;
                const dayKey = toDayKey(entry.timestamp);
                this._solveDayKeys.set(entry.id, dayKey);
                incrementDayCount(this._dayCounts, dayKey);
            }
        }

        saveCachedDayCounts(this._dayCounts);
    }

    replaceAll(solves) {
        this._solves.clear();
        this._solveDayKeys.clear();
        this._dayCounts.clear();
        this._solvesHydrated = true;
        this._dayEntriesLoaded = true;

        if (Array.isArray(solves)) {
            for (let i = 0; i < solves.length; i += 1) {
                this._upsertSolveInternal(solves[i]);
            }
        }

        saveCachedDayCounts(this._dayCounts);
    }

    async ensureSolvesHydrated({ force = false } = {}) {
        if (!force && this._solvesHydrated) return this;
        if (this._hydratePromise) {
            await this._hydratePromise;
            if (!force) return this;
        }

        this._hydratePromise = db.getAllData()
            .then(({ solves }) => {
                this.replaceAll(solves);
                return this;
            })
            .finally(() => {
                this._hydratePromise = null;
            });
        return this._hydratePromise;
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

    upsertSolve(solve) {
        if (!solve?.id) return;
        this._mutationSeq += 1;
        this._upsertSolveInternal(solve);
        this._schedulePersistDayCounts();
    }

    updateMovedSolves(solves) {
        // Moving solves between sessions never changes timestamps or daily counts;
        // only update cached solve copies if full solve hydration is active.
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

    deleteSolve(solveIdOrIds) {
        const solveIds = Array.isArray(solveIdOrIds) ? solveIdOrIds : [solveIdOrIds];
        let unknownDeleted = false;
        this._mutationSeq += 1;

        for (let i = 0; i < solveIds.length; i += 1) {
            const solveId = solveIds[i];
            if (!solveId) continue;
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
        }
        this._schedulePersistDayCounts();
    }

    getSolves() {
        return Array.from(this._solves.values(), cloneSolve);
    }

    getState(goal, now = Date.now()) {
        return computeDailyStreakStateFromDayCounts(this._dayCounts, goal, now);
    }
}

export const dailyStreakStore = new DailyStreakStore();
