import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { renderWorker } from '../timer-beta/scripts/offline.mjs';

const root = resolve(import.meta.dirname, '..');
const output = join(root, '_site');
const beta = 'timer-beta/';
const dist = join(root, beta, 'dist');
const regular = readFileSync(join(root, 'scripts/public-files.txt'), 'utf8').trim().split(/\r?\n/);
const tracked = new Set(
  execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0'),
);

function source(name) {
  assert(tracked.has(name), `Expected a tracked public file: ${name}`);
  let path = root;
  for (const part of name.split('/')) {
    path = join(path, part);
    assert(!lstatSync(path).isSymbolicLink(), `Unexpected link: ${name}`);
  }
  return readFileSync(path);
}

// Keep URL paths case-sensitive even on a case-insensitive checkout.
function files(dir, prefix = '', result = new Map()) {
  assert(lstatSync(dir).isDirectory(), `Expected a real directory: ${dir}`);
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    const name = prefix + entry.name;
    if (entry.isDirectory()) files(path, name + '/', result);
    else {
      assert(entry.isFile() && lstatSync(path).nlink === 1, `Unexpected link or special file: ${name}`);
      result.set(name, readFileSync(path));
    }
  }
  return result;
}

function checkReferences(site) {
  function check(from, ref) {
    const url = new URL(ref, 'https://ukratimer.com/' + from);
    if (url.origin !== 'https://ukratimer.com') return;
    const name = url.pathname.slice(1) + (url.pathname.endsWith('/') ? 'index.html' : '');
    assert(site.has(name), `${from} references missing ${ref}`);
  }

  for (const [name, data] of site) {
    if (!/\.(?:html|css|m?js|webmanifest)$/.test(name)) continue;
    const text = data.toString();
    assert(!/__BUILD__|__WORKER_TYPES__|\/\* precache \*\//.test(text), `Build placeholder in ${name}`);
    if (name.endsWith('.html')) {
      for (const [, ref] of text.matchAll(/\b(?:src|href)=["']([^"']+)["']/gi)) check(name, ref);
    } else if (name.endsWith('.css')) {
      for (const [, ref] of text.matchAll(/url\(\s*["']?([^"')\s]+)/g)) check(name, ref);
    } else if (name.endsWith('.webmanifest')) {
      const manifest = JSON.parse(text);
      assert.equal(manifest.start_url, './');
      assert.equal(manifest.scope, './');
      assert(manifest.icons.length > 0);
      for (const icon of manifest.icons) check(name, icon.src);
    } else {
      // Static module specifiers, literal dynamic imports and the regular worker registration.
      for (const [, ref] of text.matchAll(
        /(?:\bfrom|\bimport\s*\(?|new URL\()\s*["']([./][^"']+\.m?js(?:\?[^"']*)?)["']/g,
      )) {
        check(name, ref);
      }
    }
  }
  const paths = site
    .get('sw.js')
    .toString()
    .match(/const LOCAL_PRECACHE_PATHS = \[([^\]]+)\]/)?.[1];
  assert(paths, 'Missing regular precache');
  const refs = Array.from(paths.matchAll(/['"]([^'"]+)['"]/g), (m) => m[1]);
  assert(refs.includes('./index.html'), 'Missing regular shell');
  for (const ref of refs) check('sw.js', ref);
}

export function validate(site) {
  for (const name of [
    'CNAME',
    'index.html',
    'sw.js',
    'manifest.webmanifest',
    'privacy.html',
    'terms.html',
    'timer/index.html',
    'home/index.html',
    'timer-beta/index.html',
    'timer-beta/sw.js',
  ]) {
    assert(site.has(name), `Missing ${name}`);
  }
  const html = site.get(beta + 'index.html').toString();
  const id = html.match(/<meta name="ukra-build" content="([a-f0-9]{20})">/)?.[1];
  assert(id, 'Missing beta build ID');
  for (const ext of ['js', 'css']) {
    assert(
      new RegExp(`(?:src|href)="/timer-beta/assets/[\\w-]+-[\\w-]{8}\\.${ext}"`).test(html),
      `Missing hashed beta ${ext} entry`,
    );
  }
  const workers = html.match(
    /window\.__ukraWorkerUrl = '(workers\/[a-f0-9]{20}\/)scramble-worker\.js'/,
  )?.[1];
  assert(workers, 'Missing hashed worker path');

  const expected = new Set(regular);
  function unchanged(name, src) {
    assert(site.get(name)?.equals(source(src)), `Missing or changed ${name}`);
    expected.add(name);
  }
  for (const name of regular) unchanged(name, name);
  expected.add(beta + 'index.html');
  expected.add(beta + 'sw.js');
  unchanged(beta + 'manifest.webmanifest', beta + 'manifest.webmanifest');
  for (const { src } of JSON.parse(site.get(beta + 'manifest.webmanifest')).icons) {
    assert(/^resources\/[\w-]+\.(?:png|svg)$/.test(src));
    unchanged(beta + src, beta + src);
  }
  const script = 'js/scramblers/scramble-worker.js';
  unchanged(beta + workers + 'scramble-worker.js', beta + script);
  for (const [, chunk] of source(beta + script)
    .toString()
    .matchAll(/['"](cstimer-[\w-]+\.js)['"]/g)) {
    unchanged(beta + workers + chunk, beta + 'js/scramblers/' + chunk);
  }
  for (const [name, data] of site) {
    assert(data.length, `Empty file: ${name}`);
    assert(
      expected.has(name) || /^timer-beta\/assets\/[\w-]+-[\w-]{8}\.(?:js|css|svg|png|woff2)$/.test(name),
      `Unexpected public file: ${name}`,
    );
  }
  const precache = [...site.keys()]
    .filter((name) => name.startsWith(beta) && name !== beta + 'sw.js')
    .map((name) => './' + name.slice(beta.length))
    .sort();
  assert(
    site.get(beta + 'sw.js').toString() === renderWorker(id, precache),
    'Beta worker does not match the shell build ID, template or complete precache',
  );
  checkReferences(site);
}

export function readSite() {
  const site = files(output);
  validate(site);
  const built = files(dist, beta);
  assert.equal(site.size, regular.length + built.size, 'Staging and build inventories differ');
  for (const [name, data] of built) {
    assert(site.get(name)?.equals(data), `Staged file differs from dist: ${name}`);
  }
  return site;
}

if (import.meta.main) {
  // Fixed sibling of the application directories. Never accept a caller-supplied removal path.
  assert(!lstatSync(output, { throwIfNoEntry: false })?.isSymbolicLink(), 'Refusing linked _site');
  rmSync(output, { recursive: true, force: true });
  const site = files(dist, beta);
  for (const name of regular) site.set(name, source(name));
  validate(site);
  for (const [name, data] of site) {
    const path = join(output, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, data, { flag: 'wx' });
  }
  console.log(
    `Validated ${readSite().size} files in _site including ${site.size - regular.length} beta files`,
  );
}
