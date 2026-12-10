import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const distributionSource = source.slice(
    source.indexOf('async function showScopedTimeDistribution()'),
    source.indexOf('function reconcileSelectedSolveState('),
);
const optionsSource = source.slice(
    source.indexOf('function getDistributionOptionsForContext('),
    source.indexOf('async function showScopedTimeDistribution()'),
);
const timerIdleSource = source.slice(
    source.indexOf('function canOpenSettingsPanel()'),
    source.indexOf('function toggleDeltaDisplayShortcut()'),
);

function createDistributionHarness() {
    let finishImport;
    const modulePromise = new Promise((resolve) => { finishImport = resolve; });
    const shown = [];
    const state = {
        session: { name: 'Session A', solves: [{ id: 'a', time: 10000, phase: 2000 }] },
        timer: 'idle',
        searchId: null,
        source: 'time',
    };
    const context = vm.createContext({
        console,
        ensureDistributionModule: () => modulePromise,
        timer: { getState: () => state.timer },
        sessionManager: { getActiveSession: () => state.session },
        getSearchScopedSolves: () => state.session.solves.filter((solve) => !state.searchId || solve.id === state.searchId),
        getGraphDistributionSourceData: (solves) => ({
            sourceContext: { label: state.source, times: solves.map((solve) => solve[state.source]) },
        }),
    });
    vm.runInContext(timerIdleSource + optionsSource + distributionSource, context);
    return {
        state,
        shown,
        open: () => context.showScopedTimeDistribution(),
        finishImport: () => finishImport({ showTimeDistributionModal: (solves, options) => shown.push({ solves, options }) }),
    };
}

test('first distribution open uses session, search, and phase source selected while its module loads', async () => {
    const h = createDistributionHarness();
    const open = h.open();
    assert.equal(h.shown.length, 0);
    h.state.session = { name: 'Session B', solves: [
        { id: 'b1', time: 20000, phase: 3000 },
        { id: 'b2', time: 30000, phase: 4000 },
    ] };
    h.state.searchId = 'b2';
    h.state.source = 'phase';
    h.finishImport();
    await open;
    assert.equal(h.shown.length, 1);
    assert.deepEqual(h.shown[0].solves.map((solve) => solve.id), ['b2']);
    assert.equal(h.shown[0].options.sessionName, 'Session B');
    assert.equal(h.shown[0].options.sourceLabel, 'phase');
    assert.deepEqual(h.shown[0].options.times, [4000]);
});

test('a delayed distribution open does not interrupt an active timer', async () => {
    for (const timerState of ['holding', 'ready', 'inspection-primed', 'inspecting', 'inspection-holding', 'inspection-ready', 'running']) {
        const h = createDistributionHarness();
        const open = h.open();
        h.state.timer = timerState;
        h.finishImport();
        await open;
        assert.equal(h.shown.length, 0, timerState);
    }
});
