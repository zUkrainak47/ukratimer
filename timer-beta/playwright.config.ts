import { defineConfig } from '@playwright/test';
const baseURL = 'http://127.0.0.1:4173/timer-beta/';
const devURL = 'http://127.0.0.1:5173/timer-beta/';
export default defineConfig({
  testDir: 'e2e',
  timeout: 30000,
  expect: { timeout: 6000 },
  workers: 3,
  use: {
    baseURL,
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    trace: 'retain-on-failure',
    viewport: { width: 1440, height: 900 },
  },
  projects: [
    { name: 'built' },
    { name: 'dev', testMatch: '**/trainer.spec.ts', use: { baseURL: devURL } },
  ],
  webServer: [
    { command: 'npm run preview -- --host 127.0.0.1', url: baseURL },
    { command: 'npm run dev -- --host 127.0.0.1', url: devURL },
  ],
});
