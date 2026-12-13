import { renderWorker } from '../scripts/offline.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const origin = 'https://ukratimer.com';
const regularUrl = `${origin}/`;
const betaUrl = `${origin}/timer-beta/`;
const themeId = 'custom-1';
const sharedUploadUrl = `${origin}/cached-assets/theme-background-upload-${themeId}`;
const legacyUploadUrl = `${betaUrl}cached-assets/theme-background-upload-${themeId}`;
const userCacheName = 'ukratimer-user-assets-v1';

function createCaches() {
    const data = new Map();
    const key = (request) => typeof request === 'string' ? request : request.url;
    const caches = {
        keys: async () => [...data.keys()],
        delete: async (name) => data.delete(name),
        open: async (name) => {
            if (!data.has(name)) data.set(name, new Map());
            return {
                match: async (request) => data.get(name).get(key(request))?.clone(),
                put: async (request, response) => data.get(name).set(key(request), response.clone()),
                delete: async (request) => data.get(name).delete(key(request)),
            };
        },
        match: async (request) => {
            for (const entries of data.values()) {
                const response = entries.get(key(request));
                if (response) return response.clone();
            }
        },
    };
    return { data, caches };
}

function createWorker(app, caches, windowCount = 1) {
    const url = app === 'regular' ? regularUrl : betaUrl;
    const source = app === 'regular'
        ? fs.readFileSync(new URL('../../sw.js', import.meta.url), 'utf8')
        : renderWorker('current', ['./index.html', './js/app.js?v=current'],
            path => path === './index.html' ? 'beta' : 'beta module');
    const handlers = new Map();
    const context = vm.createContext({
        URL, Request, Response, caches, crypto, btoa,
        fetch: async () => { throw new Error('Offline'); },
        self: {
            location: new URL(`${url}sw.js`),
            addEventListener: (type, handler) => handlers.set(type, handler),
            clients: {
                matchAll: async () => Array.from({ length: windowCount }, (_, id) => ({ id: String(id) })),
                claim: async () => {},
            },
        },
    });
    vm.runInContext(source, context);
    return {
        cacheName: vm.runInContext('APP_CACHE_NAME', context),
        async activate() {
            let completion;
            handlers.get('activate')({ waitUntil: (promise) => { completion = promise; } });
            await completion;
        },
        navigate: (requestUrl) => (context.installedNavigation ?? context.networkFirstNavigation)({ url: requestUrl }),
        asset: (requestUrl) => context.cacheFirst({ url: requestUrl }, vm.runInContext('APP_CACHE_NAME', context)),
        async fetchUpload() {
            let response;
            handlers.get('fetch')({
                request: new Request(sharedUploadUrl),
                respondWith: (promise) => { response = promise; },
            });
            return response;
        },
    };
}

test('regular and beta activation preserve each other, shared legacy caches, and offline navigation', async () => {
    const { caches, data } = createCaches();
    const regular = createWorker('regular', caches);
    const beta = createWorker('beta', caches);
    const legacy = await caches.open('ukratimer-app-v2026080901');
    await legacy.put(regularUrl, new Response('stale regular'));
    await legacy.put(betaUrl, new Response('stale beta'));
    await legacy.put(`${regularUrl}js/app.js?v=current`, new Response('stale module'));
    await caches.open('unrelated-app-cache');
    for (const [worker, url, label] of [[regular, regularUrl, 'regular'], [beta, betaUrl, 'beta']]) {
        const cache = await caches.open(worker.cacheName);
        await cache.put(url, new Response(label));
        await cache.put(`${url}index.html`, new Response(label, { headers: { 'Content-Type': 'text/html' } }));
        await cache.put(`${url}js/app.js?v=current`, new Response(`${label} module`, { headers: { 'Content-Type': 'text/javascript' } }));
        await caches.open(`ukratimer-${label}-app-vold`);
        await caches.open(`ukratimer-${label}-runtime-vold`);
    }
    await (await caches.open(userCacheName)).put(sharedUploadUrl, new Response('shared image'));

    await beta.activate();
    assert.ok(data.has('ukratimer-regular-app-vold'), 'beta must not clean up regular caches');
    assert.equal(data.has('ukratimer-beta-app-vold'), false);
    assert.equal(data.has('ukratimer-beta-runtime-vold'), false);
    await regular.activate();
    assert.equal(data.has('ukratimer-regular-app-vold'), false);
    assert.equal(data.has('ukratimer-regular-runtime-vold'), false);
    assert.ok(data.has('ukratimer-app-v2026080901'), 'legacy caches can hold both applications');
    assert.ok(data.has('unrelated-app-cache'));

    for (const [worker, url, label] of [[regular, regularUrl, 'regular'], [beta, betaUrl, 'beta']]) {
        assert.equal(await (await worker.navigate(url)).text(), label);
        assert.equal(await (await worker.asset(`${url}js/app.js?v=current`)).text(), `${label} module`);
        assert.equal(await (await worker.fetchUpload()).text(), 'shared image');
    }
});

test('both workers retain their previous build while another window may need it', async () => {
    for (const app of ['regular', 'beta']) {
        const { caches, data } = createCaches();
        const oldName = `ukratimer-${app}-app-vold`;
        await caches.open(oldName);
        await createWorker(app, caches, 2).activate();
        assert.ok(data.has(oldName));
    }
});

function createBackgroundApp(app, caches, values) {
    const source = fs.readFileSync(new URL(app === 'regular' ? '../../js/app.js' : '../js/app.js', import.meta.url), 'utf8');
    const helpers = source.slice(source.indexOf('const normalizeBackgroundImageSource ='), source.indexOf('const applyBackgroundImage ='));
    const reconcileStart = source.indexOf('const reconcileBackgroundImageState =');
    const reconcileEnd = source.indexOf('\n' + (app === 'regular' ? '    ' : '') + '};', reconcileStart) + (app === 'regular' ? 7 : 3);
    const prefixes = ['USER_ASSET_CACHE_NAME', 'THEME_BACKGROUND_UPLOAD_PATH_PREFIX']
        .map((name) => source.match(new RegExp(`const ${name} = '[^']+';`))[0]).join('\n');
    const context = vm.createContext({
        URL, Headers, Response, caches,
        console: { warn() {} },
        window: { location: { href: app === 'regular' ? regularUrl : betaUrl }, caches },
        settings: {
            get: (name) => structuredClone(values[name]),
            set: (name, value) => { values[name] = structuredClone(value); },
        },
        isCustomThemeId: (id) => id.startsWith('custom-'),
        DEFAULTS: { backgroundImageOverlayColor: '#000000' },
        decomposeThemeColor: (value) => ({ css: value }),
        applyBackgroundImage() {},
        syncThemeBackgroundImageUI() {},
        syncThemeBackgroundImageUICallback() {},
    });
    vm.runInContext(`
        ${prefixes}
        let hasCachedBackgroundUpload = false;
        let liveBackgroundUploadPreviewUrl = '';
        let liveBackgroundUploadPreviewThemeId = '';
        ${helpers}
        ${source.slice(reconcileStart, reconcileEnd)}
        globalThis.api = {
            refresh: refreshCachedBackgroundUploadState,
            restore: restoreCachedBackgroundUploadPreview,
            upload: cacheUploadedBackgroundImage,
            clear: clearCachedBackgroundUpload,
            clearPreview: clearLiveBackgroundUploadPreview,
            reconcile: reconcileBackgroundImageState,
            hasUpload: () => hasCachedBackgroundUpload,
        };
    `, context);
    return context.api;
}

function backgroundSettings() {
    return {
        theme: themeId,
        customThemeBackgrounds: { [themeId]: { source: 'upload', url: '', overlayColor: '#000000' } },
    };
}

test('existing regular and beta uploads survive navigation in both directions', async () => {
    for (const initialUrl of [sharedUploadUrl, legacyUploadUrl]) {
        const { caches } = createCaches();
        const cache = await caches.open(userCacheName);
        await cache.put(initialUrl, new Response('original image'));
        const values = backgroundSettings();
        for (const app of ['regular', 'beta', 'regular']) {
            const background = createBackgroundApp(app, caches, values);
            await background.reconcile();
            assert.equal(values.customThemeBackgrounds[themeId].source, 'upload');
            assert.equal(await (await cache.match(sharedUploadUrl)).text(), 'original image');
            assert.equal(await (await cache.match(legacyUploadUrl)).text(), 'original image', 'cached beta pages must still find their upload');
            assert.equal(background.hasUpload(), true);
            background.clearPreview();
        }
    }
});

test('new uploads are shared, replacement wins over legacy data, and removal cannot resurrect an old image', async () => {
    const { caches } = createCaches();
    const cache = await caches.open(userCacheName);
    await cache.put(legacyUploadUrl, new Response('old beta image'));
    const values = backgroundSettings();
    for (const app of ['regular', 'beta']) {
        const background = createBackgroundApp(app, caches, values);
        assert.equal(await background.upload(themeId, new Blob([`${app} image`], { type: 'image/png' })), true);
        const other = createBackgroundApp(app === 'regular' ? 'beta' : 'regular', caches, values);
        await other.reconcile();
        assert.equal(await (await cache.match(sharedUploadUrl)).text(), `${app} image`);
        assert.equal(await (await cache.match(legacyUploadUrl)).text(), `${app} image`);
        other.clearPreview();
    }
    await cache.put(legacyUploadUrl, new Response('leftover legacy image'));
    await createBackgroundApp('regular', caches, values).clear(themeId);
    await createBackgroundApp('beta', caches, values).reconcile();
    assert.equal(await cache.match(sharedUploadUrl), undefined);
    assert.equal(await cache.match(legacyUploadUrl), undefined);
    assert.equal(values.customThemeBackgrounds[themeId].source, 'none');
});

test('uploads made by cached regular or beta code supersede a previously shared image', async () => {
    for (const [oldUrl, destination] of [[sharedUploadUrl, 'beta'], [legacyUploadUrl, 'regular']]) {
        const { caches } = createCaches();
        const cache = await caches.open(userCacheName);
        const values = backgroundSettings();
        await createBackgroundApp('beta', caches, values).upload(themeId, new Blob(['previous image']));
        // Previous builds write a plain Response at their own URL, without a revision header.
        await cache.put(oldUrl, new Response('uploaded from cached page'));
        const nextPage = createBackgroundApp(destination, caches, values);
        await nextPage.reconcile();
        assert.equal(values.customThemeBackgrounds[themeId].source, 'upload');
        assert.equal(await (await cache.match(sharedUploadUrl)).text(), 'uploaded from cached page');
        assert.equal(await (await cache.match(legacyUploadUrl)).text(), 'uploaded from cached page');
        nextPage.clearPreview();
    }
});

test('temporarily unavailable cache storage preserves the shared background preference', async () => {
    for (const app of ['regular', 'beta']) {
        for (const caches of [
            { open: async () => { throw new Error('Cache unavailable'); } },
            { open: async () => ({ match: async () => { throw new Error('Read failed'); } }) },
        ]) {
            const values = backgroundSettings();
            await createBackgroundApp(app, caches, values).reconcile();
            assert.equal(values.customThemeBackgrounds[themeId].source, 'upload');
        }
    }
});

test('a late background lookup after changing themes cannot overwrite the active theme state', async () => {
    for (const app of ['regular', 'beta']) {
        let resume;
        const pending = new Promise((resolve) => { resume = resolve; });
        const caches = { open: async () => ({ match: async () => pending }) };
        const values = backgroundSettings();
        const background = createBackgroundApp(app, caches, values);
        const reconcile = background.reconcile();
        values.theme = 'custom-2';
        resume(new Response('previous theme image'));
        await reconcile;
        assert.equal(background.hasUpload(), false);
        assert.equal(values.customThemeBackgrounds[themeId].source, 'upload');
    }
});
