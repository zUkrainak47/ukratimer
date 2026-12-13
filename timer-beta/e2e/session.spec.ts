import type { Page } from '@playwright/test';
import { test, expect, ready, start, stop } from './flows.ts';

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

for (const mode of ['stackmat', 'bluetooth']) {
  test(
    mode + ' rejects a run spanning replacement and accepts the next solve',
    async ({ app: page }) => {
      await create(page, 2);
      await page.evaluate(
        (timeEntryMode) => localStorage.setItem('cubetimer_settings', JSON.stringify({ timeEntryMode })),
        mode,
      );
      const module = page.waitForResponse((response) =>
        response.url().includes('/hardware-' + mode + '-'),
      );
      await page.reload();
      await ready(page);
      const url = (await module).url();
      // Use the built input's public emitter without opening a microphone or pairing hardware.
      const packet = (running: boolean) =>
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
      await packet(true);
      await expect(page.locator('#timer-display')).toHaveAttribute('data-timer-state', 'running');
      await packet(false);
      await expect(page.locator('#btn-session-select')).toContainText('Session 1 (1)');
    },
  );
}
