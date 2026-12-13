const APP_CACHE_NAME = 'ukratimer-beta-app-v__BUILD__';
const RUNTIME_CACHE_NAME = 'ukratimer-beta-runtime-v__BUILD__';
const OWN_APP_CACHE_PREFIX = 'ukratimer-beta-app-v';
const OWN_RUNTIME_CACHE_PREFIX = 'ukratimer-beta-runtime-v';
const USER_ASSET_CACHE_NAME = 'ukratimer-user-assets-v1';
const LOCAL_BACKGROUND_UPLOAD_PATH_PREFIX = '/cached-assets/theme-background-upload-';
const LEGACY_BACKGROUND_UPLOAD_PATH_PREFIX = './cached-assets/theme-background-upload-';

const ASSETS = new Map((/* precache */ []).map(([path, hash]) => [resolveLocalUrl(path), hash]));
const SHELL = resolveLocalUrl('./index.html');
const DIGEST_HEADER = 'X-Ukra-SHA256';
// Module and font requests can send Origin even though the precache fetch didn't.
const MATCH = { ignoreVary: true };

function resolveLocalUrl(path) {
    return new URL(path, self.location).toString();
}

function isCacheableResponse(response) {
    return Boolean(response) && (response.ok || response.type === 'opaque');
}

function validHeaders(url, response) {
    if (response.status !== 200 || response.redirected || (response.url && response.url !== url)) return false;
    const type = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
    const path = new URL(url).pathname;
    if (/\.m?js$/.test(path)) return type === 'text/javascript' || type === 'application/javascript';
    if (path.endsWith('.css')) return type === 'text/css';
    if (path.endsWith('.html')) return type === 'text/html';
    return type !== 'text/html';
}

async function matchesDigest(response, expected) {
    const bytes = await response.clone().arrayBuffer();
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return btoa(String.fromCharCode(...new Uint8Array(hash))) === expected;
}

async function download(url, hash) {
    // Don't seed the HTTP cache either. An older controller may still use it.
    const response = await fetch(url, { cache: 'no-store', redirect: 'error' });
    if (!validHeaders(url, response) || !await matchesDigest(response, hash)) {
        throw new Error(`Invalid beta asset: ${url}`);
    }
    return response;
}

function storeAsset(cache, url, response, hash = ASSETS.get(url)) {
    // Cache-only metadata for a future controller serving an older tab. Keep
    // the original response URL (especially for relative importScripts).
    const key = new Request(url, { headers: { [DIGEST_HEADER]: hash } });
    return cache.put(key, response);
}

// A rejected install must finish its outstanding work before a retry starts
// or a failed candidate cache is removed.
async function settleBatch(tasks) {
    const results = await Promise.allSettled(tasks);
    const failure = results.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
    return results.map(result => result.value);
}

async function installRelease() {
    // Even a temporary cache is visible to older workers using caches.match.
    // Validate the entire release in memory before publishing any response.
    const assets = new Map(await settleBatch(Array.from(ASSETS, async ([url, hash]) =>
        [url, await download(url, hash)])));
    const shell = assets.get(SHELL);
    assets.delete(SHELL);
    const existing = await caches.has(APP_CACHE_NAME);
    const cache = await caches.open(APP_CACHE_NAME);
    try {
        // Publish the shell last. Never delete an existing rollback target.
        await settleBatch(Array.from(assets, ([url, response]) => storeAsset(cache, url, response)));
        await storeAsset(cache, SHELL, shell);
    } catch (error) {
        if (!existing) await caches.delete(APP_CACHE_NAME);
        throw error;
    }
}

async function validCached(url, response, hash, retained = false) {
    if (!response || !validHeaders(url, response)) return false;
    // Recheck execution-critical files at load, never per scramble or input.
    const critical = /\.(?:m?js|html|css)$/.test(new URL(url).pathname);
    if (!critical && !retained) return true;
    try {
        if (hash) return await matchesDigest(response, hash);
        if (!critical) return true;
        // Pre-integrity releases have no digest. Reject obvious error pages.
        const text = (await response.clone().text()).trimStart();
        return text.length > 0 && !text.startsWith('<');
    } catch {
        return false;
    }
}

function canUseRetainedAsset(url) {
    const base = resolveLocalUrl('./');
    if (!url.startsWith(base)) return false;
    const path = url.slice(base.length);
    return /^assets\/[-\w]+-[-\w]{8}\.\w+$/.test(path)
        || /^workers\/[a-f0-9]{20}\/[-\w]+\.js$/.test(path)
        // The pre-Vite client versioned scripts and styles, but left fonts
        // and icons unversioned. Only consult beta app caches for these.
        || /^(?:(?:js|css)\/[\w./-]+|manifest\.webmanifest)\?v=[\w-]+$/.test(path)
        || /^resources\/(?:fonts\/[-\w]+\.woff2|[-\w]+\.(?:svg|png))$/.test(path);
}

async function replacement(url, cache, hash) {
    let response;
    const names = canUseRetainedAsset(url) ? await caches.keys() : [];
    for (const name of names.reverse()) {
        if (name === APP_CACHE_NAME || !name.startsWith(OWN_APP_CACHE_PREFIX)) continue;
        const older = await caches.open(name);
        const [shell] = await older.keys(SHELL, MATCH);
        if (!shell) continue;
        const [key] = await older.keys(url, MATCH);
        if (!key) continue;
        const digest = key.headers.get(DIGEST_HEADER);
        if (!digest && shell.headers.has(DIGEST_HEADER)) continue;
        // Pin an older tab's digest when known. Never promote legacy bytes
        // into the active cache without checking the active manifest.
        if (!hash && digest) {
            hash = digest;
            cache = older;
        }
        const candidate = await older.match(key, MATCH);
        if (await validCached(url, candidate, hash, true)) {
            if (older === cache || !hash) return candidate;
            response = candidate;
            break;
        }
    }

    // One network attempt per request. A failed repair stays retryable.
    if (!hash) {
        // An older version may have no surviving digest. Never cache guesses.
        const legacy = await fetch(url, { cache: 'no-store', redirect: 'error' });
        if (await validCached(url, legacy, null, true)) return legacy;
        throw new Error(`Unavailable beta asset: ${url}`);
    }
    response ??= await download(url, hash);
    try {
        await storeAsset(cache, url, response.clone(), hash);
    } catch (error) {
        console.warn('Unable to retain repaired beta asset', error);
    }
    return response;
}

async function cacheFirst(request) {
    const { url } = request;
    const hash = ASSETS.get(url);
    if (!hash) return canUseRetainedAsset(url) ? replacement(url) : fetch(request);
    const cache = await caches.open(APP_CACHE_NAME);
    const cached = await cache.match(url, MATCH);
    if (await validCached(url, cached, hash)) return cached;
    return replacement(url, cache, hash);
}

async function installedNavigation() {
    try {
        return await cacheFirst({ url: SHELL });
    } catch {
        return new Response('UkraTimer could not load. Reconnect and reload. If this continues, finish saving in other timer tabs, close them and reopen the timer online.', {
            status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
    }
}

async function staleWhileRevalidate(request, cacheName) {
    const cached = await caches.match(request);

    const networkPromise = fetch(request)
        .then(async (response) => {
            if (isCacheableResponse(response)) {
                const cache = await caches.open(cacheName);
                await cache.put(request, response.clone());
            }
            return response;
        })
        .catch(() => null);

    if (cached) {
        void networkPromise;
        return cached;
    }

    const response = await networkPromise;
    if (response) return response;

    throw new Error(`Unable to satisfy request for ${request.url}`);
}

async function serveCachedUpload(request) {
    return (
        await caches.match(request)
        || new Response('', { status: 404, statusText: 'Not Found' })
    );
}

self.addEventListener('install', (event) => {
    event.waitUntil(installRelease());
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const cacheNames = await caches.keys();
        // Another window may still run an older build after this window reloads.
        // Retain its lazy modules until a later activation with no other windows.
        const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        const keepOlderAppAssets = windows.length > 1;
        await Promise.all(
            cacheNames
                // Legacy unscoped caches can contain assets from both apps.
                .filter((name) => name.startsWith(OWN_APP_CACHE_PREFIX) || name.startsWith(OWN_RUNTIME_CACHE_PREFIX))
                .filter((name) => name !== APP_CACHE_NAME && name !== RUNTIME_CACHE_NAME)
                .filter(() => !keepOlderAppAssets)
                .map((name) => caches.delete(name)),
        );
        await self.clients.claim();
    })());
});

self.addEventListener('message', (event) => {
    if (event.data?.type === 'GET_BUILD_ID') {
        event.ports?.[0]?.postMessage({ buildId: APP_CACHE_NAME.slice(OWN_APP_CACHE_PREFIX.length) });
        return;
    }
    if (event.data?.type === 'SKIP_WAITING') {
        void self.skipWaiting();
    }
});

self.addEventListener('fetch', (event) => {
    const { request } = event;
    if (request.method !== 'GET') return;

    const url = new URL(request.url);

    if (request.mode === 'navigate') {
        event.respondWith(installedNavigation());
        return;
    }

    if (request.url.startsWith(resolveLocalUrl(LOCAL_BACKGROUND_UPLOAD_PATH_PREFIX))
        || request.url.startsWith(resolveLocalUrl(LEGACY_BACKGROUND_UPLOAD_PATH_PREFIX))) {
        event.respondWith(serveCachedUpload(request));
        return;
    }

    if (url.origin === self.location.origin) {
        event.respondWith(cacheFirst(request));
        return;
    }

    if (request.destination === 'image') {
        event.respondWith(staleWhileRevalidate(request, USER_ASSET_CACHE_NAME));
    }
});
