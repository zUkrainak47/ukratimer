const APP_CACHE_NAME = 'ukratimer-beta-app-v__BUILD__';
const RUNTIME_CACHE_NAME = 'ukratimer-beta-runtime-v__BUILD__';
const OWN_APP_CACHE_PREFIX = 'ukratimer-beta-app-v';
const OWN_RUNTIME_CACHE_PREFIX = 'ukratimer-beta-runtime-v';
const USER_ASSET_CACHE_NAME = 'ukratimer-user-assets-v1';
const LOCAL_BACKGROUND_UPLOAD_PATH_PREFIX = '/cached-assets/theme-background-upload-';
const LEGACY_BACKGROUND_UPLOAD_PATH_PREFIX = './cached-assets/theme-background-upload-';

const LOCAL_PRECACHE_PATHS = /* precache */ [];

function resolveLocalUrl(path) {
    return new URL(path, self.location).toString();
}

function isCacheableResponse(response) {
    return Boolean(response) && (response.ok || response.type === 'opaque');
}

async function addLocalAssetsToCache(cache) {
    const requests = LOCAL_PRECACHE_PATHS.map(path => new Request(resolveLocalUrl(path), { cache: 'reload' }));
    // A non-atomic deployment can temporarily serve a different release's HTML.
    // Refuse to install until this worker and its shell agree.
    await cache.addAll(requests);
    const shell = await cache.match(resolveLocalUrl('./index.html'));
    const id = APP_CACHE_NAME.slice(OWN_APP_CACHE_PREFIX.length);
    if (!shell || !(await shell.text()).includes(`name="ukra-build" content="${id}"`)) {
        throw new Error('Mismatched beta shell');
    }
}

// Serve one installed shell until the user accepts an update. The registration
// check still fetches sw.js independently on navigation.
async function installedNavigation(request) {
    const cache = await caches.open(APP_CACHE_NAME);
    return await cache.match(resolveLocalUrl('./index.html'))
        || await cache.match(resolveLocalUrl('./'))
        || fetch(request);
}

async function cacheFirst(request, cacheName) {
    const cache = await caches.open(cacheName);
    // Precache fetches lack the Origin header sent by module and font requests.
    // These are static same-origin files even when the host sets Vary: Origin.
    const options = request.url.startsWith(resolveLocalUrl('./')) ? { ignoreVary: true } : {};
    const cached = await cache.match(request, options) || await caches.match(request, options);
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
        event.respondWith(installedNavigation(request));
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
