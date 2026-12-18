import { test as base, expect, type Page } from '@playwright/test';
export { expect };
export const test = base.extend<{ app: Page }>({
  app: async ({ page }, use) => {
    const errors: Error[] = [];
    page.on('pageerror', (error) => errors.push(error));
    await page.route(/^https:/, (route) => route.abort());
    await page.goto('./');
    await ready(page);
    await use(page);
    expect(errors).toEqual([]);
  },
});
export async function ready(page: Page) {
  await expect(page.locator('#scramble-text:not(.loading)')).toHaveText(/\S/);
}
export async function configure(page: Page, id = 'zbll') {
  await page.locator('.scramble-type-btn:visible').first().click();
  await page.locator('[data-configure-cases="' + id + '"]:visible').click();
  await expect(page.locator('#trainer-cases-close')).toBeFocused();
}
export async function start(page: Page) {
  await page.keyboard.down('Space');
  await expect(page.locator('#timer-display')).toHaveAttribute('data-timer-state', 'ready');
  await page.keyboard.up('Space');
  await expect(page.locator('#timer-display')).toHaveAttribute('data-timer-state', 'running');
  // Wait for the displayed solve to clear double-click prevention.
  await expect
    .poll(async () => parseFloat(await page.locator('#timer-display').innerText()))
    .toBeGreaterThan(0.2);
}
export async function stop(page: Page) {
  await page.keyboard.press('Space');
  await expect(page.locator('#solve-count')).toContainText('1/1');
  await ready(page);
}

export async function selectedSessionId(page: Page) {
  const selected = '[role=option][aria-selected=true].active';
  const desktop = page.locator('#session-select-dropdown ' + selected);
  const mobile = page.locator('#mobile-session-select-dropdown ' + selected);
  await expect(desktop).toHaveAttribute('data-value', /\S/);
  const id = (await desktop.getAttribute('data-value'))!;
  await expect(mobile).toHaveAttribute('data-value', id);
  return id;
}
