import { EventEmitter } from 'node:events';
import { expect, test, vi } from 'vitest';
import { createSessions, type Ports, type SessionManager, type SessionState } from './sessions.ts';

function setup() {
  const events = new EventEmitter();
  const notice = vi.fn<Ports['notice']>();
  const prompt = Promise.withResolvers<string | null>();
  const confirmation = Promise.withResolvers<boolean>();
  const guard = vi.fn<Ports['guard']>(() => null);
  const search = vi.fn(() => false);
  let active = 'A';
  let requested: string | null = null;
  const rows = ['A', 'B', 'C'].map((id) => ({ id, name: id, solveCount: 123456 }));
  const manager = {
    getSessionSummaries: vi.fn(() => rows.map((row) => ({ ...row }))),
    getActiveSessionId: () => active,
    getRequestedSessionId: () => requested ?? active,
    hasPendingActivation: () => requested !== null,
    isReplacingSession: () => false,
    isChangingSessionList: () => false,
    getSolveSaveState: vi.fn(() => ({
      failedCount: 0,
      activeIdSaveFailed: false,
      unsavedCount: 0,
      recoverableCount: 0,
      missingSession: false,
    })),
    setActiveSession: vi.fn<SessionManager['setActiveSession']>(async () => false),
    cancelPendingActivation: vi.fn(() => {
      requested = null;
      events.emit('sessionStateChanged', 'controls');
    }),
    createSession: vi.fn<SessionManager['createSession']>(),
    renameSession: vi.fn<SessionManager['renameSession']>(async (id, name) => {
      rows.find((row) => row.id === id)!.name = name;
      events.emit('sessionStateChanged', 'summaries');
      return true;
    }),
    deleteSession: vi.fn<SessionManager['deleteSession']>(async () => true),
    recoverUnsavedSolves: vi.fn<SessionManager['recoverUnsavedSolves']>(),
    retryFailedSolvePersistence: vi.fn<SessionManager['retryFailedSolvePersistence']>(),
    on(
      event: string,
      listener:
        | ((change: 'controls' | 'summaries') => void)
        | ((detail: { id: string }, origin?: number) => void),
    ) {
      events.on(event, listener);
      return () => events.off(event, listener);
    },
  } satisfies SessionManager;
  function commit(id: string) {
    active = id;
    requested = null;
    events.emit('sessionChanged', id);
  }
  function pending(id: string) {
    requested = id;
    events.emit('sessionStateChanged', 'controls');
  }
  const promptName = vi.fn<Ports['promptName']>(() => prompt.promise);
  const confirmDelete = vi.fn(() => confirmation.promise);
  const viewFailed = vi.fn();
  const feature = createSessions({
    manager,
    notice,
    guard,
    searchActive: search,
    promptName,
    confirmDelete,
    viewFailed,
  });
  return {
    feature,
    manager,
    events,
    commit,
    pending,
    prompt,
    confirmation,
    guard,
    search,
    notice,
    promptName,
    confirmDelete,
    viewFailed,
  };
}

test('two consumers share the initial snapshot and cancel intent without rescanning summaries or saves', () => {
  const { feature, manager, pending } = setup();
  const first = vi.fn<(state: SessionState) => void>();
  const second = vi.fn<(state: SessionState) => void>();
  const stop = feature.subscribe(first);
  feature.subscribe(second);
  const initial = feature.snapshot();
  expect(first.mock.calls[0][0]).toBe(initial);
  expect(second.mock.calls[0][0]).toBe(initial);
  expect(initial.sessions.map((row) => row.id)).toEqual(['A', 'B', 'C']);
  pending('C');
  expect(first.mock.calls[1][0]).toBe(second.mock.calls[1][0]);
  expect(feature.snapshot()).toMatchObject({ activeId: 'A', requestedId: 'C', activationPending: true });
  stop();
  feature.cancelSelection();
  feature.cancelSelection();
  expect(manager.cancelPendingActivation).toHaveBeenCalledTimes(1);
  expect(first).toHaveBeenCalledTimes(2);
  expect(second).toHaveBeenCalledTimes(3);
  expect(feature.snapshot().sessions).toBe(initial.sessions);
  expect(manager.getSessionSummaries).toHaveBeenCalledTimes(1);
  expect(manager.getSolveSaveState).toHaveBeenCalledTimes(1);
});

test('Alt wraps in either direction and advances from requested intent', async () => {
  const { feature, manager, pending, commit } = setup();
  await feature.navigate(-1);
  pending('B');
  await feature.navigate(1);
  commit('C');
  await feature.navigate(1);
  expect(manager.setActiveSession.mock.calls).toEqual([
    ['C', 1],
    ['C', 2],
    ['A', 3],
  ]);
});

test('rename trims the captured name and publishes only the manager result', async () => {
  const { feature, manager, promptName, prompt } = setup();
  const result = feature.rename();
  expect(promptName).toHaveBeenCalledWith('A', 50);
  expect(feature.snapshot().sessions[0].name).toBe('A');
  prompt.resolve('  A <B> &amp; C  ');
  expect(await result).toEqual({ status: 'changed' });
  expect(manager.renameSession).toHaveBeenCalledWith('A', 'A <B> &amp; C', 1);
  expect(feature.snapshot().sessions[0].name).toBe('A <B> &amp; C');
});

test.each([null, '    ', 'a'.repeat(51)])('ignores a cancelled or invalid name %s', async (name) => {
  const { feature, manager, prompt } = setup();
  prompt.resolve(name);
  expect(await feature.rename()).toEqual({ status: 'unchanged' });
  expect(manager.renameSession).not.toHaveBeenCalled();
});

test.each(['rename', 'remove'] as const)(
  'a round trip to another session invalidates %s',
  async (command) => {
    const { feature, manager, prompt, confirmation, commit } = setup();
    const action = feature[command]();
    commit('B');
    commit('A');
    prompt.resolve('Stale');
    confirmation.resolve(true);
    expect(await action).toEqual({ status: 'unchanged' });
    expect(manager.renameSession).not.toHaveBeenCalled();
    expect(manager.deleteSession).not.toHaveBeenCalled();
  },
);

test('delete respects decline and rechecks search after confirmation', async () => {
  const { feature, confirmation, manager, search, confirmDelete } = setup();
  confirmDelete.mockResolvedValueOnce(false);
  expect(await feature.remove()).toEqual({ status: 'unchanged' });
  const action = feature.remove();
  search.mockReturnValue(true);
  feature.refreshAvailability();
  expect(feature.snapshot().canDelete).toBe(false);
  confirmation.resolve(true);
  expect(await action).toEqual({ status: 'blocked' });
  expect(manager.deleteSession).not.toHaveBeenCalled();
  expect(await feature.remove()).toEqual({ status: 'blocked' });
  expect(confirmDelete).toHaveBeenCalledTimes(2);
});

test('a solve or pending reload blocks writes even after the dialog opened', async () => {
  const { feature, manager, prompt, confirmation, guard, notice } = setup();
  const rename = feature.rename();
  guard.mockReturnValue('solve');
  prompt.resolve('New');
  expect(await rename).toEqual({ status: 'blocked' });
  expect(notice.mock.lastCall?.[0]).toContain('Finish the current solve');
  guard.mockReturnValue(null);
  const remove = feature.remove();
  guard.mockReturnValue('reload');
  confirmation.resolve(true);
  expect(await remove).toEqual({ status: 'blocked' });
  expect(await feature.create()).toEqual({ status: 'blocked' });
  expect(manager.renameSession).not.toHaveBeenCalled();
  expect(manager.deleteSession).not.toHaveBeenCalled();
  expect(manager.createSession).not.toHaveBeenCalled();
});

test('a missing session can return unchanged while a concurrent deletion rejects distinctly', async () => {
  const { feature, manager, notice, events, confirmation } = setup();
  manager.setActiveSession.mockImplementationOnce(async () => {
    events.emit('sessionMissing', { id: 'B' });
    return false;
  });
  expect(await feature.select('B')).toEqual({ status: 'unchanged' });
  expect(notice.mock.lastCall?.[0]).toContain('deleted in another tab');
  const error = { code: 'SESSION_CHANGED' };
  manager.deleteSession.mockRejectedValueOnce(error);
  confirmation.resolve(true);
  expect(await feature.remove()).toEqual({ status: 'failed', reason: 'conflict', error });
  expect(notice.mock.lastCall?.[0]).toContain('review before deleting');
});

test.each([true, false])(
  'older completion cannot hide or replace a newer rename error (success %s)',
  async (success) => {
    const { feature, manager, notice, prompt, commit } = setup();
    const gate = Promise.withResolvers<boolean>();
    manager.setActiveSession.mockReturnValueOnce(gate.promise);
    const older = feature.select('B');
    manager.renameSession.mockRejectedValueOnce(new Error('quota'));
    prompt.resolve('Name');
    expect(await feature.rename()).toMatchObject({ status: 'failed', reason: 'storage' });
    if (success) {
      commit('B');
      gate.resolve(true);
    } else gate.reject(new Error('old'));
    await older;
    expect(notice.mock.lastCall?.[0]).toContain('Could not rename');
    expect(feature.snapshot().sessions[0].name).toBe('A');
  },
);

test('a throwing subscriber and reporter leave the command and later consumers intact', async () => {
  const { feature, viewFailed, prompt, manager } = setup();
  viewFailed.mockImplementation(() => {
    throw new Error('reporter');
  });
  feature.subscribe(() => {
    throw new Error('view');
  });
  const observed = vi.fn();
  feature.subscribe(observed);
  prompt.resolve('New');
  expect(await feature.rename()).toEqual({ status: 'changed' });
  expect(manager.renameSession).toHaveBeenCalledTimes(1);
  expect(observed.mock.lastCall?.[0].sessions[0].name).toBe('New');
  expect(viewFailed).toHaveBeenCalledTimes(2);
});

test.each(['rename', 'remove'] as const)(
  'dispose releases listeners and abandons a pending %s',
  async (command) => {
    const { feature, events, manager, prompt, confirmation, notice } = setup();
    const action = feature[command]();
    feature.dispose();
    feature.dispose();
    expect(events.eventNames()).toEqual([]);
    prompt.resolve('Late');
    confirmation.resolve(true);
    await action;
    expect(manager.renameSession).not.toHaveBeenCalled();
    expect(manager.deleteSession).not.toHaveBeenCalled();
    expect(notice).not.toHaveBeenCalled();
  },
);

test('disposal suppresses late feedback without cancelling manager persistence', async () => {
  const { feature, manager, notice } = setup();
  const gate = Promise.withResolvers<{ id: string }>();
  manager.createSession.mockReturnValueOnce(gate.promise);
  const creating = feature.create();
  feature.dispose();
  gate.reject(new Error('late'));
  expect(await creating).toMatchObject({ status: 'failed' });
  expect(notice.mock.calls.map(([text]) => text)).toEqual([null]);
});

test('dismissing a newer guard notice does not revive an older failure', async () => {
  const { feature, manager, guard, notice } = setup();
  const gate = Promise.withResolvers<boolean>();
  manager.setActiveSession.mockReturnValueOnce(gate.promise);
  const pending = feature.select('B');
  guard.mockReturnValue('solve');
  expect(await feature.rename()).toEqual({ status: 'blocked' });
  expect(notice.mock.lastCall?.[0]).toContain('Finish the current solve');
  feature.dismissNotice();
  gate.reject(new Error('late'));
  expect(await pending).toMatchObject({ status: 'failed' });
  expect(notice.mock.lastCall?.[0]).toBeNull();
});

test('unattributed missing-session events respect visible feedback and explicit dismissal', async () => {
  const { feature, manager, events, notice, prompt } = setup();
  prompt.resolve('New');
  manager.renameSession.mockRejectedValueOnce(new Error('quota'));
  await feature.rename();
  events.emit('sessionMissing', { id: 'C' });
  expect(notice.mock.lastCall?.[0]).toContain('Could not rename');
  feature.dismissNotice();
  events.emit('sessionMissing', { id: 'C' });
  expect(notice.mock.lastCall?.[0]).toContain('deleted in another tab');
});

test('a newer missing-session command takes priority over an older aborted rename', async () => {
  const { feature, manager, prompt, events, notice } = setup();
  const gate = Promise.withResolvers<boolean>();
  const started = Promise.withResolvers<void>();
  manager.renameSession.mockImplementationOnce(() => {
    started.resolve();
    return gate.promise;
  });
  prompt.resolve('New');
  const rename = feature.rename();
  await started.promise;
  manager.setActiveSession.mockImplementationOnce(async (id, origin) => {
    events.emit('sessionMissing', { id }, origin);
    return false;
  });
  await feature.select('B');
  gate.reject(new Error('late'));
  expect(await rename).toMatchObject({ status: 'failed' });
  expect(notice.mock.lastCall?.[0]).toContain('deleted in another tab');
});
