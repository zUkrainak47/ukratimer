import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ScrambleType } from '../../domain/scrambles.ts';
import { createForeground } from './foreground.ts';
import { createSolveRetry } from './solveRetry.ts';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function setup() {
  const state = {
    type: '333' as ScrambleType,
    allowed: true,
    battle: 'local' as 'local' | 'joining' | 'joined',
    displayed: 'original',
    loading: false,
  };
  const requests: PromiseWithResolvers<string | null>[] = [];
  function request() {
    const work = Promise.withResolvers<string | null>();
    requests.push(work);
    return work.promise;
  }
  const ports = {
    allowed: () => state.allowed,
    battle: () => state.battle,
    showBattle: vi.fn(),
    selectedType: () => state.type,
    initializingSolver: (type: ScrambleType) => type === '444',
    puzzleLabel: () => '4x4x4',
    generate: vi.fn(request),
    next: vi.fn(request),
    cancelPending: vi.fn(),
    closePuzzles: vi.fn(),
    loading: () => state.loading,
    hasScramble: () => !!state.displayed,
    resetDisplay: vi.fn(() => {
      state.displayed = '';
      state.loading = true;
    }),
    showLoading: vi.fn(() => {
      state.loading = true;
    }),
    showScramble: vi.fn((text: string) => {
      state.displayed = text;
      state.loading = false;
    }),
    restoreText: vi.fn(() => {
      state.loading = false;
    }),
    showRetry: vi.fn<(retry: () => void) => () => void>(() => {
      state.loading = false;
      return vi.fn();
    }),
  };
  const owner = createForeground(ports);
  const retry = (index = 0) => ports.showRetry.mock.calls[index][0]();
  return { owner, state, ports, requests, retry };
}

test('fast acquisition leaves the prior text until success without flashing loading', async () => {
  const { owner, state, ports, requests } = setup();
  const work = owner.draw();
  vi.advanceTimersByTime(119);
  expect(state.displayed).toBe('original');
  requests[0].resolve('new');
  await work;
  expect(state.displayed).toBe('new');
  vi.advanceTimersByTime(500);
  expect(ports.showLoading).not.toHaveBeenCalled();
  owner.interrupt();
  expect(ports.cancelPending).not.toHaveBeenCalled();
});

test('puzzle reload clears the display and delays solver guidance, blocking Next while loading', async () => {
  const { owner, state, requests, ports } = setup();
  state.type = '444';
  const work = owner.reload();
  expect(state.displayed).toBe('');
  await owner.next();
  expect(ports.closePuzzles).not.toHaveBeenCalled();
  vi.advanceTimersByTime(120);
  expect(ports.showLoading).toHaveBeenCalledWith('Initializing 4x4x4 solver...');
  requests[0].resolve('heavy');
  await work;
  expect(state.displayed).toBe('heavy');
});

test('an older finally cannot clear a newer timeout or its recoverable draw', async () => {
  const { owner, ports, requests } = setup();
  const obsolete = owner.next();
  vi.advanceTimersByTime(80);
  const work = owner.draw();
  vi.advanceTimersByTime(40);
  expect(ports.showLoading).not.toHaveBeenCalled();
  requests[0].resolve(null);
  await obsolete;
  vi.advanceTimersByTime(80);
  expect(ports.showLoading).toHaveBeenCalledWith('Generating...');
  owner.interrupt();
  expect(ports.cancelPending).toHaveBeenCalledTimes(2);
  owner.release('cancelled');
  expect(ports.generate).toHaveBeenCalledTimes(2);
  requests[1].resolve('stale');
  await work;
  expect(ports.showScramble).not.toHaveBeenCalled();
});

test('reverse completion silences stale failure, success and generator cancellation', async () => {
  const { owner, requests, ports } = setup();
  const earlier = [owner.draw(), owner.next(), owner.draw()];
  const last = owner.next();
  requests[3].resolve('latest');
  await last;
  requests[2].reject(new Error());
  requests[1].resolve('old');
  requests[0].resolve(null);
  await Promise.all(earlier);
  expect(ports.showScramble).toHaveBeenCalledExactlyOnceWith('latest');
  expect(console.error).not.toHaveBeenCalled();
  expect(ports.showRetry).not.toHaveBeenCalled();
  expect(ports.closePuzzles).toHaveBeenCalledTimes(2);
});

test('an independently invalidated generator result is silent', async () => {
  const { owner, requests, ports } = setup();
  const work = owner.draw();
  requests[0].resolve(null);
  await work;
  expect(ports.showScramble).not.toHaveBeenCalled();
  expect(ports.showRetry).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

test('hold then cancelled inspection recover once each, including a return to stopped', async () => {
  const { owner, requests, ports, state } = setup();
  const first = owner.draw();
  for (const delay of [0, 120]) {
    vi.advanceTimersByTime(delay);
    state.allowed = false;
    owner.interrupt();
    owner.interrupt();
    expect(state.loading).toBe(false);
    expect(state.displayed).toBe('original');
    state.allowed = true;
    owner.release('cancelled');
    owner.release('cancelled');
  }
  expect(ports.cancelPending).toHaveBeenCalledTimes(2);
  expect(requests).toHaveLength(3);
  requests[2].resolve('recovered');
  requests[1].reject(new Error());
  requests[0].resolve('old');
  await first;
  expect(ports.showScramble).toHaveBeenCalledExactlyOnceWith('recovered');
  expect(ports.showRetry).not.toHaveBeenCalled();
});

test('running completion consumes recovery and leaves advancement to solve commitment', () => {
  const { owner, ports } = setup();
  void owner.draw();
  owner.interrupt();
  owner.release('completed');
  owner.release('cancelled');
  expect(ports.generate).toHaveBeenCalledOnce();
  void owner.draw();
  expect(ports.generate).toHaveBeenCalledTimes(2);
});

test('Next interruption restores displayed text without replay', () => {
  const { owner, ports, state } = setup();
  void owner.next();
  vi.advanceTimersByTime(120);
  owner.interrupt();
  owner.release('cancelled');
  expect(state.loading).toBe(false);
  expect(ports.restoreText).toHaveBeenCalledOnce();
  expect(ports.next).toHaveBeenCalledOnce();
  expect(ports.generate).not.toHaveBeenCalled();
  expect(ports.showRetry).not.toHaveBeenCalled();
});

test('Next without text leaves a fresh Retry that is blocked until release', () => {
  const { owner, requests, state, retry, ports } = setup();
  state.displayed = '';
  void owner.next();
  state.allowed = false;
  owner.interrupt();
  retry();
  state.allowed = true;
  owner.release('cancelled');
  expect(requests).toHaveLength(1);
  retry();
  expect(ports.generate).toHaveBeenCalledOnce();
});

test('each failure needs its own Retry, including interrupted recovery', async () => {
  const { owner, requests, retry, ports } = setup();
  const next = owner.next();
  requests[0].reject(new Error());
  await next;
  retry();
  retry();
  expect(ports.showRetry.mock.results[0].value).toHaveBeenCalledOnce();
  expect(requests).toHaveLength(2);
  owner.interrupt();
  owner.release('cancelled');
  requests[2].reject(new Error());
  await vi.runAllTimersAsync();
  requests[1].resolve('obsolete');
  await vi.runAllTimersAsync();
  expect(requests).toHaveLength(3);
  retry(1);
  requests[3].reject(new Error());
  await vi.runAllTimersAsync();
  retry(1);
  expect(requests).toHaveLength(4);
  retry(2);
  requests[4].resolve('ok');
  await vi.runAllTimersAsync();
  expect(ports.showScramble).toHaveBeenCalledExactlyOnceWith('ok');
});

test('replacement cancels generation, interrupted intent and obsolete failure actions', async () => {
  const { owner, requests, retry, ports, state } = setup();
  const failed = owner.draw();
  requests[0].reject(new Error());
  await failed;
  owner.replace('edit');
  retry();
  const work = owner.draw();
  owner.replace('previous');
  requests[1].reject(new Error());
  await work;
  void owner.draw();
  owner.interrupt();
  owner.replace('retried');
  owner.release('cancelled');
  expect(state.displayed).toBe('retried');
  expect(requests).toHaveLength(3);
  expect(ports.showRetry).toHaveBeenCalledOnce();
});

test('a different puzzle invalidates publication and interrupted recovery', async () => {
  const { owner, requests, ports, state } = setup();
  const work = owner.draw();
  state.type = '222';
  vi.advanceTimersByTime(120);
  requests[0].resolve('old');
  await work;
  expect(ports.showLoading).not.toHaveBeenCalled();
  expect(ports.showScramble).not.toHaveBeenCalled();
  void owner.reload();
  owner.interrupt();
  state.type = '333';
  owner.release('cancelled');
  expect(requests).toHaveLength(2);
});

test.each(['joining', 'joined'] as const)(
  '%s blocks local recovery and delegates only joined draws',
  async (battle) => {
    const { owner, ports, state, requests } = setup();
    const work = owner.draw();
    owner.interrupt();
    state.battle = battle;
    owner.release('cancelled');
    await owner.draw();
    await owner.next();
    await owner.reload();
    expect(ports.showBattle).toHaveBeenCalledTimes(battle === 'joined' ? 1 : 0);
    expect(requests).toHaveLength(1);
    state.battle = 'local';
    owner.release('cancelled');
    expect(requests).toHaveLength(1);
    void owner.draw();
    requests[0].resolve('stale');
    await work;
    expect(ports.showScramble).not.toHaveBeenCalled();
    expect(requests).toHaveLength(2);
  },
);

test('disposal cancels the timer, pending publication and all future commands', async () => {
  const { owner, requests, ports } = setup();
  const work = owner.draw();
  owner.dispose();
  owner.dispose();
  expect(vi.getTimerCount()).toBe(0);
  requests[0].reject(new Error());
  await work;
  await owner.next();
  await owner.draw();
  await owner.reload();
  owner.replace('late');
  owner.release('cancelled');
  expect(ports.cancelPending).toHaveBeenCalledOnce();
  expect(ports.resetDisplay).not.toHaveBeenCalled();
  expect(ports.showScramble).not.toHaveBeenCalled();
  expect(ports.showRetry).not.toHaveBeenCalled();
  expect(requests).toHaveLength(1);
});

test('disposal detaches Retry and expires even a retained callback', async () => {
  const { owner, requests, ports, retry } = setup();
  const work = owner.draw();
  requests[0].reject(new Error());
  await work;
  owner.dispose();
  retry();
  expect(ports.showRetry.mock.results[0].value).toHaveBeenCalledOnce();
  expect(requests).toHaveLength(1);
});

test('a later Next expires the detail write predicate before either operation finishes', async () => {
  const { owner, ports } = setup();
  const save = Promise.withResolvers<boolean>();
  const selectPuzzle = vi.fn<Parameters<typeof createSolveRetry>[0]['selectPuzzle']>(() => save.promise);
  const retry = createSolveRetry({
    foreground: owner,
    allowed: ports.allowed,
    captureInteraction: () => ports.allowed,
    battleLocked: () => false,
    activeSession: () => 'mixed',
    sessionType: () => '444',
    selectPuzzle,
    retrySolveScramble: vi.fn(() => true),
    currentText: () => 'historical',
    returnToTimer: vi.fn(),
  });
  const result = retry({ scramble: 'historical' }, '444');
  const current = selectPuzzle.mock.calls[0][2];
  expect(current()).toBe(true);
  void owner.next();
  expect(current()).toBe(false);
  save.resolve(false);
  expect(await result).toBe('Retry is unavailable right now.');
  expect(ports.showScramble).not.toHaveBeenCalled();
});
