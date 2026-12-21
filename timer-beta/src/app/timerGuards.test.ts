import { getEventListeners } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import { createTimerGuards } from './timerGuards.ts';

afterEach(() => vi.unstubAllGlobals());

it('restores only its suspension set and removes all capture listeners on disposal', () => {
  const menu = { inert: false };
  const dialog = { inert: false };
  const alreadyInert = { inert: true };
  const classes = new Set<string>();
  const doc = Object.assign(new EventTarget(), {
    body: {
      classList: {
        contains: (name: string) => classes.has(name),
        toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)),
      },
    },
    // The browser suite checks the real selectors. Change the eligible nodes
    // between notifications to ensure restoration uses the original set.
    querySelectorAll: vi
      .fn()
      .mockReturnValueOnce([menu])
      .mockReturnValueOnce([dialog])
      .mockReturnValue([alreadyInert]),
  });
  const browser = new EventTarget();
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', browser);
  const cancel = vi.fn();
  const guards = createTimerGuards(() => false, cancel);
  guards.install();
  guards.install();
  guards.suspendDialogs();
  guards.suspendDialogs();
  guards.setSolving(true);
  expect(menu.inert).toBe(true);
  expect(dialog.inert).toBe(true);
  expect(guards.hasSuspendedDialogs()).toBe(true);
  const escape = () =>
    browser.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' }));
  expect(escape()).toBe(false);
  expect(cancel).toHaveBeenCalledTimes(1);
  guards.restoreDialogs();
  expect(dialog.inert).toBe(false);
  expect(alreadyInert.inert).toBe(true);
  expect(escape()).toBe(true);

  guards.dispose();
  guards.dispose();
  guards.install();
  guards.suspendDialogs();
  guards.setSolving(true);
  expect(menu.inert).toBe(false);
  expect(guards.hasSuspendedDialogs()).toBe(false);
  expect(getEventListeners(browser, 'keydown')).toHaveLength(0);
  for (const type of ['pointerdown', 'click', 'focusin'])
    expect(getEventListeners(doc, type)).toHaveLength(0);
});
