import { createInteractionPolicy } from '../src/app/interactions.ts';
import { browserUpdates } from '../src/app/updates.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { renderWorker } from '../scripts/offline.mjs';

const appSource = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const updateToastSource = appSource.slice(
    appSource.indexOf('let _swUpdateToastWorker = null;'),
    appSource.indexOf('const APP_BUILD_ID ='),
);

function deferred() {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    return { promise, resolve };
}

const settle = () => new Promise(setImmediate);

test('activation retains older assets for other tabs and offline navigation prefers the current app', async () => {
    const swSource = renderWorker('fixture', ['./index.html'], () => 'current page');
    const currentName = swSource.match(/const APP_CACHE_NAME = '([^']+)'/)[1];
    const appUrl = 'https://ukratimer.com/timer-beta/';
    const oldModuleUrl = `${appUrl}js/storage.js?v=old`;
    const oldFont = appUrl + 'resources/fonts/legacy.woff2';
    const oldIcon = appUrl + 'resources/clock.svg';
    const oldManifest = appUrl + 'manifest.webmanifest?v=old';
    for (const windowCount of [2, 1]) {
        const oldName = 'ukratimer-beta-app-vold';
        const cachesByName = new Map([
            [oldName, new Map([
                [appUrl + 'index.html', new Response('old page')],
                [oldModuleUrl, new Response('old module', { headers: { 'Content-Type': 'text/javascript' } })],
                [oldFont, new Response('font')],
                [oldIcon, new Response('icon')],
                [oldManifest, new Response('manifest')],
            ])],
            [currentName, new Map([
                [appUrl + 'index.html', new Response('current page', { headers: { 'Content-Type': 'text/html' } })],
            ])],
            ['ukratimer-user-assets-v1', new Map()],
        ]);
        const handlers = new Map();
        const key = (request) => typeof request === 'string' ? request : request.url;
        const context = vm.createContext({
            URL, Response, crypto, btoa,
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
                    keys: async (url) => cachesByName.get(name)?.has(url) ? [new Request(url)] : [],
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
        assert.equal(await (await context.installedNavigation()).text(), 'current page', 'reloads must use the current offline app, not an earlier cached page');
        if (windowCount > 1) {
            for (const [url, body] of [[oldModuleUrl, 'old module'], [oldFont, 'font'], [oldIcon, 'icon'], [oldManifest, 'manifest']]) {
                assert.equal(await (await context.cacheFirst({ url })).text(), body);
                assert.equal(cachesByName.get(currentName).has(url), false);
            }
        }
    }
});

function createUpdateToast({
    waitForSolves = () => Promise.resolve(),
    waitForSettings = () => Promise.resolve(),
    hasWaitingWorker = true,
    activationError = null,
    initialTimerState = 'idle',
} = {}) {
    const toasts = [];
    const messages = [];
    const timeouts = new Map();
    const controllerListeners = new Set();
    let timeoutId = 0;
    let reloadCount = 0;
    let timerState = initialTimerState;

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
        mobileViewportQuery: { matches: false },
        sessionManager: { waitForPendingSolvePersistence: waitForSolves },
        settings: { waitForPendingSessionSettingsPersistence: waitForSettings },
        timer: { getState: () => timerState },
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
            getElementById: (id) => toasts.find((toast) => toast.id === id && !toast.removed) || null,
            body: {
                appendChild(element) {
                    if (!toasts.includes(element)) toasts.push(element);
                    element.parentElement = this;
                },
            },
            createElement: () => ({
                children: [],
                listeners: new Map(),
                dataset: {},
                classList: {
                    values: new Set(),
                    add(name) { this.values.add(name); },
                    remove(name) { this.values.delete(name); },
                    toggle(name, enabled) { enabled ? this.values.add(name) : this.values.delete(name); },
                    contains(name) { return this.values.has(name); },
                },
                querySelector(selector) { return this.children.find((child) => `.${child.className}` === selector) || null; },
                remove() { this.removed = true; },
                setAttribute() {},
                append(...children) { this.children.push(...children); },
                addEventListener(type, listener) { this.listeners.set(type, listener); },
            }),
        },
    });
    context.interactions = createInteractionPolicy(context.timer.getState);
    context.canUseAppControls = context.interactions.allowed;
    vm.runInContext(updateToastSource, context);
    context.showServiceWorkerUpdateToast(registration);
    const [, button] = toasts[0].children;

    return {
        button,
        toast: toasts[0],
        messages,
        timeouts,
        controllerListeners,
        click: () => button.listeners.get('click')(),
        setTimerState(state) {
            timerState = state;
            context.syncServiceWorkerUpdateToastState();
        },
        controllerChange() {
            // The app also shows update notices on controllerchange; retain the busy toast.
            context.showServiceWorkerUpdateToast(registration, {});
            for (const listener of [...controllerListeners]) listener();
        },
        get toastCount() { return toasts.length; },
        get reloadCount() { return reloadCount; },
    };
}

test('active timer states hide update notices and block reload even without focus mode', async () => {
    for (const state of ['holding', 'ready', 'inspection-primed', 'inspecting', 'inspection-holding', 'inspection-ready', 'running']) {
        const toast = createUpdateToast({ initialTimerState: state });
        assert.equal(toast.toast.classList.contains('timer-active'), true, state);
        assert.equal(toast.button.disabled, true, state);
        // Verify the handler also guards timer state if a click was already queued.
        toast.button.disabled = false;
        await toast.click();
        assert.equal(toast.messages.length, 0, `${state} must not activate the waiting worker`);
        assert.equal(toast.reloadCount, 0, `${state} must not reload`);

        toast.setTimerState('stopped');
        assert.equal(toast.toast.classList.contains('timer-active'), false);
        assert.equal(toast.button.disabled, false);
        const reload = toast.click();
        await settle();
        toast.controllerChange();
        await reload;
        assert.equal(toast.reloadCount, 1, 'reload should be available after the solve');
    }
});

test('update notices follow timer transitions independently of body focus classes', () => {
    const toast = createUpdateToast();
    assert.equal(toast.button.disabled, false);
    toast.setTimerState('running');
    assert.equal(toast.button.disabled, true);
    assert.equal(toast.toast.classList.contains('timer-active'), true);
    toast.setTimerState('idle');
    assert.equal(toast.button.disabled, false);
    assert.equal(toast.toast.classList.contains('timer-active'), false);
});

test('a timer becoming active during save or activation waits cancels reload', async () => {
    for (const phase of ['saving', 'activating']) {
        const saves = deferred();
        const toast = createUpdateToast({ waitForSolves: () => saves.promise });
        const reload = toast.click();
        if (phase === 'activating') {
            saves.resolve();
            await settle();
            assert.equal(toast.messages.length, 1);
        }
        toast.setTimerState('running');
        saves.resolve();
        if (phase === 'activating') toast.controllerChange();
        await reload;
        assert.equal(toast.reloadCount, 0, phase);
        assert.equal(toast.button.disabled, true);
        toast.setTimerState('stopped');
        assert.equal(toast.button.disabled, false, 'a canceled reload should allow retrying');
    }
});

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

function createRegistrationHarness({ controllerPath = '/timer-beta/sw.js?v=old', waiting = false, buildId = 'aaaaaaaaaaaaaaaaaaaa' } = {}) {
    const shownCalls = [], messages = [], installingListeners = [], updateFoundListeners = [], controllerListeners = [];
    const timeouts = new Map();
    let timeoutId = 0;
    const worker = {
        // A registration can receive different contents at the same script URL.
        scriptURL: 'https://ukratimer.com/timer-beta/sw.js',
        state: waiting ? 'installed' : 'installing',
        addEventListener: (_type, listener) => installingListeners.push(listener),
        removeEventListener: (_type, listener) => installingListeners.splice(installingListeners.indexOf(listener), 1),
        postMessage(message, ports) {
            messages.push(message);
            if (message.type === 'GET_BUILD_ID' && buildId !== null) ports[0].postMessage({ buildId });
        },
    };
    const registration = {
        installing: waiting ? null : worker,
        waiting: waiting ? worker : null,
        addEventListener: (_type, listener) => updateFoundListeners.push(listener),
    };
    const serviceWorker = {
        controller: controllerPath ? { scriptURL: `https://ukratimer.com${controllerPath}` } : null,
        register: async () => registration,
        addEventListener: (_type, listener) => controllerListeners.push(listener),
    };
    const browser = {
        URL,
        MessageChannel: class {
            constructor() {
                this.port1 = { onmessage: null, close() {} };
                this.port2 = {
                    close() {},
                    postMessage: (data) => queueMicrotask(() => this.port1.onmessage?.({ data })),
                };
            }
        },
        console: { warn() {} },

            location: { protocol: 'https:', href:'https://ukratimer.com/timer-beta/' },
            setTimeout: (callback) => { timeouts.set(++timeoutId, callback); return timeoutId; },
            clearTimeout: (id) => timeouts.delete(id),
        navigator: { serviceWorker },
    };
    return {
        register: () => browserUpdates('aaaaaaaaaaaaaaaaaaaa', false, (reg, worker) => shownCalls.push({ reg, worker }), async () => false, browser).start(),
        browser, registration, shownCalls, messages, installingListeners, updateFoundListeners,
        installed() {
            worker.state = 'installed';
            registration.installing = null;
            registration.waiting = worker;
            [...installingListeners].forEach((listener) => listener());
        },
        claim() {
            serviceWorker.controller = worker;
            controllerListeners.forEach((listener) => listener());
        },
        expire: () => [...timeouts.values()].forEach((callback) => callback()),
    };
}

test('an offline legacy controller keeps watching its registration without fetching the new script URL', async () => {
    const h = createRegistrationHarness({ waiting: true, buildId: 'bbbbbbbbbbbbbbbbbbbb' });
    const { navigator } = h.browser;
    navigator.onLine = false;
    let registrations = 0;
    navigator.serviceWorker.register = async () => {
        registrations++;
        return h.registration;
    };
    navigator.serviceWorker.getRegistration = async () => h.registration;
    await h.register();
    await settle();
    assert.equal(registrations, 0);
    assert.equal(h.shownCalls.length, 1, 'a previously installed update must remain available');
    assert.equal(h.updateFoundListeners.length, 1);
});

test('first beta install under a regular controller does not prompt for an update', async () => {
    const h = createRegistrationHarness({ controllerPath: '/sw.js?v=regular' });
    await h.register();
    h.installed();
    await settle();
    h.claim();
    await settle();
    assert.equal(h.shownCalls.length, 0);
});

test('a page already running the waiting worker build activates it without a reload notice', async () => {
    const h = createRegistrationHarness({ waiting: true });
    await h.register();
    await settle();
    assert.equal(h.messages.filter((message) => message.type === 'SKIP_WAITING').length, 1);
    h.claim();
    await settle();
    assert.equal(h.shownCalls.length, 0, 'same-build controllerchange must also stay silent');
});

test('new worker contents at the current script URL still prompt an older page exactly once', async () => {
    const h = createRegistrationHarness({ buildId: 'bbbbbbbbbbbbbbbbbbbb' });
    await h.register();
    assert.equal(h.installingListeners.length, 1);
    h.updateFoundListeners.forEach((listener) => listener());
    assert.equal(h.installingListeners.length, 1, 'do not watch a worker twice');
    h.installed();
    h.installed();
    await settle();
    assert.equal(h.shownCalls.length, 1);
    assert.equal(h.messages.some((message) => message.type === 'SKIP_WAITING'), false);
});

test('workers without build replies conservatively prompt existing beta pages, but not first visits', async () => {
    for (const controllerPath of ['/sw.js?v=regular', '/timer-beta/sw.js?v=old', null]) {
        const h = createRegistrationHarness({ controllerPath, waiting: true, buildId: null });
        await h.register();
        h.expire();
        await settle();
        assert.equal(h.shownCalls.length, controllerPath?.startsWith('/timer-beta/') ? 1 : 0);
        assert.equal(h.messages.some((message) => message.type === 'SKIP_WAITING'), false);
    }
});

test('the beta worker reports its embedded build independently of its registration URL', () => {
    const source = renderWorker('fixture', []);
    const handlers = new Map(), replies = [];
    vm.runInNewContext(source, {
        URL, self: { location: new URL('https://ukratimer.com/timer-beta/sw.js?v=old'), addEventListener: (type, handler) => handlers.set(type, handler) },
    });
    handlers.get('message')({ data: { type: 'GET_BUILD_ID' }, ports: [{ postMessage: (reply) => replies.push(reply) }] });
    const expectedBuild = 'fixture';
    assert.equal(replies[0].buildId, expectedBuild);
});
