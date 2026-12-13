import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { once } from 'node:events';
import { build } from 'vite';
import type { Page } from '@playwright/test';
import { test as base, expect, ready, start, stop, configure } from './flows.ts';

type Fault = { path: RegExp; status?: number; type: string; body?: string; vary?: string };
type Site = { url: string; root: string; fault?: Fault; hits: number };
const test = base.extend<{ site: Site; previous: Site }>({
  previous: async ({ site }, use) => {
    const previous = await mkdtemp(join(tmpdir(), 'ukra-previous-'));
    try {
      // Build a distinct old shell and lazy component. Only the new release remains on the server after switching.
      await build({
        logLevel: 'error',
        build: { outDir: previous },
        plugins: [
          {
            name: 'previous-release',
            enforce: 'pre',
            transform(code, id) {
              if (id.endsWith('/Dialog.svelte')) return code.replace(' Trainer</h2>', ' Previous</h2>');
            },
            transformIndexHtml(html) {
              return html.replace('<title>UkraTimer</title>', '<title>Previous</title>');
            },
          },
        ],
      });
      site.root = previous;
      await use(site);
    } finally {
      await rm(previous, { recursive: true, force: true });
    }
  },
  site: async ({ context }, use) => {
    const site: Site = { url: '', root: resolve('dist'), hits: 0 };
    const types: Record<string, string> = {
      '.html': 'text/html',
      '.js': 'text/javascript',
      '.css': 'text/css',
      '.webmanifest': 'application/manifest+json',
      '.woff2': 'font/woff2',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
    };
    const server = createServer(async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (url.pathname === '/timer-beta/blank') {
        res.writeHead(200, { 'Content-Type': 'text/html' }).end('<title>Install</title>');
        return;
      }
      const { root, fault } = site;
      const file = resolve(root, url.pathname.slice('/timer-beta/'.length) || 'index.html');
      if (!url.pathname.startsWith('/timer-beta/') || !file.startsWith(root + sep)) {
        res.writeHead(404).end();
        return;
      }
      try {
        const contents = await readFile(file);
        if (fault && fault.path.test(url.pathname)) {
          site.hits++;
          res
            .writeHead(fault.status ?? 200, {
              'Content-Type': fault.type,
              'Cache-Control': 'no-store',
              Vary: fault.vary ?? 'Origin',
            })
            .end(fault.body ?? contents);
          return;
        }
        res
          .writeHead(200, {
            'Content-Type': types[extname(file)] ?? 'application/octet-stream',
            'Cache-Control': 'no-store',
          })
          .end(contents);
      } catch {
        res.writeHead(404).end();
      }
    });
    try {
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Missing port');
      site.url = 'http://127.0.0.1:' + address.port + '/timer-beta/';
      await context.route(/^https:/, (route) => route.abort());
      await use(site);
    } finally {
      server.close();
      server.closeAllConnections();
    }
  },
});

async function install(page: Page, site: Site) {
  await page.goto(site.url);
  await ready(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
}

async function generate(page: Page) {
  return page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const worker = new Worker(Reflect.get(window, '__ukraWorkerUrl'));
        worker.onerror = (event) => {
          worker.terminate();
          reject(new Error(event.message || 'Worker failed to load'));
        };
        worker.onmessage = ({ data }) => {
          worker.terminate();
          if (data.ok && data.id === 42) resolve(data.scramble);
          else reject(new Error(data.error));
        };
        worker.postMessage({ id: 42, action: 'generate', type: '333' });
      }),
  );
}

const moves = /[RULFDB][2']?\s+[RULFDB]/;
test('a second static build can activate in another tab without losing the running solve or old lazy chunks', async ({
  context,
  page,
  previous: site,
}) => {
  await install(page, site);
  const peer = await context.newPage();
  await peer.goto(site.url);
  await ready(peer);
  await expect(peer).toHaveTitle('Previous');
  await start(page);
  site.root = resolve('dist');
  await peer.evaluate(async () => {
    await (await navigator.serviceWorker.ready).update();
  });
  await expect(peer.locator('.sw-update-toast-reload')).toBeEnabled();
  await expect(page.locator('.sw-update-toast-reload')).toBeDisabled();
  await peer.locator('.sw-update-toast-reload').click();
  await expect(peer).toHaveTitle('UkraTimer');
  await expect(page).toHaveTitle('Previous');
  await expect(page.locator('#timer-display')).toHaveAttribute('data-timer-state', 'running');
  await stop(page);
  await context.setOffline(true);
  // Both builds share this worker URL. Repair an evicted copy from the
  // retained release without a network or disturbing the older tab.
  await damage(peer, worker);
  expect(await generate(peer)).toMatch(moves);
  await configure(page, 'oll');
  await expect(page.locator('#trainer-cases-title')).toHaveText('OLL Previous');
  await page.keyboard.press('Escape');
  await page.locator('.sw-update-toast-reload').click();
  await expect(page).toHaveTitle('UkraTimer');
  await ready(page);
  await expect(page.locator('#solve-count')).toContainText('1/1');
  await configure(page, 'oll');
  await expect(page.locator('#trainer-cases-title')).toHaveText('OLL Trainer');
  expect(await generate(page)).toMatch(moves);
});

const worker = /\/scramble-worker\.js$/;
const html = '<!doctype html><title>unavailable</title>';
const entry = /\/index-[\w-]+\.js$/;
const lazy = /\/mount-[\w-]+\.js$/;
const faults: Record<string, Fault> = {
  'worker HTTP error': { path: worker, type: 'text/html', status: 503, body: html },
  'worker HTML': { path: worker, type: 'text/html', body: html },
  'entry HTML with script MIME': { path: entry, type: 'text/javascript', body: html },
  'wrong script MIME with correct bytes': { path: entry, type: 'text/html' },
  'empty dependency': { path: /\/cstimer-core\.js$/, type: 'text/javascript', body: '' },
  'wrong lazy module': { path: lazy, type: 'application/javascript', body: 'export default 42;' },
  'wrong shell': { path: /\/index\.html$/, type: 'text/html', body: html },
  // Correct bytes, but Cache.put must reject Vary: * on the final shell write.
  'uncacheable shell': { path: /\/index\.html$/, type: 'text/html', vary: '*' },
  'truncated CSS': { path: /\.css$/, type: 'text/css', body: 'body {' },
};

test('a failed first install publishes no assets and can be retried', async ({ page, site }) => {
  site.fault = faults['entry HTML with script MIME'];
  await page.goto(site.url + 'blank');
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.register('./sw.js');
    const installing = reg.installing;
    if (!installing || installing.state === 'redundant') return;
    await new Promise<void>((resolve) =>
      installing.addEventListener('statechange', () => {
        if (installing.state === 'redundant') resolve();
      }),
    );
  });
  expect(site.hits).toBe(1);
  expect(await page.evaluate(() => caches.keys())).toEqual([]);
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(false);
  site.fault = undefined;
  await install(page, site);
  expect(await generate(page)).toMatch(moves);
});

test('bad updates never reach the toast or Cache Storage and the same release can be retried', async ({
  page,
  previous: site,
  context,
}) => {
  await install(page, site);
  await page.locator('#btn-new-session').click();
  await expect(page.locator('#btn-session-select')).toContainText('Session 2');
  await configure(page);
  await page.locator('#trainer-cases-select-none').click();
  await page.locator('.trainer-case-option').last().click();
  await page.locator('#trainer-cases-save').click();
  await expect(page.locator('#trainer-cases-overlay')).toBeHidden();
  await ready(page);
  await start(page);
  await stop(page);
  const session = await page.locator('#session-select').inputValue();
  const original = await page.evaluate(() => caches.keys());
  site.root = resolve('dist');
  for (const [name, fault] of Object.entries(faults)) {
    await test.step(name, async () => {
      site.fault = fault;
      site.hits = 0;
      const result = await page.evaluate(async () => {
        const reg = await navigator.serviceWorker.ready;
        const active = reg.active;
        const state = await new Promise<string>((resolve, reject) => {
          reg.addEventListener(
            'updatefound',
            () => {
              const candidate = reg.installing!;
              candidate.addEventListener('statechange', () => {
                if (['redundant', 'installed'].includes(candidate.state)) resolve(candidate.state);
              });
            },
            { once: true },
          );
          reg.update().catch(reject);
        });
        return {
          state,
          unchanged: reg.active === active && navigator.serviceWorker.controller === active,
          waiting: !!reg.waiting,
        };
      });
      expect(result).toEqual({ state: 'redundant', unchanged: true, waiting: false });
      expect(site.hits).toBe(1);
      expect(await page.evaluate(() => caches.keys())).toEqual(original);
      await expect(page.locator('.sw-update-toast-reload')).toHaveCount(0);
    });
  }
  site.fault = undefined;
  await context.setOffline(true);
  await page.reload();
  await ready(page);
  await expect(page).toHaveTitle('Previous');
  expect(await generate(page)).toMatch(moves);
  await context.setOffline(false);
  await page.evaluate(async () => {
    await (await navigator.serviceWorker.ready).update();
  });
  await page.locator('.sw-update-toast-reload').click();
  await expect(page).toHaveTitle('UkraTimer');
  await ready(page);
  await expect(page.locator('#session-select')).toHaveValue(session);
  await expect(page.locator('#solve-count')).toContainText('1/1');
  await configure(page);
  await expect(page.locator('.trainer-case-input').last()).toBeChecked();
  await expect(page.locator('#trainer-cases-count')).toHaveText('1 of 493 selected');
  expect(await generate(page)).toMatch(moves);
});

async function damage(page: Page, path: RegExp, body?: string) {
  return page.evaluate(
    async ({ pattern, body }) => {
      const id = document.querySelector<HTMLMetaElement>('meta[name=ukra-build]')!.content;
      const cache = await caches.open('ukratimer-beta-app-v' + id);
      const key = (await cache.keys()).find((k) => new RegExp(pattern).test(k.url))!;
      if (body === undefined) await cache.delete(key);
      else
        await cache.put(key.url, new Response(body, { headers: { 'Content-Type': 'text/javascript' } }));
      return key.url;
    },
    { pattern: path.source, body },
  );
}

test('bad cache hits and misses repair once, ignore unrelated caches and survive offline', async ({
  page,
  site,
  context,
}) => {
  await install(page, site);
  const url = await damage(page, worker, html);
  site.fault = faults['worker HTML'];
  await expect(generate(page)).rejects.toThrow();
  expect(site.hits).toBe(1);
  site.fault = undefined;
  expect(await generate(page)).toMatch(moves);
  await damage(page, /\/cstimer-core\.js$/, 'throw new Error("old release")');
  expect(await generate(page)).toMatch(moves);
  await damage(page, lazy, 'export default 42');
  await damage(page, /\/index\.html$/, html);
  await damage(page, entry, html);
  await page.reload();
  await ready(page);
  await damage(page, worker);
  await page.evaluate(async (url) => {
    const cache = await caches.open('ukratimer-regular-app-vother');
    await cache.put(
      url,
      new Response('throw new Error("wrong app")', { headers: { 'Content-Type': 'text/javascript' } }),
    );
  }, url);
  site.fault = faults['worker HTML'];
  await expect(generate(page)).rejects.toThrow();
  expect(site.hits).toBe(2);
  site.fault = undefined;
  expect(await generate(page)).toMatch(moves);
  await configure(page);
  await context.setOffline(true);
  await page.reload();
  await ready(page);
  await configure(page);
  expect(await generate(page)).toMatch(moves);
  expect(await page.evaluate(() => caches.has('ukratimer-regular-app-vother'))).toBe(true);
});

test('an offline scramble failure offers one retry without reloading', async ({
  page,
  site,
  context,
}) => {
  await install(page, site);
  await damage(page, /\/cstimer-222\.js$/, html);
  await context.setOffline(true);
  const origin = await page.evaluate(() => performance.timeOrigin);
  await page.locator('#btn-scramble-type-desktop').click();
  await page.locator('[data-scramble-type="222"]:visible').first().click();
  const retry = page.locator('#scramble-text').getByRole('button', { name: 'Retry' });
  await expect(retry).toBeVisible();
  await context.setOffline(false);
  await retry.click();
  await expect(page.locator('#scramble-text')).toHaveText(moves);
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(origin);
});

test('an unavailable entry gives startup guidance until the next online load', async ({
  page,
  site,
  context,
}) => {
  await install(page, site);
  await damage(page, entry, html);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#scramble-text')).toContainText('Reconnect and reload');
  await context.setOffline(false);
  await page.reload();
  await expect(page.locator('#scramble-text')).toHaveText(moves);
});

test('the dev retirement worker releases a stale beta scope without reloading a solve', async ({
  site,
  page,
  request,
}) => {
  const dev = 'http://127.0.0.1:5173/timer-beta/';
  const retirement = await request.get(dev + 'sw.js?v=old');
  expect(retirement.headers()['cache-control']).toBe('no-store');
  await page.goto(site.url + 'blank');
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('./sw.js?v=old');
    await navigator.serviceWorker.ready;
  });
  await install(page, site);
  await start(page);
  site.fault = { path: /\/sw\.js$/, type: 'text/javascript', body: await retirement.text() };
  await page.evaluate(async () => {
    await (await navigator.serviceWorker.ready).update();
  });
  await page.waitForFunction(async () => !(await navigator.serviceWorker.getRegistration()));
  expect(await page.evaluate(() => caches.keys())).toContainEqual(
    expect.stringMatching(/^ukratimer-beta-app-v/),
  );
  await expect(page.locator('#timer-display')).toHaveAttribute('data-timer-state', 'running');
  await stop(page);
  await page.goto(dev);
  await expect(page.locator('meta[name=ukra-build]')).toHaveCount(0);
  expect(await generate(page)).toMatch(moves);
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();
});
