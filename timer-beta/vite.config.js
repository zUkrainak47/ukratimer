import { SCRAMBLE_TYPE_OPTIONS } from './src/domain/scrambles.ts';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { offlineBuild } from './scripts/offline.mjs';
export default defineConfig({
  base: '/timer-beta/',
  publicDir: false,
  plugins: [
    svelte(),
    {
      name: 'early-scramble-worker',
      // A port previously used for preview can still have a beta registration.
      // Let its next update retire it without reloading any open timer.
      configureServer(server) {
        server.middlewares.use('/timer-beta/sw.js', (_request, response) => {
          response.setHeader('Content-Type', 'text/javascript');
          response.setHeader('Cache-Control', 'no-store');
          response.end(`self.addEventListener('install', e => e.waitUntil(self.skipWaiting()));
self.addEventListener('activate', e => e.waitUntil(self.registration.unregister()));`);
        });
      },
      transformIndexHtml(html) {
        const types = SCRAMBLE_TYPE_OPTIONS.filter((o) => o.generator === 'worker').map((o) => o.id);
        return html.replace('__WORKER_TYPES__', JSON.stringify(types));
      },
    },
    offlineBuild(),
  ],
  server: { port: 5173, strictPort: true, headers: { 'Cache-Control': 'no-store' } },
  preview: { port: 4173, strictPort: true },
  build: { assetsInlineLimit: 0, target: 'es2022' },
});
