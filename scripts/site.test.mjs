import assert from 'node:assert/strict';
import test from 'node:test';
import { readSite, validate } from './site.mjs';

// Mutate disposable snapshots, leaving the verified output untouched for upload.
const site = readSite();
function corrupt(name, value) {
  const copy = new Map(site);
  if (value === undefined) copy.delete(name);
  else copy.set(name, Buffer.from(value));
  return () => validate(copy);
}

test('rejects missing routes and changes to regular assets', () => {
  assert.throws(corrupt('timer/index.html'), /Missing timer/);
  assert.throws(corrupt('js/cstimer-trainer-metadata.mjs', 'changed'), /Missing or changed js/);
});

test('rejects incomplete beta builds and mismatched releases', () => {
  const entry = 'timer-beta/index.html';
  const html = site.get(entry).toString();
  const worker = [...site.keys()].find((name) => name.endsWith('/cstimer-core.js'));
  const lazy = [...site.keys()].find((name) => name.startsWith('timer-beta/assets/mount-'));
  assert.throws(corrupt(entry, site.get('index.html')), /Missing beta build ID/);
  const different = html.replace(/(?<=ukra-build" content=")./, (c) => (c === '0' ? '1' : '0'));
  assert.throws(corrupt(entry, different), /shell build ID/);
  assert.throws(corrupt(worker), /Missing or changed .*cstimer-core/);
  assert.throws(corrupt(lazy), /complete precache/);
  assert.throws(corrupt('timer-beta/assets/stale-12345678.js', 'old'), /complete precache/);
});

test('rejects unresolved placeholders and broken references', () => {
  const css = [...site.keys()].find(
    (name) => name.startsWith('timer-beta/assets/') && name.endsWith('.css'),
  );
  const js = [...site.keys()].find(
    (name) => name.startsWith('timer-beta/assets/index-') && name.endsWith('.js'),
  );
  assert.throws(corrupt(js, '__WORKER_TYPES__'), /placeholder/);
  assert.throws(corrupt(css, 'a{background:url(missing.svg)}'), /references missing/);
  assert.throws(corrupt(js, "import('./gone.js')"), /references missing/);
});

test('rejects development, backend, metadata and nested build paths', () => {
  for (const name of [
    '.env',
    'auth-worker/index.js',
    'battle-server/server.js',
    'resources/.DS_Store',
    'timer-beta/src/app.ts',
    'timer-beta/dist/index.html',
    'timer-beta/assets/test.js',
  ]) {
    assert.throws(corrupt(name, 'unexpected'), /Unexpected public file/);
  }
});
