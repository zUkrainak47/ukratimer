import type { Page } from '@playwright/test';
import { test, expect, ready, selectedSessionId } from './flows.ts';

async function delayPuzzleWrite(page: Page) {
  await page.evaluate(
    (id) => {
      const original = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        const request = original.apply(this, args);
        const [row] = args;
        if (this.name === 'sessions' && row.id === id && row.scrambleType === '222') {
          IDBObjectStore.prototype.put = original;
          const tx = this.transaction;
          // The data really commits. Delay only delivery to the manager.
          tx.addEventListener('complete', (event) => {
            event.stopImmediatePropagation();
            document.body.dataset.savedPuzzle = row.scrambleType;
            window.addEventListener('deliver-save', () => tx.oncomplete?.(event), { once: true });
          });
        }
        return request;
      };
    },
    await selectedSessionId(page),
  );
}

test.describe('coarse puzzle selection', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 393, height: 852 } });
  test('cached pagehide keeps menus live and final pagehide retires pending presentation', async ({
    app: page,
  }) => {
    const trigger = page.locator('#btn-scramble-type-mobile');
    const hide = (persisted: boolean) =>
      page.evaluate(
        (persisted) => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted })),
        persisted,
      );
    const previous = await page.locator('#scramble-text').innerText();
    await hide(true);
    await delayPuzzleWrite(page);
    await trigger.tap();
    await page.locator('#scramble-type-menu-mobile [data-scramble-type="222"]').tap();
    await expect(page.locator('body')).toHaveAttribute('data-saved-puzzle', '222');
    await page.evaluate(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message) {
        if (message.action === 'generate' && message.type === '222')
          document.body.dataset.lateDraw = 'true';
        return post.call(this, message);
      };
      new MutationObserver(() => {
        document.body.dataset.lateDisplay = 'true';
      }).observe(document.querySelector('#scramble-text')!, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    });
    await hide(false);
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await page.evaluate(() => window.dispatchEvent(new Event('deliver-save')));
    // Let the manager finish the committed write after document teardown.
    await page.evaluate(() => new Promise(requestAnimationFrame));
    await expect(page.locator('#scramble-text:not(.loading)')).toHaveText(previous);
    await expect(page.locator('body')).not.toHaveAttribute('data-late-draw', 'true');
    await expect(page.locator('body')).not.toHaveAttribute('data-late-display', 'true');
    await trigger.tap();
    await expect(trigger).toHaveText('3x3x3');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('.scramble-type-menu.subset-open')).toHaveCount(0);
    await page.reload();
    await ready(page);
    await expect(trigger).toHaveText('2x2x2');
    await expect(page.locator('#scramble-text:not(.loading)')).toHaveText(/^[RUF2'\s]+$/);
  });

  test('a cancelled hold expires puzzle intent even when the write completes after release', async ({
    app: page,
  }) => {
    const trigger = page.locator('#btn-scramble-type-mobile');
    const text = page.locator('#scramble-text');
    const previous = await text.innerText();
    await delayPuzzleWrite(page);
    await trigger.tap();
    await page.locator('#scramble-type-menu-mobile [data-scramble-type="222"]').tap();
    await expect(page.locator('body')).toHaveAttribute('data-saved-puzzle', '222');
    await page.keyboard.down('Space');
    await expect(page.locator('#timer-display')).toHaveAttribute('data-timer-state', 'ready');
    await page.keyboard.press('Escape');
    await page.keyboard.up('Space');
    await expect(page.locator('#timer-display')).toHaveAttribute('data-timer-state', 'idle');
    await page.evaluate(() => window.dispatchEvent(new Event('deliver-save')));
    // Wait for the manager's compensating write before reloading the session.
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            new Promise<string>((resolve, reject) => {
              const open = indexedDB.open('UkraTimerDB');
              open.onerror = () => reject(open.error);
              open.onsuccess = () => {
                const read = open.result.transaction('sessions').objectStore('sessions').getAll();
                read.onsuccess = () => resolve(read.result[0].scrambleType);
                read.onerror = () => reject(read.error);
                open.result.close();
              };
            }),
        ),
      )
      .toBe('333');
    await expect(text).toHaveText(previous);
    await expect(trigger).toHaveText('3x3x3');
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await page.reload();
    await ready(page);
    await expect(trigger).toHaveText('3x3x3');
  });

  for (const action of ['dismiss', 'open session', 'reopen', 'keep open']) {
    test('delayed 2x2 save after ' + action, async ({ app: page }) => {
      const trigger = page.locator('#btn-scramble-type-mobile');
      const menu = page.locator('#scramble-type-menu-mobile');
      const sessions = page.locator('#btn-mobile-session-select');
      const scramble = page.locator('#scramble-text');
      const previous = await scramble.innerText();
      await delayPuzzleWrite(page);
      await trigger.tap();
      const option = menu.locator('[data-scramble-type="222"]');
      await option.tap();
      await expect(page.locator('body')).toHaveAttribute('data-saved-puzzle', '222');
      await expect(trigger).toHaveText('3x3x3');
      await expect(menu).toHaveAttribute('data-subset-puzzle-id', '333');

      const competing = action === 'open session';
      const open = action === 'keep open' || action === 'reopen';
      if (competing) await sessions.tap();
      if (action === 'dismiss' || action === 'reopen') await trigger.tap();
      if (action === 'reopen') await trigger.tap();
      await expect(trigger).toHaveAttribute('aria-expanded', String(open));
      await expect(sessions).toHaveAttribute('aria-expanded', String(competing));
      if (action === 'reopen') await menu.locator('[data-configure-cases="oll"]').focus();
      const focus = await page.evaluateHandle(() => document.activeElement);
      await page.evaluate(() => window.dispatchEvent(new Event('deliver-save')));
      await expect(trigger).toHaveText('2x2x2');
      await expect(option).toHaveAttribute('aria-checked', 'true');
      await expect(scramble).not.toHaveText(previous);
      await ready(page);
      await expect(scramble).toHaveText(/^[RUF2'\s]+$/);
      await expect(sessions).toHaveAttribute('aria-expanded', String(competing));
      await expect(page.locator('.custom-select-menu.open')).toHaveCount(Number(competing));
      await expect(trigger).toHaveAttribute('aria-expanded', String(open));
      await expect(page.locator('.scramble-type-menu.open')).toHaveCount(Number(open));
      await expect(
        page.locator('#left-panel.custom-select-open,#stats-panel.custom-select-open'),
      ).toHaveCount(competing ? 2 : 0);
      await expect(page.locator('.scramble-type-menu.subset-open')).toHaveCount(Number(open));
      expect(await menu.getAttribute('data-subset-puzzle-id')).toBe(
        open ? (action === 'reopen' ? '333' : '222') : null,
      );
      expect(await focus.evaluate((el) => el === document.activeElement)).toBe(true);
      await expect(page.locator('#timer-display')).toHaveAttribute('data-timer-state', 'idle');
      await page.reload();
      await ready(page);
      await expect(trigger).toHaveText('2x2x2');
      if (action === 'keep open') {
        await trigger.tap();
        await menu.locator('[data-scramble-type="222cll"]').tap();
        await expect(trigger).toHaveText('CLL');
        await expect(trigger).toHaveAttribute('aria-expanded', 'false');
      }
    });
  }
});

for (const previous of ['sq1', 'clock', 'fto']) {
  for (const next of ['333', '222']) {
    test(`first click selects ${next} after scrolling up from ${previous}`, async ({ app: page }) => {
      const menu = page.locator('#scramble-type-menu-desktop');
      const trigger = menu.locator('.scramble-type-btn');
      const list = menu.locator('.scramble-type-dropdown-main .scramble-type-dropdown-scroll');
      const lower = list.locator(`[data-scramble-type="${previous}"]`);
      const target = list.locator(`[data-scramble-type="${next}"]`);
      await trigger.click();
      await lower.click();
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
      await ready(page);
      await expect(lower).toHaveAttribute('aria-checked', 'true');
      await list.evaluate((el) => {
        el.scrollTop = 0;
      });
      await trigger.click();
      await expect(lower).toBeInViewport({ ratio: 1 });
      await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
      await list.hover();
      await page.mouse.wheel(0, -500);
      await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(0);
      await target.hover();
      await page.mouse.down();
      await expect(target).toBeFocused();
      expect(await list.evaluate((el) => el.scrollTop)).toBe(0);
      expect(await target.evaluate((el) => el.matches(':hover'))).toBe(true);
      await expect(menu).toHaveAttribute('data-subset-puzzle-id', next);
      await expect(menu.locator('.scramble-type-subset-option').first()).toBeInViewport();
      // Each type reload clears the previous scramble before acquiring another.
      const clears = await page.locator('#scramble-text').evaluateHandle((el) => {
        const state = { count: 0 };
        new MutationObserver((records) => {
          for (const record of records)
            if (!record.addedNodes.length && record.removedNodes.length) state.count++;
        }).observe(el, { childList: true });
        return state;
      });
      await page.mouse.up();
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
      await expect(target).toHaveAttribute('aria-checked', 'true');
      await ready(page);
      expect(await clears.evaluate((state) => state.count)).toBe(1);
      await expect(page.locator('#btn-prev-scramble')).toBeDisabled();
    });
  }
}

test('Stats mirrors option state and dispatches one change before focusing custom duration', async ({
  app: page,
}) => {
  const native = page.locator('#stats-filter-select');
  const trigger = page.locator('#btn-stats-filter-select');
  const input = page.locator('#custom-filter-input');
  const choices = page.locator('#stats-filter-dropdown [role=option]');
  const changes = await native.evaluateHandle((el: HTMLSelectElement) => {
    el.options[1].hidden = true;
    el.options[2].disabled = true;
    el.dispatchEvent(new Event('change'));
    const values: string[] = [];
    document.addEventListener('change', (event) => {
      if (event.target === el) values.push(el.value);
    });
    return values;
  });
  await trigger.click();
  await expect(choices).toHaveText(['All', 'This week', 'This month', 'Custom']);
  await expect(choices.nth(1)).toBeDisabled();
  await choices.first().click();
  await expect(trigger).not.toBeFocused();
  await trigger.click();
  await choices.last().click();
  await expect(input).toBeFocused();
  await expect(native).toHaveValue('custom');
  await expect(trigger).toHaveAttribute('aria-label', 'Stats filter: Custom');
  await expect(trigger).toHaveAttribute('title', 'Custom');
  await expect(choices.last()).toHaveAttribute('aria-selected', 'true');
  expect(await changes.jsonValue()).toEqual(['custom']);
  await input.fill('2d');
  await input.press('Enter');
  await page.reload();
  await ready(page);
  await expect(input).toHaveValue('2d');
  await expect(trigger).toContainText('Custom');
  await trigger.click();
  await choices.first().click();
  await expect(input).toBeHidden();
  await expect(input).toBeDisabled();
});

test.describe('short landscape puzzle list', () => {
  test.use({ viewport: { width: 568, height: 320 }, hasTouch: true, isMobile: true });
  for (const action of ['timer hold', 'trigger']) {
    test('scrolled puzzle list keeps its geometry while closing by ' + action, async ({ app: page }) => {
      const trigger = page.locator('#btn-scramble-type-mobile');
      const menu = page.locator('#scramble-type-menu-mobile');
      const dropdown = menu.locator('.scramble-type-dropdown');
      const subset = menu.locator('.scramble-type-subset-dropdown');
      const timer = page.locator('#timer-display');
      await trigger.tap();
      await expect(dropdown).toHaveCSS('opacity', '1');
      await expect(subset).toHaveCSS('opacity', '1');

      // Observe the actual CSS transitions in the closing task. A driver round
      // trip can miss the whole fade, especially on a busy test worker.
      const samples = await dropdown.evaluateHandle((el) => {
        const list = el.querySelector('.scramble-type-dropdown-main .scramble-type-dropdown-scroll')!;
        list.scrollTop = list.scrollHeight;
        function sample() {
          const { bottom, x, y } = el.getBoundingClientRect();
          return {
            height: el.clientHeight,
            bottom,
            scroll: list.scrollTop,
            opacity: Number(getComputedStyle(el).opacity),
            hit: el.contains(document.elementFromPoint(x + 16, y + 16)),
          };
        }
        const frames = [sample()];
        const menu = el.parentElement!;
        const observer = new MutationObserver(() => {
          if (menu.classList.contains('open')) return;
          observer.disconnect();
          for (const animation of el.getAnimations()) {
            if (animation instanceof CSSTransition)
              animation.currentTime = Number(animation.effect!.getTiming().duration) / 2;
          }
          frames.push(sample());
        });
        observer.observe(menu, { attributes: true, attributeFilter: ['class'] });
        return frames;
      });

      if (action === 'timer hold') {
        // The subset covers the digits. Press the exposed left side of the timer panel.
        const { x, y, height } = (await page.locator('#center-panel').boundingBox())!;
        const touch = await page.context().newCDPSession(page);
        await touch.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x: x + 24, y: y + height / 2 }],
        });
        await expect(trigger).toHaveAttribute('aria-expanded', 'false');
        await expect(timer).toHaveAttribute('data-timer-state', 'ready');
        await touch.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
        await touch.detach();
      } else {
        await trigger.tap();
      }

      const [open, closing] = await samples.jsonValue();
      expect(open.scroll).toBeGreaterThan(0);
      expect(open.hit).toBe(true);
      expect(closing.opacity).toBeGreaterThan(0);
      expect(closing.opacity).toBeLessThan(1);
      expect(closing.hit).toBe(false);
      expect(closing.height).toBe(open.height);
      expect(closing.scroll).toBe(open.scroll);
      expect(closing.bottom).toBeLessThan(open.bottom);
      expect(closing.bottom).toBeGreaterThanOrEqual(open.bottom - 4);
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
      await expect(dropdown).toBeHidden();
      await expect(subset).toBeHidden();
      await expect(timer).toHaveAttribute('data-timer-state', 'idle');

      if (action === 'trigger') {
        await page.setViewportSize({ width: 390, height: 844 });
        await trigger.tap();
        await expect(dropdown).toHaveCSS('opacity', '1');
        await expect(dropdown).toHaveCSS('height', '360px');
        await expect(dropdown).toBeInViewport({ ratio: 1 });
        await expect(subset).toBeInViewport({ ratio: 1 });
        await expect(menu.locator('.scramble-type-puzzle-option.active')).toBeInViewport({ ratio: 1 });
      }
    });
  }

  test('touch scrolling leaves the subset usable and does not start the timer', async ({
    app: page,
  }) => {
    const trigger = page.locator('#btn-scramble-type-mobile');
    const menu = page.locator('#scramble-type-menu-mobile');
    await trigger.tap();
    const list = menu.locator('.scramble-type-dropdown-main .scramble-type-dropdown-scroll');
    await expect(list).toBeInViewport({ ratio: 1 });
    const { x, y, width, height } = (await list.boundingBox())!;
    const touch = await page.context().newCDPSession(page);
    for (let i = 0; i <= 6; i++) {
      await touch.send('Input.dispatchTouchEvent', {
        type: i === 0 ? 'touchStart' : 'touchMove',
        touchPoints: [{ x: x + width / 2, y: y + height * (0.85 - i / 9) }],
      });
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touch.detach();
    await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await expect(menu).toHaveAttribute('data-subset-puzzle-id', '333');
    await expect(trigger).toHaveText('3x3x3');
    await expect(page.locator('#timer-quick-actions')).toBeHidden();
    await expect(page.locator('body')).toHaveAttribute('data-mobile-panel', 'timer');
    await menu.locator('[data-scramble-type="cmll"]').tap();
    await expect(trigger).toHaveText('CMLL');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#timer-display')).toHaveAttribute('data-timer-state', 'idle');
  });
});

test('hover, trainer counts and external shortcut dismissal follow the visible puzzle', async ({
  app: page,
}) => {
  const trigger = page.locator('#btn-scramble-type-desktop');
  const menu = page.locator('#scramble-type-menu-desktop');
  await trigger.click();
  await expect(menu.locator('[data-configure-cases="zbll"]')).toHaveAccessibleName(
    'Edit ZBLL cases, 472 of 493 selected',
  );
  await expect(menu.locator('.scramble-type-subset-option')).toHaveText([
    'OLL',
    'PLL',
    'ZBLL',
    'LSLL',
    'CMLL',
  ]);
  await menu.locator('[data-scramble-type="444"]').hover();
  await expect(menu).not.toHaveClass(/subset-open/);
  await menu.locator('[data-scramble-type="222"]').hover();
  await expect(menu.locator('.scramble-type-subset-option')).toHaveText(['CLL', 'EG1', 'EG2']);
  await page.keyboard.press('Alt+2');
  await expect(trigger).toHaveText('2x2x2');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await ready(page);
  await trigger.click();
  await page.keyboard.press('Control+f');
  await expect(page.locator('#stats-search-input')).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
});
