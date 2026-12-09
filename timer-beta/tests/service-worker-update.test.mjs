import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const appSource = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const updateToastSource = appSource.slice(
    appSource.indexOf('let _swUpdateToastWorker = null;'),
    appSource.indexOf('async function registerServiceWorker()'),
);

function deferred() {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    return { promise, resolve };
}

const settle = () => new Promise(setImmediate);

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
