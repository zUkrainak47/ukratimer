export interface SessionSummary {
  readonly id: string;
  readonly name: string;
  readonly solveCount: number;
}

export interface SaveState {
  readonly failedCount: number;
  readonly activeIdSaveFailed: boolean;
  readonly unsavedCount: number;
  readonly recoverableCount: number;
  readonly missingSession: boolean;
}

// Compose after manager initialization. Summaries and save status are detached read models.
export interface SessionManager {
  getSessionSummaries(): readonly SessionSummary[];
  getActiveSessionId(): string;
  getRequestedSessionId(): string;
  hasPendingActivation(): boolean;
  isReplacingSession(): boolean;
  isChangingSessionList(): boolean;
  getSolveSaveState(): SaveState;
  setActiveSession(id: string, origin?: number): Promise<boolean>;
  cancelPendingActivation(): void;
  createSession(): Promise<{ id: string }>;
  renameSession(id: string, name: string, origin?: number): Promise<boolean>;
  deleteSession(id: string, origin?: number): Promise<boolean>;
  recoverUnsavedSolves(): Promise<number>;
  retryFailedSolvePersistence(): Promise<void>;
  on(event: 'sessionStateChanged', listener: (change: 'controls' | 'summaries') => void): () => void;
  on(event: 'sessionMissing', listener: (detail: { id: string }, origin?: number) => void): () => void;
  on(
    event: 'sessionChanged' | 'saveStateChanged' | 'solveAdded' | 'solveDeleted' | 'solveMoved',
    listener: () => void,
  ): () => void;
}

export interface SessionState {
  readonly sessions: readonly SessionSummary[];
  readonly activeId: string;
  readonly requestedId: string;
  readonly activationPending: boolean;
  readonly changingList: boolean;
  readonly replacing: boolean;
  readonly save: SaveState;
  readonly canSelect: boolean;
  readonly canCreate: boolean;
  readonly canRename: boolean;
  readonly canDelete: boolean;
  readonly canRecover: boolean;
}

export interface Ports {
  manager: SessionManager;
  searchActive(): boolean;
  guard(): 'reload' | 'solve' | null;
  promptName(current: string, maxLength: number): Promise<string | null>;
  confirmDelete(): Promise<boolean>;
  notice(message: string | null, error?: unknown): void;
  viewFailed(error: unknown): void;
}

type Unchanged = { status: 'unchanged' };
type Rejection =
  { status: 'blocked' } | { status: 'failed'; reason: 'conflict' | 'storage'; error: unknown };
export type ChangeResult = { status: 'changed' } | Unchanged | Rejection;
export type CreateResult = { status: 'created'; id: string; selected: boolean } | Rejection;
export type RecoveryResult = { status: 'recovered'; count: number } | Unchanged | Rejection;
export type Sessions = ReturnType<typeof createSessions>;

const nameLimit = 50;
const unchanged: Unchanged = { status: 'unchanged' };
const blocked: Rejection = { status: 'blocked' };

export function createSessions(ports: Ports) {
  const { manager } = ports;
  const listeners = new Set<(state: SessionState) => void>();
  let disposed = false;
  let dialog = 0;
  let issued = 0;
  let lastFeedback = 0;
  let noticeVisible = false;

  // A view or its error reporter must never reject a manager write.
  function present(render: () => void) {
    try {
      render();
    } catch (error) {
      try {
        ports.viewFailed(error);
      } catch {
        // The presentation layer itself is unavailable.
      }
    }
  }

  function project(sessions: readonly SessionSummary[], save: SaveState): SessionState {
    const replacing = manager.isReplacingSession();
    const changingList = manager.isChangingSessionList();
    return Object.freeze({
      sessions,
      activeId: manager.getActiveSessionId(),
      requestedId: manager.getRequestedSessionId(),
      activationPending: manager.hasPendingActivation(),
      changingList,
      replacing,
      save,
      canSelect: !replacing,
      canCreate: !changingList,
      canRename: !replacing,
      canDelete: !changingList && !ports.searchActive(),
      canRecover: !changingList && save.recoverableCount > 0,
    });
  }

  function summaries(previous?: readonly SessionSummary[]) {
    const rows = manager.getSessionSummaries();
    // Recovery also emits solveMoved. A failed bulk operation can restore unchanged counts.
    if (
      previous &&
      previous.length === rows.length &&
      rows.every(
        ({ id, name, solveCount }, i) =>
          id === previous[i].id && name === previous[i].name && solveCount === previous[i].solveCount,
      )
    )
      return previous;
    rows.forEach(Object.freeze);
    return Object.freeze(rows);
  }

  let state = project(summaries(), Object.freeze(manager.getSolveSaveState()));

  function publish(change: 'controls' | 'summaries' | 'save') {
    if (disposed) return;
    const rows = change === 'summaries' ? summaries(state.sessions) : state.sessions;
    const save = change === 'controls' ? state.save : Object.freeze(manager.getSolveSaveState());
    const next = project(rows, save);
    if (next.activeId !== state.activeId) dialog++;
    state = next;
    for (const listener of listeners) {
      if (state !== next) break; // A subscriber issued another command synchronously.
      present(() => listener(next));
    }
  }

  function dismissNotice() {
    if (disposed) return;
    noticeVisible = false;
    present(() => ports.notice(null));
  }

  // Only an actionable notice takes precedence over earlier work. Dismissing it
  // removes the view but keeps its order, so an older error cannot resurface.
  function notify(message: string, origin = ++issued, error?: unknown) {
    if (disposed || origin < lastFeedback) return;
    lastFeedback = origin;
    noticeVisible = true;
    present(() => ports.notice(message, error));
  }

  const refresh = () => publish('summaries');
  const unsubscribe = [
    manager.on('sessionStateChanged', publish),
    manager.on('sessionChanged', refresh),
    manager.on('sessionMissing', (_detail, origin) => {
      // A settings write or lazy read has no command order. Its generic
      // warning can fill an empty slot, but cannot displace an existing error.
      if (state.save.missingSession || (origin === undefined && noticeVisible)) return;
      notify(
        'This session was deleted in another tab. Choose another session or reload this page to refresh your session list.',
        origin,
      );
    }),
    manager.on('saveStateChanged', () => {
      const missing = state.save.missingSession;
      publish('save');
      if (!missing && state.save.missingSession) {
        // The shared recovery notice now owns the available action.
        lastFeedback = ++issued;
        dismissNotice();
      }
    }),
    manager.on('solveAdded', refresh),
    manager.on('solveDeleted', refresh),
    manager.on('solveMoved', refresh),
  ];

  function allowed() {
    if (disposed || manager.isReplacingSession()) return false;
    const guard = ports.guard();
    if (guard === 'solve')
      notify('Finish the current solve or clear the entered time before changing sessions.');
    return guard === null;
  }

  async function run<T>(
    action: string,
    operation: (origin: number) => Promise<T>,
  ): Promise<T | Rejection> {
    if (!allowed()) return blocked;
    const origin = ++issued;
    // Starting another command clears the view without claiming feedback.
    dismissNotice();
    try {
      return await operation(origin);
    } catch (error) {
      const conflict =
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'SESSION_CHANGED';
      notify(
        conflict
          ? 'Sessions changed in another tab. Reload when saves finish and review before deleting.'
          : `Could not ${action}. Check browser storage and try again.`,
        origin,
        error,
      );
      return { status: 'failed', reason: conflict ? 'conflict' : 'storage', error };
    }
  }

  function change(
    action: string,
    operation: (origin: number) => Promise<boolean>,
  ): Promise<ChangeResult> {
    return run(action, async (origin): Promise<ChangeResult> =>
      (await operation(origin)) ? { status: 'changed' } : unchanged,
    );
  }

  async function select(id: string): Promise<ChangeResult> {
    if (id === state.activeId && !state.activationPending) return unchanged;
    return change('switch sessions', (origin) => manager.setActiveSession(id, origin));
  }

  async function navigate(offset: -1 | 1): Promise<ChangeResult> {
    const { sessions, requestedId } = state;
    const index = sessions.findIndex((row) => row.id === requestedId);
    if (index < 0 || sessions.length <= 1) return unchanged;
    return select(sessions[(index + offset + sessions.length) % sessions.length].id);
  }

  async function create(): Promise<CreateResult> {
    if (!state.canCreate) return blocked;
    return run('create the session', async () => {
      const { id } = await manager.createSession();
      return { status: 'created' as const, id, selected: id === manager.getActiveSessionId() };
    });
  }

  async function rename(): Promise<ChangeResult> {
    if (!allowed()) return blocked;
    const target = state.sessions.find((row) => row.id === state.activeId);
    if (!target) return unchanged;
    const owner = ++dialog;
    const name = (await ports.promptName(target.name, nameLimit))?.trim();
    if (
      owner !== dialog ||
      !name ||
      name.length > nameLimit ||
      target.id !== manager.getActiveSessionId()
    )
      return unchanged;
    return change('rename the session', (origin) => manager.renameSession(target.id, name, origin));
  }

  async function remove(): Promise<ChangeResult> {
    if (!state.canDelete || ports.searchActive() || !allowed()) return blocked;
    const id = state.activeId;
    const owner = ++dialog;
    if (!(await ports.confirmDelete()) || owner !== dialog || id !== manager.getActiveSessionId())
      return unchanged;
    if (!state.canDelete || ports.searchActive()) return blocked;
    return change('delete the session', (origin) => manager.deleteSession(id, origin));
  }

  async function recover(): Promise<RecoveryResult> {
    if (!state.canRecover) return blocked;
    return run('recover solves', async () => {
      const count = await manager.recoverUnsavedSolves();
      return count ? { status: 'recovered' as const, count } : unchanged;
    });
  }

  return {
    snapshot: () => state,
    subscribe(listener: (state: SessionState) => void) {
      if (!disposed) {
        listeners.add(listener);
        present(() => listener(state));
      }
      return () => {
        listeners.delete(listener);
      };
    },
    refreshAvailability: () => publish('controls'),
    dismissNotice,
    select,
    navigate,
    create,
    rename,
    remove,
    recover,
    retrySave: async () => {
      if (!disposed) await manager.retryFailedSolvePersistence();
    },
    cancelSelection() {
      if (!disposed && state.activationPending) manager.cancelPendingActivation();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      dialog++;
      listeners.clear();
      unsubscribe.forEach((stop) => stop());
    },
  };
}
