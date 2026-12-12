import test from 'node:test';
import assert from 'node:assert/strict';

const storedValues = new Map();
globalThis.localStorage = {
    getItem(key) {
        return storedValues.has(key) ? storedValues.get(key) : null;
    },
    setItem(key, value) {
        storedValues.set(key, String(value));
    },
    removeItem(key) {
        storedValues.delete(key);
    },
};

const idleCallbacks = [];
globalThis.window = {
    setTimeout,
    clearTimeout,
    requestIdleCallback(callback) {
        idleCallbacks.push(callback);
        return idleCallbacks.length;
    },
};

const {
    getCurrentScramble,
    getCurrentTrainerCase,
    getScramble,
    isCurrentScrambleManual,
    setCurrentScramble,
    setTrainerCaseSelection,
    setScrambleType,
} = await import('../js/scramble.js');

test('a scramble request from the previous type cannot overwrite the current trainer scramble', async () => {
    setScrambleType('ll');
    const staleOllRequest = getScramble();

    setScrambleType('pll');
    const currentPllRequest = getScramble();

    assert.equal(await staleOllRequest, null);
    assert.match(await currentPllRequest, /\S/);
    assert.equal(getCurrentTrainerCase()?.trainerId, 'pll');
});

test('a scramble request using a previous trainer selection is discarded', async () => {
    setScrambleType('pll');
    setTrainerCaseSelection('pll', ['ua', 'ub']);
    const staleSelectionRequest = getScramble();

    setTrainerCaseSelection('pll', ['h']);
    const currentSelectionRequest = getScramble();

    assert.equal(await staleSelectionRequest, null);
    assert.match(await currentSelectionRequest, /\S/);
    assert.deepEqual(getCurrentTrainerCase(), { trainerId: 'pll', caseId: 'h' });
});

test('setting a manual scramble invalidates an in-flight generated scramble', async () => {
    const staleGeneratedRequest = getScramble();
    setCurrentScramble("R U R' U'");

    assert.equal(await staleGeneratedRequest, null);
    assert.equal(getCurrentScramble(), "R U R' U'");
    assert.equal(isCurrentScrambleManual(), true);
    assert.equal(getCurrentTrainerCase(), null);
});

test('previous always returns the scramble just used across repeated attempts', async () => {
    const { getPrevScramble, getNextScramble, getCurrentTrainerCase } = await import('../js/scramble.js');
    setScrambleType('pll');
    setTrainerCaseSelection('pll', ['h']);
    const original = await getScramble();
    await getScramble();
    for (let attempt = 0; attempt < 3; attempt += 1) {
        assert.equal(getPrevScramble(), original);
        assert.deepEqual(getCurrentTrainerCase(), { trainerId: 'pll', caseId: 'h' });
        await getScramble();
    }
    assert.equal(getPrevScramble(), original);
    const queued = await getNextScramble();
    assert.equal(getCurrentScramble(), queued);
});

test('retry switches types, preserves exact text and existing trainer cases, and cancels pending generation', async () => {
    const { retrySolveScramble, getCurrentScrambleType, getSelectedScrambleType, getPrevScramble } = await import('../js/scramble.js');
    setScrambleType('ll');
    const stale = getScramble();
    const solve = { scramble: "R U R' U'", trainerCase: { trainerId: 'pll', caseId: 'ua' } };
    assert.equal(retrySolveScramble(solve), true);
    assert.equal(await stale, null);
    assert.equal(getCurrentScramble(), solve.scramble);
    assert.equal(getSelectedScrambleType(), 'pll');
    assert.equal(getCurrentScrambleType(), 'pll');
    assert.deepEqual(getCurrentTrainerCase(), solve.trainerCase);
    await getScramble();
    assert.equal(getPrevScramble(), solve.scramble);
    assert.deepEqual(getCurrentTrainerCase(), solve.trainerCase);
    assert.equal(retrySolveScramble({ scramble: '' }, '333'), false);
    assert.equal(getCurrentScramble(), solve.scramble);
    assert.equal(retrySolveScramble({ scramble: "U R2 F'", isManual: true }, '222'), true);
    assert.equal(getCurrentScramble(), "U R2 F'");
    assert.equal(isCurrentScrambleManual(), true);
    assert.equal(retrySolveScramble({ scramble: "  R U R' U'  " }, 'pll'), true);
    assert.equal(getCurrentScramble(), "  R U R' U'  ");
    assert.equal(getCurrentTrainerCase(), null);
});

test('retrying typed trainer times preserves case metadata until the scramble is edited', async () => {
    const { retrySolveScramble, getPrevScramble } = await import('../js/scramble.js');
    for (const trainerCase of [
        { trainerId: 'oll', caseId: '1' },
        { trainerId: 'pll', caseId: 'ua' },
    ]) {
        const solve = { scramble: "R U R' U'", isManual: true, trainerCase };
        assert.equal(retrySolveScramble(solve), true);
        assert.deepEqual(getCurrentTrainerCase(), trainerCase);
        assert.equal(isCurrentScrambleManual(), false);
        await getScramble();
        assert.equal(getPrevScramble(), solve.scramble);
        assert.deepEqual(getCurrentTrainerCase(), trainerCase);
        setCurrentScramble('R U2');
        assert.equal(getCurrentTrainerCase(), null);
        assert.equal(isCurrentScrambleManual(), true);
        assert.equal(solve.isManual, true);
        assert.deepEqual(solve.trainerCase, trainerCase);
    }
});
