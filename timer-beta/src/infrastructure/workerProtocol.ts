import type { ScrambleType } from '../domain/scrambles.ts';

export type WorkerRequest =
  | { action: 'generate'; type: ScrambleType; caseIndex?: number }
  | { action: 'generateBatch'; type: ScrambleType; count: number; caseIndices?: number[] }
  | { action: 'prewarm'; type: ScrambleType };
export type WorkerReply = { id: number } & (
  | { ok: false; error: string }
  | { ok: true; scramble: string }
  | { ok: true; scrambles: string[] }
  | { ok: true }
  | { progress: { completed: number; total: number } }
);
const text = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
export function isWorkerReply(request: WorkerRequest, message: unknown): message is WorkerReply {
  if (!message || typeof message !== 'object' || !('id' in message) || !Number.isSafeInteger(message.id))
    return false;
  if ('progress' in message) {
    const p = message.progress;
    return (
      request.action === 'generateBatch' &&
      !!p &&
      typeof p === 'object' &&
      'total' in p &&
      p.total === request.count &&
      'completed' in p &&
      typeof p.completed === 'number' &&
      Number.isInteger(p.completed) &&
      p.completed >= 0 &&
      p.completed <= request.count
    );
  }
  if (!('ok' in message)) return false;
  if (message.ok === false) return 'error' in message && text(message.error);
  if (message.ok !== true) return false;
  switch (request.action) {
    case 'generate':
      return 'scramble' in message && text(message.scramble);
    case 'generateBatch':
      return (
        'scrambles' in message &&
        Array.isArray(message.scrambles) &&
        message.scrambles.length === request.count &&
        message.scrambles.every(text)
      );
    case 'prewarm':
      return true;
  }
}
