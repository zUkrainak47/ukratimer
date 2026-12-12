import type { TrainerMetadata } from './trainers.ts';
import type { ScrambleType } from './scrambles.ts';
export type Penalty = null | '+2' | 'DNF';
// Read models for trainer statistics. Stored records can contain additional fields.
export interface Solve {
  id: string;
  sessionId: string;
  time: number;
  timestamp?: number;
  penalty?: Penalty;
  scramble?: string;
  scrambleType?: ScrambleType;
  trainerCase?: TrainerMetadata;
}
export interface SessionSnapshot {
  solves: readonly unknown[];
}
