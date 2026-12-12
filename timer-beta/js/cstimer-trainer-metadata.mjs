import { normalizeSolveScrambleType } from './scramble-type.mjs?v=2026121203';

import { TRAINER_CASE_IDS, TRAINER_DEFAULT_CASE_IDS, isTrainerId } from './trainer-case-ids.js?v=2026121203';

// Append new codes so older OLL/PLL backups retain their original meaning.
const TRAINER_ID_TO_CODE = Object.freeze({ oll: 0, pll: 1, cmll: 2, zbll: 3 });
const TRAINER_CODE_TO_ID = Object.freeze(['oll', 'pll', 'cmll', 'zbll']);
const TRAINER_SELECTION_KEYS = Object.freeze(TRAINER_CODE_TO_ID.map((id) => `${id}CaseSelection`));
const TRAINER_SELECTION_CASE_ID_SETS = Object.freeze(Object.fromEntries(Object.entries(TRAINER_CASE_IDS).map(([id, ids]) => [`${id}CaseSelection`, new Set(ids)])));

// scrFlt positions follow scrMgr.getExtra(type, 0), independent of UI order.
// The already-oriented OLL slot and CMLL O-AUF have no corresponding trainer case.
const FILTER_CASE_IDS = {
    oll: [null, ...TRAINER_CASE_IDS.oll],
    pll: ['h', 'ua', 'ub', 'z', 'aa', 'ab', 'e', 'f', 'ga', 'gb', 'gc', 'gd',
        'ja', 'jb', 'na', 'nb', 'ra', 'rb', 't', 'v', 'y'],
    cmll: [...TRAINER_CASE_IDS.cmll, null],
    zbll: TRAINER_CASE_IDS.zbll,
};

export function buildCsTimerScrambleFilter(type, selections) {
    if (!isTrainerId(type)) return [type, type === 'lsll2' ? Array(42).fill(1) : null];
    const selected = new Set(selections[`${type}CaseSelection`]);
    return [type, FILTER_CASE_IDS[type].map((id) => selected.has(id) ? 1 : 0)];
}

function parseTrainerFilter(rawFilter, expectedType, legacyExport = false) {
    let filter = rawFilter;
    if (typeof filter === 'string') {
        try { filter = JSON.parse(filter); } catch { return null; }
    }
    if (!Array.isArray(filter)) return null;
    const [type, mask] = filter;
    if (typeof type !== 'string' || !isTrainerId(type) || (expectedType && type !== expectedType)) return null;
    const ids = FILTER_CASE_IDS[type];
    if (!Array.isArray(mask) || mask.length !== ids.length
        || !mask.every((flag) => flag === 0 || flag === 1 || typeof flag === 'boolean')) return null;

    // Pre-v5 exports wrote all-ones placeholders, even for ZBLL which had
    // no selection metadata at all. CMLL wasn't exported until v5.
    if (legacyExport && type !== 'cmll' && mask.every(Boolean)) return null;
    const selected = ids.filter((id, index) => id && mask[index]);
    return selected.length ? { key: `${type}CaseSelection`, selected } : null;
}

export function resolveCsTimerTrainerSelections(metadata, rawFilter, expectedType, inactiveOptions = []) {
    const selections = normalizeCsTimerTrainerSelections(metadata?.trainerSelections);
    const active = parseTrainerFilter(rawFilter, expectedType, metadata?.version < 5);
    // UkraTimer shares one selection per trainer. Only use inactive sessions
    // that agree, independent of session order. Parsed IDs are in mask order.
    const candidates = new Map();
    for (const opt of inactiveOptions) {
        if (!opt?.scrType || !opt.scrFlt) continue;
        const filter = parseTrainerFilter(opt.scrFlt, opt.scrType);
        if (!filter || filter.key === active?.key) continue;
        const { key, selected } = filter;
        const previous = candidates.get(key);
        if (previous === undefined) candidates.set(key, selected);
        else if (previous && (previous.length !== selected.length || previous.some((id, i) => id !== selected[i]))) {
            candidates.set(key, null);
        }
    }
    for (const [key, selected] of candidates) {
        if (selected) selections[key] = selected;
    }
    if (active) selections[active.key] = active.selected;
    return selections;
}

export function normalizeCsTimerTrainerSelections(value) {
    if (!value || typeof value !== 'object') return {};

    const normalized = {};
    TRAINER_SELECTION_KEYS.forEach((key) => {
        if (!Array.isArray(value[key])) return;

        normalized[key] = [...new Set(value[key]
            .filter((caseId) => typeof caseId === 'string' || typeof caseId === 'number')
            .map((caseId) => String(caseId).trim().toLowerCase())
            .filter((caseId) => TRAINER_SELECTION_CASE_ID_SETS[key].has(caseId)))];
    });
    return normalized;
}

export function buildCsTimerTrainerSelections(value) {
    const normalized = normalizeCsTimerTrainerSelections(value);

    return Object.fromEntries(TRAINER_SELECTION_KEYS.map((key) => [
        key,
        normalized[key]?.length
            ? normalized[key]
            : [...TRAINER_DEFAULT_CASE_IDS[key.replace('CaseSelection', '')]],
    ]));
}

export function normalizeTrainerCaseMetadata(value) {
    if (!value || typeof value !== 'object') return null;

    const trainerId = String(value.trainerId ?? '').trim().toLowerCase();
    const caseId = String(value.caseId ?? '').trim().toLowerCase();
    if (!isTrainerId(trainerId) || !caseId) return null;

    return { trainerId, caseId };
}

function hashString(value) {
    let hash = 0x811c9dc5;
    for (let index = 0; index < value.length; index += 1) {
        hash ^= value.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(36);
}

function buildSolveFingerprint(timestampSec, time, scramble) {
    const normalizedTimestamp = Number(timestampSec);
    const normalizedTime = Number(time);
    if (!Number.isFinite(normalizedTimestamp) || !Number.isFinite(normalizedTime)) return '';

    return `${Math.floor(normalizedTimestamp).toString(36)}.${normalizedTime.toString(36)}.${hashString(String(scramble ?? ''))}`;
}

function buildInternalSolveFingerprint(solve) {
    return buildSolveFingerprint(
        Math.floor(Number(solve?.timestamp) / 1000),
        solve?.time,
        solve?.scramble || '',
    );
}

function buildRawCsTimerSolveFingerprint(entry) {
    if (!Array.isArray(entry) || entry.length < 4 || !Array.isArray(entry[0]) || entry[0].length < 2) {
        return '';
    }
    return buildSolveFingerprint(entry[3], entry[0][1], entry[1] || '');
}

export function buildCsTimerTrainerCaseMetadata(solves) {
    const trainerCases = {};

    (Array.isArray(solves) ? solves : []).forEach((solve, index) => {
        const trainerCase = normalizeTrainerCaseMetadata(solve?.trainerCase);
        const fingerprint = buildInternalSolveFingerprint(solve);
        if (!trainerCase || !fingerprint) return;

        trainerCases[String(index)] = [
            fingerprint,
            TRAINER_ID_TO_CODE[trainerCase.trainerId],
            trainerCase.caseId,
        ];
    });

    return Object.keys(trainerCases).length > 0 ? trainerCases : null;
}

function parseTrainerCaseRecord(value, solveIndex) {
    if (Array.isArray(value) && value.length >= 3) {
        const fingerprint = typeof value[0] === 'string' ? value[0] : '';
        const trainerId = TRAINER_CODE_TO_ID[value[1]];
        const trainerCase = normalizeTrainerCaseMetadata({ trainerId, caseId: value[2] });
        return fingerprint && trainerCase ? { fingerprint, value: trainerCase } : null;
    }

    // Read the short-lived index-only v2 shape defensively. It cannot be
    // relocated after csTimer edits, so it is used only at its original index.
    const trainerCase = normalizeTrainerCaseMetadata(value);
    return trainerCase ? { solveIndex, value: trainerCase } : null;
}

function resolveCsTimerSolveMetadata(metadata, rawSolves, parseRecord) {
    const resolved = new Map();
    if (!metadata || typeof metadata !== 'object' || !Array.isArray(rawSolves)) return resolved;

    const signedRecordsByFingerprint = new Map();
    Object.entries(metadata).forEach(([rawIndex, value]) => {
        const solveIndex = Number(rawIndex);
        if (!Number.isInteger(solveIndex) || solveIndex < 0) return;

        const record = parseRecord(value, solveIndex);
        if (!record) return;
        if (!record.fingerprint) {
            if (solveIndex < rawSolves.length) resolved.set(solveIndex, record.value);
            return;
        }

        if (!signedRecordsByFingerprint.has(record.fingerprint)) {
            signedRecordsByFingerprint.set(record.fingerprint, []);
        }
        signedRecordsByFingerprint.get(record.fingerprint).push(record);
    });

    const solveIndexesByFingerprint = new Map();
    rawSolves.forEach((entry, solveIndex) => {
        const fingerprint = buildRawCsTimerSolveFingerprint(entry);
        if (!fingerprint) return;
        if (!solveIndexesByFingerprint.has(fingerprint)) solveIndexesByFingerprint.set(fingerprint, []);
        solveIndexesByFingerprint.get(fingerprint).push(solveIndex);
    });

    signedRecordsByFingerprint.forEach((records, fingerprint) => {
        const solveIndexes = solveIndexesByFingerprint.get(fingerprint) || [];
        // Duplicate identities cannot be associated safely after csTimer edits.
        if (records.length !== 1 || solveIndexes.length !== 1) return;
        resolved.set(solveIndexes[0], records[0].value);
    });

    return resolved;
}

export function resolveCsTimerTrainerCaseMetadata(trainerCases, rawSolves) {
    return resolveCsTimerSolveMetadata(trainerCases, rawSolves, parseTrainerCaseRecord);
}

export function buildCsTimerSolveScrambleTypes(solves) {
    const scrambleTypes = {};
    (Array.isArray(solves) ? solves : []).forEach((solve, index) => {
        const type = normalizeSolveScrambleType(solve?.scrambleType);
        const fingerprint = buildInternalSolveFingerprint(solve);
        if (type && fingerprint) scrambleTypes[String(index)] = [fingerprint, type];
    });
    return Object.keys(scrambleTypes).length > 0 ? scrambleTypes : null;
}

export function resolveCsTimerSolveScrambleTypes(scrambleTypes, rawSolves) {
    return resolveCsTimerSolveMetadata(scrambleTypes, rawSolves, (record) => {
        if (!Array.isArray(record) || typeof record[0] !== 'string' || !record[0]) return null;
        const type = normalizeSolveScrambleType(record[1]);
        return type ? { fingerprint: record[0], value: type } : null;
    });
}
