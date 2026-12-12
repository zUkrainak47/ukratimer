import { getEffectiveTime } from '../../../js/utils.js';
import { isTrainerCaseId, type TrainerId, type TrainerCase } from '../../domain/trainers.ts';
import type { SessionSnapshot, Solve } from '../../domain/solve.ts';
export type Scope = 'session' | 'all';
export interface Sessions {
  activeId(): string;
  session(id: string): Promise<SessionSnapshot | null>;
  all(id: TrainerId): Promise<readonly unknown[]>;
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
// Validate the fields used for display, keeping opaque data in the original record.
function readSolve(row: unknown, id: TrainerId) {
  if (!isRecord(row) || !isRecord(row.trainerCase) || row.trainerCase.trainerId !== id) return;
  const rawId = row.trainerCase.caseId;
  // Older native OLL backups can store the case number as a number.
  const caseId =
    typeof rawId === 'string' || typeof rawId === 'number' ? String(rawId).trim().toLowerCase() : '';
  if (
    !isTrainerCaseId(id, caseId) ||
    typeof row.id !== 'string' ||
    typeof row.sessionId !== 'string' ||
    typeof row.time !== 'number' ||
    !Number.isFinite(row.time)
  )
    return;
  const penalty = row.penalty ?? null;
  if (penalty !== null && penalty !== '+2' && penalty !== 'DNF') return;
  return {
    id: row.id,
    sessionId: row.sessionId,
    time: row.time,
    timestamp: typeof row.timestamp === 'number' ? row.timestamp : 0,
    penalty,
    trainerCase: { trainerId: id, caseId },
  } satisfies Solve;
}
export type Stats = Map<string, Solve[]>;
export function groupSolves(id: TrainerId, rows: readonly unknown[]) {
  const groups: Stats = new Map();
  for (const row of rows) {
    const solve = readSolve(row, id);
    if (!solve) continue;
    const key = solve.trainerCase.caseId;
    const group = groups.get(key) ?? [];
    group.push(solve);
    groups.set(key, group);
  }
  return groups;
}
export async function collect(sessions: Sessions, id: TrainerId, scope: Scope, signal: AbortSignal) {
  while (true) {
    signal.throwIfAborted();
    const sessionId = sessions.activeId();
    try {
      const rows =
        scope === 'all' ? await sessions.all(id) : ((await sessions.session(sessionId))?.solves ?? []);
      signal.throwIfAborted();
      if (scope === 'all' || sessionId === sessions.activeId())
        return { groups: groupSolves(id, rows), sessionId };
    } catch (error) {
      if (signal.aborted || scope === 'all' || sessionId === sessions.activeId()) throw error;
    }
  }
}
export function summarize(rows: readonly Solve[]) {
  let best = Infinity,
    sum = 0,
    count = 0;
  for (const row of rows) {
    const time = getEffectiveTime(row);
    if (!Number.isFinite(time)) continue;
    best = Math.min(best, time);
    sum += time;
    count++;
  }
  return { attempts: rows.length, best, mean: count ? sum / count : Infinity };
}
export function overview(groups: Stats, cases: readonly TrainerCase[]) {
  const cards = cases.map((entry) => ({ entry, ...summarize(groups.get(entry.id) ?? []) }));
  return { cards, total: cards.reduce((sum, c) => sum + c.attempts, 0) };
}
