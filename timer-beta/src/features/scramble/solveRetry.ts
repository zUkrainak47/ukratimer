import type { ScrambleType } from '../../domain/scrambles.ts';
import type { Solve } from '../../domain/solve.ts';
import type { createForeground } from './foreground.ts';

type RetrySolve = Pick<Solve, 'scramble' | 'trainerCase'> & { isManual?: boolean };

interface RetryPorts {
  foreground: Pick<ReturnType<typeof createForeground>, 'capture' | 'replace'>;
  allowed(): boolean;
  captureInteraction(): () => boolean;
  battleLocked(): boolean;
  activeSession(): string | null;
  sessionType(): ScrambleType;
  selectPuzzle(session: string, type: ScrambleType, shouldApply: () => boolean): Promise<boolean>;
  retrySolveScramble(solve: RetrySolve, type: ScrambleType): boolean;
  currentText(): string;
  returnToTimer(): void;
}

export function createSolveRetry(ports: RetryPorts) {
  return async function retry(
    solve: RetrySolve,
    type: ScrambleType,
    { shouldApply = () => true }: { shouldApply?: () => boolean } = {},
  ): Promise<true | string> {
    if (ports.battleLocked()) return 'Leave battle mode to retry a solve.';
    if (!ports.allowed()) return 'Stop the timer before retrying a solve.';
    const session = ports.activeSession();
    const eligible = ports.captureInteraction();
    const current = ports.foreground.capture();
    const canRetry = () =>
      eligible() &&
      current() &&
      shouldApply() &&
      session === ports.activeSession() &&
      !ports.battleLocked();

    // The manager uses the same predicate before and after the write to compensate
    // cancellation in order with later selections. An unchanged type also returns false.
    if (session) await ports.selectPuzzle(session, type, canRetry);
    if (!canRetry()) return 'Retry is unavailable right now.';
    if (ports.sessionType() !== type) return 'Could not select the puzzle. Please try again.';
    if (!ports.retrySolveScramble(solve, type)) return 'This solve has no scramble to retry.';
    ports.foreground.replace(ports.currentText());
    ports.returnToTimer();
    return true;
  };
}
