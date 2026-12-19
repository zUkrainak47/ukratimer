import { expect, test, vi } from 'vitest';
import { createPuzzleSelection } from './puzzleSelection.ts';

function setup() {
  const save = Promise.withResolvers<boolean>();
  const draw = Promise.withResolvers<void>();
  let interrupted = false;
  const reload = vi.fn(() => draw.promise);
  const selection = createPuzzleSelection({
    captureInteraction: () => () => !interrupted,
    apply: () => save.promise,
    reload,
  });
  const close = vi.fn();
  const subset = { show: vi.fn(), position: vi.fn() };
  return {
    selection,
    save,
    draw,
    close,
    subset,
    reload,
    interrupt: () => {
      interrupted = true;
    },
  };
}

test('a later choice owns the menu even when neither puzzle changes', async () => {
  const { selection, save, close, subset, reload } = setup();
  const first = selection.choose('222', { close, subset });
  const second = selection.choose('333', { close });
  save.resolve(false);
  await Promise.all([first, second]);
  expect(close).toHaveBeenCalledOnce();
  expect(subset.show).not.toHaveBeenCalled();
  expect(reload).not.toHaveBeenCalled();
});

test('dismissal during a fine-pointer save prevents closing a reopened menu but preserves one draw', async () => {
  const { selection, save, draw, close, reload } = setup();
  const pending = selection.choose('222', { close });
  selection.invalidate();
  save.resolve(true);
  draw.resolve();
  await pending;
  expect(close).not.toHaveBeenCalled();
  expect(reload).toHaveBeenCalledOnce();
});

for (const action of ['dismiss', 'interrupt', 'finish']) {
  test(
    'coarse selection checks ownership again after the draw when the next action is ' + action,
    async () => {
      const { selection, save, draw, close, subset, reload, interrupt } = setup();
      const pending = selection.choose('222', { close, subset });
      save.resolve(true);
      await save.promise;
      expect(subset.show).toHaveBeenCalledOnce();
      expect(subset.position).toHaveBeenCalledOnce();
      expect(reload).toHaveBeenCalledOnce();
      if (action === 'dismiss') selection.invalidate();
      if (action === 'interrupt') interrupt();
      draw.resolve();
      await pending;
      expect(subset.position).toHaveBeenCalledTimes(action === 'finish' ? 2 : 1);
      expect(close).not.toHaveBeenCalled();
    },
  );
}

test('timer interruption during persistence expires both presentation and foreground work', async () => {
  const { selection, save, draw, close, subset, reload, interrupt } = setup();
  const pending = selection.choose('222', { close, subset });
  interrupt();
  save.resolve(true);
  draw.resolve();
  await pending;
  expect(subset.show).not.toHaveBeenCalled();
  expect(reload).not.toHaveBeenCalled();
});
