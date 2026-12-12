import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { once } from 'node:events';
import { build } from 'vite';
import { test, expect, ready, start, stop, configure } from './flows.ts';

test('a second static build can activate in another tab without losing the running solve or old lazy chunks', async ({
  context,
  page,
}) => {
  const previous = await mkdtemp(join(tmpdir(), 'ukra-previous-'));
  let root = previous;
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
    const file = resolve(root, url.pathname.slice('/timer-beta/'.length) || 'index.html');
    if (!url.pathname.startsWith('/timer-beta/') || !file.startsWith(root + sep)) {
      res.writeHead(404).end();
      return;
    }
    try {
      const contents = await readFile(file);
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
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing port');
    const url = 'http://127.0.0.1:' + address.port + '/timer-beta/';
    await context.route(/^https:/, (route) => route.abort());
    await page.goto(url);
    await ready(page);
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    const peer = await context.newPage();
    await peer.goto(url);
    await ready(peer);
    await expect(peer).toHaveTitle('Previous');
    await start(page);
    root = resolve('dist');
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
    await configure(page, 'oll');
    await expect(page.locator('#trainer-cases-title')).toHaveText('OLL Previous');
    await page.keyboard.press('Escape');
    await page.locator('.sw-update-toast-reload').click();
    await expect(page).toHaveTitle('UkraTimer');
    await ready(page);
    await expect(page.locator('#solve-count')).toContainText('1/1');
    await configure(page, 'oll');
    await expect(page.locator('#trainer-cases-title')).toHaveText('OLL Trainer');
  } finally {
    server.close();
    server.closeAllConnections();
    await rm(previous, { recursive: true, force: true });
  }
});
