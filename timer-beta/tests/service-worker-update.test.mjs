import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const appSource = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const updateToastSource = appSource.slice(
    appSource.indexOf('let _swUpdateToastWorker = null;'),
    appSource.indexOf('async function registerServiceWorker()'),
);
const registerSwSource = appSource.slice(
    appSource.indexOf('async function registerServiceWorker()'),
    appSource.indexOf('// ──── Solves table virtualization state ────'),
).replace("new URL('../sw.js?v=2026120905', import.meta.url)", "'https://ukratimer.com/timer-beta/sw.js?v=2026120905'");

function deferred() {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    return { promise, resolve };
}

const settle = () => new Promise(setImmediate);

test('activation retains older assets for other tabs and offline navigation prefers the current app', async () => {
    const swSource = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
    const currentName = swSource.match(/const APP_CACHE_NAME = '([^']+)'/)[1];
    const appUrl = 'https://ukratimer.com/timer-beta/';
    const oldModuleUrl = `${appUrl}js/storage.js?v=old`;
    for (const windowCount of [2, 1]) {
        const oldName = 'ukratimer-beta-app-vold';
        const cachesByName = new Map([
            [oldName, new Map([[appUrl, 'old page'], [oldModuleUrl, 'old module']])],
            [currentName, new Map([[appUrl, 'current page']])],
            ['ukratimer-user-assets-v1', new Map()],
        ]);
        const handlers = new Map();
        const key = (request) => typeof request === 'string' ? request : request.url;
        const context = vm.createContext({
            URL, Response,
            fetch: async () => { throw new Error('Offline'); },
            self: {
                location: new URL(`${appUrl}sw.js`),
                addEventListener: (type, handler) => handlers.set(type, handler),
                clients: {
                    matchAll: async () => Array.from({ length: windowCount }, (_, id) => ({ id: String(id) })),
                    claim: async () => {},
                },
            },
            caches: {
                keys: async () => Array.from(cachesByName.keys()),
                delete: async (name) => cachesByName.delete(name),
                open: async (name) => ({
                    match: async (request) => cachesByName.get(name)?.get(key(request)),
                }),
                match: async (request) => {
                    for (const cache of cachesByName.values()) {
                        if (cache.has(key(request))) return cache.get(key(request));
                    }
                },
            },
        });
        vm.runInContext(swSource, context);
        let activated;
        handlers.get('activate')({ waitUntil: (promise) => { activated = promise; } });
        await activated;
        assert.equal(cachesByName.has(oldName), windowCount > 1, 'keep old modules while another tab can need them');
        assert.equal(cachesByName.has('ukratimer-user-assets-v1'), true);
        assert.equal(await context.networkFirstNavigation({ url: appUrl }), 'current page', 'reloads must use the current offline app, not an earlier cached page');
        if (windowCount > 1) {
            assert.equal(await context.cacheFirst({ url: oldModuleUrl }, currentName), 'old module');
        }
    }
});

function createUpdateToast({
    waitForSolves = () => Promise.resolve(),
    waitForSettings = () => Promise.resolve(),
    hasWaitingWorker = true,
    activationError = null,
} = {}) {
    const toasts = [];
    const messages = [];
    const timeouts = new Map();
    const controllerListeners = new Set();
    let timeoutId = 0;
    let reloadCount = 0;

    const serviceWorker = {
        addEventListener: (_type, listener) => controllerListeners.add(listener),
        removeEventListener: (_type, listener) => controllerListeners.delete(listener),
    };
    const worker = {
        postMessage(message) {
            if (activationError) throw activationError;
            messages.push(message);
        },
    };
    const registration = { waiting: hasWaitingWorker ? worker : null };
    const context = vm.createContext({
        console: { warn() {} },
        scheduleViewportLayoutSync() {},
        sessionManager: { waitForPendingSolvePersistence: waitForSolves },
        settings: { waitForPendingSessionSettingsPersistence: waitForSettings },
        navigator: { serviceWorker },
        window: {
            location: { reload: () => { reloadCount += 1; } },
            requestAnimationFrame: (callback) => callback(),
            setTimeout(callback) {
                timeouts.set(++timeoutId, callback);
                return timeoutId;
            },
            clearTimeout: (id) => timeouts.delete(id),
        },
        document: {
            getElementById: () => null,
            body: { appendChild: (element) => toasts.push(element) },
            createElement: () => ({
                children: [],
                listeners: new Map(),
                dataset: {},
                classList: { add() {}, remove() {} },
                setAttribute() {},
                append(...children) { this.children.push(...children); },
                addEventListener(type, listener) { this.listeners.set(type, listener); },
            }),
        },
    });
    vm.runInContext(updateToastSource, context);
    context.showServiceWorkerUpdateToast(registration);
    const [, button] = toasts[0].children;

    return {
        button,
        messages,
        timeouts,
        controllerListeners,
        click: () => button.listeners.get('click')(),
        controllerChange() {
            // The app also shows update notices on controllerchange; retain the busy toast.
            context.showServiceWorkerUpdateToast(registration, {});
            for (const listener of [...controllerListeners]) listener();
        },
        get toastCount() { return toasts.length; },
        get reloadCount() { return reloadCount; },
    };
}

test('update activation waits for both save queues and reloads once on controllerchange', async () => {
    const solves = deferred();
    const settings = deferred();
    const toast = createUpdateToast({
        waitForSolves: () => solves.promise,
        waitForSettings: () => settings.promise,
    });
    const reload = toast.click();

    assert.equal(toast.button.disabled, true);
    assert.equal(toast.button.textContent, 'Saving...');
    assert.equal(toast.messages.length, 0);
    assert.equal(toast.timeouts.size, 0);
    solves.resolve();
    await settle();
    assert.equal(toast.messages.length, 0, 'settings must finish before activation');

    settings.resolve();
    await settle();
    assert.equal(toast.messages[0]?.type, 'SKIP_WAITING');
    assert.equal(toast.reloadCount, 0);
    const fallback = [...toast.timeouts.values()][0];
    toast.controllerChange();
    await reload;

    assert.equal(toast.toastCount, 1, 'controllerchange must not replace the busy toast');
    assert.equal(toast.reloadCount, 1);
    assert.equal(toast.timeouts.size, 0);
    assert.equal(toast.controllerListeners.size, 0);
    fallback();
    await settle();
    assert.equal(toast.reloadCount, 1, 'a late fallback must not cause another reload');
});

test('activation fallback still waits for changes queued during activation', async () => {
    let solves = Promise.resolve();
    let settings = Promise.resolve();
    const toast = createUpdateToast({
        waitForSolves: () => solves,
        waitForSettings: () => settings,
    });
    const reload = toast.click();
    await settle();
    assert.equal(toast.messages.length, 1);

    const lateSolves = deferred();
    const lateSettings = deferred();
    solves = lateSolves.promise;
    settings = lateSettings.promise;
    [...toast.timeouts.values()][0]();
    await settle();
    assert.equal(toast.reloadCount, 0);
    lateSolves.resolve();
    await settle();
    assert.equal(toast.reloadCount, 0, 'late settings must also finish before reload');
    lateSettings.resolve();
    await reload;
    assert.equal(toast.reloadCount, 1);
    assert.equal(toast.controllerListeners.size, 0);
});

test('reload without a waiting worker also waits for saves', async () => {
    const solves = deferred();
    const settings = deferred();
    const toast = createUpdateToast({
        hasWaitingWorker: false,
        waitForSolves: () => solves.promise,
        waitForSettings: () => settings.promise,
    });
    const reload = toast.click();
    settings.resolve();
    await settle();
    assert.equal(toast.reloadCount, 0);
    solves.resolve();
    await reload;
    assert.equal(toast.reloadCount, 1);
    assert.equal(toast.messages.length, 0);
    assert.equal(toast.timeouts.size, 0);
});

test('failed activation cleans up and lets the user retry without reloading', async () => {
    const toast = createUpdateToast({ activationError: new Error('worker unavailable') });
    await toast.click();

    assert.equal(toast.reloadCount, 0);
    assert.equal(toast.button.disabled, false);
    assert.equal(toast.timeouts.size, 0);
    assert.equal(toast.controllerListeners.size, 0);
    toast.controllerChange();
    assert.equal(toast.toastCount, 2, 'failure must release the update state');
});

for (const source of ['solves', 'settings']) {
    test(`failed ${source} saves block activation and reload until a successful retry`, async () => {
        let failed = true;
        const checkSave = ({ throwOnError } = {}) => {
            assert.equal(throwOnError, true, 'update reload must opt into strict checks');
            return failed ? Promise.reject(new Error('Changes have not been saved')) : Promise.resolve();
        };
        const toast = createUpdateToast(source === 'solves'
            ? { waitForSolves: checkSave }
            : { waitForSettings: checkSave });
        await toast.click();
        assert.equal(toast.reloadCount, 0);
        assert.equal(toast.messages.length, 0, 'failed saves must prevent worker activation');
        assert.equal(toast.button.disabled, false);

        failed = false;
        const retry = toast.click();
        await settle();
        toast.controllerChange();
        await retry;
        assert.equal(toast.reloadCount, 1, 'resolved failures must not permanently block updating');
    });
}

test('registerServiceWorker watches an already-installing worker without duplicate listeners', async () => {
    const shownCalls = [];
    const installingListeners = [];
    const updateFoundListeners = [];
    const installing = {
        state: 'installing',
        addEventListener(type, listener) {
            if (type === 'statechange') installingListeners.push(listener);
        },
    };
    const registration = {
        installing,
        waiting: null,
        addEventListener(type, listener) {
            if (type === 'updatefound') updateFoundListeners.push(listener);
        },
    };
    const controller = { id: 'old-controller' };
    const context = vm.createContext({
        console: { warn() {} },
        window: { location: { protocol: 'https:' } },
        navigator: {
            serviceWorker: {
                controller,
                register: async () => registration,
                addEventListener() {},
            },
        },
        showServiceWorkerUpdateToast(reg, worker) {
            shownCalls.push({ reg, worker });
        },
    });
    vm.runInContext(registerSwSource, context);

    await context.registerServiceWorker();
    assert.equal(installingListeners.length, 1, 'already-installing worker must be watched immediately');
    assert.equal(shownCalls.length, 0);

    // Firing updatefound for the same installing worker must not attach a second listener
    updateFoundListeners.forEach((listener) => listener());
    assert.equal(installingListeners.length, 1);

    installing.state = 'installed';
    installingListeners[0]();
    assert.equal(shownCalls.length, 1);
    assert.equal(shownCalls[0].worker, installing);

    // If a worker is already in installed state when register() resolves, notify immediately
    const alreadyInstalled = { state: 'installed', addEventListener() { throw new Error('should not need listener'); } };
    registration.installing = alreadyInstalled;
    await context.registerServiceWorker();
    assert.equal(shownCalls.length, 2);
    assert.equal(shownCalls[1].worker, alreadyInstalled);
});
