import type { ScrambleEntry } from '../domain/scrambles.ts';
import type { Penalty } from '../domain/solve.ts';
import type { TrainerMetadata } from '../domain/trainers.ts';
import type { createForeground } from '../features/scramble/foreground.ts';
import { allowsAppInteraction, type createInteractionPolicy } from './interactions.ts';
import type { createTimerGuards } from './timerGuards.ts';

interface ScrambleContext extends Omit<ScrambleEntry, 'caseId'> {
  trainerCase: TrainerMetadata | null;
}

interface PhaseInfo {
  phaseCount: number;
  phaseSplits: number[];
}

interface TimerEvents {
  on(event: 'stateChange', listener: (state: string, previous: string) => void): () => void;
  on(event: 'started', listener: () => void): () => void;
  on(
    event: 'stopped',
    listener: (elapsed: number, penalty: Penalty, phases: PhaseInfo) => void,
  ): () => void;
}

interface TimerPorts {
  policy: Pick<ReturnType<typeof createInteractionPolicy>, 'invalidate'>;
  guards: ReturnType<typeof createTimerGuards>;
  foreground: Pick<ReturnType<typeof createForeground>, 'interrupt' | 'release'>;
  cancelSelection(): void;
  expirePuzzle(): void;
  trainer(): { isOpen(): boolean; dispose(): void } | undefined;
  hardware(): boolean;
  readScramble(): ScrambleContext;
  pushHistoryState(): void;
  complete(elapsed: number, penalty: Penalty, phases: PhaseInfo, scramble: ScrambleContext): void;

  prepareDisplay(state: string, reserved: boolean, focusTimer: boolean): void;
  mobile(): boolean;
  hideUIWhileSolving(): boolean;
  refreshDisplay(state: string, reserved: boolean, focusTimer: boolean): void;
}

export function isInspectionState(state: string) {
  return (
    state === 'inspection-primed' ||
    state === 'inspecting' ||
    state === 'inspection-holding' ||
    state === 'inspection-ready'
  );
}

export function createTimerInteractions(ports: TimerPorts) {
  const { guards, foreground, policy } = ports;
  let unsubscribe: (() => void)[] = [];
  let disposed = false;
  let snapshot: ScrambleContext | undefined;

  function reserve() {
    ports.cancelSelection();
    policy.invalidate();
    ports.expirePuzzle();
    const trainer = ports.trainer();
    if (!trainer?.isOpen()) trainer?.dispose();
    guards.blur();
    if (ports.hardware()) guards.suspendDialogs();
    foreground.interrupt();
  }

  function change(state: string, previous: string) {
    if (disposed) return;
    const reserved = !allowsAppInteraction(state);
    const wasReserved = !allowsAppInteraction(previous);
    const completed = previous === 'running' && state === 'stopped';
    if (reserved && !wasReserved) reserve();
    if (!reserved && wasReserved) {
      guards.restoreDialogs();
      foreground.release(completed ? 'completed' : 'cancelled');
    }

    // The reader returns a fresh context, including a fresh case when present.
    // Battle notifications in prepareDisplay can already change the live scramble.
    if (state === 'running') {
      if (previous !== state) snapshot = ports.readScramble();
    } else if (!completed) {
      snapshot = undefined;
    }

    const focusTimer = state === 'running' || state === 'ready' || isInspectionState(state);
    ports.prepareDisplay(state, reserved, focusTimer);
    guards.setSolving(focusTimer && (ports.mobile() || ports.hideUIWhileSolving()));
    ports.refreshDisplay(state, reserved, focusTimer);
  }

  function started() {
    if (!disposed && !guards.hasSuspendedDialogs()) ports.pushHistoryState();
  }

  function stopped(elapsed: number, penalty: Penalty, phases: PhaseInfo) {
    // Only the engine's separate stopped event completes a solve. Hand it off
    // synchronously and detach it before commitment can start asynchronous work.
    if (disposed || !snapshot) return;
    const scramble = snapshot;
    snapshot = undefined;
    ports.complete(elapsed, penalty, phases, scramble);
  }

  return {
    // The permanent roots and capture listeners must precede modal and session
    // mounting. Subscribe at the engine's existing wiring point later in startup.
    installGuards() {
      if (disposed) return false;
      guards.install();
      return true;
    },
    listen(timer: TimerEvents) {
      if (disposed || unsubscribe.length) return;
      unsubscribe = [
        timer.on('stopped', stopped),
        timer.on('started', started),
        timer.on('stateChange', change),
      ];
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const stop of unsubscribe) stop();
      unsubscribe = [];
      snapshot = undefined;
      guards.dispose();
    },
  };
}
