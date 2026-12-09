import { getEffectiveTime, getSolvePhaseSplits } from './utils.js?v=2026120905';

const MAX_ROLLING_STAT_WINDOW = 99999;

export function getAverageTrimCount(n) {
    return Math.ceil(n / 20);
}

export function parseRollingStatType(type) {
    const match = String(type ?? '').trim().toLowerCase().match(/^(mo|ao)([1-9]\d*)$/);
    if (!match) return null;

    const kind = match[1];
    const windowSize = Number(match[2]);
    if (!Number.isInteger(windowSize) || windowSize < 1) return null;
    if (windowSize > MAX_ROLLING_STAT_WINDOW) return null;

    if (kind === 'mo' && windowSize < 2) return null;
    if (kind === 'ao' && windowSize < 3) return null;

    const trim = kind === 'ao' ? getAverageTrimCount(windowSize) : 0;
    if (kind === 'ao' && (windowSize - (trim * 2)) <= 0) return null;

    return {
        type: `${kind}${windowSize}`,
        kind,
        windowSize,
        trim,
    };
}

export function parseGraphStatType(type) {
    const token = String(type ?? '').trim().toLowerCase();
    if (token === 'mean') {
        return {
            type: 'mean',
            kind: 'mean',
        };
    }

    return parseRollingStatType(token);
}

/**
 * Trim best and worst values from an array.
 * @param {number[]} times - Array of effective times
 * @param {number} trimCount - Number of best AND worst to remove
 * @returns {number[]} Trimmed array
 */
function trimmedArray(times, trimCount) {
    if (times.length <= trimCount * 2) return [];
    const sorted = [...times].sort((a, b) => a - b);
    return sorted.slice(trimCount, sorted.length - trimCount);
}

/**
 * Calculate mean of an array of times.
 * If any time is Infinity (DNF), result is Infinity.
 * @param {number[]} times
 * @returns {number|null}
 */
function mean(times) {
    if (times.length === 0) return null;
    let sum = 0;
    for (let i = 0; i < times.length; i += 1) {
        const t = times[i];
        if (t === Infinity) return Infinity;
        sum += t;
    }
    return sum / times.length;
}

function rollingStatAtRange(times, start, windowSize, config) {
    if (config.kind === 'mo') {
        let sum = 0;
        for (let i = start; i < start + windowSize; i += 1) {
            const t = times[i];
            if (t === Infinity) return Infinity;
            sum += t;
        }
        return sum / windowSize;
    }

    const trim = config.trim;
    if (trim === 1) {
        let dnfs = 0;
        let sum = 0;
        let min = Infinity;
        let max = -Infinity;
        for (let i = start; i < start + windowSize; i += 1) {
            const t = times[i];
            if (t === Infinity) {
                dnfs += 1;
                if (dnfs > 1) return Infinity;
            } else {
                sum += t;
                if (t < min) min = t;
                if (t > max) max = t;
            }
        }
        return dnfs === 1
            ? (sum - min) / (windowSize - 2)
            : (sum - min - max) / (windowSize - 2);
    }

    let dnfs = 0;
    const finite = new Float64Array(windowSize);
    let finiteCount = 0;
    for (let i = start; i < start + windowSize; i += 1) {
        const t = times[i];
        if (t === Infinity) {
            dnfs += 1;
            if (dnfs > trim) return Infinity;
        } else {
            finite[finiteCount++] = t;
        }
    }

    const slice = finite.subarray(0, finiteCount);
    slice.sort();
    const highTrim = trim - dnfs;
    const end = finiteCount - highTrim;
    if (end <= trim) return null;
    let sum = 0;
    for (let i = trim; i < end; i += 1) {
        sum += slice[i];
    }
    return sum / (windowSize - (trim * 2));
}

export function rollingStatAt(times, index, type) {
    const config = typeof type === 'object' && type ? type : parseRollingStatType(type);
    if (!config) return null;
    if (index < config.windowSize - 1 || index >= times.length) return null;

    return rollingStatAtRange(times, index - config.windowSize + 1, config.windowSize, config);
}

export function rollingStatCurrent(times, type) {
    if (!times.length) return null;
    return rollingStatAt(times, times.length - 1, type);
}

/**
 * Mean of 3 (no trimming).
 * @param {number[]} times - effective times, most recent at end
 * @returns {number|null}
 */
export function mo3(times) {
    if (times.length < 3) return null;
    return mo3At(times, times.length - 1);
}

/**
 * Compute mo3 at a specific index (using solves up to and including index).
 */
export function mo3At(times, index) {
    if (index < 2 || index >= times.length) return null;
    const a = times[index - 2];
    const b = times[index - 1];
    const c = times[index];
    if (a === Infinity || b === Infinity || c === Infinity) return Infinity;
    return (a + b + c) / 3;
}

/**
 * Average of N with trimming.
 * @param {number[]} times
 * @param {number} n - window size
 * @param {number} trim - how many to trim from each end
 * @returns {number|null}
 */
function aoN(times, n, trim) {
    if (times.length < n) return null;
    const effectiveTrim = Number.isInteger(trim) ? trim : getAverageTrimCount(n);
    return rollingStatAtRange(times, times.length - n, n, { kind: 'ao', windowSize: n, trim: effectiveTrim });
}

/**
 * Average of 5 (trim 1 best, 1 worst).
 */
export function ao5(times) {
    return aoN(times, 5);
}

/**
 * Average of 12 (trim 1 best, 1 worst).
 */
export function ao12(times) {
    return aoN(times, 12);
}

/**
 * Average of 100 (trim 5 best, 5 worst).
 */
export function ao100(times) {
    return aoN(times, 100);
}

function aoNAt(times, index, n, trim) {
    if (index < n - 1 || index >= times.length) return null;
    const effectiveTrim = Number.isInteger(trim) ? trim : getAverageTrimCount(n);
    return rollingStatAtRange(times, index - n + 1, n, { kind: 'ao', windowSize: n, trim: effectiveTrim });
}

/**
 * Compute ao5 at a specific index (using solves up to and including index).
 */
export function ao5At(times, index) {
    return aoNAt(times, index, 5);
}

/**
 * Compute ao12 at a specific index.
 */
export function ao12At(times, index) {
    return aoNAt(times, index, 12);
}

/**
 * Compute ao100 at a specific index.
 */
export function ao100At(times, index) {
    return aoNAt(times, index, 100);
}

/**
 * Compute all statistics from a list of solves.
 * @param {object[]} solves - Array of solve objects (oldest first)
 * @returns {object} { current, best, count, sessionMean }
 */
export function computeAll(solves) {
    const cache = new StatsCache();
    cache.rebuild(solves);
    const stats = cache.getStats();
    return {
        count: stats.count,
        sessionMean: stats.sessionMean,
        current: { ...stats.current },
        best: {
            time: stats.best.time,
            mo3: stats.best.mo3,
            ao5: stats.best.ao5,
            ao12: stats.best.ao12,
            ao100: stats.best.ao100,
        },
    };
}

/**
 * Compute per-solve ao5 and ao12 for display in the solves table.
 * @param {object[]} solves
 * @returns {{ ao5: (number|null), ao12: (number|null), ao100: (number|null) }[]}
 */
export function perSolveStats(solves) {
    const cache = new StatsCache();
    cache.rebuild(solves);
    const a5 = cache.getRollingStatValues('ao5');
    const a12 = cache.getRollingStatValues('ao12');
    const a100 = cache.getRollingStatValues('ao100');
    const result = new Array(solves.length);
    for (let i = 0; i < solves.length; i += 1) {
        result[i] = {
            ao5: a5[i],
            ao12: a12[i],
            ao100: a100[i],
        };
    }
    return result;
}

// ──── High-Performance Rolling Series Engines ────

function buildCoordinateCompression(times) {
    const n = times.length;
    const finiteScratch = new Float64Array(n);
    let finiteCount = 0;
    for (let i = 0; i < n; i += 1) {
        const t = times[i];
        if (Number.isFinite(t)) {
            finiteScratch[finiteCount++] = t;
        }
    }

    if (finiteCount === 0) {
        return {
            uniqueValues: new Float64Array(0),
            ranks: new Int32Array(n),
            maxBit: 0,
        };
    }

    const sorted = finiteScratch.subarray(0, finiteCount);
    sorted.sort();

    // Deduplicate in-place
    let uniqueCount = 1;
    let prev = sorted[0];
    for (let i = 1; i < finiteCount; i += 1) {
        const v = sorted[i];
        if (v !== prev) {
            sorted[uniqueCount++] = v;
            prev = v;
        }
    }

    const uniqueValues = sorted.slice(0, uniqueCount);
    const ranks = new Int32Array(n);

    for (let i = 0; i < n; i += 1) {
        const t = times[i];
        if (!Number.isFinite(t)) continue;

        let lo = 0;
        let hi = uniqueCount - 1;
        while (lo <= hi) {
            const mid = (lo + hi) >>> 1;
            const mv = uniqueValues[mid];
            if (mv < t) {
                lo = mid + 1;
            } else if (mv > t) {
                hi = mid - 1;
            } else {
                ranks[i] = mid + 1;
                break;
            }
        }
    }

    let maxBit = 1;
    while ((maxBit << 1) <= uniqueCount) maxBit <<= 1;

    return {
        uniqueValues,
        ranks,
        maxBit,
    };
}

function buildRollingMeanSeries(times, windowSize) {
    const n = times.length;
    const values = new Array(n);
    const newBestFlags = new Array(n);
    let sum = 0;
    let dnfCount = 0;
    let rollingBest = Infinity;
    let bestIndex = -1;

    for (let i = 0; i < n; i += 1) {
        const time = times[i];
        if (time === Infinity) {
            dnfCount += 1;
        } else {
            sum += time;
        }

        if (i >= windowSize) {
            const outgoing = times[i - windowSize];
            if (outgoing === Infinity) {
                dnfCount -= 1;
            } else {
                sum -= outgoing;
            }
        }

        if (i < windowSize - 1) {
            values[i] = null;
            newBestFlags[i] = false;
            continue;
        }

        if (dnfCount > 0) {
            values[i] = Infinity;
            newBestFlags[i] = false;
            continue;
        }

        const val = sum / windowSize;
        values[i] = val;
        if (val < rollingBest) {
            rollingBest = val;
            bestIndex = i;
            newBestFlags[i] = true;
        } else {
            newBestFlags[i] = false;
        }
    }

    return {
        values,
        newBestFlags,
        rollingBest,
        best: bestIndex >= 0 ? rollingBest : null,
        bestIndex,
    };
}

function buildRollingAo5Series(times) {
    const n = times.length;
    const values = new Array(n);
    const newBestFlags = new Array(n);
    let rollingBest = Infinity;
    let bestIndex = -1;

    const limit = Math.min(4, n);
    for (let i = 0; i < limit; i += 1) {
        values[i] = null;
        newBestFlags[i] = false;
    }

    for (let i = 4; i < n; i += 1) {
        const t0 = times[i - 4];
        const t1 = times[i - 3];
        const t2 = times[i - 2];
        const t3 = times[i - 1];
        const t4 = times[i];

        let dnfs = 0;
        let sum = 0;
        let min = Infinity;
        let max = -Infinity;

        if (t0 === Infinity) { dnfs += 1; } else { sum += t0; min = t0; max = t0; }
        if (t1 === Infinity) { dnfs += 1; } else { sum += t1; if (t1 < min) min = t1; if (t1 > max) max = t1; }
        if (t2 === Infinity) { dnfs += 1; } else { sum += t2; if (t2 < min) min = t2; if (t2 > max) max = t2; }
        if (t3 === Infinity) { dnfs += 1; } else { sum += t3; if (t3 < min) min = t3; if (t3 > max) max = t3; }
        if (t4 === Infinity) { dnfs += 1; } else { sum += t4; if (t4 < min) min = t4; if (t4 > max) max = t4; }

        if (dnfs > 1) {
            values[i] = Infinity;
            newBestFlags[i] = false;
            continue;
        }

        const val = dnfs === 1
            ? (sum - min) / 3
            : (sum - min - max) / 3;
        values[i] = val;
        if (val < rollingBest) {
            rollingBest = val;
            bestIndex = i;
            newBestFlags[i] = true;
        } else {
            newBestFlags[i] = false;
        }
    }

    return {
        values,
        newBestFlags,
        rollingBest,
        best: bestIndex >= 0 ? rollingBest : null,
        bestIndex,
    };
}

function buildRollingSmallWindowAverageSeries(times, windowSize, trim) {
    const n = times.length;
    const values = new Array(n);
    const newBestFlags = new Array(n);
    if (n < windowSize) {
        values.fill(null);
        newBestFlags.fill(false);
        return { values, newBestFlags, rollingBest: Infinity, best: null, bestIndex: -1 };
    }

    const sorted = new Float64Array(windowSize);
    const divisor = windowSize - (trim * 2);
    let finiteCount = 0;
    let finiteSum = 0;
    let dnfCount = 0;
    let rollingBest = Infinity;
    let bestIndex = -1;

    for (let i = 0; i < n; i += 1) {
        if (i >= windowSize) {
            const old = times[i - windowSize];
            if (old === Infinity) {
                dnfCount -= 1;
            } else {
                // Binary search old in sorted[0..finiteCount-1]
                let lo = 0;
                let hi = finiteCount - 1;
                while (lo < hi) {
                    const mid = (lo + hi) >>> 1;
                    if (sorted[mid] < old) lo = mid + 1;
                    else hi = mid;
                }
                sorted.copyWithin(lo, lo + 1, finiteCount);
                finiteCount -= 1;
                finiteSum -= old;
            }
        }

        const incoming = times[i];
        if (incoming === Infinity) {
            dnfCount += 1;
        } else {
            let lo = 0;
            let hi = finiteCount;
            while (lo < hi) {
                const mid = (lo + hi) >>> 1;
                if (sorted[mid] < incoming) lo = mid + 1;
                else hi = mid;
            }
            sorted.copyWithin(lo + 1, lo, finiteCount);
            sorted[lo] = incoming;
            finiteCount += 1;
            finiteSum += incoming;
        }

        if (i < windowSize - 1) {
            values[i] = null;
            newBestFlags[i] = false;
            continue;
        }

        if (dnfCount > trim) {
            values[i] = Infinity;
            newBestFlags[i] = false;
            continue;
        }

        let trimmedSum = finiteSum;
        for (let k = 0; k < trim; k += 1) {
            trimmedSum -= sorted[k];
        }
        const highTrim = trim - dnfCount;
        for (let k = finiteCount - highTrim; k < finiteCount; k += 1) {
            trimmedSum -= sorted[k];
        }

        const val = trimmedSum / divisor;
        values[i] = val;
        if (val < rollingBest) {
            rollingBest = val;
            bestIndex = i;
            newBestFlags[i] = true;
        } else {
            newBestFlags[i] = false;
        }
    }

    return {
        values,
        newBestFlags,
        rollingBest,
        best: bestIndex >= 0 ? rollingBest : null,
        bestIndex,
    };
}

function buildRollingFenwickAverageSeries(times, windowSize, trim, compression) {
    const n = times.length;
    const values = new Array(n);
    const newBestFlags = new Array(n);
    if (n < windowSize) {
        values.fill(null);
        newBestFlags.fill(false);
        return { values, newBestFlags, rollingBest: Infinity, best: null, bestIndex: -1 };
    }

    const { uniqueValues, ranks, maxBit } = compression || buildCoordinateCompression(times);
    const treeSize = uniqueValues.length;
    if (treeSize === 0) {
        let dnfCount = 0;
        for (let i = 0; i < n; i += 1) {
            if (times[i] === Infinity) dnfCount += 1;
            if (i >= windowSize && times[i - windowSize] === Infinity) dnfCount -= 1;
            values[i] = i >= windowSize - 1 ? (dnfCount > trim ? Infinity : null) : null;
            newBestFlags[i] = false;
        }
        return { values, newBestFlags, rollingBest: Infinity, best: null, bestIndex: -1 };
    }

    const countTree = new Int32Array(treeSize + 1);
    const sumTree = new Float64Array(treeSize + 1);
    const divisor = windowSize - (trim * 2);

    let dnfCount = 0;
    let finiteCount = 0;
    let finiteSum = 0;
    let rollingBest = Infinity;
    let bestIndex = -1;

    for (let i = 0; i < n; i += 1) {
        const inRank = ranks[i];
        if (inRank === 0) {
            dnfCount += 1;
        } else {
            const inTime = times[i];
            for (let idx = inRank; idx <= treeSize; idx += idx & -idx) {
                countTree[idx] += 1;
                sumTree[idx] += inTime;
            }
            finiteCount += 1;
            finiteSum += inTime;
        }

        if (i >= windowSize) {
            const outIdx = i - windowSize;
            const outRank = ranks[outIdx];
            if (outRank === 0) {
                dnfCount -= 1;
            } else {
                const outTime = times[outIdx];
                for (let idx = outRank; idx <= treeSize; idx += idx & -idx) {
                    countTree[idx] -= 1;
                    sumTree[idx] -= outTime;
                }
                finiteCount -= 1;
                finiteSum -= outTime;
            }
        }

        if (i < windowSize - 1) {
            values[i] = null;
            newBestFlags[i] = false;
            continue;
        }

        if (dnfCount > trim) {
            values[i] = Infinity;
            newBestFlags[i] = false;
            continue;
        }

        const lowTrim = trim;
        const highTrim = trim - dnfCount;
        const rightRank = finiteCount - highTrim;
        if (rightRank <= lowTrim) {
            values[i] = null;
            newBestFlags[i] = false;
            continue;
        }

        // sumOfSmallestK for rightRank
        let rightSum;
        if (rightRank >= finiteCount) {
            rightSum = finiteSum;
        } else {
            let pos = 0;
            let cnt = 0;
            let acc = 0;
            for (let bit = maxBit; bit > 0; bit >>= 1) {
                const next = pos + bit;
                if (next <= treeSize && cnt + countTree[next] < rightRank) {
                    pos = next;
                    cnt += countTree[next];
                    acc += sumTree[next];
                }
            }
            rightSum = acc + ((rightRank - cnt) * uniqueValues[pos]);
        }

        // sumOfSmallestK for lowTrim
        let leftSum;
        if (lowTrim <= 0) {
            leftSum = 0;
        } else {
            let pos = 0;
            let cnt = 0;
            let acc = 0;
            for (let bit = maxBit; bit > 0; bit >>= 1) {
                const next = pos + bit;
                if (next <= treeSize && cnt + countTree[next] < lowTrim) {
                    pos = next;
                    cnt += countTree[next];
                    acc += sumTree[next];
                }
            }
            leftSum = acc + ((lowTrim - cnt) * uniqueValues[pos]);
        }

        const val = (rightSum - leftSum) / divisor;
        values[i] = val;
        if (val < rollingBest) {
            rollingBest = val;
            bestIndex = i;
            newBestFlags[i] = true;
        } else {
            newBestFlags[i] = false;
        }
    }

    return {
        values,
        newBestFlags,
        rollingBest,
        best: bestIndex >= 0 ? rollingBest : null,
        bestIndex,
    };
}

export function buildRollingStatSeries(times, config, compression = null) {
    if (config.kind === 'mo') {
        return buildRollingMeanSeries(times, config.windowSize);
    }
    if (config.windowSize === 5 && config.trim === 1) {
        return buildRollingAo5Series(times);
    }
    if (config.windowSize <= 16) {
        return buildRollingSmallWindowAverageSeries(times, config.windowSize, config.trim);
    }
    return buildRollingFenwickAverageSeries(times, config.windowSize, config.trim, compression);
}

export function buildRollingStatValues(times, config) {
    return buildRollingStatSeries(times, config).values;
}

export function buildRollingBestFlags(values) {
    const n = values.length;
    const flags = new Array(n);
    let rollingBest = Infinity;

    for (let i = 0; i < n; i += 1) {
        const value = values[i];
        if (value != null && value !== Infinity && value < rollingBest) {
            rollingBest = value;
            flags[i] = true;
        } else {
            flags[i] = false;
        }
    }

    return { flags, rollingBest };
}

// ──── Incremental Unified Stats Cache ────

/**
 * High-performance stats cache that computes rolling series lazily on demand,
 * shares coordinate compression across large-window averages, and updates
 * incrementally on append().
 */
export class StatsCache {
    constructor() {
        this._solvesRef = null;
        this._version = null;
        /** @type {string[]} */
        this._solveIds = [];
        /** @type {number[]} effective times */
        this._times = [];
        /** @type {Map<string, { config: ReturnType<typeof parseRollingStatType>, values: (number|null)[], newBestFlags: boolean[], rollingBest: number, best: number|null, bestIndex: number }>} */
        this._rollingSeries = new Map();
        this._coordCompression = null;

        this._bestTime = null;
        this._bestTimeIndex = -1;
        this._validSum = 0;
        this._validCount = 0;
        this._maxPhaseCount = 0;

        this._newBestFlags = [];
        this._rollingBestTime = Infinity;
    }

    get length() { return this._times.length; }

    _reset() {
        this._solvesRef = null;
        this._version = null;
        this._solveIds = [];
        this._times = [];
        this._rollingSeries.clear();
        this._coordCompression = null;
        this._bestTime = null;
        this._bestTimeIndex = -1;
        this._validSum = 0;
        this._validCount = 0;
        this._maxPhaseCount = 0;
        this._newBestFlags = [];
        this._rollingBestTime = Infinity;
    }

    /**
     * Full rebuild from a solve array in a single tight O(N) pass.
     * Rolling series (mo3, ao5, ao12, ao100, etc.) are computed lazily on first demand.
     * @param {object[]} solves
     */
    rebuild(solves, version = null) {
        this._reset();
        const n = Array.isArray(solves) ? solves.length : 0;
        this._solvesRef = Array.isArray(solves) ? solves : null;
        this._version = version;
        if (n === 0) return;

        const solveIds = new Array(n);
        const times = new Array(n);
        const newBestFlags = new Array(n);

        let validSum = 0;
        let validCount = 0;
        let rollingBestTime = Infinity;
        let bestTimeIndex = -1;
        let maxPhaseCount = 0;

        for (let i = 0; i < n; i += 1) {
            const solve = solves[i];
            solveIds[i] = solve?.id != null ? String(solve.id) : '';
            const t = getEffectiveTime(solve);
            times[i] = t;

            if (t !== Infinity) {
                validSum += t;
                validCount += 1;
                if (t < rollingBestTime) {
                    rollingBestTime = t;
                    bestTimeIndex = i;
                    newBestFlags[i] = true;
                } else {
                    newBestFlags[i] = false;
                }
            } else {
                newBestFlags[i] = false;
            }

            if (solve?.phaseSplits) {
                const splitCount = getSolvePhaseSplits(solve).length;
                if (splitCount > 1 && splitCount > maxPhaseCount) {
                    maxPhaseCount = splitCount;
                }
            }
        }

        this._solveIds = solveIds;
        this._times = times;
        this._newBestFlags = newBestFlags;
        this._validSum = validSum;
        this._validCount = validCount;
        this._rollingBestTime = rollingBestTime;
        this._bestTime = bestTimeIndex >= 0 ? rollingBestTime : null;
        this._bestTimeIndex = bestTimeIndex;
        this._maxPhaseCount = maxPhaseCount;
    }

    /**
     * Append a single solve in O(1).
     * @param {object} solve
     */
    append(solve, version = undefined) {
        const i = this._times.length;
        this._solveIds.push(solve?.id != null ? String(solve.id) : '');
        const t = getEffectiveTime(solve);
        this._times.push(t);
        this._coordCompression = null;
        if (version !== undefined) {
            this._version = version;
        }

        if (t !== Infinity) {
            this._validSum += t;
            this._validCount += 1;
            if (t < this._rollingBestTime) {
                this._rollingBestTime = t;
                this._bestTime = t;
                this._bestTimeIndex = i;
                this._newBestFlags.push(true);
            } else {
                this._newBestFlags.push(false);
            }
        } else {
            this._newBestFlags.push(false);
        }

        if (solve?.phaseSplits) {
            const splitCount = getSolvePhaseSplits(solve).length;
            if (splitCount > 1 && splitCount > this._maxPhaseCount) {
                this._maxPhaseCount = splitCount;
            }
        }
    }

    /**
     * Update a single solve in-place (e.g. +2 / DNF penalty toggle) without rebuilding
     * coordinate compression or Fenwick trees. Only recomputes affected rolling windows.
     * @param {number} index
     * @param {object} solve
     * @returns {boolean} true if updated in-place, false if caller should fall back to rebuild()
     */
    updateAt(index, solve, version = undefined) {
        const n = this._times.length;
        if (!Number.isInteger(index) || index < 0 || index >= n) return false;

        const solveId = solve?.id != null ? String(solve.id) : '';
        if (this._solveIds[index] !== solveId) return false;

        if (solve?.phaseSplits) {
            const splitCount = getSolvePhaseSplits(solve).length;
            if (splitCount > 1 && splitCount > this._maxPhaseCount) {
                this._maxPhaseCount = splitCount;
            }
        }

        const oldTime = this._times[index];
        const newTime = getEffectiveTime(solve);
        if (oldTime === newTime) {
            if (version !== undefined) this._version = version;
            return true;
        }

        this._times[index] = newTime;
        this._coordCompression = null;
        if (version !== undefined) this._version = version;

        if (oldTime !== Infinity) {
            this._validSum -= oldTime;
            this._validCount -= 1;
        }
        if (newTime !== Infinity) {
            this._validSum += newTime;
            this._validCount += 1;
        }

        // Update single best & new-best flags
        if (index === n - 1 && this._bestTimeIndex !== index) {
            if (newTime !== Infinity && newTime < this._rollingBestTime) {
                this._rollingBestTime = newTime;
                this._bestTime = newTime;
                this._bestTimeIndex = index;
                this._newBestFlags[index] = true;
            } else {
                this._newBestFlags[index] = false;
            }
        } else {
            let rollingBestTime = Infinity;
            let bestTimeIndex = -1;
            const times = this._times;
            const newBestFlags = this._newBestFlags;
            for (let i = 0; i < n; i += 1) {
                const t = times[i];
                if (t !== Infinity && t < rollingBestTime) {
                    rollingBestTime = t;
                    bestTimeIndex = i;
                    newBestFlags[i] = true;
                } else {
                    newBestFlags[i] = false;
                }
            }
            this._rollingBestTime = rollingBestTime;
            this._bestTime = bestTimeIndex >= 0 ? rollingBestTime : null;
            this._bestTimeIndex = bestTimeIndex;
        }

        // Incrementally patch each already-computed rolling series
        for (const [key, entry] of this._rollingSeries.entries()) {
            if (entry.values.length !== n) {
                this._rollingSeries.delete(key);
                continue;
            }

            const config = entry.config;
            const start = Math.max(index, config.windowSize - 1);
            const end = Math.min(n - 1, index + config.windowSize - 1);
            if (start > end) continue;

            if (((end - start + 1) * config.windowSize) >= n) {
                this._rollingSeries.delete(key);
                continue;
            }

            for (let j = start; j <= end; j += 1) {
                entry.values[j] = rollingStatAt(this._times, j, config);
            }

            if (start === end && start === n - 1 && entry.bestIndex !== start) {
                const val = entry.values[start];
                if (val != null && val !== Infinity && val < entry.rollingBest) {
                    entry.rollingBest = val;
                    entry.best = val;
                    entry.bestIndex = start;
                    entry.newBestFlags[start] = true;
                } else {
                    entry.newBestFlags[start] = false;
                }
            } else {
                let rollingBest = Infinity;
                let bestIndex = -1;
                const values = entry.values;
                const flags = entry.newBestFlags;
                for (let j = 0; j < n; j += 1) {
                    const val = values[j];
                    if (val != null && val !== Infinity && val < rollingBest) {
                        rollingBest = val;
                        bestIndex = j;
                        flags[j] = true;
                    } else {
                        flags[j] = false;
                    }
                }
                entry.rollingBest = rollingBest;
                entry.best = bestIndex >= 0 ? rollingBest : null;
                entry.bestIndex = bestIndex;
            }
        }

        return true;
    }

    matchesSolves(solves, version = undefined) {
        if (!Array.isArray(solves)) return false;
        if (version !== undefined && this._version !== version) return false;
        const len = solves.length;
        if (this._solveIds.length !== len) return false;
        if (len === 0) return true;

        // O(1) fast path when both the array reference and caller-supplied mutation version match
        if (version !== undefined && solves === this._solvesRef) {
            const lastId = solves[len - 1]?.id != null ? String(solves[len - 1].id) : '';
            if (lastId === this._solveIds[len - 1]) return true;
        }

        // Quick mismatch rejection on ends before linear scan
        const lastId = solves[len - 1]?.id != null ? String(solves[len - 1].id) : '';
        if (lastId !== this._solveIds[len - 1]) return false;
        const firstId = solves[0]?.id != null ? String(solves[0].id) : '';
        if (firstId !== this._solveIds[0]) return false;

        for (let i = 1; i < len - 1; i += 1) {
            const id = solves[i]?.id != null ? String(solves[i].id) : '';
            if (this._solveIds[i] !== id) return false;
        }

        this._solvesRef = solves;
        if (version !== undefined) this._version = version;
        return true;
    }

    _getCurrentRollingValue(statType) {
        const n = this._times.length;
        if (n === 0) return null;
        const cached = this._rollingSeries.get(statType);
        if (cached && cached.values.length === n) {
            return cached.values[n - 1];
        }
        return rollingStatAt(this._times, n - 1, statType);
    }

    /**
     * Get the same shape as computeAll() returns, using lazy getters for best rolling stats
     * so unused rolling stats cost zero work.
     */
    getStats() {
        const cache = this;
        const n = this._times.length;
        const lastTime = n > 0 ? this._times[n - 1] : null;

        return {
            count: n,
            sessionMean: this._validCount > 0 ? this._validSum / this._validCount : null,
            current: {
                time: lastTime,
                mo3: n >= 3 ? this._getCurrentRollingValue('mo3') : null,
                ao5: n >= 5 ? this._getCurrentRollingValue('ao5') : null,
                ao12: n >= 12 ? this._getCurrentRollingValue('ao12') : null,
                ao100: n >= 100 ? this._getCurrentRollingValue('ao100') : null,
            },
            best: {
                time: this._bestTime,
                get mo3() { return cache._ensureRollingSeries('mo3')?.best ?? null; },
                get ao5() { return cache._ensureRollingSeries('ao5')?.best ?? null; },
                get ao12() { return cache._ensureRollingSeries('ao12')?.best ?? null; },
                get ao100() { return cache._ensureRollingSeries('ao100')?.best ?? null; },
            },
        };
    }

    /** Get per-solve stats at index i (computed from cached rolling series). */
    getPerSolveAt(i) {
        if (i < 0 || i >= this._times.length) return null;
        return {
            ao5: this.getRollingStatValueAt('ao5', i),
            ao12: this.getRollingStatValueAt('ao12', i),
            ao100: this.getRollingStatValueAt('ao100', i),
        };
    }

    /** Get new-best-single flag at index i. */
    isNewBestAt(i) {
        return !!this._newBestFlags[i];
    }

    /** Get full new-best-single flags array. */
    getNewBestFlags() {
        return this._newBestFlags;
    }

    /** Get effective time at index i. */
    getTimeAt(i) {
        return this._times[i];
    }

    getValidCount() {
        return this._validCount;
    }

    getValidSum() {
        return this._validSum;
    }

    getBestTime() {
        return this._bestTime;
    }

    getBestTimeIndex() {
        return this._bestTimeIndex;
    }

    getMaxPhaseCount() {
        return this._maxPhaseCount;
    }

    _getCoordinateCompression() {
        if (!this._coordCompression) {
            this._coordCompression = buildCoordinateCompression(this._times);
        }
        return this._coordCompression;
    }

    _ensureRollingSeries(statType) {
        const config = parseRollingStatType(statType);
        if (!config) return null;

        const key = config.type;
        const length = this._times.length;
        let entry = this._rollingSeries.get(key) || null;

        if (entry && entry.values.length === length) {
            return entry;
        }

        const delta = entry ? (length - entry.values.length) : -1;
        if (entry && delta > 0 && (delta === 1 || (delta * config.windowSize) < length)) {
            const startIdx = entry.values.length;
            for (let idx = startIdx; idx < length; idx += 1) {
                const nextValue = rollingStatAt(this._times, idx, config);
                entry.values.push(nextValue);

                if (nextValue != null && nextValue !== Infinity && nextValue < entry.rollingBest) {
                    entry.rollingBest = nextValue;
                    entry.best = nextValue;
                    entry.bestIndex = idx;
                    entry.newBestFlags.push(true);
                } else {
                    entry.newBestFlags.push(false);
                }
            }

            return entry;
        }

        const compression = (config.kind === 'ao' && config.windowSize > 16)
            ? this._getCoordinateCompression()
            : null;
        const built = buildRollingStatSeries(this._times, config, compression);
        entry = {
            config,
            values: built.values,
            newBestFlags: built.newBestFlags,
            rollingBest: built.rollingBest,
            best: built.best,
            bestIndex: built.bestIndex,
        };
        this._rollingSeries.set(key, entry);
        return entry;
    }

    getRollingStatSummary(statType) {
        const entry = this._ensureRollingSeries(statType);
        if (!entry || this._times.length < entry.config.windowSize) {
            return { current: null, value: null, index: -1 };
        }
        return {
            current: entry.values[this._times.length - 1] ?? null,
            value: entry.best,
            index: entry.bestIndex,
        };
    }

    getRollingStatValueAt(statType, i) {
        const config = parseRollingStatType(statType);
        if (!config) return null;
        if (!Number.isInteger(i) || i < 0 || i >= this._times.length) return null;
        const cached = this._rollingSeries.get(config.type);
        if (cached && i < cached.values.length) {
            return cached.values[i] ?? null;
        }
        return rollingStatAt(this._times, i, config);
    }

    isRollingStatNewBestAt(statType, i) {
        const entry = this._ensureRollingSeries(statType);
        return !!entry?.newBestFlags[i];
    }

    getRollingStatNewBestFlags(statType) {
        const entry = this._ensureRollingSeries(statType);
        return entry?.newBestFlags || [];
    }

    getRollingStatValues(statType) {
        const entry = this._ensureRollingSeries(statType);
        return entry?.values || [];
    }

    /** Get the full times array. */
    getTimes() {
        return this._times;
    }
}
