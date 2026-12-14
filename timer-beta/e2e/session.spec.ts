import type { Page } from '@playwright/test';
import { test, expect, configure, ready, start, stop } from './flows.ts';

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
  await expect(page.locator('#session-select option')).toHaveCount(1);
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
  await expect(page.locator('#session-select option')).toHaveCount(1);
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
  await expect(page.locator('#session-select option')).toHaveCount(1);
  await expect(page.getByRole('alert')).toContainText('selection was not');
  await page.getByRole('button', { name: 'Retry save' }).click();
  await expect(page.getByRole('button', { name: 'Retry save' })).toBeHidden();
  const active = await page.locator('#session-select').inputValue();
  expect(await page.evaluate(() => localStorage.getItem('cubetimer_activeSessionId'))).toBe(
    JSON.stringify(active),
  );
  await page.reload();
  await ready(page);
  await expect(page.locator('#btn-session-select')).toContainText('Session 1 (0)');
});

test.describe('touch', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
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

async function hardwareInput(page: Page, mode: string) {
  await page.evaluate(
    (timeEntryMode) => localStorage.setItem('cubetimer_settings', JSON.stringify({ timeEntryMode })),
    mode,
  );
  const module = page.waitForResponse((response) => response.url().includes('/hardware-' + mode + '-'));
  await page.reload();
  await ready(page);
  const url = (await module).url();
  // Use the built input's public emitter without opening a microphone or pairing hardware.
  return (running: boolean) =>
    page.evaluate(
      async ({ url, mode, running }) => {
        const input = await import(url);
        if (mode === 'stackmat') {
          input.stackmatInput.emit('packet', { on: true, running, timeMs: running ? 100 : 1234 });
        } else {
          input.bluetoothTimerInput.emit('event', {
            state: running ? 3 : 4,
            solveTime: running ? 100 : 1234,
          });
        }
      },
      { url, mode, running },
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
    await packet(true);
    await expect(page.locator('#timer-display')).toHaveAttribute('data-timer-state', 'running');
    await packet(false);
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

for (const mode of ['stackmat', 'bluetooth']) {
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
      await packet(true);
      await expect(page.locator('#hardware-timer-alert')).toContainText('Reset the timer');
      await release(page);
      await expect(page.locator('#btn-session-select')).toBeEnabled();
      await packet(true);
      await packet(false);
      await expect(page.locator('#btn-session-select')).toContainText('Session 1 (0)');
      await page.locator('#btn-rename-session').click();
      await page.locator('#prompt-input').fill('Suspended');
      await packet(true);
      await expect(page.locator('#timer-display')).toHaveAttribute('data-timer-state', 'running');
      await page.keyboard.press('Enter');
      await expect(page.locator('#prompt-input')).not.toBeFocused();
      await packet(false);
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
        await packet(true);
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
        await packet(false);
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

test('choosing the displayed option cancels a delayed switch in both menus', async ({ app: page }) => {
  await create(page, 2);
  const desktop = page.locator('#btn-session-select');
  const mobile = page.locator('#btn-mobile-session-select');
  const originalOptions = await page.evaluateHandle(() =>
    Array.from(
      document.querySelectorAll(
        '#session-select option, #mobile-session-select option, #session-select-dropdown [role=option], #mobile-session-select-dropdown [role=option]',
      ),
    ),
  );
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
  await desktop.click();
  await options.last().click();
  await expect(page.locator('#session-select-dropdown :focus')).toHaveCount(0);
  for (const button of [desktop, mobile]) await expect(button).toHaveAttribute('aria-busy', 'false');
  await release(page);
  await expect(desktop).toHaveAttribute('aria-expanded', 'false');
  expect(
    await originalOptions.evaluate(
      (nodes) => nodes.length === 8 && nodes.every((node) => node.isConnected),
    ),
  ).toBe(true);
  await expect(mobile).toContainText('Session 2');
  await expect(page.locator('#session-select')).toHaveValue(
    await page.locator('#mobile-session-select').inputValue(),
  );
});

test('rename saves on Escape or close and discards on Cancel or Back', async ({ app: page }) => {
  const button = page.locator('#btn-rename-session');
  const input = page.locator('#prompt-input');
  let expected = 'Session 1';
  for (const action of ['Escape', 'close', 'cancel', 'Back']) {
    await button.click();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue(expected);
    await expect(input).toHaveAttribute('maxlength', '50');
    await input.fill('  ' + action + '  ');
    if (action === 'Escape') await page.keyboard.press('Escape');
    else if (action === 'Back') await page.goBack();
    else await page.locator('#prompt-btn-' + action).click();
    await expect(input).toBeHidden();
    if (action === 'Escape' || action === 'close') expected = action;
    await expect(page.locator('#btn-session-select')).toContainText(expected + ' (0)');
  }
  await page.reload();
  await ready(page);
  await expect(page.locator('#btn-session-select')).toContainText('close (0)');
});

test('session names are literal in native and custom options, labels and move destinations', async ({
  app: page,
}) => {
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
      await expect(page.locator('#' + id + ' option')).toHaveText(name + ' (0)');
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
  await page.evaluate(() => window.dispatchEvent(new Event('finish-create')));
  await expect(createButton).toBeEnabled();
  await expect(remove).toBeEnabled();
  await expect(destination).toHaveValue(id);
  await expect(page.locator('#search-bulk-move-dropdown [role=option]')).toHaveText([
    'Session 2 (0)',
    'Session 3 (0)',
  ]);
  await page.reload();
  await ready(page);
  await expect(desktop).toContainText('Session 1');
  await expect(page.locator('#mobile-session-select option')).toHaveCount(3);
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
  await expect(page.locator('#session-select option')).toHaveText(['Session 1 (0)', 'Session 2 (0)']);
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
  await expect(peer.locator('#session-select option')).toHaveCount(1);
  await peer.close();
  await start(page);
  await stop(page);
  await expect(page.locator('#btn-session-select')).toContainText('Session 2 (1)');
  const recover = page.getByRole('button', { name: 'Save in new session' });
  await recover.click();
  await expect(recover).toBeHidden();
  await expect(page.locator('#btn-session-select')).toBeEnabled();
  await expect(page.locator('#btn-mobile-session-select')).toContainText('Recovered solves (1)');
  await expect(page.locator('#search-bulk-move-dropdown [role=option]')).toHaveText(['Session 1 (0)']);
  await page.reload();
  await ready(page);
  await expect(page.locator('#session-select option')).toHaveText([
    'Session 1 (0)',
    'Recovered solves (1)',
  ]);
  await expect(page.locator('#btn-session-select')).toContainText('Recovered solves (1)');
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
  await expect(page.locator('#session-select option')).toHaveText(['Session 1 (0)', 'Session 2 (0)']);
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
  await expect(peer.locator('#session-select option')).toHaveText(['Session 2 (0)']);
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
