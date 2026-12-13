import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, statSync, copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { URL } from 'node:url';

function files(dir) {
  return readdirSync(dir, { recursive: true })
    .filter((name) => !name.startsWith('.') && statSync(join(dir, name)).isFile())
    .sort();
}
function digest(dir, names) {
  const hash = createHash('sha256');
  for (const name of names) hash.update(name).update(readFileSync(join(dir, name)));
  return hash.digest('hex').slice(0, 20);
}

// The site validator renders from dist. Vite can also build to a temporary directory.
export function renderWorker(
  build,
  paths,
  readAsset = (path) => readFileSync(join(import.meta.dirname, '../dist', path)),
) {
  const assets = paths.map((path) => {
    let bytes;
    try {
      bytes = readAsset(path);
    } catch (cause) {
      throw new Error(`Cannot generate complete precache for ${path}`, { cause });
    }
    if (!bytes.length) throw new Error(`Empty beta asset: ${path}`);
    return [path, createHash('sha256').update(bytes).digest('base64')];
  });
  return readFileSync(new URL('../sw.js', import.meta.url), 'utf8')
    .replaceAll('__BUILD__', build)
    .replace('/* precache */ []', JSON.stringify(assets));
}

export function offlineBuild() {
  const source = 'js/scramblers';
  return {
    name: 'ukratimer-offline',
    apply: 'build',
    writeBundle({ dir }) {
      // Keep classic worker chunks together so relative importScripts cannot cross builds.
      const scripts = files(source);
      const folder = 'workers/' + digest(source, scripts);
      mkdirSync(join(dir, folder), { recursive: true });
      for (const name of scripts) copyFileSync(join(source, name), join(dir, folder, name));
      // Keep the installed manifest URL and its relative scope stable.
      mkdirSync(join(dir, 'resources'), { recursive: true });
      const manifest = JSON.parse(readFileSync('manifest.webmanifest', 'utf8'));
      const icons = new Set(manifest.icons.map((icon) => icon.src));
      for (const name of ['manifest.webmanifest', ...icons]) copyFileSync(name, join(dir, name));
      const names = files(dir).filter((name) => name !== 'sw.js');
      const id = createHash('sha256')
        .update(digest(dir, names))
        .update(renderWorker('', []))
        .digest('hex')
        .slice(0, 20);
      const entry = join(dir, 'index.html');
      const html = readFileSync(entry, 'utf8')
        .replace('js/scramblers/scramble-worker.js', folder + '/scramble-worker.js')
        .replace('<head>', `<head><meta name="ukra-build" content="${id}">`);
      if (
        !html.includes(folder + '/scramble-worker.js') ||
        !html.includes(id) ||
        html.includes('__WORKER_TYPES__')
      )
        throw new Error('Incomplete beta shell');
      writeFileSync(entry, html);
      writeFileSync(
        join(dir, 'sw.js'),
        renderWorker(
          id,
          names.map((name) => './' + name.replaceAll('\\', '/')),
          (path) => readFileSync(join(dir, path)),
        ),
      );
    },
  };
}
