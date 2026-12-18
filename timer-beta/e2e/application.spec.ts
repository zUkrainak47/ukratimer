import { join, relative } from 'node:path';
import { readdirSync } from 'node:fs';
import { test, expect, configure, ready, start, stop } from './flows.ts';

test('timer, persistence, sessions, puzzle change and retry', async ({ app: page }) => {
  const scramble = await page.locator('#scramble-text').innerText();
  await start(page);
  await stop(page);
  await page.reload();
  await ready(page);
  await expect(page.locator('#solve-count')).toContainText('1/1');
  await page.locator('#btn-new-session').click();
  await expect(page.locator('#solve-count')).toContainText('0/0');
  await page.locator('#btn-session-select').click();
  await page.locator('#session-select-dropdown .custom-select-option').first().click();
  await expect(page.locator('#solve-count')).toContainText('1/1');
  await page.locator('#btn-scramble-type-desktop').click();
  await page.locator('[data-scramble-type="444"]:visible').first().click();
  await ready(page);
  await page.locator('#solves-tbody tr[data-solve-id] td').nth(1).click();
  await page.locator('[data-retry-layer="modal"]:visible').first().click();
  await expect(page.locator('#scramble-text')).toHaveText(scramble);
});
test('csTimer file download and rewrite restore the solve', async ({ app: page }) => {
  await start(page);
  await stop(page);
  await page.evaluate(() => Reflect.deleteProperty(window, 'showOpenFilePicker'));
  await page.locator('#btn-settings').click();
  const download = page.waitForEvent('download');
  await page.locator('#btn-export-cstimer').click();
  const path = await (await download).path();
  await page.locator('#settings-close').click();
  await page.locator('#btn-new-session').click();
  await expect(page.locator('#solve-count')).toContainText('0/0');
  await page.locator('#btn-settings').click();
  const input = page.waitForEvent('filechooser');
  await page.locator('#btn-import').click();
  await (await input).setFiles(path);
  await Promise.all([page.waitForEvent('load'), page.locator('#confirm-btn-ok').click()]);
  await ready(page);
  await expect(page.locator('#solve-count')).toContainText('1/1');
  await expect(page.locator('#session-select-dropdown [role=option]')).toHaveCount(1);
});
for (const [width, height] of [
  [390, 844],
  [568, 320],
  [667, 375],
  [844, 390],
]) {
  test('mobile grids and history ' + width + 'x' + height, async ({ browser, baseURL }) => {
    const page = await browser.newPage({
      baseURL,
      viewport: { width, height },
      hasTouch: true,
      isMobile: true,
    });
    try {
      await page.route(/^https:/, (route) => route.abort());
      await page.goto('./');
      await ready(page);
      await configure(page);
      for (const selector of ['#trainer-cases-grid', '#trainer-stats-overview']) {
        if (selector.includes('stats')) await page.locator('#trainer-cases-tab-stats').tap();
        const grid = page.locator(selector);
        await expect(grid).toBeVisible();
        expect((await grid.boundingBox())!.height).toBeGreaterThan(40);
        await expect(grid).toBeInViewport();
      }
      await page.locator('.trainer-stat-card').first().tap();
      await expect(page.locator('#trainer-stats-detail-layer')).toBeVisible();
      await page.goBack();
      await expect(page.locator('#trainer-stats-detail-layer')).toBeHidden();
      await expect(page.locator('#trainer-cases-overlay')).toBeVisible();
      await page.goBack();
      await expect(page.locator('#trainer-cases-overlay')).toBeHidden();
      await ready(page);
    } finally {
      await page.close();
    }
  });
}
test('installed app reloads offline, including workers, fonts and lazy trainer modules', async ({
  app: page,
  context,
}) => {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const keys = await page.evaluate(async () => {
    const build = document.querySelector<HTMLMetaElement>('meta[name=ukra-build]')?.content;
    const name = 'ukratimer-beta-app-v' + build;
    if (!build || !(await caches.has(name))) return [];
    return (await (await caches.open(name)).keys()).map((req) => req.url);
  });
  const files = readdirSync('dist', { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== 'sw.js')
    .map(
      (entry) =>
        new URL(relative('dist', join(entry.parentPath, entry.name)).replaceAll('\\', '/'), page.url())
          .href,
    );
  expect(keys.sort()).toEqual(files.sort());
  for (const font of [
    'L0x5DF4xlVMF-BfR8bXMIjhLq3-cXbKD',
    'UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa0ZL7W0Q5n-wU',
    'tDbv2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKwBNntkaToggR7BYRbKPxTcwgknk-6nFg',
  ]) {
    expect(keys.some((url) => url.includes(font))).toBe(true);
  }
  await context.setOffline(true);
  await page.reload();
  await ready(page);
  await configure(page, 'pll');
  await page.locator('#trainer-cases-save').click();
  await ready(page);
  await configure(page, 'zbll');
  await page.locator('#trainer-cases-save').click();
  await ready(page);
  await expect(page.locator('#btn-trainer-stats')).toContainText('ZBLL');
});

test('all case labels match the compact grid and accessible checkbox names', async ({ app: page }) => {
  for (const id of ['cmll', 'zbll', 'pll']) {
    await configure(page, id);
    const tiles = await page.locator('.trainer-case-option').evaluateAll((nodes) =>
      nodes.map((node) => ({
        name: node.querySelector('input')?.getAttribute('aria-label'),
        label: node.querySelector('.trainer-case-name')?.textContent,
      })),
    );
    expect(tiles.every(({ name, label }) => !!name && name.replace(/^(CMLL|ZBLL) /, '') === label)).toBe(
      true,
    );
    await page.keyboard.press('Escape');
    await expect(page.locator('#trainer-cases-overlay')).toBeHidden();
  }
});

for (const [width, height] of [
  [568, 320],
  [667, 375],
  [844, 390],
]) {
  test.describe('compact landscape ' + width + 'x' + height, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });
    test('trainer tabs share the row only with a family selector', async ({ app: page }) => {
      for (const id of ['oll', 'pll', 'cmll', 'zbll']) {
        await configure(page, id);
        const tabs = page.getByRole('tablist', { name: 'Trainer sections' });
        const family = page.locator('#trainer-family-select');
        await expect(page.locator('#trainer-cases-save')).toBeInViewport({ ratio: 0.99 });
        await expect(page.locator('#trainer-cases-cancel')).toBeInViewport({ ratio: 0.99 });
        for (const name of ['Cases', 'Stats']) {
          await tabs.getByRole('tab', { name }).tap();
          const panel = (await page.getByRole('tabpanel', { name }).boundingBox())!;
          const row = (await tabs.boundingBox())!;
          expect(Math.abs(row.x + row.width - panel.x - panel.width), id).toBeLessThan(1);
          expect(row.y + row.height).toBeLessThanOrEqual(panel.y);
          if (id === 'zbll') {
            await expect(family).toBeInViewport({ ratio: 0.99 });
            const select = (await family.boundingBox())!;
            expect(select.x + select.width).toBeLessThan(row.x);
            expect(Math.abs(select.y + select.height / 2 - row.y - row.height / 2)).toBeLessThan(1);
            expect(row.width / panel.width).toBeCloseTo(0.5, 1);
          } else {
            await expect(family).toBeHidden();
            expect(Math.abs(row.x - panel.x), id).toBeLessThan(1);
          }
          for (const tab of await tabs.getByRole('tab').all()) {
            await expect(tab).toBeInViewport({ ratio: 0.99 });
            expect((await tab.boundingBox())!.width).toBeGreaterThan(row.width * 0.45);
          }
        }
        await page.locator('#trainer-cases-close').tap();
        await expect(page.locator('#trainer-cases-overlay')).toBeHidden();
      }
    });
  });
}
