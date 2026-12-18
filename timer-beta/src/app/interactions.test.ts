import { expect, it } from 'vitest';
import { allowsAppInteraction, createInteractionPolicy } from './interactions.ts';

it('reserves preparation, inspection and timing for timer input', () => {
  for (const state of [
    'holding',
    'ready',
    'inspection-primed',
    'inspecting',
    'inspection-holding',
    'inspection-ready',
    'running',
    'unknown',
  ]) {
    expect(allowsAppInteraction(state), state).toBe(false);
  }
});

it('reads the engine live and expires older work even after cancellation', () => {
  let state = 'idle';
  const policy = createInteractionPolicy(() => state);
  const current = policy.capture();
  expect(current()).toBe(true);
  state = 'holding';
  expect(policy.allowed()).toBe(false);
  expect(current()).toBe(false);
  policy.invalidate();
  state = 'stopped';
  expect(current()).toBe(false);
  expect(policy.capture()()).toBe(true);
});
