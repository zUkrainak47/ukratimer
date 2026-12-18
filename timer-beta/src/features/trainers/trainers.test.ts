import { describe, expect, it, vi } from 'vitest';
import { trainers, trainerIds, type TrainerId } from '../../domain/trainers.ts';
import { loadCatalogue } from './catalogue.ts';
import { createTrainerDialog, type Ports, type DialogProps } from './dialog.ts';
import { createSelections, bulk, dirty } from './selection.ts';
import { collect, overview, summarize, groupSolves } from './statistics.ts';
import { isWorkerReply } from '../../infrastructure/workerProtocol.ts';
import { resolveCsTimerTrainerSelections } from '../../infrastructure/csTimer.ts';

describe('catalogue contracts', () => {
  for (const [id, count, code] of [
    ['oll', 57, 0],
    ['pll', 21, 1],
    ['cmll', 42, 2],
    ['zbll', 493, 3],
  ] as const) {
    it('keeps stable codes, ids and complete filters for ' + id, async () => {
      const config = trainers[id];
      expect(config.code).toBe(code);
      expect(new Set(config.caseIds).size).toBe(count);
      expect(new Set(config.filter.filter(Boolean))).toEqual(new Set(config.caseIds));
      expect(new Set((await loadCatalogue(id)).map((c) => c.id))).toEqual(new Set(config.caseIds));
    });
  }
  it('does not reuse mutable selection references or invalidate unrelated queues', () => {
    const save = vi.fn(),
      invalidate = vi.fn();
    const selections = createSelections(() => ['__proto__', null, {}], save, invalidate);
    for (const id of trainerIds) expect(selections.get(id)).toEqual(trainers[id].defaults);
    selections.get('pll').pop();
    expect(selections.get('pll')).toHaveLength(21);
    selections.set('oll', ['1', 1, 3, 'bad']);
    selections.set('oll', [1, 3]);
    expect(save).toHaveBeenCalledExactlyOnceWith('ollCaseSelection', ['1', '3']);
    expect(invalidate).toHaveBeenCalledExactlyOnceWith('ll');
    expect(selections.revision('ll')).toBe(1);
    expect(selections.revision('pll')).toBe(0);
  });
  it('restoring all cases clears dirty state regardless of order', async () => {
    const cases = await loadCatalogue('zbll');
    const draft = new Set(trainers.zbll.defaults);
    bulk(draft, cases, 'none');
    expect(dirty(draft, trainers.zbll.defaults)).toBe(true);
    bulk(draft, cases.filter((c) => c.family !== 'PLL').reverse(), 'all');
    expect(dirty(draft, trainers.zbll.defaults)).toBe(false);
  });
  it('legacy placeholder masks in inactive sessions do not replace selections', () => {
    const trainerSelections = { zbllCaseSelection: ['h4-8'] };
    expect(
      resolveCsTimerTrainerSelections({ version: 4, trainerSelections }, null, '333', [
        { scrType: 'zbll', scrFlt: ['zbll', Array(493).fill(1)] },
      ]),
    ).toEqual(trainerSelections);
  });
});

function fixture() {
  let state = 'idle';
  const pending = Promise.withResolvers<void>();
  const dispose = vi.fn();
  const leave = vi.fn(async () => {});
  const render = vi.fn((_target: HTMLElement, props: DialogProps) => ({
    back: () => props.close(true),
    leave,
    dispose,
  }));
  const ports: Ports = {
    sessions: { activeId: () => '', session: async () => null, all: async () => [] },
    history: { push: vi.fn(), adopt: () => false, dismiss: vi.fn() },
    canOpen: () => state === 'idle' || state === 'stopped',
    captureInteraction: () => () => true,
    selection: (id) => trainers[id].defaults,
    activeType: () => '333',
    saveSelection: vi.fn(),
    switchType: vi.fn(),
    reload: vi.fn(),
    confirmDiscard: async () => true,
    showSolve: vi.fn(() => false),
  };
  const dialog = createTrainerDialog({} as HTMLElement, ports, async () => {
    await pending.promise;
    return render;
  });
  return {
    dialog,
    render,
    leave,
    dispose,
    finish(next: string) {
      state = next;
      pending.resolve();
    },
  };
}
it.each([
  'holding',
  'ready',
  'inspection-primed',
  'inspecting',
  'inspection-holding',
  'inspection-ready',
  'running',
  'idle',
  'stopped',
])('rechecks the timer after lazy loading while %s', async (state) => {
  const f = fixture();
  const open = f.dialog.open('oll', null);
  f.finish(state);
  await open;
  expect(f.render).toHaveBeenCalledTimes(['idle', 'stopped'].includes(state) ? 1 : 0);
});
it('disposes the only mounted dialog and ignores superseded opens', async () => {
  const f = fixture();
  const opens = ['oll', 'pll', 'cmll'].map((id) => f.dialog.open(id, null));
  f.finish('idle');
  await Promise.all(opens);
  expect(f.render).toHaveBeenCalledTimes(1);
  expect(f.render.mock.calls[0][1].id).toBe('cmll');
  f.dialog.dispose();
  expect(f.dispose).toHaveBeenCalledOnce();
});
const row = (caseId: string, time = 1000, trainerId: TrainerId = 'zbll') => ({
  time,
  id: caseId,
  sessionId: 'a',
  trainerCase: { trainerId, caseId },
});
it('keeps the mounted trainer and its history marker when the solve modal declines', async () => {
  const f = fixture();
  const open = f.dialog.open('pll', null);
  f.finish('idle');
  await open;
  const props = f.render.mock.calls[0][1];
  const solve = row('ua', 1000, 'pll');
  props.navigate(solve, 0, solve, 'Ua');
  expect(props.ports.showSolve).toHaveBeenCalledOnce();
  expect(f.leave).not.toHaveBeenCalled();
  expect(f.dispose).not.toHaveBeenCalled();
  expect(f.dialog.isOpen()).toBe(true);
  expect(props.ports.history.push).toHaveBeenCalledOnce();
  expect(props.ports.history.dismiss).not.toHaveBeenCalled();
  f.dialog.dispose();
});
it('counts only visible solves when the family changes during loading', async () => {
  const cases = await loadCatalogue('zbll');
  const result = Promise.withResolvers<{ solves: unknown[] }>();
  const sessions = { activeId: () => 'a', session: vi.fn(() => result.promise), all: vi.fn() };
  const loading = collect(sessions, 'zbll', 'session', new AbortController().signal);
  const visible = cases.filter((c) => c.family === 'H');
  result.resolve({ solves: [row('h4-8'), row('u1-1'), row('u1-1'), row('h4-8', NaN), null] });
  const summary = overview((await loading).groups, visible);
  expect(summary.cards).toHaveLength(40);
  expect(summary.cards.at(-1)?.entry.gridLabel).toBe('H4-8');
  expect(summary.total).toBe(1);
  expect(sessions.session).toHaveBeenCalledOnce();
  expect(sessions.all).not.toHaveBeenCalled();
});
it('drops stale sessions and aborts in-flight reads', async () => {
  let active = 'a';
  const sessions = {
    activeId: () => active,
    session: vi.fn(async (id: string) => {
      active = 'b';
      return { solves: id === 'b' ? [row('u1-1')] : [] };
    }),
    all: async () => [],
  };
  const abort = new AbortController();
  const result = await collect(sessions, 'zbll', 'session', abort.signal);
  expect(result.sessionId).toBe('b');
  expect(result.groups.size).toBe(1);
  const pending = collect(sessions, 'zbll', 'all', abort.signal);
  abort.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
});
it('counts DNF attempts and excludes them from mean and best', () => {
  const solves = groupSolves('zbll', [
    row('h4-8'),
    { ...row('h4-8'), penalty: '+2' },
    { ...row('h4-8'), penalty: 'DNF' },
    row('unknown'),
  ]);
  expect(summarize(solves.get('h4-8') ?? [])).toEqual({ attempts: 3, mean: 2000, best: 1000 });
});
it('rejects malformed, oversized or partial worker replies', () => {
  const request = { action: 'generateBatch', type: 'zbll', count: 2 } as const;
  for (const response of [
    null,
    { id: 1, ok: true, scrambles: ['R'] },
    { id: 1, progress: { completed: 3, total: 2 } },
    { id: 1, ok: true, scrambles: ['R', null] },
  ]) {
    expect(isWorkerReply(request, response)).toBe(false);
  }
  expect(isWorkerReply(request, { id: 1, ok: true, scrambles: ['R', 'U'] })).toBe(true);
});

it.each(['all', 'none', 'invert'] as const)(
  'ZBLL %s affects only the visible family',
  async (action) => {
    const cases = await loadCatalogue('zbll');
    const before = new Set(cases.filter((_, i) => i % 3 === 0).map((e) => e.id));
    for (const family of trainers.zbll.families) {
      const draft = new Set(before);
      bulk(
        draft,
        cases.filter((e) => e.family === family),
        action,
      );
      for (const entry of cases) {
        const prior = before.has(entry.id);
        const expected =
          entry.family !== family ? prior : action === 'invert' ? !prior : action === 'all';
        expect(draft.has(entry.id)).toBe(expected);
      }
    }
  },
);
it('does not publish an unpersisted selection or invalidate queued work on failure', () => {
  const invalidate = vi.fn();
  const selections = createSelections(
    () => ['ua'],
    () => {
      throw new Error('quota');
    },
    invalidate,
  );
  expect(() => selections.set('pll', ['h'])).toThrow('quota');
  expect(selections.get('pll')).toEqual(['ua']);
  expect(invalidate).not.toHaveBeenCalled();
});

it('keeps numeric OLL metadata in imported native solves', () => {
  const groups = groupSolves('oll', [{ ...row('21'), trainerCase: { trainerId: 'oll', caseId: 21 } }]);
  expect(groups.get('21')).toHaveLength(1);
});
