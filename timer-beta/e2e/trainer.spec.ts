import { test, expect, configure, ready, start, stop } from './flows.ts';

test('default families, bulk and group edits, hidden drafts, lazy previews and discard', async ({
  app: page,
}) => {
  await configure(page);
  const count = page.locator('#trainer-cases-count');
  const family = page.locator('#trainer-family-select');
  const cases = page.locator('.trainer-case-input');
  await expect(count).toHaveText('472 of 493 selected');
  await expect(family).toHaveValue('');
  await expect(cases).toHaveCount(493);
  await expect(cases.first()).toHaveAccessibleName('ZBLL O1-1');
  await expect(page.locator('.trainer-case-name').first()).toHaveText('O1-1');
  const previews = page.locator('svg.trainer-case-preview');
  await expect(previews.first()).toBeVisible();
  expect(await previews.count()).toBeLessThan(493);
  await page.locator('.trainer-case-option').last().scrollIntoViewIfNeeded();
  await expect(page.locator('.trainer-case-option').last().locator('svg')).toHaveCount(1);
  await page.locator('#trainer-cases-select-none').click();
  await expect(page.locator('#trainer-cases-save')).toBeDisabled();
  await family.selectOption('U');
  await page.locator('#trainer-cases-select-all').click();
  await family.selectOption('H');
  await expect(count).toHaveText('72 of 493 selected');
  await expect(previews).toHaveCount(40);
  const toggle = page.locator('.trainer-case-group-toggle').first();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.trainer-case-option').first().click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'mixed');
  await page.locator('#trainer-cases-select-all').click();
  await family.selectOption('');
  await expect(count).toHaveText('112 of 493 selected');
  await page.locator('#trainer-cases-invert').click();
  await expect(count).toHaveText('381 of 493 selected');
  await page.keyboard.press('Escape');
  await page.locator('#confirm-btn-cancel').click();
  await expect(count).toHaveText('381 of 493 selected');
  await page.locator('#trainer-cases-cancel').click();
  await page.locator('#confirm-btn-ok').click();
  await expect(page.locator('#btn-scramble-type-desktop')).toBeFocused();
  await configure(page);
  await expect(count).toHaveText('472 of 493 selected');
});
test('single case survives reload, records a solve and returns focus to a visible card', async ({
  app: page,
}) => {
  await configure(page);
  await page.locator('#trainer-cases-select-none').click();
  await page.locator('.trainer-case-option').last().click();
  await page.locator('#trainer-cases-save').click();
  await expect(page.locator('#trainer-cases-overlay')).toBeHidden();
  await ready(page);
  await page.reload();
  await ready(page);
  await configure(page);
  await expect(page.locator('#trainer-cases-count')).toHaveText('1 of 493 selected');
  await expect(page.locator('.trainer-case-input').last()).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(page.locator('#trainer-cases-overlay')).toBeHidden();
  await start(page);
  await stop(page);
  await page.reload();
  await ready(page);
  await expect(page.locator('#solve-count')).toContainText('1/1');
  await page.locator('#btn-trainer-stats').click();
  await expect(page.locator('#trainer-stats-status')).toHaveText('1 included solve.');
  await page.locator('#trainer-stats-scope-all').click();
  const card = page.locator('.trainer-stat-card').last();
  await expect(card).toContainText('1 solve');
  await card.click();
  await expect(page.locator('#trainer-stats-detail-close')).toBeFocused();
  await page.locator('.trainer-stat-time').click();
  await page.locator('#modal-overlay .modal-close:visible').first().click();
  await expect(page.locator('#trainer-stats-detail-close')).toBeFocused();
  await page.locator('.trainer-stat-time').click();
  await expect(page.locator('#modal-overlay')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#trainer-stats-detail-close')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(card).toBeFocused();
  await expect(card).toBeInViewport({ ratio: 0.95 });
  await expect(page.locator('#trainer-stats-scope-all')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('#btn-trainer-stats')).toBeFocused();
});
for (const [id, n] of [
  ['oll', 57],
  ['pll', 21],
  ['cmll', 42],
] as const) {
  test(id + ' cases, tabs and previews', async ({ app: page }) => {
    await configure(page, id);
    await expect(page.locator('.trainer-case-input')).toHaveCount(n);
    await expect(page.locator('#trainer-family-select')).toBeHidden();
    await expect(page.locator('svg.trainer-case-preview')).toHaveCount(n);
    if (id === 'cmll') {
      await expect(page.locator('.trainer-case-input').first()).toHaveAccessibleName('CMLL H-1');
      await expect(page.locator('.trainer-case-name').first()).toHaveText('H-1');
    }
    await page.locator('#trainer-cases-select-none').click();
    await page.locator('#trainer-cases-select-all').click();
    await expect(page.locator('.trainer-case-input:checked')).toHaveCount(n);
    await page.locator('#trainer-cases-tab-cases').press('ArrowRight');
    await expect(page.locator('#trainer-cases-tab-stats')).toBeFocused();
    await expect(page.locator('svg.trainer-stat-preview')).toHaveCount(n);
    await page.locator('.trainer-stat-card').first().click();
    await expect(page.locator('svg.trainer-stats-detail-diagram')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.trainer-stat-card').first()).toBeFocused();
  });
}

test('dirty Back restores the history marker after Keep editing and dismisses after Discard', async ({
  app: page,
}) => {
  await configure(page, 'pll');
  await page.locator('.trainer-case-option').first().click();
  await page.goBack();
  await page.locator('#confirm-btn-cancel').click();
  await expect(page.locator('#trainer-cases-count')).toHaveText('20 of 21 selected');
  await page.goBack();
  await page.locator('#confirm-btn-ok').click();
  await expect(page.locator('#trainer-cases-overlay')).toBeHidden();
  await expect(page.locator('#btn-scramble-type-desktop')).toBeFocused();
  await expect.poll(() => page.evaluate(() => Boolean(history.state?.isBackIntercepted))).toBe(false);
});

test('keyboard navigation stays in the trainer and switching tabs keeps the case grid scrolled', async ({
  app: page,
}) => {
  await configure(page);
  const grid = page.locator('#trainer-cases-grid');
  await page.locator('.trainer-case-option').last().scrollIntoViewIfNeeded();
  const scroll = await grid.evaluate((node) => node.scrollTop);
  expect(scroll).toBeGreaterThan(0);
  await page.keyboard.press('Tab');
  await expect(page.locator('#trainer-family-select')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#trainer-cases-tab-cases')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#trainer-cases-tab-stats')).toBeFocused();
  await expect(page.locator('#trainer-stats-status')).toHaveText('0 included solves.');
  await page.keyboard.press('Tab');
  await expect(page.locator('#trainer-stats-scope-session')).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.locator('#trainer-stats-scope-all')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#trainer-cases-tab-cases').click();
  await expect.poll(() => grid.evaluate((node) => node.scrollTop)).toBe(scroll);
  await page.locator('#trainer-cases-close').press('Shift+Tab');
  await expect(page.locator('#trainer-cases-save')).toBeFocused();
});

test('failed session persistence leaves the saved selection available for retry', async ({
  app: page,
}) => {
  await configure(page, 'pll');
  await page.locator('#trainer-cases-select-none').click();
  await page.locator('.trainer-case-option').first().click();
  // Fail just the session metadata write in this disposable context.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value: unknown, ...keys: [IDBValidKey?]) {
      if (
        this.name === 'sessions' &&
        value &&
        typeof value === 'object' &&
        'scrambleType' in value &&
        value.scrambleType === 'pll'
      ) {
        IDBObjectStore.prototype.put = put;
        throw new DOMException('Test quota failure', 'QuotaExceededError');
      }
      return put.call(this, value, ...keys);
    };
  });
  const message = page.waitForEvent('dialog').then(async (alert) => {
    const text = alert.message();
    await alert.accept();
    return text;
  });
  await page.locator('#trainer-cases-save').click();
  expect(await message).toContain('Cases saved, but the puzzle could not be switched');
  await expect(page.locator('#trainer-cases-count')).toHaveText('1 of 21 selected');
  await page.locator('#trainer-cases-save').click();
  await expect(page.locator('#btn-trainer-stats')).toContainText('PLL');
  await page.reload();
  await ready(page);
  await configure(page, 'pll');
  await expect(page.locator('#trainer-cases-count')).toHaveText('1 of 21 selected');
});

test('trainer fades and scales both ways while owning focus and timer input', async ({ app: page }) => {
  // Pause real CSS transitions as they start so even a slow runner can inspect a mid-frame.
  await page.evaluate(() => {
    document.addEventListener('transitionrun', (event) => {
      const node = event.target;
      if (
        !(node instanceof HTMLElement) ||
        !node.matches('#trainer-cases-overlay,.trainer-cases-modal-box')
      )
        return;
      for (const animation of node.getAnimations()) {
        if (animation instanceof CSSTransition && animation.transitionProperty === event.propertyName) {
          animation.pause();
          animation.currentTime = Number(animation.effect!.getTiming().duration) / 2;
        }
      }
    });
  });
  const overlay = page.locator('#trainer-cases-overlay');
  async function checkMotion(opening: boolean) {
    await expect
      .poll(() =>
        page.evaluate(() => {
          const root = document.querySelector('#trainer-cases-overlay');
          const box = root?.querySelector('.trainer-cases-modal-box');
          if (!root || !box) return [];
          const opacity = Number(getComputedStyle(root).opacity);
          const scale = new DOMMatrix(getComputedStyle(box).transform).a;
          if (opacity <= 0 || opacity >= 1 || scale <= 0.95 || scale >= 1) return [];
          return [root, box]
            .flatMap((node) =>
              node
                .getAnimations()
                .filter(
                  (a): a is CSSTransition =>
                    a instanceof CSSTransition &&
                    a.playState === 'paused' &&
                    a.transitionProperty !== 'visibility',
                )
                .map((a) => a.transitionProperty),
            )
            .sort();
        }),
      )
      .toEqual(['opacity', 'transform']);
    await expect(overlay).toBeVisible();
    if (!opening) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    }
    await page.keyboard.press('Control+/');
    await expect(page.locator('#shortcuts-overlay')).toBeHidden();
    await page.keyboard.down('Space');
    await expect(page.locator('#timer-display')).toHaveAttribute('data-timer-state', 'idle');
    await page.keyboard.up('Space');
    await overlay.evaluate((node) => node.getAnimations({ subtree: true }).forEach((a) => a.finish()));
    if (opening) await expect(overlay).toHaveCSS('opacity', '1');
    else await expect(overlay).toHaveCount(0);
  }
  await configure(page, 'pll');
  // Space on a tab is safe, unlike the focused Close button.
  await page.keyboard.press('Tab');
  await expect(page.locator('#trainer-cases-tab-cases')).toBeFocused();
  await checkMotion(true);
  await page.keyboard.press('Escape');
  await checkMotion(false);
  await expect(page.locator('#btn-scramble-type-desktop')).toBeFocused();
});

test('reduced motion closes without an animation or a lingering input guard', async ({ app: page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await ready(page);
  await expect(page.locator('body')).toHaveClass(/no-animations/);
  await configure(page, 'cmll');
  expect(
    await page
      .locator('#trainer-cases-overlay')
      .evaluate((node) => node.getAnimations({ subtree: true }).length),
  ).toBe(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('#trainer-cases-overlay')).toHaveCount(0);
  await expect(page.locator('#btn-scramble-type-desktop')).toBeFocused();
  await start(page);
  await stop(page);
});

test('backdrop drags do not dismiss and a new trainer supersedes an unfinished exit', async ({
  app: page,
}) => {
  await configure(page, 'pll');
  await page.locator('.trainer-case-option').first().hover();
  await page.mouse.down();
  await page.mouse.move(20, 20);
  await page.mouse.up();
  await expect(page.locator('#trainer-cases-count')).toHaveText('21 of 21 selected');
  const overlay = page.locator('#trainer-cases-overlay');
  await overlay.evaluate((node) => {
    node.addEventListener('transitionrun', function pause(event) {
      if (event.target !== node) return;
      node.removeEventListener('transitionrun', pause);
      for (const a of node.getAnimations()) a.pause();
    });
  });
  await page.mouse.click(20, 20);
  await expect
    .poll(() => overlay.evaluate((node) => node.getAnimations().some((a) => a.playState === 'paused')))
    .toBe(true);
  await configure(page, 'cmll');
  await expect(overlay).toHaveCount(1);
  await expect(page.locator('#trainer-cases-title')).toHaveText('CMLL Trainer');
  await page.goBack();
  await expect(overlay).toHaveCount(0);
  await expect(page.locator('#btn-scramble-type-desktop')).toBeFocused();
});

test('selection write failure keeps the draft and the same puzzle can be saved on retry', async ({
  app: page,
}) => {
  await configure(page, 'pll');
  await page.locator('#trainer-cases-save').click();
  await expect(page.locator('#trainer-cases-overlay')).toBeHidden();
  await ready(page);
  await configure(page, 'pll');
  const save = page.locator('#trainer-cases-save');
  await expect(save).toHaveText('Save cases');
  await page.locator('#trainer-cases-select-none').click();
  await page.locator('.trainer-case-option').first().click();
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'cubetimer_pllCaseSelection') {
        Storage.prototype.setItem = write;
        throw new DOMException('Test quota failure', 'QuotaExceededError');
      }
      write.call(this, key, value);
    };
  });
  const alert = page.waitForEvent('dialog').then(async (dialog) => {
    await dialog.accept();
    return dialog.message();
  });
  await save.click();
  expect(await alert).toContain('Could not save cases');
  await expect(page.locator('#trainer-cases-count')).toHaveText('1 of 21 selected');
  await save.click();
  await expect(page.locator('#trainer-cases-overlay')).toBeHidden();
  await ready(page);
  await page.reload();
  await ready(page);
  await configure(page, 'pll');
  await expect(page.locator('#trainer-cases-count')).toHaveText('1 of 21 selected');
  await expect(page.locator('.trainer-case-input').first()).toBeChecked();
});
