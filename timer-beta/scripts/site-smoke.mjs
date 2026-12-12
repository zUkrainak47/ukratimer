import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { chromium } from '@playwright/test';
import { configure, expect } from '../e2e/flows.ts';
import { readSite } from '../../scripts/site.mjs';

const site = readSite();
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};
const server = createServer((request, response) => {
  const { pathname } = new URL(request.url, 'http://localhost');
  const name = pathname.slice(1) + (pathname.endsWith('/') ? 'index.html' : '');
  if (!site.has(name)) return response.writeHead(404).end();
  response
    .writeHead(200, {
      'Content-Type': types[extname(name)] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
      Vary: 'Origin',
    })
    .end(site.get(name));
});

async function controlled(page, path) {
  await page.waitForFunction(
    (path) => {
      const worker = navigator.serviceWorker.controller;
      return worker?.state === 'activated' && new URL(worker.scriptURL).pathname === path;
    },
    path,
    { timeout: 15000 },
  );
}

async function scramble(page) {
  await expect(page.locator('#scramble-text:not(.loading)')).toHaveText(/[RULFDB][2']?\s+[RULFDB]/, {
    timeout: 15000,
  });
}

async function smoke(browser, origin) {
  const context = await browser.newContext({ baseURL: origin, viewport: { width: 1440, height: 900 } });
  const errors = [];
  context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)));
  context.on('response', (response) => {
    if (response.url().startsWith(origin + '/') && response.status() >= 400) errors.push(response.url());
  });
  await context.route(/^https:/, (route) => route.abort());
  const regular = await context.newPage();
  // PLL is local. The regular default generator requires cubing.net or unpkg.
  await regular.addInitScript(() => localStorage.setItem('cubetimer_scrambleType', '"pll"'));
  await regular.goto('/');
  await scramble(regular);
  await expect(regular.locator('#btn-scramble-type-desktop')).toHaveText('PLL');
  await controlled(regular, '/sw.js');
  const sibling = await context.newPage();
  for (const [path, title] of [
    ['/home/', 'UkraTimer Home'],
    ['/privacy.html', 'Privacy Policy | UkraTimer'],
    ['/terms.html', 'Terms of Service | UkraTimer'],
  ]) {
    await sibling.goto(path);
    await expect(sibling).toHaveTitle(title);
  }
  await sibling.goto('/timer/');
  await expect(sibling).toHaveURL(origin + '/');
  await scramble(sibling);
  await sibling.close();

  const session = await regular.evaluate(async () => {
    const cache = await caches.open('ukratimer-user-assets-v1');
    await cache.put('/cached-assets/theme-background-upload-test', new Response('synthetic'));
    return localStorage.getItem('cubetimer_activeSessionId');
  });
  assert(session);
  const beta = await context.newPage();
  const worker = beta.waitForEvent('worker', {
    predicate: (w) => /\/timer-beta\/workers\/[a-f0-9]{20}\/scramble-worker\.js$/.test(w.url()),
    timeout: 15000,
  });
  await beta.goto('/timer-beta/');
  await scramble(beta);
  await expect(beta.locator('#btn-scramble-type-desktop')).toHaveText('PLL');
  await beta.locator('#btn-scramble-type-desktop').click();
  await Promise.all([beta.locator('[data-scramble-type="333"]:visible').first().click(), worker]);
  await expect(beta.locator('#btn-scramble-type-desktop')).toHaveText('3x3x3');
  await scramble(beta);
  await controlled(beta, '/timer-beta/sw.js');
  await controlled(regular, '/sw.js');
  const scopes = await beta.evaluate(async () =>
    (await navigator.serviceWorker.getRegistrations()).map((reg) => new URL(reg.scope).pathname).sort(),
  );
  assert.deepEqual(scopes, ['/', '/timer-beta/']);
  assert.equal(await beta.evaluate(() => localStorage.getItem('cubetimer_activeSessionId')), session);
  const caches = await beta.evaluate(() => window.caches.keys());
  assert(caches.some((name) => name.startsWith('ukratimer-regular-app-v')));
  const id = await beta.locator('meta[name="ukra-build"]').getAttribute('content');
  assert(caches.includes('ukratimer-beta-app-v' + id));

  await context.setOffline(true);
  assert((await beta.reload()).fromServiceWorker());
  await scramble(beta);
  assert.equal(
    await beta.evaluate(async () => (await fetch('/cached-assets/theme-background-upload-test')).text()),
    'synthetic',
  );
  const lazy = beta.waitForResponse(
    (response) => /\/timer-beta\/assets\/mount-[\w-]+\.js$/.test(response.url()),
    { timeout: 10000 },
  );
  await Promise.all([
    configure(beta, 'zbll'),
    lazy.then((response) => assert(response.fromServiceWorker())),
  ]);
  await beta.locator('#trainer-cases-select-none').click();
  await expect(beta.locator('#trainer-cases-save')).toBeDisabled();
  await beta.locator('.trainer-case-option').first().click();
  await expect(beta.locator('#trainer-cases-save')).toBeEnabled();
  assert.deepEqual(errors, []);
  console.log(`Combined site passed, scopes ${scopes.join(', ')}, offline beta ${id}`);
}

let browser;
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  // Also prevent worker-initiated external fetches from depending on public DNS.
  browser = await chromium.launch({
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  });
  await smoke(browser, 'http://127.0.0.1:' + server.address().port);
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
}
