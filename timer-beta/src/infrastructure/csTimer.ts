import { normalizeSolveScrambleType, type ScrambleType } from '../domain/scrambles.ts';

import {
  trainers,
  trainerIds,
  isTrainerId,
  validCaseIds,
  type TrainerMetadata,
} from '../domain/trainers.ts';

type Selections = Record<string, string[]>;
type RawSolve = {
  timestamp?: unknown;
  time?: unknown;
  scramble?: unknown;
  trainerCase?: unknown;
  scrambleType?: unknown;
};
type SignedRecord<T> = { fingerprint?: string; value: T };
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
const TRAINER_CODE_TO_ID = Object.fromEntries(trainerIds.map((id) => [trainers[id].code, id]));

export function buildCsTimerScrambleFilter(type: string | null, selections: Selections) {
  if (!isTrainerId(type)) return [type, type === 'lsll2' ? Array(42).fill(1) : null];
  const selected = new Set<string | null>(selections[`${type}CaseSelection`]);
  return [type, trainers[type].filter.map((id) => (selected.has(id) ? 1 : 0))];
}

function parseTrainerFilter(rawFilter: unknown, expectedType: unknown, legacyExport = false) {
  let filter = rawFilter;
  if (typeof filter === 'string') {
    try {
      filter = JSON.parse(filter);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(filter)) return null;
  const [type, mask] = filter;
  if (typeof type !== 'string' || !isTrainerId(type) || (expectedType && type !== expectedType))
    return null;
  const ids: readonly (string | null)[] = trainers[type].filter;
  if (
    !Array.isArray(mask) ||
    mask.length !== ids.length ||
    !mask.every((flag) => flag === 0 || flag === 1 || typeof flag === 'boolean')
  )
    return null;

  // Pre-v5 exports wrote all-ones placeholders, even for ZBLL which had
  // no selection metadata at all. CMLL wasn't exported until v5.
  if (legacyExport && type !== 'cmll' && mask.every(Boolean)) return null;
  const selected = ids.filter((id, index): id is string => id !== null && Boolean(mask[index]));
  return selected.length ? { key: `${type}CaseSelection`, selected } : null;
}

export function resolveCsTimerTrainerSelections(
  metadata: unknown,
  rawFilter: unknown,
  expectedType?: unknown,
  inactiveOptions: readonly unknown[] = [],
) {
  const meta = record(metadata) ? metadata : {};
  const selections = normalizeCsTimerTrainerSelections(meta.trainerSelections);
  const active = parseTrainerFilter(rawFilter, expectedType, Number(meta.version) < 5);
  // UkraTimer shares one selection per trainer. Only use inactive sessions
  // that agree, independent of session order. Parsed IDs are in mask order.
  const candidates = new Map<string, string[] | null>();
  for (const opt of inactiveOptions) {
    if (!record(opt) || !opt.scrType || !opt.scrFlt) continue;
    const filter = parseTrainerFilter(opt.scrFlt, opt.scrType, Number(meta.version) < 5);
    if (!filter || filter.key === active?.key) continue;
    const { key, selected } = filter;
    const previous = candidates.get(key);
    if (previous === undefined) candidates.set(key, selected);
    else if (
      previous &&
      (previous.length !== selected.length || previous.some((id, i) => id !== selected[i]))
    ) {
      candidates.set(key, null);
    }
  }
  for (const [key, selected] of candidates) {
    if (selected) selections[key] = selected;
  }
  if (active) selections[active.key] = active.selected;
  return selections;
}

export function normalizeCsTimerTrainerSelections(value: unknown): Selections {
  if (!record(value)) return {};

  const normalized: Selections = {};
  for (const id of trainerIds) {
    const key = id + 'CaseSelection';
    if (Array.isArray(value[key])) normalized[key] = validCaseIds(id, value[key]);
  }
  return normalized;
}

export function buildCsTimerTrainerSelections(value: unknown) {
  const normalized = normalizeCsTimerTrainerSelections(value);

  return Object.fromEntries(
    trainerIds.map((id) => {
      const key = id + 'CaseSelection';
      return [key, normalized[key]?.length ? normalized[key] : [...trainers[id].defaults]];
    }),
  );
}

export function normalizeTrainerCaseMetadata(value: unknown): TrainerMetadata | null {
  if (!record(value)) return null;

  if (
    typeof value.trainerId !== 'string' ||
    (typeof value.caseId !== 'string' && typeof value.caseId !== 'number')
  )
    return null;
  const trainerId = String(value.trainerId ?? '')
    .trim()
    .toLowerCase();
  const caseId = String(value.caseId ?? '')
    .trim()
    .toLowerCase();
  if (!isTrainerId(trainerId) || !caseId) return null;

  return { trainerId, caseId };
}

function hashString(value: string) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function buildSolveFingerprint(timestampSec: unknown, time: unknown, scramble: unknown) {
  const normalizedTimestamp = Number(timestampSec);
  const normalizedTime = Number(time);
  if (!Number.isFinite(normalizedTimestamp) || !Number.isFinite(normalizedTime)) return '';

  return `${Math.floor(normalizedTimestamp).toString(36)}.${normalizedTime.toString(36)}.${hashString(String(scramble ?? ''))}`;
}

function buildInternalSolveFingerprint(solve: RawSolve) {
  return buildSolveFingerprint(
    Math.floor(Number(solve?.timestamp) / 1000),
    solve?.time,
    solve?.scramble || '',
  );
}

function buildRawCsTimerSolveFingerprint(entry: unknown) {
  if (!Array.isArray(entry) || entry.length < 4 || !Array.isArray(entry[0]) || entry[0].length < 2) {
    return '';
  }
  return buildSolveFingerprint(entry[3], entry[0][1], entry[1] || '');
}

export function buildCsTimerTrainerCaseMetadata(solves: RawSolve[]) {
  const trainerCases: Record<string, [string, number, string]> = {};

  (Array.isArray(solves) ? solves : []).forEach((solve, index) => {
    const trainerCase = normalizeTrainerCaseMetadata(solve?.trainerCase);
    const fingerprint = buildInternalSolveFingerprint(solve);
    if (!trainerCase || !fingerprint) return;

    trainerCases[String(index)] = [
      fingerprint,
      trainers[trainerCase.trainerId].code,
      trainerCase.caseId,
    ];
  });

  return Object.keys(trainerCases).length > 0 ? trainerCases : null;
}

function parseTrainerCaseRecord(value: unknown, solveIndex: number) {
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

function resolveCsTimerSolveMetadata<T>(
  metadata: unknown,
  rawSolves: unknown,
  parseRecord: (value: unknown, index: number) => SignedRecord<T> | null,
) {
  const resolved = new Map<number, T>();
  if (!metadata || typeof metadata !== 'object' || !Array.isArray(rawSolves)) return resolved;

  const signedRecordsByFingerprint = new Map<string, SignedRecord<T>[]>();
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
    signedRecordsByFingerprint.get(record.fingerprint)?.push(record);
  });

  const solveIndexesByFingerprint = new Map<string, number[]>();
  rawSolves.forEach((entry, solveIndex) => {
    const fingerprint = buildRawCsTimerSolveFingerprint(entry);
    if (!fingerprint) return;
    if (!solveIndexesByFingerprint.has(fingerprint)) solveIndexesByFingerprint.set(fingerprint, []);
    solveIndexesByFingerprint.get(fingerprint)?.push(solveIndex);
  });

  signedRecordsByFingerprint.forEach((records, fingerprint) => {
    const solveIndexes = solveIndexesByFingerprint.get(fingerprint) || [];
    // Duplicate identities cannot be associated safely after csTimer edits.
    if (records.length !== 1 || solveIndexes.length !== 1) return;
    resolved.set(solveIndexes[0], records[0].value);
  });

  return resolved;
}

export function resolveCsTimerTrainerCaseMetadata(trainerCases: unknown, rawSolves: unknown) {
  return resolveCsTimerSolveMetadata(trainerCases, rawSolves, parseTrainerCaseRecord);
}

export function buildCsTimerSolveScrambleTypes(solves: RawSolve[]) {
  const scrambleTypes: Record<string, [string, ScrambleType]> = {};
  (Array.isArray(solves) ? solves : []).forEach((solve, index) => {
    const type = normalizeSolveScrambleType(solve?.scrambleType);
    const fingerprint = buildInternalSolveFingerprint(solve);
    if (type && fingerprint) scrambleTypes[String(index)] = [fingerprint, type];
  });
  return Object.keys(scrambleTypes).length > 0 ? scrambleTypes : null;
}

export function resolveCsTimerSolveScrambleTypes(scrambleTypes: unknown, rawSolves: unknown) {
  return resolveCsTimerSolveMetadata(scrambleTypes, rawSolves, (record) => {
    if (!Array.isArray(record) || typeof record[0] !== 'string' || !record[0]) return null;
    const type = normalizeSolveScrambleType(record[1]);
    return type ? { fingerprint: record[0], value: type } : null;
  });
}
