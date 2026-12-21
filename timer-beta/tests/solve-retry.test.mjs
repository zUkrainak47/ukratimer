import test from 'node:test';
import assert from 'node:assert/strict';
import { createInteractionPolicy } from '../src/app/interactions.ts';
import { createForeground } from '../src/features/scramble/foreground.ts';
import { createSolveRetry } from '../src/features/scramble/solveRetry.ts';
import { createStorageHarness } from './helpers/storage-harness.mjs';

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
    const interactions = createInteractionPolicy(() => state.idle ? 'idle' : 'running');
    const battle = () => state.battle ? 'joined' : state.joining ? 'joining' : 'local';
    const foreground = createForeground({
        allowed: interactions.allowed,
        battle,
        selectedType: scramble.getSelectedScrambleType,
        initializingSolver: () => false,
        generate: async () => null,
        hasScramble: () => Boolean(state.rendered),
        restoreText() {},
        cancelPending: scramble.cancelPendingScramble,
        showScramble: (text) => { state.rendered = text; },
    });
    const retrySolve = createSolveRetry({
        foreground,
        allowed: interactions.allowed,
        captureInteraction: interactions.capture,
        battleLocked: () => battle() !== 'local',
        activeSession: () => manager.getActiveSessionId(),
        sessionType: () => manager.getActiveSessionScrambleType(),
        selectPuzzle: (id, type, shouldApply) => manager.setSessionScrambleType(id, type, { shouldApply }),
        retrySolveScramble: scramble.retrySolveScramble,
        currentText: scramble.getCurrentScramble,
        returnToTimer: () => { state.panel = 'timer'; },
    });
    return {
        state, manager, interactions, foreground, retrySolve,
        retry: (type = '444', options) => retrySolve({ scramble: "Rw U Rw'" }, type, options),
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
    for (const blocked of ['battle', 'joining', 'timer']) {
        const { state, retry } = harness();
        state.battle = blocked === 'battle';
        state.joining = blocked === 'joining';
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
    for (const blocked of ['timer', 'battle', 'joining', 'completed solve', 'teardown']) {
        const { state, retry, interactions, foreground } = harness();
        let finishPersistence;
        state.persistenceGate = new Promise((resolve) => { finishPersistence = resolve; });
        const pending = retry();
        assert.equal(state.applied.length, 1);
        assert.equal(scramble.getCurrentScramble(), 'current scramble');
        state.idle = blocked !== 'timer';
        state.battle = blocked === 'battle';
        state.joining = blocked === 'joining';
        if (blocked === 'completed solve') interactions.invalidate();
        if (blocked === 'teardown') foreground.dispose();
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
        const { state, retry, foreground } = harness();
        let finishPersistence;
        state.persistenceGate = new Promise((resolve) => { finishPersistence = resolve; });
        let detailOpen = true;
        const pending = retry('444', { shouldApply: () => detailOpen });
        assert.equal(state.applied.length, 1);
        if (reason === 'detail closed') detailOpen = false;
        else await foreground.draw();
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

test('same-puzzle retry preserves history and typed trainer metadata survives interruption', async () => {
    const { state, retrySolve, foreground } = harness();
    assert.equal(await retrySolve({ scramble: 'manual', isManual: true }, '333'), true);
    assert.deepEqual(state.applied, []);
    assert.equal(scramble.isCurrentScrambleManual(), true);
    assert.equal(scramble.getPrevScramble(), 'current scramble');
    assert.equal(await scramble.getNextScramble(), 'manual');
    const trainerCase = { trainerId: 'pll', caseId: 'ua' };
    const solve = { scramble: "R U R'", trainerCase, isManual: true };
    assert.equal(await retrySolve(solve, 'pll'), true);
    const pending = foreground.draw();
    foreground.interrupt();
    await pending;
    assert.equal(scramble.getCurrentScramble(), solve.scramble);
    assert.deepEqual(scramble.getCurrentTrainerCase(), trainerCase);
    assert.equal(scramble.isCurrentScrambleManual(), false);
});
