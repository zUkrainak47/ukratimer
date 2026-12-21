import type { Locator, Page } from '@playwright/test';
import { test, expect, ready, start, stop } from './flows.ts';

async function settings(page: Page, values: Record<string, unknown> = {}) {
  await page.evaluate(
    (values) =>
      localStorage.setItem(
        'cubetimer_settings',
        JSON.stringify({ hideUIWhileSolving: false, ...values }),
      ),
    values,
  );
  await page.reload();
  await ready(page);
}

function state(page: Page, value: string) {
  return expect(page.locator('#timer-display')).toHaveAttribute('data-timer-state', value);
}

function saved(page: Page) {
  return page.evaluate(
    () =>
      new Promise<unknown[]>((resolve, reject) => {
        const db = indexedDB.open('UkraTimerDB');
        db.onerror = () => reject(db.error);
        db.onsuccess = () => {
          const request = db.result.transaction('solveChunks').objectStore('solveChunks').getAll();
          request.onerror = () => reject(request.error);
          request.onsuccess = () => resolve(request.result.flatMap((chunk) => chunk.solves));
          db.result.close();
        };
      }),
  );
}

async function snapshot(page: Page) {
  return page.evaluate(() => ({
    marker: history.state,
    length: history.length,
    focus: document.activeElement?.tagName,
    overlays: document.querySelectorAll('.modal-overlay.active,.settings-overlay.active').length,
    count: document.querySelector('#solve-count')?.textContent,
  }));
}

test('visible scramble, puzzle, trainer and session actions cannot replace a timed PLL case', async ({
  app: page,
}) => {
  await settings(page);
  await page.locator('#btn-scramble-type-desktop').click();
  await page.locator('[data-scramble-type="pll"]:visible').first().click();
  await expect(page.locator('#btn-trainer-stats')).toContainText('PLL');
  await ready(page);
  const text = page.locator('#scramble-text');
  const previous = await text.innerText();
  await page.locator('#btn-next-scramble').click();
  await expect(text).not.toHaveText(previous);
  await ready(page);
  const scramble = await text.innerText();
  await start(page);
  const before = await snapshot(page);
  for (const id of [
    'edit-scramble',
    'prev-scramble',
    'next-scramble',
    'scramble-type-desktop',
    'trainer-stats',
    'session-select',
    'new-session',
    'rename-session',
    'delete-session',
  ]) {
    await page.locator('#btn-' + id).click();
  }
  await expect(text).toHaveText(scramble);
  await expect(page.locator('#scramble-input')).toBeHidden();
  await expect(
    page.locator('.custom-select-menu.open,.scramble-type-menu.open,#session-notice'),
  ).toHaveCount(0);
  expect(await snapshot(page)).toEqual(before);
  await stop(page);
  await expect
    .poll(() => saved(page))
    .toEqual([
      expect.objectContaining({
        scramble,
        scrambleType: 'pll',
        isManual: false,
        penalty: null,
        trainerCase: { trainerId: 'pll', caseId: expect.any(String) },
      }),
    ]);
  await page.locator('#btn-prev-scramble').click();
  await expect(text).toHaveText(scramble);
  await page.locator('#btn-edit-scramble').click();
  await expect(page.locator('#scramble-input')).toBeFocused();
});

test('visible panels keep timer focus and history through attempts to open details, search and overlays', async ({
  app: page,
}) => {
  await settings(page, { backgroundSpacebarEnabled: true });
  await start(page);
  await stop(page);
  await page.locator('#btn-graph-tools').click();
  await expect(page.locator('#btn-graph-fullscreen')).toBeVisible();
  await page.waitForTimeout(220);
  await start(page);
  const before = await snapshot(page);
  expect(before).toMatchObject({ marker: { isBackIntercepted: true }, focus: 'BODY', overlays: 0 });
  for (const selector of [
    '#solve-count',
    '#session-mean',
    '#solves-tbody .solve-time-cell',
    '#cube-canvas',
    '#graph-canvas',
    '#btn-graph-distribution',
    '#btn-graph-fullscreen',
    '#btn-settings',
    'th[data-sort=search]:visible',
  ]) {
    await page
      .locator(selector)
      .first()
      .click(selector === '#graph-canvas' ? { position: { x: 12, y: 30 } } : {});
    await state(page, 'running');
    expect(await snapshot(page), selector).toEqual(before);
  }
  await expect(page.locator('#stats-search-input')).toBeHidden();
  await page.locator('#timer-display').click();
  await state(page, 'stopped');
  await expect.poll(() => saved(page)).toHaveLength(2);
  await page.locator('#solve-count').click();
  await page.locator('#session-stats-close').click();
  await expect(page.locator('#session-stats-overlay')).toBeHidden();
  await page.locator('#graph-canvas').click({ position: { x: 12, y: 30 } });
  await expect(page.locator('#modal-overlay')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#modal-overlay')).toBeHidden();
});

test('visible dynamic controls block focus and activation while copy and graph tools work', async ({
  app: page,
}) => {
  await settings(page, { backgroundSpacebarEnabled: true });
  await start(page);
  const scramble = await page.locator('#scramble-text').innerText();
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: async (text: string) => {
        document.body.dataset.copied = text;
      },
    });
    const button = document.createElement('button');
    button.id = 'late-control';
    button.style.cssText = 'position:fixed;top:10px;left:10px;z-index:99999';
    button.textContent = 'Late';
    for (const event of ['pointerdown', 'pointerup', 'click']) {
      button.addEventListener(event, () => {
        button.dataset[event] = 'received';
      });
    }
    document.body.append(button);
    button.focus();
  });
  const button = page.locator('#late-control');
  await expect(button).not.toBeFocused();
  await button.click();
  await expect(button).toHaveAttribute('data-pointerup', 'received');
  await expect(button).not.toHaveAttribute('data-pointerdown', 'received');
  await expect(button).not.toHaveAttribute('data-click', 'received');
  await page.locator('#scramble-text').click();
  await expect(page.locator('body')).toHaveAttribute('data-copied', scramble);
  await page.locator('#btn-graph-tools').click();
  for (const action of ['zoom-x-in', 'pan-left']) {
    const control = page.locator('#graph-controls [data-action="' + action + '"]');
    await control.evaluate((el) =>
      el.addEventListener('pointerdown', (e) => {
        if (e.defaultPrevented) el.setAttribute('data-pressed', 'true');
      }),
    );
    await control.click();
    await expect(control).toHaveAttribute('data-pressed', 'true');
  }
  await state(page, 'running');
  // Tab cannot move focus but still reaches the timer as an ordinary stop key.
  await page.keyboard.press('Tab');
  await state(page, 'stopped');
  await expect(page.locator('body')).toBeFocused();
  await button.click();
  await expect(button).toHaveAttribute('data-click', 'received');
});

test('the camera panel still passes touch stops to the relocated timer', async ({ app: page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => new Promise<MediaStream>(() => {});
  });
  await settings(page, { cameraBackgroundEnabled: true });
  const display = page.locator('#cube-camera-timer-slot #timer-display');
  await expect(display).toBeVisible();
  await start(page);
  await display.dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 1 });
  await state(page, 'stopped');
  await expect.poll(() => saved(page)).toHaveLength(1);
});

test('Back intentionally stops a running solve once', async ({ app: page }) => {
  await settings(page);
  await start(page);
  await page.goBack();
  await state(page, 'stopped');
  await expect.poll(() => saved(page)).toEqual([expect.objectContaining({ penalty: null })]);
});

test('holding and ready reserve a visible dropdown and restore it on Escape', async ({ app: page }) => {
  await settings(page, { holdDuration: 900, hideUIWhileSolving: true });
  await page.locator('#btn-session-select').click();
  const option = page.locator('#session-select-dropdown [role=option]').first();
  await option.focus();
  await page.keyboard.down('Space');
  await state(page, 'holding');
  await option.click();
  await expect(option).not.toBeFocused();
  await expect(page.locator('#btn-session-select')).toHaveAttribute('aria-expanded', 'true');
  await state(page, 'ready');
  await page.keyboard.press('Escape');
  await page.keyboard.up('Space');
  await state(page, 'idle');
  await option.click();
  await expect(page.locator('#btn-session-select')).toHaveAttribute('aria-expanded', 'false');
});

test('inspection owns search, focus and bulk actions through cancellation, ready and DNF', async ({
  app: page,
}) => {
  await settings(page, { inspectionTime: 'a', holdDuration: 600 });
  await page.locator('th[data-sort=search]:visible').first().click();
  const search = page.locator('#stats-search-input');
  await expect(search).toBeFocused();
  await page.locator('#timer-display').click();
  await page.keyboard.down('Space');
  await state(page, 'inspection-primed');
  await search.click();
  await expect(search).not.toBeFocused();
  await page.keyboard.up('Space');
  await state(page, 'inspecting');
  await page.locator('#btn-search-select-all').click();
  await page.keyboard.press('Escape');
  await expect(search).toBeVisible();
  await expect(page.locator('#solve-count')).toContainText('0/0');
  await page.waitForTimeout(230);
  await page.keyboard.press('Space');
  await state(page, 'inspecting');
  await page.waitForTimeout(230);
  await page.keyboard.down('Space');
  await state(page, 'inspection-holding');
  await page.locator('#btn-edit-scramble').click();
  await state(page, 'inspection-ready');
  await page.locator('#btn-settings').click();
  await page.keyboard.up('Space');
  await state(page, 'running');
  await page.waitForTimeout(230);
  await page.keyboard.press('Delete');
  await expect.poll(() => saved(page)).toEqual([expect.objectContaining({ penalty: 'DNF' })]);
});

test('typing inspection passes the first digit through to manual entry', async ({ app: page }) => {
  await settings(page, { timeEntryMode: 'typing', inspectionTime: 'a' });
  const scramble = await page.locator('#scramble-text').innerText();
  await page.keyboard.press('Space');
  await state(page, 'inspecting');
  await page.locator('#btn-edit-scramble').click();
  await page.keyboard.type('1234');
  await state(page, 'stopped');
  expect(await saved(page)).toEqual([]);
  await expect(page.locator('#manual-time-hidden-input')).toHaveValue('1234');
  await page.keyboard.press('Enter');
  await expect
    .poll(() => saved(page))
    .toEqual([expect.objectContaining({ time: 12340, isManual: true, scramble, penalty: null })]);
});

async function setPhases(page: Page, count: number) {
  await page.locator('#btn-settings').click();
  await page.locator('#setting-multi-phase-count').selectOption(String(count));
  await page.locator('#settings-close').click();
  await expect(page.locator('#settings-overlay')).toBeHidden();
}

test('only intentional input splits a multiphase solve with visible controls', async ({ app: page }) => {
  await settings(page, { backgroundSpacebarEnabled: true });
  await setPhases(page, 2);
  await start(page);
  await page.locator('#btn-edit-scramble').click();
  await page.keyboard.press('Space');
  await state(page, 'running');
  await page.waitForTimeout(230);
  await stop(page);
  await expect
    .poll(() => saved(page))
    .toEqual([
      expect.objectContaining({ phaseCount: 2, phaseSplits: [expect.any(Number), expect.any(Number)] }),
    ]);
});

test('DNF finishes a multiphase solve early and retains its recorded splits', async ({ app: page }) => {
  await setPhases(page, 3);
  const scramble = await page.locator('#scramble-text').innerText();
  await start(page);
  await page.keyboard.press('Space');
  await state(page, 'running');
  await page.waitForTimeout(200); // The next split must clear double-click prevention.
  await page.keyboard.press('Delete');
  await state(page, 'stopped');
  await expect
    .poll(() => saved(page))
    .toEqual([
      expect.objectContaining({
        scramble,
        penalty: 'DNF',
        phaseCount: 3,
        phaseSplits: [expect.any(Number), expect.any(Number)],
      }),
    ]);
});

async function visibility(option: Locator) {
  return option.evaluate((el) => {
    let opacity = 1;
    for (let p: Element | null = el; p; p = p.parentElement)
      opacity *= Number(getComputedStyle(p).opacity);
    const rect = el.getBoundingClientRect();
    const x = rect.x + 10,
      y = rect.y + 10;
    const target = document.elementFromPoint(x, y);
    return { opacity, hit: !!target?.closest('.custom-select-dropdown,.scramble-type-dropdown'), x, y };
  });
}

for (const [width, height] of [
  [1440, 900],
  [390, 844],
  [393, 852],
  [568, 320],
  [844, 390],
]) {
  const mobile = width !== 1440;
  test.describe('open menus at ' + width + '×' + height, () => {
    test.use({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile });
    for (const puzzle of [false, true]) {
      test(
        (puzzle ? 'puzzle and subset' : 'session') + ' fade, reject input and restore',
        async ({ app: page }) => {
          await settings(page, {
            hideUIWhileSolving: !mobile,
            theme: width === 568 || width === 390 ? 'oled' : 'default',
          });
          const id = puzzle
            ? 'scramble-type-' + (mobile ? 'mobile' : 'desktop')
            : (mobile ? 'mobile-' : '') + 'session-select';
          const trigger = page.locator('#btn-' + id);
          await trigger.click();
          const options = puzzle
            ? [
                page.locator('.open .scramble-type-puzzle-option').first(),
                page.locator('.open .scramble-type-subset-option').first(),
              ]
            : [page.locator('.open .custom-select-option').first()];
          for (const option of options)
            await expect.poll(() => visibility(option)).toMatchObject({ opacity: 1, hit: true });
          await options[0].focus();
          // Freeze the actual fade before the driver can miss it under load.
          await page.evaluate(() => {
            const observer = new MutationObserver(() => {
              if (!document.body.classList.contains('solving')) return;
              observer.disconnect();
              for (const animation of document.getAnimations()) {
                if (animation instanceof CSSTransition && animation.transitionProperty === 'opacity') {
                  animation.pause();
                  animation.currentTime = Number(animation.effect!.getTiming().duration) / 2;
                }
              }
            });
            observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
          });
          await page.keyboard.down('Space');
          await state(page, 'ready');
          const inertMenus = page.locator(
            '#session-select-menu[inert], #mobile-session-select-menu[inert]',
          );
          await expect(inertMenus).toHaveCount(2);
          for (const option of options) {
            const { hit, opacity } = await visibility(option);
            expect(hit).toBe(false);
            expect(opacity).toBeGreaterThan(0);
            expect(opacity).toBeLessThan(1);
          }
          await page.evaluate(() => {
            for (const animation of document.getAnimations())
              if (animation instanceof CSSTransition && animation.transitionProperty === 'opacity')
                animation.play();
          });
          await page.keyboard.up('Space');
          await state(page, 'running');
          await expect
            .poll(async () => parseFloat(await page.locator('#timer-display').innerText()))
            .toBeGreaterThan(0.2);
          for (const option of options) {
            await expect.poll(() => visibility(option)).toMatchObject({ opacity: 0, hit: false });
            await option.evaluate((el) => (el as HTMLElement).focus());
            await expect(option).not.toBeFocused();
            const { x, y } = await visibility(option);
            await page.mouse.click(x, y);
          }
          await expect(page.locator('#session-notice')).toHaveCount(0);
          await state(page, 'running');
          await stop(page);
          await expect(inertMenus).toHaveCount(0);
          await expect(trigger).toHaveAttribute('aria-expanded', 'true');
          for (const option of options)
            await expect.poll(() => visibility(option)).toMatchObject({ opacity: 1, hit: true });
          if (mobile) await trigger.tap();
          else await trigger.click();
          await expect(trigger).toHaveAttribute('aria-expanded', 'false');
        },
      );
    }
  });
}

test('late Next worker replies cannot publish into a running solve or its history', async ({
  app: page,
}) => {
  const original = "R U R' U'";
  await page.addInitScript((original) => {
    localStorage.setItem('cubetimer_scrambleQueues', JSON.stringify({ '333': [original] }));
    const post = Worker.prototype.postMessage;
    const pending: Array<() => void> = [];
    Worker.prototype.postMessage = function (message) {
      if (message.action !== 'generate') return post.call(this, message);
      pending.push(() => {
        this.addEventListener('message', function received(event) {
          if (event.data.id !== message.id) return;
          this.removeEventListener('message', received);
          document.body.dataset.replies = String(Number(document.body.dataset.replies || 0) + 1);
        });
        post.call(this, message);
      });
    };
    window.addEventListener(
      'release-workers',
      () => {
        Worker.prototype.postMessage = post;
        document.body.dataset.expected = String(pending.length);
        pending.forEach((send) => send());
      },
      { once: true },
    );
  }, original);
  await settings(page);
  const text = page.locator('#scramble-text');
  await expect(text).toHaveText(original);
  await page.locator('#btn-next-scramble').click();
  await expect(text).toHaveText('Generating...');
  await start(page);
  await page.evaluate(() => window.dispatchEvent(new Event('release-workers')));
  await page.waitForFunction(() => document.body.dataset.replies === document.body.dataset.expected);
  await expect(text).toHaveText(original);
  await stop(page);
  await expect
    .poll(() => saved(page))
    .toEqual([expect.objectContaining({ scramble: original, isManual: false, scrambleType: '333' })]);
  await expect(text).not.toHaveText(original);
  await page.locator('#btn-prev-scramble').click();
  await expect(text).toHaveText(original);
});

const seeded = "R U R' U'";
const fresh = "F R U R' U' F'";
const stale = "L U L'";

// Keep replenishment pending too. Each reply goes through the built worker
// adapter and the real foreground revision, history and UI paths.
async function controlDraws(
  page: Page,
  initial: string | null,
  { inspection = false, typing = false, puzzleChange = false } = {},
) {
  await page.addInitScript(
    ({ initial, inspection, typing, puzzleChange }) => {
      localStorage.setItem(
        'cubetimer_scrambleQueues',
        JSON.stringify(initial ? { '333': [initial] } : {}),
      );
      localStorage.setItem('cubetimer_scrambleQueue333', '[]');
      localStorage.setItem(
        'cubetimer_settings',
        JSON.stringify({
          theme: puzzleChange ? 'oled' : 'default',
          timeEntryMode: typing ? 'typing' : 'timer',
          holdDuration: 450,
          inspectionTime: inspection ? 'a' : 'off',
          hideUIWhileSolving: false,
        }),
      );
      const post = Worker.prototype.postMessage;
      const replies: Array<(scramble: string | null) => void> = [];
      Worker.prototype.postMessage = function (message) {
        if (
          message.action !== 'generate' ||
          (message.type !== '333' && !(puzzleChange && message.type === '222'))
        )
          return post.call(this, message);
        replies.push((scramble) => {
          const data =
            scramble === null
              ? { id: message.id, ok: false, error: 'Synthetic failure' }
              : { id: message.id, ok: true, scramble };
          this.dispatchEvent(new MessageEvent('message', { data }));
        });
        document.body.dataset.draws = String(replies.length);
      };
      window.addEventListener('reply-draw', (event) => {
        const { number, scramble } = (event as CustomEvent).detail;
        replies[number - 1](scramble);
      });
    },
    { initial, inspection, typing, puzzleChange },
  );
  await page.reload();
  const draws = (count: number) =>
    expect(page.locator('body')).toHaveAttribute('data-draws', String(count));
  const reply = async (number: number, scramble: string | null) => {
    await page.evaluate((detail) => window.dispatchEvent(new CustomEvent('reply-draw', { detail })), {
      number,
      scramble,
    });
  };
  await draws(1); // Bootstrap refill for seeded profiles, first acquisition otherwise.
  return { draws, reply, text: page.locator('#scramble-text') };
}

for (const destination of [
  'typing',
  'Escape',
  'Rename',
  'Search',
  'superseded',
  'failure',
  'inspection',
]) {
  test('typing Next respects focus after ' + destination, async ({ app: page }) => {
    const inspection = destination === 'inspection';
    const { draws, reply, text } = await controlDraws(page, seeded, { inspection, typing: true });
    const input = page.locator('#manual-time-hidden-input');
    await input.focus();
    await expect(input).toHaveValue('');
    const superseded = destination === 'superseded';
    if (superseded) {
      // Start both before either 120 ms loading label can block navigation.
      await input.evaluate((el) => {
        el.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }),
        );
        document.querySelector<HTMLButtonElement>('#btn-next-scramble')!.click();
      });
      await draws(3);
      await reply(3, fresh);
      await expect(text).toHaveText(fresh);
    } else {
      await page.keyboard.press('Enter');
      await draws(2);
      await expect(text).toHaveText('Generating...');
    }

    const rename = destination === 'Rename';
    const transfer = rename || superseded || destination === 'Search' || destination === 'failure';
    const target = page.locator(rename ? '#prompt-input' : '#stats-search-input');
    if (transfer) {
      if (rename) await page.locator('#btn-rename-session').click();
      else await page.keyboard.press('Control+f');
      await expect(target).toBeFocused();
    } else if (inspection) {
      await page.keyboard.press('Space');
      await state(page, 'inspecting');
      await page.keyboard.press('Escape');
      await expect(text).toHaveText(seeded);
    } else if (destination === 'Escape') {
      await page.keyboard.press('Escape');
      await expect(input).not.toBeFocused();
    }
    const before = await page.evaluate(() => document.activeElement?.id);
    await reply(2, destination === 'failure' ? null : superseded || inspection ? stale : fresh);
    // Stale replies have no DOM acknowledgement. Cross a frame after their promise chain drains.
    await page.evaluate(() => new Promise(requestAnimationFrame));
    if (destination === 'failure')
      await expect(text.getByRole('button', { name: 'Retry' })).toBeEnabled();
    else await expect(text).toHaveText(inspection ? seeded : fresh);
    expect.soft(await page.evaluate(() => document.activeElement?.id)).toBe(before);
    if (transfer || destination === 'typing') {
      await page.keyboard.type('12');
      if (transfer) await expect.soft(target).toHaveValue(/12$/);
    }
    await expect(input).toHaveValue(destination === 'typing' ? '12' : '');
    expect(await saved(page)).toEqual([]);
  });
}

test('cached pagehide keeps Next live and final pagehide silences pending failure', async ({
  app: page,
}) => {
  const { draws, reply, text } = await controlDraws(page, seeded);
  const next = page.locator('#btn-next-scramble');
  const hide = (persisted: boolean) =>
    page.evaluate(
      (persisted) => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted })),
      persisted,
    );
  await next.click();
  await draws(2);
  await hide(true);
  await reply(2, fresh);
  await expect(text).toHaveText(fresh);
  await next.click();
  await draws(3);
  await expect(text).toHaveText('Generating...');
  await hide(false);
  await reply(3, null);
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await expect(text).toHaveText('Generating...');
  await expect(text.getByRole('button')).toHaveCount(0);
});

// Keep both key events in one browser task so a slow driver cannot turn a
// cancelled hold into a ready release. Retry can start in that same task.
function cancelHold(retry: Element | null) {
  if (retry instanceof HTMLButtonElement) retry.click();
  const key = { code: 'Space', key: ' ', bubbles: true, cancelable: true };
  document.body.dispatchEvent(new KeyboardEvent('keydown', key));
  const during = document.querySelector<HTMLElement>('#timer-display')?.dataset.timerState;
  document.body.dispatchEvent(new KeyboardEvent('keyup', key));
  return during;
}

test.describe('mobile puzzle recovery', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('the inspection cancel button exits without starting a hold or recording a solve', async ({
    app: page,
  }) => {
    await settings(page, { inspectionTime: 'a' });
    await page.locator('#timer-display').tap();
    await state(page, 'inspecting');
    await page.locator('#inspection-cancel-btn').tap();
    await state(page, 'idle');
    await expect(page.locator('#inspection-cancel-wrap')).toBeHidden();
    expect(await saved(page)).toEqual([]);
  });

  test('two cancelled holds during a puzzle draw ignore late success and failure', async ({
    app: page,
  }) => {
    const { draws, reply, text } = await controlDraws(page, seeded, { puzzleChange: true });
    const trigger = page.locator('#btn-scramble-type-mobile');
    await trigger.tap();
    await page.locator('#scramble-type-menu-mobile [data-scramble-type="222"]').tap();
    await expect(trigger).toHaveText('2x2x2');
    for (const count of [2, 3]) {
      await draws(count);
      await expect(text).toHaveText('Generating...');
      expect(await page.evaluate(cancelHold, null)).toBe('holding');
      await state(page, 'idle');
    }
    await draws(4);
    await reply(4, fresh);
    await expect(text).toHaveText(fresh);
    await reply(3, null);
    await reply(2, stale);
    await page.evaluate(() => new Promise(requestAnimationFrame));
    await expect(text).toHaveText(fresh);
    await expect(page.locator('#btn-prev-scramble')).toBeDisabled();
    expect(await saved(page)).toEqual([]);
  });
});

test('a late draw cannot dismiss the next timer or Rename, or replace a manual Previous', async ({
  app: page,
}) => {
  const { draws, reply, text } = await controlDraws(page, seeded);
  await page.locator('#btn-edit-scramble').click();
  await page.locator('#scramble-input').fill(fresh);
  await page.locator('#scramble-input').press('Enter');
  await page.locator('#btn-next-scramble').click();
  await draws(2);
  await reply(2, seeded);
  await expect(text).toHaveText(seeded);
  await page.locator('#btn-prev-scramble').click();
  await expect(text).toHaveText(fresh);
  const marker = () => page.evaluate(() => history.state?.isBackIntercepted === true);
  await start(page);
  await page.keyboard.press('Space');
  await state(page, 'stopped');
  await expect.poll(marker).toBe(false);
  await expect(text).toHaveText('Generating...');
  await draws(3);
  await page.waitForTimeout(200); // The engine rejects new starts for 200 ms after a stop.
  await start(page);
  await reply(3, stale);
  await expect(text).toHaveText(fresh);
  expect(await marker()).toBe(true);
  await page.goBack();
  await state(page, 'stopped');
  await draws(4);
  await page.locator('#btn-rename-session').click();
  await page.locator('#prompt-input').fill('Still here');
  await reply(4, seeded);
  await expect(text).toHaveText(seeded);
  expect(await marker()).toBe(true);
  await expect(page.locator('#prompt-input')).toBeFocused();
  await page.goBack();
  await expect(page.locator('#prompt-input')).toBeHidden();
  const manual = expect.objectContaining({
    scramble: fresh,
    scrambleType: '333',
    isManual: true,
    penalty: null,
  });
  await expect.poll(() => saved(page)).toEqual([manual, manual]);
  await start(page);
  await page.keyboard.press('Space');
  await state(page, 'stopped');
  await expect
    .poll(() => saved(page))
    .toEqual([
      manual,
      manual,
      expect.objectContaining({ scramble: seeded, scrambleType: '333', isManual: false }),
    ]);
});

for (const action of ['hold', 'inspection', 'second solve']) {
  test('interrupted advancement after ' + action, async ({ app: page }) => {
    const inspection = action === 'inspection';
    const { draws, reply, text } = await controlDraws(page, seeded, { inspection });
    await expect(text).toHaveText(seeded);
    if (inspection) {
      await page.keyboard.press('Space');
      await state(page, 'inspecting');
      await page.waitForTimeout(230);
      await page.keyboard.down('Space');
      await state(page, 'inspection-ready');
      await page.keyboard.up('Space');
      await state(page, 'running');
      await page.waitForTimeout(230);
    } else await start(page);
    await page.keyboard.press('Space');
    await state(page, 'stopped');
    await expect(text).toHaveText('Generating...');
    await draws(2);
    await page.waitForTimeout(230);
    if (inspection) {
      await page.keyboard.press('Space');
      await state(page, 'inspecting');
      await page.keyboard.press('Escape');
      await state(page, 'stopped');
    } else if (action === 'hold') {
      await page.keyboard.down('Space');
      await state(page, 'holding');
      await page.keyboard.up('Space');
      await state(page, 'idle');
    } else {
      await start(page);
      await expect(text).toHaveText(seeded);
      await draws(2);
      await page.keyboard.press('Space');
      await state(page, 'stopped');
    }
    const solve = expect.objectContaining({ scramble: seeded, scrambleType: '333', isManual: false });
    await expect.poll(() => saved(page)).toEqual(action === 'second solve' ? [solve, solve] : [solve]);
    if (action !== 'second solve') await reply(2, stale);
    await draws(3);
    await reply(3, fresh);
    await expect(text).toHaveText(fresh);
    if (action === 'second solve') await reply(2, stale);
    await reply(1, stale);
    await expect(text).toHaveText(fresh);
    await page.locator('#btn-prev-scramble').click();
    await expect(text).toHaveText(seeded);
    await page.locator('#btn-next-scramble').click();
    await expect(text).toHaveText(fresh);
  });
}

for (const scenario of ['before loading', 'after loading', 'failed recovery']) {
  test('interrupted Retry ' + scenario, async ({ app: page }) => {
    const { draws, reply, text } = await controlDraws(page, null);
    await reply(1, null);
    const retry = text.getByRole('button', { name: 'Retry' });
    await expect(retry).toBeEnabled();
    if (scenario === 'after loading') {
      await retry.click();
      await expect(text).toHaveText('Generating...');
      await page.keyboard.down('Space');
      await state(page, 'ready');
      await page.keyboard.press('Escape');
      await page.keyboard.up('Space');
    } else {
      // One browser task guarantees the loading timeout cannot fire first.
      const holding = await retry.evaluate(cancelHold);
      expect(holding).toBe('holding');
    }
    await state(page, 'idle');
    await draws(3);
    if (scenario === 'failed recovery') {
      await reply(3, null);
      await expect(retry).toBeEnabled();
      await retry.click();
      await draws(4);
      await reply(4, fresh);
    } else await reply(3, fresh);
    await expect(text).toHaveText(fresh);
    await reply(2, stale);
    await expect(text).toHaveText(fresh);
    await expect(page.locator('#btn-prev-scramble')).toBeDisabled();
    expect(await saved(page)).toEqual([]);
  });
}

test('a visible generation Retry cannot activate or take focus during a run', async ({ app: page }) => {
  const { draws, reply, text } = await controlDraws(page, null);
  await reply(1, null);
  const retry = text.getByRole('button', { name: 'Retry' });
  await expect(retry).toBeEnabled();
  await start(page);
  await retry.evaluate((el) =>
    el.addEventListener('click', () => el.setAttribute('data-activated', 'true')),
  );
  await retry.click();
  await expect(retry).not.toBeFocused();
  await expect(retry).not.toHaveAttribute('data-activated', 'true');
  await draws(1);
  await state(page, 'running');
  await page.keyboard.press('Space');
  await state(page, 'stopped');
  await expect.poll(() => saved(page)).toEqual([expect.objectContaining({ scramble: '' })]);
  await draws(2);
  await reply(2, fresh);
  await expect(text).toHaveText(fresh);
});

test('interrupted initial acquisition resumes even when the stale reply arrives during ready', async ({
  app: page,
}) => {
  const { draws, reply, text } = await controlDraws(page, null);
  await page.keyboard.down('Space');
  await state(page, 'ready');
  await reply(1, stale);
  await expect(text).not.toHaveText(stale);
  await draws(2); // The stale generation still initiates a queue refill.
  await page.keyboard.press('Escape');
  await page.keyboard.up('Space');
  await state(page, 'idle');
  await draws(3);
  await reply(3, fresh);
  await expect(text).toHaveText(fresh);
  await expect(page.locator('#btn-prev-scramble')).toBeDisabled();
});

test('interrupted explicit Next is discarded on hold cancellation', async ({ app: page }) => {
  const { draws, reply, text } = await controlDraws(page, seeded);
  await page.locator('#btn-next-scramble').click();
  await expect(text).toHaveText('Generating...');
  await page.keyboard.down('Space');
  await state(page, 'holding');
  await page.keyboard.up('Space');
  await state(page, 'idle');
  await reply(2, stale);
  await draws(2);
  await expect(text).toHaveText(seeded);
  await expect(page.locator('#btn-prev-scramble')).toBeDisabled();
});

test('interrupted Next after an initial failure leaves Retry usable without replaying Next', async ({
  app: page,
}) => {
  const { draws, reply, text } = await controlDraws(page, null);
  await reply(1, null);
  const retry = text.getByRole('button', { name: 'Retry' });
  await expect(retry).toBeEnabled();
  await page.locator('#btn-next-scramble').click();
  await expect(text).toHaveText('Generating...');
  await page.keyboard.press('Space');
  await state(page, 'idle');
  await draws(2);
  await expect(retry).toBeEnabled();
  await retry.click();
  await draws(3);
  await reply(3, fresh);
  await reply(2, stale);
  await expect(text).toHaveText(fresh);
});

test('visible session options keep their hit areas and reject selection during a solve', async ({
  app: page,
}) => {
  await settings(page, { hideUIWhileSolving: false });
  await page.locator('#btn-new-session').click();
  const trigger = page.locator('#btn-session-select');
  await expect(trigger).toContainText('Session 2');
  await ready(page);
  await trigger.click();
  const option = page.locator('#session-select-dropdown [role=option]').first();
  await start(page);
  await expect.poll(() => visibility(option)).toMatchObject({ opacity: 1, hit: true });
  await option.click();
  await state(page, 'running');
  await expect(option).not.toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(trigger).toContainText('Session 2');
  await expect(page.locator('#session-notice')).toHaveCount(0);
  await stop(page);
  await option.click();
  await expect(trigger).toContainText('Session 1 (0)');
});
