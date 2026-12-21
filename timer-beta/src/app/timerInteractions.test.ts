import { expect, it, vi } from 'vitest';
import { EventEmitter } from '../../js/utils.js';
import { createInteractionPolicy } from './interactions.ts';
import { createTimerInteractions } from './timerInteractions.ts';

type Ports = Parameters<typeof createTimerInteractions>[0];
const pll = {
  text: "R U R'",
  type: 'pll',
  trainerCase: { trainerId: 'pll', caseId: 'ua' },
  isManual: false,
} as const;
const manual = { text: 'U2', type: '333', trainerCase: null, isManual: true } as const;

function setup(initial = 'idle') {
  const timer = new EventEmitter();
  let state = initial;
  const policy = createInteractionPolicy(() => state);
  const order: string[] = [];
  const note = (action: string) => () => {
    order.push(action);
  };
  const trainer = { isOpen: vi.fn(() => false), dispose: vi.fn(note('trainer')) };
  const guards = {
    install: vi.fn(),
    blur: note('blur'),
    suspendDialogs: note('suspend'),
    hasSuspendedDialogs: vi.fn(() => false),
    restoreDialogs: note('restore'),
    setSolving: (hide: boolean) => {
      order.push(hide ? 'hide' : 'show');
    },
    dispose: vi.fn(),
  };
  const complete = vi.fn<Ports['complete']>();
  const pushHistoryState = vi.fn();
  const readScramble = vi.fn<Ports['readScramble']>(() => pll);
  const prepareDisplay = vi.fn<Ports['prepareDisplay']>(note('prepare'));
  const mobile = vi.fn(() => false);
  const hardware = vi.fn(() => true);
  const owner = createTimerInteractions({
    policy: {
      invalidate() {
        order.push('invalidate');
        policy.invalidate();
      },
    },
    guards,
    trainer: () => trainer,
    hardware,
    cancelSelection: note('cancel selection'),
    expirePuzzle: note('expire puzzle'),
    foreground: {
      interrupt: note('interrupt'),
      release: (outcome) => {
        order.push(outcome);
      },
    },
    readScramble,
    complete,
    pushHistoryState,
    mobile,
    hideUIWhileSolving: () => false,
    prepareDisplay,
    refreshDisplay: note('refresh'),
  });
  function change(next: string) {
    const previous = state;
    state = next;
    timer.emit('stateChange', next, previous);
  }
  function connect() {
    owner.installGuards();
    owner.listen(timer);
  }
  return {
    timer,
    owner,
    connect,
    policy,
    change,
    order,
    guards,
    trainer,
    readScramble,
    complete,
    pushHistoryState,
    prepareDisplay,
    mobile,
    hardware,
  };
}

it('reserves once in order through repeated hardware preparation and restores before recovery', () => {
  const { connect, change, order, policy, mobile, complete } = setup();
  connect();
  mobile.mockReturnValue(true);
  const current = policy.capture();
  change('holding');
  expect(current()).toBe(false);
  expect(order.splice(0)).toEqual([
    'cancel selection',
    'invalidate',
    'expire puzzle',
    'trainer',
    'blur',
    'suspend',
    'interrupt',
    'prepare',
    'show',
    'refresh',
  ]);
  change('holding');
  change('ready');
  change('ready');
  expect(order.splice(0)).toEqual([
    'prepare',
    'show',
    'refresh',
    'prepare',
    'hide',
    'refresh',
    'prepare',
    'hide',
    'refresh',
  ]);
  change('stopped');
  change('stopped');
  expect(order).toEqual([
    'restore',
    'cancelled',
    'prepare',
    'show',
    'refresh',
    'prepare',
    'show',
    'refresh',
  ]);
  expect(complete).not.toHaveBeenCalled();
  expect(current()).toBe(false);
  expect(policy.capture()()).toBe(true);
});

it.each([
  ['idle', ['holding', 'ready'], null],
  ['idle', ['unknown'], null],
  [
    'stopped',
    ['inspection-primed', 'inspecting', 'inspection-holding', 'inspection-ready', 'inspecting'],
    null,
  ],
  ['stopped', ['inspection-primed', 'inspecting'], 'typingInspectionDone'],
] as const)('cancels back to %s from %j without a solve', (destination, states, event) => {
  const { connect, timer, change, order, policy, hardware, complete, readScramble } = setup(destination);
  connect();
  hardware.mockReturnValue(false);
  const current = policy.capture();
  for (const state of states) change(state);
  change(destination);
  if (event) timer.emit(event);
  expect(order.filter((x) => ['interrupt', 'cancelled', 'completed', 'suspend'].includes(x))).toEqual([
    'interrupt',
    'cancelled',
  ]);
  expect(current()).toBe(false);
  expect(complete).not.toHaveBeenCalled();
  expect(readScramble).not.toHaveBeenCalled();
});

it('keeps the mounted trainer and leaves history with the suspended dialog', () => {
  const { connect, timer, change, trainer, guards, pushHistoryState, order } = setup();
  connect();
  trainer.isOpen.mockReturnValue(true);
  guards.hasSuspendedDialogs.mockReturnValue(true);
  change('running');
  timer.emit('started');
  change('running');
  change('stopped');
  expect(trainer.dispose).not.toHaveBeenCalled();
  expect(pushHistoryState).not.toHaveBeenCalled();
  expect(order.filter((x) => ['suspend', 'restore', 'completed'].includes(x))).toEqual([
    'suspend',
    'restore',
    'completed',
  ]);
});

it('captures before battle effects, keeps the case through splits and hands off exactly once before the next solve', () => {
  const { connect, timer, change, order, readScramble, prepareDisplay, complete, pushHistoryState } =
    setup();
  connect();
  prepareDisplay.mockImplementation((state) => {
    if (state === 'running') readScramble.mockReturnValue(manual);
  });
  const upload = Promise.withResolvers<void>();
  complete.mockImplementationOnce(() => upload.promise);
  change('inspection-primed');
  change('inspecting');
  change('inspection-ready');
  change('running');
  timer.emit('started');
  change('running');
  timer.emit('phaseSplit', { phaseCount: 2, splits: [230] });
  expect(readScramble).toHaveBeenCalledTimes(1);
  expect(order).not.toContain('completed');
  change('stopped');
  expect(complete).not.toHaveBeenCalled();
  const phases = { phaseCount: 2, phaseSplits: [230, 450] };
  timer.emit('stopped', 680, '+2', phases);
  expect(complete).toHaveBeenCalledExactlyOnceWith(680, '+2', phases, pll);
  timer.emit('stopped', 680, '+2', phases);
  change('running');
  timer.emit('started');
  change('stopped');
  const single = { phaseCount: 1, phaseSplits: [] };
  timer.emit('stopped', 1234, 'DNF', single);
  expect(complete).toHaveBeenCalledTimes(2);
  expect(complete).toHaveBeenLastCalledWith(1234, 'DNF', single, manual);
  expect(pushHistoryState).toHaveBeenCalledTimes(2);
  expect(order.filter((x) => ['interrupt', 'cancelled', 'completed'].includes(x))).toEqual([
    'interrupt',
    'completed',
    'interrupt',
    'completed',
  ]);
  upload.resolve();
});

it('drops an abandoned run, including when the next real run starts before the first draw', () => {
  const { connect, change, timer, readScramble, complete } = setup();
  connect();
  change('running');
  change('idle');
  change('stopped');
  timer.emit('stopped', 100, null);
  expect(complete).not.toHaveBeenCalled();
  const empty = { ...manual, text: '', isManual: false };
  readScramble.mockReturnValue(empty);
  change('running');
  change('stopped');
  const single = { phaseCount: 1, phaseSplits: [] };
  timer.emit('stopped', 200, null, single);
  expect(complete).toHaveBeenCalledExactlyOnceWith(200, null, single, empty);
});

it.each(['before startup', 'during a solve'])(
  'retires all notifications %s and cannot reconnect',
  (when) => {
    const { owner, connect, timer, change, guards, order, complete, pushHistoryState } = setup();
    const off = vi.spyOn(timer, 'off');
    if (when === 'during a solve') {
      connect();
      change('running');
      order.length = 0;
    }
    owner.dispose();
    owner.dispose();
    expect(off).toHaveBeenCalledTimes(when === 'during a solve' ? 3 : 0);
    expect(guards.dispose).toHaveBeenCalledTimes(1);
    expect(owner.installGuards()).toBe(false);
    owner.listen(timer);
    change('stopped');
    timer.emit('stopped', 100, null);
    change('running');
    timer.emit('started');
    expect(order).toEqual([]);
    expect(complete).not.toHaveBeenCalled();
    expect(pushHistoryState).not.toHaveBeenCalled();
  },
);
