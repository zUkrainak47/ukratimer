import {
  trainers,
  isTrainerId,
  type TrainerCase,
  type TrainerId,
  type TrainerSelection,
  type TrainerDefinition,
} from '../../domain/trainers.ts';
import type { Solve } from '../../domain/solve.ts';
import type { Sessions, Scope } from './statistics.ts';
import { loadCatalogue } from './catalogue.ts';

type Tab = 'cases' | 'stats';
export interface Ports {
  sessions: Sessions;
  history: { push(): void; adopt(): boolean; dismiss(): void };
  canOpen(): boolean;
  captureInteraction(): () => boolean;
  selection(id: TrainerId): TrainerSelection;
  activeType(): string;
  saveSelection(id: TrainerId, selection: TrainerSelection): void;
  switchType(type: TrainerDefinition['scrambleType']): Promise<boolean>;
  reload(type: string): Promise<void>;
  confirmDiscard(): Promise<boolean>;
  showSolve(solve: unknown, index: number, label: string, back: () => void): boolean;
}
export interface DialogProps {
  id: TrainerId;
  config: TrainerDefinition;
  cases: readonly TrainerCase[];
  initial: TrainerSelection;
  tab: Tab;
  family: string;
  scope: Scope;
  caseId?: string;
  ports: Ports;
  remember(family: string, scope: Scope): void;
  close(pop: boolean): void;
  navigate(row: Solve, index: number, original: unknown, label: string): void;
}
export interface MountedDialog {
  back(): void;
  leave(): Promise<void>;
  dispose(): void;
}
type Renderer = (target: HTMLElement, props: DialogProps) => MountedDialog;
export function createTrainerDialog(
  target: HTMLElement,
  ports: Ports,
  loadView: () => Promise<Renderer> = async () => (await import('./mount.ts')).render,
) {
  let revision = 0;
  let opening = false;
  let view: MountedDialog | undefined;
  let exiting: MountedDialog | undefined;
  let scope: Scope = 'session';
  const families = new Map<TrainerId, string>();
  function finishExit() {
    exiting?.dispose();
    exiting = undefined;
  }
  async function leave(focus?: HTMLElement | null) {
    const previous = view;
    if (!previous) return;
    const closing = ++revision;
    view = undefined;
    exiting = previous;
    await previous.leave();
    if (exiting !== previous) return;
    finishExit();
    if (
      closing === revision &&
      focus?.isConnected &&
      document.activeElement === document.body &&
      ports.canOpen()
    ) {
      focus.focus({ preventScroll: true });
    }
  }
  function dispose() {
    finishExit();
    revision++;
    opening = false;
    view?.dispose();
    view = undefined;
  }
  async function open(id: unknown, focus: HTMLElement | null, tab: Tab = 'cases', caseId?: string) {
    if (!isTrainerId(id) || view) return;
    // A rapid reopen replaces the inert view before checking the shell overlay guard.
    finishExit();
    const request = ++revision;
    opening = true;
    try {
      const [render, cases] = await Promise.all([loadView(), loadCatalogue(id)]);
      if (request !== revision || !ports.canOpen()) return;
      const config = trainers[id];
      if (!caseId || !ports.history.adopt()) ports.history.push();
      view = render(target, {
        id,
        config,
        cases,
        initial: ports.selection(id),
        tab,
        caseId,
        scope,
        family: families.get(id) ?? '',
        ports,
        remember(f, s) {
          families.set(id, f);
          scope = s;
        },
        close(pop) {
          if (request !== revision) return;
          void leave(focus);
          if (!pop || ports.history.adopt()) ports.history.dismiss();
        },
        navigate(row, index, original, label) {
          if (request !== revision) return;
          const opened = ports.showSolve(original, index, label, () => {
            if (backRevision === revision) void open(id, focus, 'stats', row.trainerCase?.caseId);
          });
          if (!opened) return;
          void leave();
          const backRevision = revision;
        },
      });
    } catch (error) {
      if (request === revision) {
        console.error('Unable to open trainer', error);
        if (ports.canOpen())
          window.alert(
            'Could not load trainer cases. Check your connection and try again. If this continues, finish saving and reload.',
          );
      }
    } finally {
      if (request === revision) opening = false;
    }
  }
  return {
    isOpen: () => !!view || !!exiting,
    open,
    dispose,
    back() {
      if (!view) {
        // Back also closes the shared solve modal. Keep its return callback valid.
        if (opening) dispose();
        return false;
      }
      view.back();
      return true;
    },
  };
}
