import type { Page } from '@playwright/test';
import { test, expect, configure, ready, start, stop, selectedSessionId } from './flows.ts';

async function create(page: Page, number: number) {
  await page.locator('#btn-new-session').click();
  await expect(page.locator('#btn-session-select')).toContainText('Session ' + number);
}

async function removeActive(page: Page) {
  await page.locator('#btn-delete-session').click();
  await page.locator('#confirm-btn-ok').click();
}

async function interceptHydration(page: Page, fail = false) {
  await page.evaluate((fail) => {
    const original = IDBObjectStore.prototype.getAll;
    IDBObjectStore.prototype.getAll = function (...args) {
      const request = original.apply(this, args);
      const tx = this.transaction;
      if (
        this.name === 'solveChunks' &&
        tx.mode === 'readonly' &&
        tx.objectStoreNames.contains('sessions') &&
        args[0] instanceof IDBKeyRange
      ) {
        IDBObjectStore.prototype.getAll = original;
        if (fail) tx.abort();
        else {
          // Pause delivery, not the transaction. Other real IDB writes can still finish.
          tx.addEventListener('complete', (event) => {
            event.stopImmediatePropagation();
            document.body.dataset.pausedRead = 'true';
            window.addEventListener(
              'release-read',
              () => {
                delete document.body.dataset.pausedRead;
                tx.oncomplete?.(event);
              },
              { once: true },
            );
          });
        }
      }
      return request;
    };
  }, fail);
}

async function paused(page: Page) {
  await expect(page.locator('body')).toHaveAttribute('data-paused-read', 'true');
}

async function release(page: Page) {
  await page.evaluate(() => window.dispatchEvent(new Event('release-read')));
  await expect(page.locator('#btn-session-select')).toHaveAttribute('aria-busy', 'false');
}

async function abortSessionWrite(page: Page, method: 'add' | 'put') {
  await page.evaluate((method) => {
    const original = IDBObjectStore.prototype[method];
    IDBObjectStore.prototype[method] = function (...args) {
      const request = original.apply(this, args);
      if (this.name === 'sessions') {
        IDBObjectStore.prototype[method] = original;
        request.addEventListener('success', () => this.transaction.abort());
      }
      return request;
    };
  }, method);
}

async function failActivePreference(page: Page) {
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'cubetimer_activeSessionId') {
        Storage.prototype.setItem = original;
        throw new DOMException('No space', 'QuotaExceededError');
      }
      original.call(this, key, value);
    };
  });
}

async function renameActive(page: Page, name: string) {
  await page.locator('#btn-rename-session').click();
  await page.locator('#prompt-input').fill(name);
  await page.locator('#prompt-btn-ok').click();
}

test('Alt navigation advances from a pending choice and failures restore both selectors', async ({
  app: page,
}) => {
  await create(page, 2);
  await create(page, 3);
  const desktop = page.locator('#btn-session-select');
  const mobile = page.locator('#btn-mobile-session-select');
  await interceptHydration(page);
  await page.keyboard.press('Alt+ArrowDown');
  await paused(page);
  await expect(desktop).toContainText('Session 3');
  await page.keyboard.press('Alt+ArrowDown');
  await expect(desktop).toContainText('Session 2');
  await release(page);
  await expect(mobile).toContainText('Session 2');
  await interceptHydration(page, true);
  await page.keyboard.press('Alt+ArrowUp');
  await expect(page.locator('#session-notice')).toContainText('Could not switch');
  await expect(desktop).toContainText('Session 2');
  await expect(mobile).toContainText('Session 2');
  await desktop.click();
  await page.locator('#session-select-dropdown [role=option]').first().click();
  await expect(desktop).toContainText('Session 1');
  await expect(page.locator('#session-notice')).toHaveCount(0);
  await page.reload();
  await ready(page);
  await expect(desktop).toContainText('Session 1');
});

test('keyboard timing takes precedence over a delayed switch and retains the puzzle on reload', async ({
  app: page,
}) => {
  await create(page, 2);
  await page.keyboard.press('Alt+2');
  const puzzle = page.locator('#btn-scramble-type-desktop');
  await expect(puzzle).toContainText('2x2x2');
  await ready(page);
  await interceptHydration(page);
  await page.keyboard.press('Alt+ArrowUp');
  await paused(page);
  await start(page);
  await release(page);
  await stop(page);
  await page.reload();
  await ready(page);
  await expect(puzzle).toContainText('2x2x2');
  await expect(page.locator('#btn-session-select')).toContainText('Session 2 (1)');
  await page.keyboard.press('Alt+ArrowUp');
  await expect(page.locator('#solve-count')).toContainText('0/0');
  await expect(puzzle).toContainText('3x3x3');
});

test('a typed draft cancels pending activation and cannot be submitted to a different session', async ({
  app: page,
}) => {
  await create(page, 2);
  await page.evaluate(() =>
    localStorage.setItem('cubetimer_settings', JSON.stringify({ timeEntryMode: 'typing' })),
  );
  await page.reload();
  await ready(page);
  await interceptHydration(page);
  await page.locator('#btn-session-select').click();
  await page.locator('#session-select-dropdown [role=option]').first().click();
  await paused(page);
  await page.keyboard.type('1234');
  await release(page);
  await expect(page.locator('#manual-time-hidden-input')).toHaveValue('1234');
  await page.keyboard.press('Alt+ArrowUp');
  await expect(page.locator('#session-notice')).toContainText('clear the entered time');
  await expect(page.locator('#manual-time-hidden-input')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#btn-session-select')).toContainText('Session 2 (1)');
});

test('aborted create, rename and atomic last-session replacement keep the original solve', async ({
  app: page,
}) => {
  await start(page);
  await stop(page);
  const notice = page.locator('#session-notice');
  await abortSessionWrite(page, 'put');
  await page.locator('#btn-new-session').click();
  await expect(notice).toContainText('Could not create');
  await expect(page.locator('#session-select-dropdown [role=option]')).toHaveCount(1);
  await abortSessionWrite(page, 'put');
  await page.locator('#btn-rename-session').click();
  await page.locator('#prompt-input').fill('Before');
  await page.locator('#prompt-btn-ok').click();
  await expect(notice).toContainText('Could not rename');
  await expect(page.locator('#btn-session-select')).toContainText('Session 1 (1)');
  await page.locator('#btn-rename-session').click();
  await expect(page.locator('#prompt-input')).toHaveValue('Session 1');
  await page.locator('#prompt-input').fill('Original');
  await page.locator('#prompt-btn-ok').click();
  await expect(page.locator('#btn-session-select')).toContainText('Original (1)');
  await abortSessionWrite(page, 'add');
  await removeActive(page);
  await expect(notice).toContainText('Could not delete');
  await page.reload();
  await ready(page);
  await expect(page.locator('#btn-session-select')).toContainText('Original (1)');
  await removeActive(page);
  await expect(page.locator('#btn-session-select')).toContainText('Session 1 (0)');
  await page.reload();
  await ready(page);
  await expect(page.locator('#session-select-dropdown [role=option]')).toHaveCount(1);
  await expect(page.locator('#solve-count')).toContainText('0/0');
});

test('replacement read failure precedes deletion, failed preference after commit offers retry', async ({
  app: page,
}) => {
  await create(page, 2);
  await interceptHydration(page, true);
  await removeActive(page);
  await expect(page.locator('#session-notice')).toContainText('Could not delete');
  await expect(page.locator('#btn-session-select')).toContainText('Session 2');
  await failActivePreference(page);
  await interceptHydration(page);
  await removeActive(page);
  await paused(page);
  await expect(page.locator('#btn-session-select')).toBeDisabled();
  await page.keyboard.down('Space');
  await expect(page.locator('#hardware-timer-alert')).toContainText('Wait for the session');
  await page.keyboard.up('Space');
  await release(page);
  await expect(page.locator('#session-select-dropdown [role=option]')).toHaveCount(1);
  await expect(page.getByRole('alert')).toContainText('selection was not');
  await page.getByRole('button', { name: 'Retry save' }).click();
  await expect(page.getByRole('button', { name: 'Retry save' })).toBeHidden();
  const active = await selectedSessionId(page);
  expect(await page.evaluate(() => localStorage.getItem('cubetimer_activeSessionId'))).toBe(
    JSON.stringify(active),
  );
  await page.reload();
  await ready(page);
  await expect(page.locator('#btn-session-select')).toContainText('Session 1 (0)');
});

test.describe('touch', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('floating mobile solve destination stays accessible through resize and Escape', async ({
    app: page,
  }) => {
    const first = await selectedSessionId(page);
    const stats = page.locator('.mobile-panel-tab[data-mobile-panel=stats]');
    await stats.tap();
    await create(page, 2);
    await page.locator('.mobile-panel-tab[data-mobile-panel=timer]').tap();
    await ready(page);
    await start(page);
    await stop(page);
    await stats.tap();
    await page.locator('#solves-tbody .solve-time-cell').first().tap();
    const move = page.locator('#modal-mobile-session-btn');
    const target = page.locator('.floating-move-session-dropdown.open [role=option]');
    await move.tap();
    await expect(target).toHaveAttribute('data-session-id', first);
    await expect(target).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 393, height: 852 });
    await expect(target).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(move).toHaveAttribute('aria-expanded', 'false');
    await move.tap();
    await target.tap();
    await expect(page.locator('#session-select-dropdown [role=option]').first()).toHaveText(
      'Session 1 (1)',
    );
  });

  test('mobile selection and inspection keep the committed session through a delayed read', async ({
    app: page,
  }) => {
    await page.locator('.mobile-panel-tab[data-mobile-panel=stats]').tap();
    await create(page, 2);
    await page.evaluate(() =>
      localStorage.setItem('cubetimer_settings', JSON.stringify({ inspectionTime: 'a' })),
    );
    await page.reload();
    await ready(page);
    const button = page.locator('#btn-mobile-session-select');
    const first = page.locator('#mobile-session-select-dropdown [role=option]').first();
    await interceptHydration(page);
    await button.tap();
    await first.tap();
    await paused(page);
    await page.locator('#timer-display').tap();
    await expect(page.locator('#timer-display')).toHaveAttribute('data-timer-state', 'inspecting');
    await release(page);
    await expect(button).toContainText('Session 2');
    await page.keyboard.press('Escape');
    await button.tap();
    await first.tap();
    await expect(button).toContainText('Session 1');
  });
});

type HardwareState = 'idle' | 'holding' | 'ready' | 'running' | 'stopped' | 'inspecting';

async function hardwareInput(page: Page, mode: string, inspection = false) {
  await page.evaluate(
    (settings) => localStorage.setItem('cubetimer_settings', JSON.stringify(settings)),
    { timeEntryMode: mode, inspectionTime: inspection ? 'a' : 'off' },
  );
  const module = page.waitForResponse((response) => response.url().includes('/hardware-' + mode + '-'));
  await page.reload();
  await ready(page);
  const url = (await module).url();
  // Use the built input's public emitter without opening a microphone or pairing hardware.
  return (state: HardwareState) =>
    page.evaluate(
      async ({ url, mode, state }) => {
        const input = await import(url);
        const running = state === 'running';
        const timeMs = running ? 100 : state === 'stopped' ? 1234 : 0;
        if (mode === 'stackmat') {
          input.stackmatInput.emit('packet', {
            on: true,
            running,
            timeMs,
            leftHand: state === 'holding',
            rightHand: state === 'holding',
            greenLight: state === 'ready',
            signalHeader: state === 'inspecting' ? 'L' : ' ',
          });
        } else {
          const states = { idle: 5, holding: 6, ready: 1, running: 3, stopped: 4, inspecting: 8 };
          input.bluetoothTimerInput.emit('event', { state: states[state], solveTime: timeMs });
        }
      },
      { url, mode, state },
    );
}

async function recordPllSolve(page: Page) {
  await page.locator('#btn-scramble-type-desktop').click();
  await page.locator('[data-scramble-type="pll"]:visible').first().click();
  await expect(page.locator('#btn-trainer-stats')).toContainText('PLL');
  await ready(page);
  const firstScramble = await page.locator('#scramble-text').innerText();
  await start(page);
  await stop(page);
  return firstScramble;
}

async function interruptTrainerConfirmation(page: Page, mode: string) {
  await recordPllSolve(page);
  const packet = await hardwareInput(page, mode);
  await configure(page, 'pll');
  await page.locator('.trainer-case-option').first().click();
  await expect(page.locator('#trainer-cases-count')).toHaveText('20 of 21 selected');
  await page.locator('#trainer-cases-tab-stats').click();
  const solved = page.locator('.trainer-stat-card.has-solves');
  const caseId = await solved.getAttribute('data-case-id');
  const card = page.locator('.trainer-stat-card[data-case-id="' + caseId + '"]');
  await card.click();
  const time = page.locator('.trainer-stat-time');
  const discard = page.locator('#confirm-btn-ok');
  async function interrupt() {
    await time.click();
    await expect(discard).toBeVisible();
    await packet('running');
    await expect(page.locator('#timer-display')).toHaveAttribute('data-timer-state', 'running');
    await packet('stopped');
    await expect(page.locator('#timer-display')).toHaveAttribute('data-timer-state', 'stopped');
  }
  await interrupt();
  return { time, discard, card, interrupt };
}

test('Stackmat invalidates trainer navigation during discard confirmation', async ({ app: page }) => {
  const { time, discard } = await interruptTrainerConfirmation(page, 'stackmat');
  await discard.click();
  await expect(page.locator('#modal-overlay')).toBeHidden();
  await expect(time).toBeVisible();
  await expect(time).toBeFocused();
  await expect(page.locator('#trainer-cases-count')).toHaveText('20 of 21 selected');
  // A fresh click must still ask about the draft, and either answer must work.
  await time.click();
  await page.locator('#confirm-btn-cancel').click();
  await expect(time).toBeFocused();
  await time.click();
  await discard.click();
  await expect(page.locator('#modal-overlay')).toBeVisible();
});

test('Escape restores the same trainer solve across repeated interruptions', async ({ app: page }) => {
  const { time, discard, interrupt } = await interruptTrainerConfirmation(page, 'stackmat');
  await page.keyboard.press('Escape');
  await expect(time).toBeFocused();
  await ready(page);
  await interrupt();
  await page.keyboard.press('Escape');
  await expect(discard).toBeHidden();
  await expect(time).toBeFocused();
  await expect(page.locator('#modal-overlay')).toBeHidden();
  await expect(page.locator('#trainer-cases-count')).toHaveText('20 of 21 selected');
  await expect(page.locator('#btn-session-select')).toContainText('Session 1 (3)');
});

test('cached pagehide keeps guards live and final pagehide retires a suspended run', async ({
  app: page,
}) => {
  const packet = await hardwareInput(page, 'stackmat');
  const prompt = page.locator('#prompt-overlay');
  const hide = (persisted: boolean) =>
    page.evaluate(
      (persisted) => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted })),
      persisted,
    );
  const canClick = () =>
    page.evaluate(() => {
      const button = document.createElement('button');
      document.body.append(button);
      const allowed = button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      button.remove();
      return allowed;
    });
  await page.locator('#btn-rename-session').click();
  await hide(true);
  await packet('running');
  await expect(prompt).toHaveJSProperty('inert', true);
  await expect(page.locator('#session-select-menu')).toHaveJSProperty('inert', true);
  expect(await canClick()).toBe(false);
  await hide(false);
  await hide(false);
  await expect(prompt).toHaveJSProperty('inert', false);
  await expect(page.locator('#session-select-menu')).toHaveJSProperty('inert', false);
  expect(await canClick()).toBe(true);
  await page.evaluate(() => history.replaceState({ owner: 'retired' }, ''));
  // Hardware still drives the engine. Retired subscriptions cannot take
  // another marker, suspend this prompt or turn either stop into a solve.
  await packet('stopped');
  await packet('running');
  await expect(page.locator('#timer-display')).toHaveAttribute('data-timer-state', 'running');
  await expect(prompt).toHaveJSProperty('inert', false);
  await expect(page.locator('body')).not.toHaveClass(/solving/);
  await packet('stopped');
  expect(await page.evaluate(() => history.state)).toEqual({ owner: 'retired' });
  await expect(page.locator('#solve-count')).toHaveText('solve: 0/0');
  await page.reload();
  await ready(page);
  await expect(page.locator('#btn-session-select')).toContainText('Session 1 (0)');
});

test('hardware inspection Escape restores Settings and keeps its Back marker', async ({ app: page }) => {
  const packet = await hardwareInput(page, 'bluetooth', true);
  await page.locator('#btn-settings').click();
  const settings = page.locator('#settings-overlay');
  await expect(settings).toBeVisible();
  const before = await page.evaluate(() => history.state);
  expect(before).toMatchObject({ isBackIntercepted: true });
  for (const state of ['inspecting', 'holding', 'ready', 'ready'] as const) {
    await packet(state);
    await expect(settings).toHaveJSProperty('inert', true);
  }
  await page.keyboard.press('Escape');
  await expect(page.locator('#timer-display')).toHaveAttribute('data-timer-state', 'idle');
  await expect(settings).toHaveJSProperty('inert', false);
  await expect(settings).toBeVisible();
  expect(await page.evaluate(() => history.state)).toEqual(before);
  await page.goBack();
  await expect(settings).toBeHidden();
});

for (const mode of ['stackmat', 'bluetooth']) {
  for (const rename of [false, true]) {
    test(
      mode + ' repeated packets commit only a real run' + (rename ? ' behind Rename' : ''),
      async ({ app: page }) => {
        const packet = await hardwareInput(page, mode);
        const text = page.locator('#scramble-text');
        const original = await text.innerText();
        const prompt = page.locator('#prompt-overlay');
        const input = page.locator('#prompt-input');
        const session = page.locator('#btn-session-select');
        if (rename) {
          await page.locator('#btn-rename-session').click();
          await input.fill('My draft');
          await page.evaluate(() => {
            history.replaceState({ ...history.state, owner: 'Rename' }, '');
            const overlay = document.createElement('div');
            overlay.className = 'settings-overlay active';
            overlay.id = 'already-inert';
            overlay.inert = true;
            document.body.append(overlay);
          });
        }
        const marker = () => page.evaluate(() => ({ length: history.length, state: history.state }));
        const before = await marker();
        if (rename) expect(before.state).toMatchObject({ isBackIntercepted: true });
        for (const state of [
          'holding',
          'ready',
          'stopped',
          'idle',
          'holding',
          'ready',
          'running',
          'stopped',
        ] as const) {
          await packet(state);
          if (state !== 'idle') await packet(state);
          await expect(page.locator('#timer-display')).toHaveAttribute('data-timer-state', state);
          if (rename) {
            const reserved = state !== 'idle' && state !== 'stopped';
            await expect(prompt).toHaveJSProperty('inert', reserved);
            await expect(page.locator('#already-inert')).toHaveJSProperty('inert', true);
            if (reserved) {
              await page.keyboard.press('Enter');
              await expect(input).not.toBeFocused();
            }
            await expect(prompt).toHaveClass(/active/);
            await expect(input).toHaveValue('My draft');
            expect(await marker()).toEqual(before);
          }
          if (state === 'idle' || state === 'running') {
            await expect(session).toContainText('Session 1 (0)');
            await expect(text).toHaveText(original);
          }
        }
        if (rename) await page.locator('#prompt-btn-cancel').click();
        else await expect.poll(async () => (await marker()).state?.isBackIntercepted).toBeFalsy();
        await expect(session).toContainText('Session 1 (1)');
        await page.locator('#btn-prev-scramble').click();
        await expect(text).toHaveText(original);
      },
    );
  }

  for (const action of ['Back', 'Keep editing']) {
    test(
      mode + ' restores the trainer after interrupted confirmation via ' + action,
      async ({ app: page }) => {
        // Give a lost interception marker a real destination outside the application.
        const appUrl = page.url();
        await page.route('**/before-trainer', (route) =>
          route.fulfill({ contentType: 'text/html', body: '<title>Previous page</title>' }),
        );
        await page.goto('/before-trainer');
        await expect(page).toHaveTitle('Previous page');
        await page.goto(appUrl);
        await ready(page);
        const { time, discard, card } = await interruptTrainerConfirmation(page, mode);
        const title = page.locator('#trainer-stats-detail-title');
        const originalCase = await title.innerText();
        const draft = page.locator('#trainer-cases-count');
        const historySnapshot = () =>
          page.evaluate(() => ({ length: history.length, marker: history.state?.isBackIntercepted }));
        const before = await historySnapshot();
        expect(before.marker).toBe(true);
        if (action === 'Back') await page.goBack();
        else await page.getByRole('button', { name: 'Keep editing' }).click();
        await expect(discard).toBeHidden();
        await expect(page.locator('#modal-overlay')).toBeHidden();
        await expect(title).toBeVisible();
        await expect(title).toHaveText(originalCase);
        await expect(draft).toHaveText('20 of 21 selected');
        expect(await historySnapshot()).toEqual(before);
        await expect(time).toBeFocused();
        await page.goBack();
        expect(page.url()).toBe(appUrl);
        await expect(title).toHaveCount(0);
        await expect(card).toBeFocused();
        await expect(draft).toHaveText('20 of 21 selected');
        expect(await historySnapshot()).toEqual(before);
      },
    );
  }

  test(
    mode + ' rejects a run spanning replacement and accepts the next solve',
    async ({ app: page }) => {
      await create(page, 2);
      const packet = await hardwareInput(page, mode);
      await interceptHydration(page);
      await removeActive(page);
      await paused(page);
      await packet('running');
      await expect(page.locator('#hardware-timer-alert')).toContainText('Reset the timer');
      await release(page);
      await expect(page.locator('#btn-session-select')).toBeEnabled();
      await packet('running');
      await packet('stopped');
      await expect(page.locator('#btn-session-select')).toContainText('Session 1 (0)');
      await page.locator('#btn-rename-session').click();
      await page.locator('#prompt-input').fill('Suspended');
      await packet('running');
      await expect(page.locator('#timer-display')).toHaveAttribute('data-timer-state', 'running');
      await page.keyboard.press('Enter');
      await expect(page.locator('#prompt-input')).not.toBeFocused();
      await packet('stopped');
      await page.locator('#prompt-btn-cancel').click();
      await expect(page.locator('#btn-session-select')).toContainText('Session 1 (1)');
    },
  );
  for (const timing of ['during', 'after']) {
    test(
      mode + ' invalidates trainer navigation released ' + timing + ' a hardware solve',
      async ({ app: page }) => {
        const firstScramble = await recordPllSolve(page);
        const trigger = page.locator('#btn-trainer-stats');
        await create(page, 2);
        const packet = await hardwareInput(page, mode);
        const hardwareScramble = await page.locator('#scramble-text').innerText();
        const timer = page.locator('#timer-display');
        const trainer = page.locator('#trainer-cases-overlay');
        const modal = page.locator('#modal-overlay');
        const scope = page.locator('#trainer-stats-scope-all');
        const title = page.locator('#trainer-stats-detail-title');
        await trigger.click();
        await expect(page.locator('#trainer-stats-status')).toHaveText('0 included solves.');
        await scope.click();
        const card = page.locator('.trainer-stat-card.has-solves');
        const caseId = await card.getAttribute('data-case-id');
        await card.click();
        const caseTitle = await title.innerText();
        const time = page.locator('.trainer-stat-time');
        const solveId = await time.getAttribute('data-solve-id');
        const historySnapshot = () =>
          page.evaluate(() => ({
            length: history.length,
            marker: history.state,
            pops: document.body.dataset.pops,
          }));
        await page.evaluate(() =>
          window.addEventListener('popstate', () => {
            document.body.dataset.pops = 'yes';
          }),
        );
        const before = await historySnapshot();
        expect(before.marker).toMatchObject({ isBackIntercepted: true });
        await interceptHydration(page);
        await time.click();
        await paused(page);
        await packet('running');
        await expect(timer).toHaveAttribute('data-timer-state', 'running');
        await expect(trainer).toHaveJSProperty('inert', true);
        expect(await historySnapshot()).toEqual(before);
        if (timing === 'during') {
          await release(page);
          await expect(title).toHaveText(caseTitle);
          await expect(trainer).toHaveJSProperty('inert', true);
          await expect(modal).toBeHidden();
          await expect(timer).toHaveAttribute('data-timer-state', 'running');
        }
        await packet('stopped');
        await expect(timer).toHaveAttribute('data-timer-state', 'stopped');
        await expect(page.locator('#btn-session-select')).toContainText('Session 2 (1)');
        if (timing === 'after') {
          // Recording invalidates the first snapshot. Deliver the manager's
          // replacement read too, so both continuations have really settled.
          await interceptHydration(page);
          await release(page);
          await paused(page);
          await release(page);
        }
        expect(await historySnapshot()).toEqual(before);
        await expect(title).toHaveText(caseTitle);
        await expect(modal).toBeHidden();
        await expect(trainer).toHaveJSProperty('inert', false);
        await expect(scope).toHaveAttribute('aria-pressed', 'true');
        if (timing === 'after') {
          await page.locator('.trainer-stat-time[data-solve-id="' + solveId + '"]').click();
          await expect(modal).toBeVisible();
          expect(await page.locator('#modal-textarea').inputValue()).toContain(firstScramble);
          await page.goBack();
          await expect(page.locator('#trainer-stats-detail-close')).toBeFocused();
          await expect(title).toHaveText(caseTitle);
        }
        await page.keyboard.press('Escape');
        const originalCard = page.locator('.trainer-stat-card[data-case-id="' + caseId + '"]');
        await expect(originalCard).toBeFocused();
        await expect(originalCard).toBeInViewport({ ratio: 0.95 });
        await expect(scope).toHaveAttribute('aria-pressed', 'true');
        await page.keyboard.press('Escape');
        await expect(trainer).toHaveCount(0);
        await expect(trigger).toBeFocused();
        await expect.poll(() => page.evaluate(() => history.state?.isBackIntercepted)).toBeFalsy();
        await page.locator('#solves-tbody .solve-time-cell').first().click();
        await expect(modal).toBeVisible();
        expect(await page.locator('#modal-textarea').inputValue()).toContain(hardwareScramble);
        await modal.locator('.modal-close:visible').first().click();
        await expect(modal).toBeHidden();
        await expect.poll(() => page.evaluate(() => history.state?.isBackIntercepted)).toBeFalsy();
        await expect(trainer).toHaveCount(0);
        await page.reload();
        await ready(page);
        await expect(page.locator('#btn-session-select')).toContainText('Session 2 (1)');
        await expect(page.locator('#solves-tbody .solve-time-cell')).toHaveText('1.23');
      },
    );
  }
}

// Capture both rendered copies of the initial two rows across asynchronous updates.
async function trackSessionOptions(page: Page) {
  const originalOptions = await page.evaluateHandle(() =>
    Array.from(
      document.querySelectorAll(
        '#session-select-dropdown [role=option], #mobile-session-select-dropdown [role=option]',
      ),
    ),
  );
  return async () => {
    expect(
      await originalOptions.evaluate(
        (nodes) => nodes.length === 4 && nodes.every((node) => node.isConnected),
      ),
    ).toBe(true);
  };
}

test('choosing the displayed option cancels a delayed switch in both menus', async ({ app: page }) => {
  await create(page, 2);
  const desktop = page.locator('#btn-session-select');
  const mobile = page.locator('#btn-mobile-session-select');
  const committed = await selectedSessionId(page);
  const checkRetained = await trackSessionOptions(page);
  await interceptHydration(page);
  await desktop.click();
  const options = page.locator('#session-select-dropdown [role=option]');
  await options.first().click();
  await paused(page);
  await expect(page.locator('#session-select-dropdown :focus')).toHaveCount(0);
  for (const button of [desktop, mobile]) {
    await expect(button).toHaveAttribute('aria-busy', 'true');
    await expect(button).toContainText('Session 2');
  }
  expect(await selectedSessionId(page)).toBe(committed);
  await desktop.click();
  await options.last().click();
  await expect(page.locator('#session-select-dropdown :focus')).toHaveCount(0);
  for (const button of [desktop, mobile]) await expect(button).toHaveAttribute('aria-busy', 'false');
  await release(page);
  await expect(desktop).toHaveAttribute('aria-expanded', 'false');
  await checkRetained();
  await expect(mobile).toContainText('Session 2');
  expect(await selectedSessionId(page)).toBe(committed);
});

test('rename saves on Enter, Escape, close or backdrop and discards on Cancel or Back', async ({
  app: page,
}) => {
  const button = page.locator('#btn-rename-session');
  const input = page.locator('#prompt-input');
  let expected = 'Session 1';
  for (const action of ['Enter', 'Escape', 'close', 'backdrop', 'cancel', 'Back']) {
    await button.click();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue(expected);
    await expect(input).toHaveAttribute('maxlength', '50');
    await input.fill('  ' + action + '  ');
    if (action === 'Escape' || action === 'Enter') await page.keyboard.press(action);
    else if (action === 'backdrop')
      await page.locator('#prompt-overlay').click({ position: { x: 8, y: 8 } });
    else if (action === 'Back') await page.goBack();
    else await page.locator('#prompt-btn-' + action).click();
    await expect(input).toBeHidden();
    if (action !== 'cancel' && action !== 'Back') expected = action;
    await expect(page.locator('#btn-session-select')).toContainText(expected + ' (0)');
  }
  await page.reload();
  await ready(page);
  await expect(page.locator('#btn-session-select')).toContainText('backdrop (0)');
});

test('session names are literal in both menus, labels and move destinations', async ({ app: page }) => {
  const name = 'A <B> &amp; C "D" & E';
  await page.locator('#btn-rename-session').click();
  await page.locator('#prompt-input').fill(name);
  await page.locator('#prompt-btn-ok').click();
  for (const reload of [false, true]) {
    if (reload) {
      await page.reload();
      await ready(page);
    }
    for (const prefix of ['', 'mobile-']) {
      const id = prefix + 'session-select';
      await expect(page.locator('#btn-' + id + ' .custom-select-label')).toHaveText(name + ' (0)');
      await expect(page.locator('#btn-' + id)).toHaveAttribute('title', name + ' (0)');
      await expect(page.locator('#btn-' + id)).toHaveAttribute(
        'aria-label',
        'Session: ' + name + ' (0)',
      );
      await expect(page.locator('#' + id + '-dropdown [role=option]')).toHaveText(name + ' (0)');
    }
  }
  await create(page, 2);
  await expect(page.locator('#search-bulk-move-dropdown [role=option]')).toHaveText(name + ' (0)');
});

test('search blocks session deletion and tracks counts through bulk move and deletion', async ({
  app: page,
}) => {
  await create(page, 2);
  await ready(page);
  await start(page);
  await stop(page);
  const destinations = page.locator('#search-bulk-move-dropdown [role=option]');
  await page.locator('th[data-sort=search]:visible').first().click();
  await expect(page.locator('#btn-delete-session')).toBeDisabled();
  await page.locator('#btn-search-select-all').click();
  await page.locator('#btn-search-bulk-move').click();
  await expect(destinations).toHaveText(['Session 1 (0)']);
  await destinations.click();
  await expect(page.locator('#btn-session-select')).toContainText('Session 2 (0)');
  await expect(destinations).toHaveText(['Session 1 (1)']);
  await expect(page.locator('#search-bulk-move-select')).toHaveValue('');
  await expect(page.locator('#btn-search-bulk-move')).toContainText('Move to...');
  await expect(destinations).toHaveAttribute('aria-selected', 'false');
  await page.keyboard.press('Alt+ArrowUp');
  await expect(page.locator('#btn-mobile-session-select')).toContainText('Session 1 (1)');
  await expect(destinations).toHaveText(['Session 2 (0)']);
  await page.locator('#btn-search-select-all').click();
  await page.locator('#btn-search-bulk-delete').click();
  await page.locator('#confirm-btn-ok').click();
  await expect(page.locator('#btn-session-select')).toContainText('Session 1 (0)');
  await page.keyboard.press('Escape');
  await expect(page.locator('#btn-delete-session')).toBeEnabled();
});

test('creation remains busy while another selection wins and the new destination survives reload', async ({
  app: page,
}) => {
  await create(page, 2);
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = original.apply(this, args);
      const tx = this.transaction;
      if (this.name === 'sessions' && tx.objectStoreNames.length === 1) {
        IDBObjectStore.prototype.put = original;
        tx.addEventListener('complete', (event) => {
          event.stopImmediatePropagation();
          document.body.dataset.created = 'true';
          window.addEventListener('finish-create', () => tx.oncomplete?.(event), { once: true });
        });
      }
      return request;
    };
  });
  const createButton = page.locator('#btn-new-session');
  const remove = page.locator('#btn-delete-session');
  const desktop = page.locator('#btn-session-select');
  const mobile = page.locator('#btn-mobile-session-select');
  const destination = page.locator('#search-bulk-move-select');
  const checkRetained = await trackSessionOptions(page);
  await createButton.click();
  await expect(page.locator('body')).toHaveAttribute('data-created', 'true');
  await expect(createButton).toBeDisabled();
  await expect(remove).toBeDisabled();
  await expect(desktop).toBeEnabled();
  await expect(mobile).toHaveAttribute('aria-busy', 'true');
  await desktop.click();
  await page.locator('#session-select-dropdown [role=option]').first().click();
  await expect(mobile).toContainText('Session 1');
  await expect(desktop).toHaveAttribute('aria-busy', 'false');
  await expect(createButton).toBeDisabled();
  const id = await destination.evaluate((el: HTMLSelectElement) => (el.value = el.options[1].value));
  await checkRetained();
  await desktop.click();
  await page.evaluate(() => window.dispatchEvent(new Event('finish-create')));
  await expect(createButton).toBeEnabled();
  await expect(remove).toBeEnabled();
  await expect(desktop).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#session-select-menu.open [role=option]')).toHaveCount(3);
  await checkRetained();
  await expect(destination).toHaveValue(id);
  await expect(page.locator('#search-bulk-move-dropdown [role=option]')).toHaveText([
    'Session 2 (0)',
    'Session 3 (0)',
  ]);
  await page.reload();
  await ready(page);
  await expect(desktop).toContainText('Session 1');
  await expect(page.locator('#mobile-session-select-dropdown [role=option]')).toHaveCount(3);
  await destination.evaluate((el: HTMLSelectElement) => (el.selectedIndex = 1));
  await page.keyboard.press('Alt+ArrowDown');
  await expect(mobile).toContainText('Session 2');
  await expect(destination).toHaveValue('');
});

test('a change committed behind a rename or delete dialog invalidates its target', async ({
  app: page,
}) => {
  await create(page, 2);
  await interceptHydration(page);
  await page.keyboard.press('Alt+ArrowUp');
  await paused(page);
  await page.locator('#btn-rename-session').click();
  await page.locator('#prompt-input').fill('Stale');
  await release(page);
  await expect(page.locator('#btn-session-select')).toContainText('Session 1');
  await page.locator('#prompt-btn-ok').click();
  await interceptHydration(page);
  await page.keyboard.press('Alt+ArrowDown');
  await paused(page);
  await page.locator('#btn-delete-session').click();
  await release(page);
  await expect(page.locator('#btn-session-select')).toContainText('Session 2');
  await page.locator('#confirm-btn-ok').click();
  await expect(page.locator('#btn-delete-session')).toBeEnabled();
  await page.reload();
  await ready(page);
  await expect(page.locator('#session-select-dropdown [role=option]')).toHaveText([
    'Session 1 (0)',
    'Session 2 (0)',
  ]);
});

test('a solve for a session deleted by another tab recovers once with synchronized counts', async ({
  app: page,
  context,
}) => {
  await create(page, 2);
  const peer = await context.newPage();
  await peer.route(/^https:/, (route) => route.abort());
  await peer.goto('./');
  await ready(peer);
  await expect(peer.locator('#btn-session-select')).toContainText('Session 2');
  await removeActive(peer);
  await expect(peer.locator('#session-select-dropdown [role=option]')).toHaveCount(1);
  await peer.close();
  await start(page);
  await stop(page);
  await expect(page.locator('#btn-session-select')).toContainText('Session 2 (1)');
  const recover = page.getByRole('button', { name: 'Save in new session' });
  await recover.click();
  await expect(recover).toBeHidden();
  await expect(page.locator('#btn-session-select')).toBeEnabled();
  await expect(page.locator('#btn-mobile-session-select')).toContainText('Recovered solves (1)');
  const recovered = await selectedSessionId(page);
  expect(await page.evaluate(() => localStorage.getItem('cubetimer_activeSessionId'))).toBe(
    JSON.stringify(recovered),
  );
  await expect(page.locator('#search-bulk-move-dropdown [role=option]')).toHaveText(['Session 1 (0)']);
  await page.reload();
  await ready(page);
  await expect(page.locator('#session-select-dropdown [role=option]')).toHaveText([
    'Session 1 (0)',
    'Recovered solves (1)',
  ]);
  await expect(page.locator('#btn-session-select')).toContainText('Recovered solves (1)');
  expect(await selectedSessionId(page)).toBe(recovered);
});

test('feedback for a failed activation survives a successful rename', async ({ app: page }) => {
  await create(page, 2);
  await interceptHydration(page);
  await page.keyboard.press('Alt+ArrowUp');
  await paused(page);
  await renameActive(page, 'Renamed');
  await expect(page.locator('#btn-session-select')).toContainText('Renamed (0)');
  await failActivePreference(page);
  await release(page);
  for (const id of ['#btn-session-select', '#btn-mobile-session-select']) {
    await expect(page.locator(id)).toContainText('Renamed (0)');
    await expect(page.locator(id)).toHaveAttribute('aria-busy', 'false');
  }
  await expect(page.locator('#session-notice')).toContainText(
    'Could not switch sessions. Check browser storage and try again.',
  );
});

test('feedback for an aborted rename survives a successful switch', async ({ app: page }) => {
  await create(page, 2);
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = original.apply(this, args);
      if (this.name === 'sessions') {
        IDBObjectStore.prototype.put = original;
        const tx = this.transaction;
        request.addEventListener('success', () => tx.abort());
        // The transaction has aborted. Hold only the callback, leaving hydration free to run.
        tx.addEventListener('abort', (event) => {
          event.stopImmediatePropagation();
          document.body.dataset.renameAborted = 'true';
          window.addEventListener('release-abort', () => tx.onabort?.(event), { once: true });
        });
      }
      return request;
    };
  });
  await renameActive(page, 'Uncommitted');
  await expect(page.locator('body')).toHaveAttribute('data-rename-aborted', 'true');
  await page.keyboard.press('Alt+ArrowUp');
  await expect(page.locator('#btn-session-select')).toContainText('Session 1');
  await page.evaluate(() => window.dispatchEvent(new Event('release-abort')));
  await expect(page.locator('#session-notice')).toContainText(
    'Could not rename the session. Check browser storage and try again.',
  );
  await expect(page.locator('#btn-mobile-session-select')).toContainText('Session 1');
  await page.reload();
  await ready(page);
  await expect(page.locator('#btn-session-select')).toContainText('Session 1');
  await expect(page.locator('#session-select-dropdown [role=option]')).toHaveText([
    'Session 1 (0)',
    'Session 2 (0)',
  ]);
});

test('feedback for a newer rename failure takes precedence over delayed missing-session feedback', async ({
  app: page,
  context,
}) => {
  await create(page, 2);
  const peer = await context.newPage();
  await peer.route(/^https:/, (route) => route.abort());
  await peer.goto('./');
  await ready(peer);
  await peer.keyboard.press('Alt+ArrowUp');
  await expect(peer.locator('#btn-session-select')).toContainText('Session 1');
  await removeActive(peer);
  await expect(peer.locator('#session-select-dropdown [role=option]')).toHaveText(['Session 2 (0)']);
  await peer.close();

  await interceptHydration(page);
  await page.keyboard.press('Alt+ArrowUp');
  await paused(page);
  await abortSessionWrite(page, 'put');
  await renameActive(page, 'Uncommitted');
  const notice = page.locator('#session-notice');
  await expect(notice).toContainText('Could not rename the session');
  await release(page);
  await expect(page.locator('#btn-session-select')).toContainText('Session 2');
  await expect(notice).toContainText('Could not rename the session');

  // A fresh attempt should still explain the missing target.
  await page.keyboard.press('Alt+ArrowUp');
  await expect(notice).toContainText('This session was deleted in another tab');
});

test('session, Stats and scramble menus share exclusion, dismissal and panel overflow', async ({
  app: page,
}) => {
  const trigger = page.locator('#btn-session-select');
  const filter = page.locator('#btn-stats-filter-select');
  const puzzle = page.locator('#btn-scramble-type-desktop');
  const overflow = page.locator('#left-panel.custom-select-open, #stats-panel.custom-select-open');
  async function check(open: boolean, stats = false) {
    await expect(trigger).toHaveAttribute('aria-expanded', String(open));
    await expect(page.locator('#session-select-menu.open')).toHaveCount(Number(open));
    await expect(filter).toHaveAttribute('aria-expanded', String(stats));
    await expect(overflow).toHaveCount(open || stats ? 2 : 0);
  }
  await trigger.click();
  await check(true);
  // The left side of the filter is under the open session list.
  await filter.click({ position: { x: (await filter.boundingBox())!.width - 12, y: 15 } });
  await check(false, true);
  await trigger.click();
  await check(true);
  await puzzle.click();
  await check(false);
  await expect(puzzle).toHaveAttribute('aria-expanded', 'true');
  await trigger.click();
  await check(true);
  await expect(puzzle).toHaveAttribute('aria-expanded', 'false');
  await trigger.click();
  await check(false);
  await trigger.click();
  await page.locator('#stats-summary th').first().hover();
  await page.mouse.down();
  await check(false);
  await page.mouse.up();
  await trigger.click();
  await check(true);
  await page.keyboard.press('Escape');
  await check(false);
  await expect(trigger).toBeFocused();
});

test('app shortcuts and Back retain the focused open session menu', async ({ app: page }) => {
  const trigger = page.locator('#btn-session-select');
  await page.evaluate(() => history.pushState({}, ''));
  const length = await page.evaluate(() => history.length);
  await trigger.click();
  expect(await page.evaluate(() => history.length)).toBe(length);
  for (const key of ['Enter', 'ArrowDown', 'Tab', 'Back']) {
    if (key === 'Back') await page.goBack();
    else await page.keyboard.press(key);
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  }
  await page.keyboard.press('Escape');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();
});

test('duplicate labels keep distinct committed IDs and solve-detail move destinations', async ({
  app: page,
}) => {
  const first = await selectedSessionId(page);
  await create(page, 2);
  const second = await selectedSessionId(page);
  expect(second).not.toBe(first);
  await renameActive(page, 'Session 1');
  const trigger = page.locator('#btn-session-select');
  await expect(page.locator('#session-select-dropdown [role=option]')).toHaveText([
    'Session 1 (0)',
    'Session 1 (0)',
  ]);
  await trigger.click();
  await page.locator('#session-select-dropdown [role=option]').first().click();
  await expect(trigger).toHaveAttribute('aria-busy', 'false');
  expect(await selectedSessionId(page)).toBe(first);
  await ready(page);
  await start(page);
  await stop(page);
  await page.locator('#solves-tbody tr[data-solve-id] td').nth(1).click();
  const move = page.locator('#modal-solve-session-btn');
  await move.click();
  const target = page.locator('.floating-move-session-dropdown.open [role=option]');
  await expect(target).toHaveAttribute('data-session-id', second);
  await expect(target).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expect(move).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#modal-overlay')).toHaveClass(/active/);
  await move.click();
  await page.locator('#modal-title').click();
  await expect(target).toHaveCount(0);
  await expect(move).toHaveAttribute('aria-expanded', 'false');
  await move.click();
  await target.click();
  await expect(move).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#session-select-dropdown [role=option]')).toHaveText([
    'Session 1 (0)',
    'Session 1 (1)',
  ]);
  await page.keyboard.press('Escape');
  await trigger.click();
  await page.locator('#session-select-dropdown [role=option]').last().click();
  await expect(trigger).toContainText('Session 1 (1)');
  expect(await selectedSessionId(page)).toBe(second);
  await page.reload();
  await ready(page);
  expect(await selectedSessionId(page)).toBe(second);
});

test('session views survive cached pagehide and release their hosts on final pagehide', async ({
  app: page,
}) => {
  const controls = page.locator('#session-bar button, #mobile-session-select-menu button');
  const hide = (persisted: boolean) =>
    page.evaluate(
      (persisted) => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted })),
      persisted,
    );
  await hide(true);
  await create(page, 2);
  await expect(page.locator('#session-bar .session-actions button')).toHaveCount(3);
  await expect(page.locator('#session-select-dropdown [role=option]')).toHaveCount(2);
  await expect(page.locator('#mobile-session-select-dropdown [role=option]')).toHaveCount(2);
  await page.locator('#btn-session-select').click();
  await hide(false);
  await expect(controls).toHaveCount(0);
  await expect(page.locator('.custom-select-menu.open,.custom-select-open')).toHaveCount(0);
});

test.describe('short landscape session list', () => {
  test.use({ viewport: { width: 568, height: 320 }, hasTouch: true, isMobile: true });
  test('long labels and touch scrolling keep bottom options reachable without timer or panel gestures', async ({
    app: page,
  }) => {
    await page.locator('.mobile-panel-tab[data-mobile-panel=stats]').tap();
    const name = '漢字 ' + 'Long name '.repeat(4).trim();
    await renameActive(page, name);
    await expect(page.locator('#btn-session-select')).toContainText(name);
    for (let i = 2; i <= 12; i++) await create(page, i);
    await page.locator('.mobile-panel-tab[data-mobile-panel=timer]').tap();
    const trigger = page.locator('#btn-mobile-session-select');
    const list = page.locator('#mobile-session-select-dropdown');
    const scroll = list.locator('.custom-select-dropdown-scroll');
    const options = list.locator('[role=option]');
    await trigger.tap();
    await expect(list).toBeInViewport({ ratio: 1 });
    await expect(options.first()).toHaveText(name + ' (0)');
    const { x, y, width, height } = (await scroll.boundingBox())!;
    const touch = await page.context().newCDPSession(page);
    for (let i = 0; i <= 6; i++) {
      await touch.send('Input.dispatchTouchEvent', {
        type: i === 0 ? 'touchStart' : 'touchMove',
        touchPoints: [{ x: x + width / 2, y: y + height * (0.85 - i / 9) }],
      });
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touch.detach();
    await expect.poll(() => scroll.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await expect(page.locator('body')).toHaveAttribute('data-mobile-panel', 'timer');
    await expect(page.locator('#timer-quick-actions')).toBeHidden();
    await expect(page.locator('#timer-display')).toHaveAttribute('data-timer-state', 'idle');
    await options.nth(10).scrollIntoViewIfNeeded();
    await options.nth(10).tap();
    await expect(trigger).toContainText('Session 11 (0)');
    await expect(list.locator(':focus')).toHaveCount(0);
    await trigger.tap();
    await expect(options.nth(10)).toBeInViewport();
    await expect(options.nth(10)).toHaveAttribute('aria-selected', 'true');
    await options.first().tap();
    await expect(trigger).toHaveAttribute('title', name + ' (0)');
    await expect(trigger).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#timer-display')).toHaveAttribute('data-timer-state', 'idle');
  });
});
