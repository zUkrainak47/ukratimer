import type { Page } from '@playwright/test';
import { test, expect, ready, selectedSessionId, start, stop } from './flows.ts';

// Hold delivery of the open result, without holding an upgrade transaction or
// relying on a slow machine. The normal app fixture would wait past this point.
async function suspendStartup(page: Page) {
  await page.route(/^https:/, (route) => route.abort());
  await page.addInitScript(() => {
    if (sessionStorage.getItem('startup-resumed')) return;
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...args) {
      const request = open.apply(this, args);
      if (args[0] === 'UkraTimerDB') {
        IDBFactory.prototype.open = open;
        request.addEventListener('success', (event) => {
          event.stopImmediatePropagation();
          document.body.dataset.suspended = 'true';
          window.addEventListener('resume-storage', () => request.onsuccess?.(event), { once: true });
        });
      }
      return request;
    };
  });
  await page.goto('./');
  await expect(page.locator('body')).toHaveAttribute('data-suspended', 'true');
  await expect(page.locator('#btn-session-select, #btn-mobile-session-select')).toHaveCount(0);
}

async function resume(page: Page) {
  await page.evaluate(() => {
    sessionStorage.setItem('startup-resumed', 'true');
    window.dispatchEvent(new Event('resume-storage'));
  });
  await ready(page);
  for (const id of ['#btn-session-select', '#btn-mobile-session-select']) {
    await expect(page.locator(id)).toContainText('Session 1 (0)');
  }
  await expect(page.locator('#timer-display')).toHaveAttribute('data-timer-state', 'idle');
}

async function mobileTimer(page: Page) {
  await expect(page.locator('.mobile-panel-tab.active')).toHaveText('Timer');
  await expect(page.locator('.mobile-panel-tab.active')).toBeInViewport();
  await expect(page.locator('#timer-display')).toBeInViewport({ ratio: 1 });
  await expect(
    page.locator('#graph-panel, #graph-controls, #left-panel').filter({ visible: true }),
  ).toHaveCount(0);
  await expect(page.locator('#mobile-session-select-menu')).toHaveCSS('height', '40px');
}

test('desktop reserves the session row while storage opens and follows narrow viewport changes', async ({
  page,
}) => {
  await suspendStartup(page);
  const row = page.locator('#session-bar');
  const filter = page.locator('#stats-filter-bar');
  await expect(row).toHaveCSS('height', '30px');
  const y = (await filter.boundingBox())!.y;
  await page.setViewportSize({ width: 900, height: 750 });
  await mobileTimer(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('#graph-panel')).toBeVisible();
  await expect(page.locator('#left-panel')).toBeVisible();
  await resume(page);
  await expect(page.locator('body')).not.toHaveAttribute('data-mobile-panel');
  await expect(row).toHaveCSS('height', '30px');
  expect((await filter.boundingBox())!.y).toBeCloseTo(y, 0);
  await page.locator('#btn-new-session').click();
  await expect(page.locator('#btn-session-select')).toContainText('Session 2 (0)');
});

test.describe('mobile startup', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 393, height: 852 } });
  test('Timer is the initial panel even before the main module arrives', async ({ page }) => {
    const gate = Promise.withResolvers<void>();
    await page.route(/^https:/, (route) => route.abort());
    await page.route(/\/assets\/index-[^/]+\.js$/, async (route) => {
      await gate.promise;
      await route.continue();
    });
    await page.addInitScript(() =>
      localStorage.setItem('cubetimer_settings', JSON.stringify({ theme: 'oled' })),
    );
    try {
      await page.goto('./', { waitUntil: 'commit' });
      await page.waitForFunction(() => document.readyState !== 'loading');
      await mobileTimer(page);
      await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
      await expect(page.locator('#btn-mobile-session-select')).toHaveCount(0);
      await page.setViewportSize({ width: 1200, height: 820 });
      await mobileTimer(page);
    } finally {
      gate.resolve();
    }
    await ready(page);
    await mobileTimer(page);
    await expect(page.locator('body')).toHaveAttribute('data-mobile-panel', 'timer');
  });

  test('rotating during session startup keeps timing inactive until the correct session is ready', async ({
    page,
  }) => {
    await suspendStartup(page);
    await mobileTimer(page);
    await expect(page.locator('#session-select-menu')).toHaveCSS('height', '36px');
    await page.setViewportSize({ width: 568, height: 320 });
    await mobileTimer(page);
    await page.keyboard.press('Space');
    await page.keyboard.press('Tab');
    await expect(page.locator('#app-layout :focus, #btn-settings:focus')).toHaveCount(0);
    await resume(page);
    await mobileTimer(page);
    const id = await selectedSessionId(page);
    await start(page);
    await stop(page);
    await expect(page.locator('#btn-mobile-session-select')).toContainText('Session 1 (1)');
    const tab = (name: string) => page.locator('.mobile-panel-tab').filter({ hasText: name });
    await tab('Stats').tap();
    await expect(page.locator('#btn-session-select')).toHaveCSS('height', '36px');
    await page.locator('#btn-new-session').tap();
    await expect(page.locator('#btn-session-select')).toContainText('Session 2 (0)');
    await tab('Trend').tap();
    await expect(page.locator('#graph-panel')).toBeVisible();
    await tab('Timer').tap();
    await mobileTimer(page);
    await page.locator('#btn-mobile-session-select').tap();
    await page.locator('#mobile-session-select-dropdown [role=option]').first().tap();
    await expect(page.locator('#btn-mobile-session-select')).toContainText('Session 1 (1)');
    expect(await selectedSessionId(page)).toBe(id);
    await page.reload();
    await ready(page);
    expect(await selectedSessionId(page)).toBe(id);
    await expect(page.locator('#solve-count')).toContainText('1/1');
  });
});
