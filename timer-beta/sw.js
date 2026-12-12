const APP_CACHE_NAME = 'ukratimer-beta-app-v2026121203';
const RUNTIME_CACHE_NAME = 'ukratimer-beta-runtime-v2026121203';
const OWN_APP_CACHE_PREFIX = 'ukratimer-beta-app-v';
const OWN_RUNTIME_CACHE_PREFIX = 'ukratimer-beta-runtime-v';
const USER_ASSET_CACHE_NAME = 'ukratimer-user-assets-v1';
const LOCAL_BACKGROUND_UPLOAD_PATH_PREFIX = '/cached-assets/theme-background-upload-';
const LEGACY_BACKGROUND_UPLOAD_PATH_PREFIX = './cached-assets/theme-background-upload-';

const LOCAL_PRECACHE_PATHS = [
    './',
    './index.html',
    './manifest.webmanifest?v=2026121203',
    './css/fonts.css?v=2026121203',
    './css/variables.css?v=2026121203',
    './css/base.css?v=2026121203',
    './css/layout.css?v=2026121203',
    './css/scramble.css?v=2026121203',
    './css/timer.css?v=2026121203',
    './css/stats.css?v=2026121203',
    './css/cube.css?v=2026121203',
    './css/graph.css?v=2026121203',
    './css/modal.css?v=2026121203',
    './css/battle.css?v=2026121203',
    './css/settings.css?v=2026121203',
    './js/app.js?v=2026121203',
    './js/timer.js?v=2026121203',
    './js/scramble.js?v=2026121203',
    './js/scramble-type.mjs?v=2026121203',
    './js/scramblers/scramble-worker.js?v=2026121203',
    './js/scramblers/cstimer-core.js?v=2026121203',
    './js/scramblers/cstimer-333.js?v=2026121203',
    './js/scramblers/cstimer-222.js?v=2026121203',
    './js/scramblers/cstimer-444.js?v=2026121203',
    './js/scramblers/cstimer-bigcubes.js?v=2026121203',
    './js/scramblers/cstimer-pyram.js?v=2026121203',
    './js/scramblers/cstimer-skewb.js?v=2026121203',
    './js/scramblers/cstimer-sq1.js?v=2026121203',
    './js/scramblers/cstimer-util.js?v=2026121203',
    './js/scramblers/cstimer-fto.js?v=2026121203',
    './js/pll-cases.js?v=2026121203',
    './js/oll-cases.js?v=2026121203',
    './js/trainer-case-ids.js?v=2026121203',
    './js/trainer-case-picker.js?v=2026121203',
    './js/trainer-case-svg.js?v=2026121203',
    './js/cstimer-trainer-cases.js?v=2026121203',
    './js/worker-trainer-cases.js?v=2026121203',
    './js/subset-scramblers.js?v=2026121203',
    './js/session.js?v=2026121203',
    './js/setting-scopes.js?v=2026121203',
    './js/settings.js?v=2026121203',
    './js/stats.js?v=2026121203',
    './js/modal.js?v=2026121203',
    './js/time-entry.js?v=2026121203',
    './js/crypto-aes128.js?v=2026121203',
    './js/hardware-stackmat.js?v=2026121203',
    './js/hardware-bluetooth-timer.js?v=2026121203',
    './js/cube-display.js?v=2026121203',
    './js/graph.js?v=2026121203',
    './js/utils.js?v=2026121203',
    './js/storage-kv.js?v=2026121203',
    './js/storage.js?v=2026121203',
    './js/cstimer-trainer-metadata.mjs?v=2026121203',
    './js/db.js?v=2026121203',
    './js/distribution.js?v=2026121203',
    './js/daily-streak-modal.js?v=2026121203',
    './js/battle.js?v=2026121203',
    './js/streaks.js?v=2026121203',
    './js/google-drive-sync.js?v=2026121203',
    './js/changelog.js?v=2026121203',
    './resources/comment.svg',
    './resources/comment-off.svg',
    './resources/calendar-date.svg',
    './resources/calendar-date-off.svg',
    './resources/clock.svg',
    './resources/legend.svg',
    './resources/hashtag.svg',
    './resources/hashtag-full.svg',
    './resources/settings.svg',
    './resources/distribution.svg',
    './resources/distribution-cumulative.svg',
    './resources/distribution-normal.svg',
    './resources/fullscreen.svg',
    './resources/restore.svg',
    './resources/circle.svg',
    './resources/compress.svg',
    './resources/expand.svg',
    './resources/trending-down.svg',
    './resources/trash.svg',
    './resources/search.svg',
    './resources/camera-video.svg',
    './resources/camera-video-off.svg',
    './resources/top-right.svg',
    './resources/pwa-icon.svg',
    './resources/pwa-icon-192.png',
    './resources/pwa-icon-512.png',
    './resources/pwa-icon-180.png',
    './resources/fonts/L0x5DF4xlVMF-BfR8bXMIjhFq3-cXbKDO1w.woff2',
    './resources/fonts/L0x5DF4xlVMF-BfR8bXMIjhGq3-cXbKDO1w.woff2',
    './resources/fonts/L0x5DF4xlVMF-BfR8bXMIjhLq3-cXbKD.woff2',
    './resources/fonts/L0x5DF4xlVMF-BfR8bXMIjhPq3-cXbKDO1w.woff2',
    './resources/fonts/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa0ZL7W0Q5n-wU.woff2',
    './resources/fonts/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1ZL7W0Q5nw.woff2',
    './resources/fonts/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa25L7W0Q5n-wU.woff2',
    './resources/fonts/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa2JL7W0Q5n-wU.woff2',
    './resources/fonts/tDbv2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKwBNntkaToggR7BYRbKPx3cwgknk-6nFg.woff2',
    './resources/fonts/tDbv2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKwBNntkaToggR7BYRbKPx7cwgknk-6nFg.woff2',
    './resources/fonts/tDbv2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKwBNntkaToggR7BYRbKPxDcwgknk-4.woff2',
    './resources/fonts/tDbv2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKwBNntkaToggR7BYRbKPxTcwgknk-6nFg.woff2',
];

function resolveLocalUrl(path) {
    return new URL(path, self.location).toString();
}

function isCacheableResponse(response) {
    return Boolean(response) && (response.ok || response.type === 'opaque');
}

async function addLocalAssetsToCache(cache) {
    await cache.addAll(LOCAL_PRECACHE_PATHS);
}

async function networkFirstNavigation(request) {
    const cache = await caches.open(APP_CACHE_NAME);

    try {
        const response = await fetch(request);
        if (isCacheableResponse(response)) {
            await cache.put(request, response.clone());
        }
        return response;
    } catch (error) {
        return (
            await cache.match(request)
            || await cache.match(resolveLocalUrl('./'))
            || await cache.match(resolveLocalUrl('./index.html'))
            || await caches.match(request)
        );
    }
}

async function cacheFirst(request, cacheName) {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(request) || await caches.match(request);
    if (cached) {
        return cached;
    }

    const response = await fetch(request);
    if (isCacheableResponse(response)) {
        await cache.put(request, response.clone());
    }
    return response;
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
    event.waitUntil((async () => {
        const cache = await caches.open(APP_CACHE_NAME);
        await addLocalAssetsToCache(cache);
    })());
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
        event.respondWith(networkFirstNavigation(request));
        return;
    }

    if (request.url.startsWith(resolveLocalUrl(LOCAL_BACKGROUND_UPLOAD_PATH_PREFIX))
        || request.url.startsWith(resolveLocalUrl(LEGACY_BACKGROUND_UPLOAD_PATH_PREFIX))) {
        event.respondWith(serveCachedUpload(request));
        return;
    }

    if (url.origin === self.location.origin) {
        event.respondWith(cacheFirst(request, APP_CACHE_NAME));
        return;
    }

    if (request.destination === 'image') {
        event.respondWith(staleWhileRevalidate(request, USER_ASSET_CACHE_NAME));
    }
});
