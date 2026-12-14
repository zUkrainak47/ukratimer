import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createStorageHarness } from './helpers/storage-harness.mjs';

const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const retrySource = app.slice(app.indexOf('async function retrySolveFromDetail('), app.indexOf('async function reloadScrambleForSelectedType('));
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.window = { setTimeout, clearTimeout, requestIdleCallback() {} };
globalThis.document = createStorageHarness().document;
const scramble = await import('../js/scramble.js');
const { sessionManager } = await import('../js/session.js');

function harness() {
    scramble.setScrambleType('333');
    scramble.retrySolveScramble({ scramble: 'previous scramble' }, '333');
    scramble.retrySolveScramble({ scramble: 'current scramble' }, '333');
    const manager = new sessionManager.constructor();
    const session = { id: 'mixed', scrambleType: '333' };
    manager._sessions = [session, { id: 'other', scrambleType: '333' }];
    manager._activeId = session.id;
    const state = {
        get session() { return manager._activeId; },
        set session(id) { manager._activeId = id; },
        get type() { return session.scrambleType; },
        idle: true, battle: false, applied: [], panel: null, fail: false,
        persistedType: '333', switchSession: false, persistenceGate: null,
    };
    manager._persistSessionMetadata = async (value) => {
        const type = value.scrambleType;
        state.applied.push({ sessionId: value.id, type });
        if (state.persistenceGate) await state.persistenceGate;
        if (state.switchSession) state.session = 'other';
        if (state.throwOnSave) throw new Error('Persistence failed');
        if (state.fail) return false;
        state.persistedType = type;
        return true;
    };
    const context = vm.createContext({
        battleManager: { isJoined: () => state.battle },
        isBattleEnvironmentActive: false,
        canUseAppControls: () => state.idle,
        interactions: { capture: () => () => state.idle },
        sessionManager: manager,
        retrySolveScramble: scramble.retrySolveScramble,
        getCurrentScramble: scramble.getCurrentScramble,
        updateScrambleUI: (text) => { state.rendered = text; },
        mobileViewportQuery: { matches: true },
        setActiveMobilePanel: (panel) => { state.panel = panel; },
        scrambleUiRequestId: 1,
    });
    vm.runInContext(retrySource, context);
    return {
        state, manager,
        advanceScrambleRequest: () => { context.scrambleUiRequestId += 1; },
        retry: (type = '444', options) => context.retrySolveFromDetail({ scramble: "Rw U Rw'" }, type, options),
    };
}

test('retry selects the puzzle without generating a scramble and keeps the active mixed session', async () => {
    const { state, retry } = harness();
    assert.equal(await retry(), true);
    assert.deepEqual(state.applied, [{ sessionId: 'mixed', type: '444' }]);
    assert.equal(state.session, 'mixed');
    assert.equal(scramble.getSelectedScrambleType(), '444');
    assert.equal(scramble.getCurrentScramble(), "Rw U Rw'");
    assert.equal(state.rendered, "Rw U Rw'");
    assert.equal(state.panel, 'timer');
});

test('retry cannot replace a battle scramble or an active timer scramble', async () => {
    for (const blocked of ['battle', 'timer']) {
        const { state, retry } = harness();
        state.battle = blocked === 'battle';
        state.idle = blocked !== 'timer';
        assert.equal(typeof await retry(), 'string');
        assert.equal(state.applied.length, 0);
        assert.equal(scramble.getCurrentScramble(), 'current scramble');
    }
});

test('failed puzzle persistence and a session switch during retry leave the scramble untouched', async () => {
    for (const flag of ['fail', 'switchSession']) {
        const { state, retry } = harness();
        state[flag] = true;
        assert.equal(typeof await retry(), 'string');
        assert.equal(scramble.getCurrentScramble(), 'current scramble');
        assert.equal(scramble.getSelectedScrambleType(), '333');
        assert.equal(state.panel, null);
        assert.equal(state.type, '333');
        assert.equal(state.persistedType, '333');
    }
});

test('a timer start or battle join during persistence preserves the active scramble and history', async () => {
    for (const blocked of ['timer', 'battle']) {
        const { state, retry } = harness();
        let finishPersistence;
        state.persistenceGate = new Promise((resolve) => { finishPersistence = resolve; });
        const pending = retry();
        assert.equal(state.applied.length, 1);
        assert.equal(scramble.getCurrentScramble(), 'current scramble');
        state.idle = blocked !== 'timer';
        state.battle = blocked === 'battle';
        finishPersistence();
        assert.equal(await pending, 'Retry is unavailable right now.');
        assert.equal(state.type, '333');
        assert.equal(state.persistedType, '333');
        assert.equal(scramble.getSelectedScrambleType(), '333');
        assert.equal(scramble.getCurrentScramble(), 'current scramble');
        assert.equal(scramble.getPrevScramble(), 'previous scramble');
        assert.equal(await scramble.getNextScramble(), 'current scramble');
        assert.equal(state.rendered, undefined);
        assert.equal(state.panel, null);
    }
});

test('a cancelled retry does not roll back a newer puzzle selection, including the same type', async () => {
    for (const newerType of ['555', '444']) {
        const { state, manager, retry } = harness();
        let finishPersistence;
        state.persistenceGate = new Promise((resolve) => { finishPersistence = resolve; });
        const pending = retry();
        const selection = manager.setSessionScrambleType('mixed', newerType);
        state.idle = false;
        finishPersistence();
        await selection;
        assert.equal(await pending, 'Retry is unavailable right now.');
        assert.equal(state.type, newerType);
        assert.equal(state.persistedType, newerType);
    }
});

test('closing the detail or choosing a newer scramble cancels a delayed retry', async () => {
    for (const reason of ['detail closed', 'new scramble request']) {
        const { state, retry, advanceScrambleRequest } = harness();
        let finishPersistence;
        state.persistenceGate = new Promise((resolve) => { finishPersistence = resolve; });
        let detailOpen = true;
        const pending = retry('444', { shouldApply: () => detailOpen });
        assert.equal(state.applied.length, 1);
        if (reason === 'detail closed') detailOpen = false;
        else advanceScrambleRequest();
        scramble.setCurrentScramble('newer user-selected scramble');
        finishPersistence();
        assert.equal(await pending, 'Retry is unavailable right now.');
        assert.equal(state.type, '333');
        assert.equal(state.persistedType, '333');
        assert.equal(scramble.getSelectedScrambleType(), '333');
        assert.equal(scramble.getCurrentScramble(), 'newer user-selected scramble');
        assert.equal(state.rendered, undefined);
        assert.equal(state.panel, null);
    }
});

test('a rejected puzzle write restores memory so a later retry persists again', async () => {
    const { state, retry } = harness();
    state.throwOnSave = true;
    await assert.rejects(retry(), /Persistence failed/);
    assert.equal(state.type, '333');
    assert.equal(state.persistedType, '333');
    assert.equal(scramble.getSelectedScrambleType(), '333');
    state.throwOnSave = false;
    assert.equal(await retry(), true);
    assert.equal(state.persistedType, '444');
    assert.equal(state.applied.length, 2);
});
