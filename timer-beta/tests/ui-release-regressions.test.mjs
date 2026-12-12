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

const dailyOpenSource = source.slice(
    source.indexOf('function showDailyStreakModal('),
    source.indexOf('\nlet currentScramble ='),
);
const trainerOpenSource = source.slice(
    source.indexOf('let trainerCasesOpenRequestId ='),
    source.indexOf('function closeTrainerCasesModal('),
);

function createDelayedDialogHarness(kind) {
    let finishImport;
    const modulePromise = new Promise((resolve) => { finishImport = resolve; });
    const state = { timer: 'idle', opens: 0 };
    const node = { replaceChildren() {}, focus() {}, setAttribute() {} };
    const context = vm.createContext({
        console,
        // Focus mode is disabled: this class cannot tell us whether the timer is active.
        document: { body: { classList: { contains: () => false } } },
        timer: { getState: () => state.timer },
        ensureDailyStreakModalModule: () => modulePromise,
        ensureTrainerCasesLoaded: () => modulePromise,
        trainerCasesOverlayEl: {
            classList: { add: () => { state.opens += 1; } },
            setAttribute() {},
        },
        CASE_TRAINER_CONFIGS: { oll: {} },
        HTMLElement: class {},
        isTrainerCasesModalOpen: () => state.opens > 0,
        pushHistoryState() {},
        getActiveCaseTrainerConfig: () => ({ getSelection: () => [] }),
        getEl: () => node,
        syncTrainerCasesModalCount() {},
        setupTrainerFamilyFilter() {},
        closeTrainerStatsDetailModal() {},
        trainerStatsRenderRequestId: 0,
        setTrainerCasesActiveTab() {},
        syncTrainerCasesScrollbarWidth() {},
        window: { requestAnimationFrame: (callback) => callback() },
    });
    vm.runInContext(timerIdleSource + dailyOpenSource + trainerOpenSource, context);
    return {
        state,
        open: () => kind === 'daily' ? context.showDailyStreakModal() : context.openTrainerCasesModal('oll'),
        finishImport: () => finishImport({ showDailyStreakModal: () => { state.opens += 1; } }),
        settled: () => modulePromise,
    };
}

for (const kind of ['daily', 'trainer']) {
    test(`a delayed ${kind} dialog cannot interrupt any active timer state without focus mode`, async () => {
        for (const timerState of ['holding', 'ready', 'inspection-primed', 'inspecting', 'inspection-holding', 'inspection-ready', 'running']) {
            const h = createDelayedDialogHarness(kind);
            const open = h.open();
            h.state.timer = timerState;
            h.finishImport();
            await h.settled();
            await open;
            assert.equal(h.state.opens, 0, timerState);
        }
    });

    test(`a delayed ${kind} dialog still opens when the timer is idle or stopped`, async () => {
        for (const timerState of ['idle', 'stopped']) {
            const h = createDelayedDialogHarness(kind);
            const open = h.open();
            h.state.timer = timerState;
            h.finishImport();
            await h.settled();
            await open;
            assert.equal(h.state.opens, 1, timerState);
        }
    });
}

const hardwareConnectSource = source.slice(
    source.indexOf('async function connectHardwareInput('),
    source.indexOf('async function reconcileHardwareTimeEntryMode('),
);

function createHardwareImportHarness(mode) {
    let finishImport;
    const modulePromise = new Promise((resolve) => { finishImport = resolve; });
    const state = { mode, connects: [], disconnects: 0, successes: 0 };
    const context = vm.createContext({
        currentHardwareSelectionTask: 1,
        TIME_ENTRY_MODE_STACKMAT: 'stackmat', TIME_ENTRY_MODE_BLUETOOTH: 'bluetooth',
        isHardwareTimeEntryMode: (value) => ['stackmat', 'bluetooth'].includes(value),
        getHardwareModeLabel: () => mode,
        getSelectedTimeEntryMode: () => state.mode,
        setHardwareInputStatus() {},
        ensureStackmatInput: () => modulePromise,
        ensureBluetoothTimerInput: () => modulePromise,
        settings: { get: () => 'selected-microphone' },
        resetBluetoothSession() {},
        refreshHardwareInputStatus() {},
        syncStackmatDeviceControls() {},
        disconnectHardwareInput: async () => { state.disconnects += 1; },
        showHardwareTimerAlert: (_, options) => { if (options.isSuccess) state.successes += 1; },
    });
    vm.runInContext(hardwareConnectSource, context);
    return {
        state,
        connect: () => context.connectHardwareInput(mode),
        changeSelection: (nextMode) => {
            state.mode = nextMode;
            context.currentHardwareSelectionTask += 1;
        },
        finishImport: () => finishImport({ connect: async (options) => { state.connects.push(options); } }),
    };
}

for (const mode of ['stackmat', 'bluetooth']) {
    test(`${mode} does not prompt for a connection after changing mode during its first import`, async () => {
        const h = createHardwareImportHarness(mode);
        const connection = h.connect();
        h.changeSelection('timer');
        h.finishImport();
        assert.equal(await connection, false);
        assert.equal(h.state.connects.length, 0);
        assert.equal(h.state.disconnects, 0);
        assert.equal(h.state.successes, 0);
    });

    test(`${mode} only connects the latest selection when imports overlap`, async () => {
        const h = createHardwareImportHarness(mode);
        const first = h.connect();
        h.changeSelection(mode);
        const second = h.connect();
        h.finishImport();
        assert.equal(await first, false);
        assert.equal(await second, true);
        assert.equal(h.state.connects.length, 1);
        if (mode === 'stackmat') assert.equal(h.state.connects[0].deviceId, 'selected-microphone');
        else assert.equal(h.state.connects[0], undefined);
        assert.equal(h.state.successes, 1);
    });
}
