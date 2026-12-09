const APP_CACHE_NAME = 'ukratimer-app-v2026120904';
const RUNTIME_CACHE_NAME = 'ukratimer-runtime-v2026120904';
const USER_ASSET_CACHE_NAME = 'ukratimer-user-assets-v1';
const LOCAL_BACKGROUND_UPLOAD_PATH_PREFIX = './cached-assets/theme-background-upload-';

const LOCAL_PRECACHE_PATHS = [
    './',
    './index.html',
    './manifest.webmanifest?v=2026120904',
    './css/fonts.css?v=2026120904',
    './css/variables.css?v=2026120904',
    './css/base.css?v=2026120904',
    './css/layout.css?v=2026120904',
    './css/scramble.css?v=2026120904',
    './css/timer.css?v=2026120904',
    './css/stats.css?v=2026120904',
    './css/cube.css?v=2026120904',
    './css/graph.css?v=2026120904',
    './css/modal.css?v=2026120904',
    './css/battle.css?v=2026120904',
    './css/settings.css?v=2026120904',
    './js/app.js?v=2026120904',
    './js/timer.js?v=2026120904',
    './js/scramble.js?v=2026120904',
    './js/scramblers/scramble-worker.js?v=2026120904',
    './js/scramblers/cstimer-core.js?v=2026120904',
    './js/scramblers/cstimer-333.js?v=2026120904',
    './js/scramblers/cstimer-222.js?v=2026120904',
    './js/scramblers/cstimer-444.js?v=2026120904',
    './js/scramblers/cstimer-bigcubes.js?v=2026120904',
    './js/scramblers/cstimer-pyram.js?v=2026120904',
    './js/scramblers/cstimer-skewb.js?v=2026120904',
    './js/scramblers/cstimer-sq1.js?v=2026120904',
    './js/scramblers/cstimer-util.js?v=2026120904',
    './js/scramblers/cstimer-fto.js?v=2026120904',
    './js/pll-cases.js?v=2026120904',
    './js/oll-cases.js?v=2026120904',
    './js/trainer-case-ids.js?v=2026120904',
    './js/subset-scramblers.js?v=2026120904',
    './js/session.js?v=2026120904',
    './js/setting-scopes.js?v=2026120904',
    './js/settings.js?v=2026120904',
    './js/stats.js?v=2026120904',
    './js/modal.js?v=2026120904',
    './js/time-entry.js?v=2026120904',
    './js/crypto-aes128.js?v=2026120904',
    './js/hardware-stackmat.js?v=2026120904',
    './js/hardware-bluetooth-timer.js?v=2026120904',
    './js/cube-display.js?v=2026120904',
    './js/graph.js?v=2026120904',
    './js/utils.js?v=2026120904',
    './js/storage-kv.js?v=2026120904',
    './js/storage.js?v=2026120904',
    './js/cstimer-trainer-metadata.mjs?v=2026120904',
    './js/db.js?v=2026120904',
    './js/distribution.js?v=2026120904',
    './js/daily-streak-modal.js?v=2026120904',
    './js/battle.js?v=2026120904',
    './js/streaks.js?v=2026120904',
    './js/google-drive-sync.js?v=2026120904',
    './js/changelog.js?v=2026120904',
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
    './resources/fonts/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1ZL7W0Q5nw.woff2',
    './resources/fonts/tDbv2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKwBNntkaToggR7BYRbKPxDcwgknk-4.woff2',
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
            await caches.match(request)
            || await caches.match(resolveLocalUrl('./'))
            || await caches.match(resolveLocalUrl('./index.html'))
        );
    }
}

async function cacheFirst(request, cacheName) {
    const cached = await caches.match(request);
    if (cached) {
        return cached;
    }

    const response = await fetch(request);
    if (isCacheableResponse(response)) {
        const cache = await caches.open(cacheName);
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
        await Promise.all(
            cacheNames
                .filter((name) => name !== APP_CACHE_NAME && name !== RUNTIME_CACHE_NAME && name !== USER_ASSET_CACHE_NAME)
                .map((name) => caches.delete(name)),
        );
        await self.clients.claim();
    })());
});

self.addEventListener('message', (event) => {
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

    if (request.url.startsWith(resolveLocalUrl(LOCAL_BACKGROUND_UPLOAD_PATH_PREFIX))) {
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
