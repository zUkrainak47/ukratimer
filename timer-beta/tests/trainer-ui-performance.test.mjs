import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { CMLL_CASES, ZBLL_CASES } from '../js/worker-trainer-cases.js';
import { OLL_CASES } from '../js/oll-cases.js';
import { PLL_CASES } from '../js/pll-cases.js';
import { createTrainerCaseSvg, getTrainerCaseSvgGeometry, getTrainerCaseSvgPaths } from '../js/trainer-case-svg.js';
import { applyScramble, getLastLayerPreviewLayout, lastLayerFaceletsToCube } from '../js/cube-display.js';

const appSource = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const section = (start, end) => appSource.slice(appSource.indexOf(start), appSource.indexOf(end, appSource.indexOf(start)));
const bulkSelectionSource = [
    section('function getVisibleTrainerCases(', 'function createGridPreviewRenderer('),
    section('function getTrainerCasesModalDraftSelection(', 'function syncTrainerCaseGroupToggles('),
    section('function setTrainerInputChecked(', 'function renderTrainerCaseGrid('),
    section('function setupTrainerFamilyFilter(', 'function syncTrainerCasesScrollbarWidth('),
].join('\n');

function selectionHarness(cases = ZBLL_CASES) {
    const config = { cases, caseIds: cases.map((entry) => entry.id), filterByFamily: cases === ZBLL_CASES, scrambleType: cases === ZBLL_CASES ? 'zbll' : 'pll' };
    const initial = config.caseIds.filter((_, index) => index % 3 === 0);
    const draft = new Set(initial);
    const select = { replaceChildren(...options) { this.options = options; } };
    let syncs = 0;
    const context = vm.createContext({
        trainerCasesInitialSelection: initial, trainerCasesDraft: draft,
        trainerCasesFamilyFilters: new Map(), trainerCasesFamilyFilter: '',
        getActiveCaseTrainerConfig: () => config,
        getEl: () => select,
        document: {
            createElement: () => ({}),
            querySelectorAll: () => context.getVisibleTrainerCases(config).map(({ id }) => ({
                dataset: { caseId: id }, checked: draft.has(id),
            })),
        },
        syncTrainerCasesModalCount: () => { syncs += 1; },
    });
    vm.runInContext(bulkSelectionSource, context);
    context.setupTrainerFamilyFilter(config);
    return {
        initial, draft, select,
        show: (family) => { context.trainerCasesFamilyFilter = family; },
        visible: () => context.getVisibleTrainerCases(config),
        apply: context.applyTrainerBulkSelection,
        saved: context.getTrainerCasesModalDraftSelection,
        dirty: context.isTrainerCasesSelectionDirty,
        syncs: () => syncs,
    };
}

for (const action of ['all', 'none', 'invert']) {
    test(`ZBLL ${action} applies to the selected family and preserves every other family`, () => {
        for (const family of ['U', 'H', 'PLL']) {
            const h = selectionHarness();
            h.show(family);
            assert.ok(h.visible().every((entry) => entry.family === family));
            h.apply(action);
            assert.equal(h.syncs(), 1);
            h.show('T');
            const selected = new Set(h.saved());
            for (const { id, family: current } of ZBLL_CASES) {
                const before = h.initial.includes(id);
                const expected = current === family ? (action === 'all' ? true : action === 'none' ? false : !before) : before;
                assert.equal(selected.has(id), expected, `${family}: ${id}`);
            }
        }
    });
}

test('All families is the default and edits survive family changes, including dirty state', () => {
    const h = selectionHarness();
    assert.equal(h.select.value, '');
    assert.equal(h.select.options[0].textContent, 'All families');
    assert.equal(h.visible().length, 493);
    assert.equal(h.dirty(), false);
    h.apply('none');
    assert.equal(h.saved().length, 0);
    h.show('U');
    h.apply('all');
    h.show('H');
    assert.equal(h.dirty(), true);
    assert.equal(h.saved().length, 72);
    h.apply('all');
    h.show('');
    assert.equal(h.saved().length, 112);
    h.apply('invert');
    assert.equal(h.saved().length, 381);
    const pll = selectionHarness(PLL_CASES);
    pll.apply('none');
    assert.equal(pll.saved().length, 0);
    pll.apply('all');
    assert.equal(pll.saved().length, 21);
});

test('full ZBLL grids defer offscreen SVG creation and disconnect when filtered', () => {
    let observer;
    class Observer {
        constructor(callback) { this.callback = callback; observer = this; }
        observe(target) { this.last = target; }
        unobserve(target) { assert.equal(target, this.last); }
        disconnect() { this.closed = true; }
    }
    const context = vm.createContext({
        document: svgDocument(), trainerPreviewObservers: new Map(),
        IntersectionObserver: Observer, trainerCasesFamilyFilter: '',
        createTrainerCasePreview: (entry) => entry.id,
    });
    vm.runInContext(section('function createGridPreviewRenderer(', 'function renderTrainerStatsGrid('), context);
    const root = {};
    const render = context.createGridPreviewRenderer({ filterByFamily: true }, root, 'trainer-case-preview');
    const previews = ZBLL_CASES.map(render);
    assert.equal(previews[0], ZBLL_CASES[0].id);
    assert.equal(previews.at(-1), observer.last);
    let rendered;
    observer.last.replaceWith = (value) => { rendered = value; };
    observer.callback([{ target: observer.last, isIntersecting: true }]);
    assert.equal(rendered, ZBLL_CASES.at(-1).id);
    context.trainerCasesFamilyFilter = 'H';
    const filtered = context.createGridPreviewRenderer({ filterByFamily: true }, root, 'trainer-case-preview');
    assert.ok(observer.closed);
    assert.deepEqual(ZBLL_CASES.slice(-40).map(filtered), ZBLL_CASES.slice(-40).map((entry) => entry.id));
});

function svgDocument() {
    return {
        createElement(tagName) { return this.createElementNS(null, tagName); },
        createElementNS(namespace, tagName) {
            return {
                namespace, tagName, attributes: new Map(), children: [], dataset: {},
                classList: { add() {} },
                setAttribute(name, value) { this.attributes.set(name, value); },
                append(...nodes) { this.children.push(...nodes); },
                appendChild(child) { this.children.push(child); },
            };
        },
    };
}

test('case tiles show compact identifiers while checkboxes retain full trainer names', () => {
    const document = svgDocument();
    const grid = { classList: { toggle() {} }, replaceChildren(fragment) { this.tiles = fragment.children; } };
    const config = {};
    document.createDocumentFragment = () => document.createElement('fragment');
    const context = vm.createContext({
        document, trainerCasesDraft: new Set(), trainerCasesFamilyFilter: '',
        getEl: (id) => id === 'trainer-cases-grid' ? grid : {},
        getActiveCaseTrainerConfig: () => config, getVisibleTrainerCases: () => config.cases,
        createGridPreviewRenderer: () => () => document.createElement('svg'),
        syncTrainerCasesModalCount() {},
    });
    vm.runInContext(section('function renderTrainerCaseGrid(', 'function setupTrainerFamilyFilter('), context);
    for (const cases of [CMLL_CASES, ZBLL_CASES, PLL_CASES]) {
        config.cases = cases;
        context.renderTrainerCaseGrid();
        assert.equal(grid.tiles.length, cases.length);
        grid.tiles.forEach((tile, index) => {
            const [checkbox, , label] = tile.children;
            const { name } = cases[index];
            assert.equal(checkbox.attributes.get('aria-label'), name);
            assert.equal(label.textContent, name.replace(/^(CMLL|ZBLL) /, ''));
        });
    }
});

test('ZBLL SVGs use the canvas geometry, rounded clipping, borders, and correct sticker colours', () => {
    const document = svgDocument();
    const layout = getLastLayerPreviewLayout(108, 108);
    const { cellSize, faceSize, stripSize, faceX: x, faceY: y } = layout;
    const format = (values) => values.map((value) => Number(value.toFixed(5))).join(',');
    for (const entry of ZBLL_CASES) {
        const cube = lastLayerFaceletsToCube(entry.previewFace);
        const expected = new Map();
        const set = (color, left, top, w, h) => expected.set(format([left, top, w, h]), color);
        cube[0].forEach((color, i) => set(color, x + i % 3 * cellSize, y + Math.floor(i / 3) * cellSize, cellSize, cellSize));
        for (let i = 0; i < 3; i += 1) {
            set(cube[5][2 - i], x + i * cellSize, y - stripSize, cellSize, stripSize);
            set(cube[2][i], x + i * cellSize, y + faceSize, cellSize, stripSize);
            set(cube[4][i], x - stripSize, y + i * cellSize, stripSize, cellSize);
            set(cube[1][2 - i], x + faceSize, y + i * cellSize, stripSize, cellSize);
        }
        const paths = getTrainerCaseSvgPaths(entry.previewFace);
        const actual = new Map();
        for (const { color, fill, d } of paths) {
            assert.ok(fill.startsWith('var(--preview-cube-'));
            for (const match of d.matchAll(/M([\d.]+) ([\d.]+)h([\d.]+)v([\d.]+)h-[\d.]+Z/g)) {
                actual.set(match.slice(1).join(','), color);
            }
        }
        assert.equal(actual.size, 21, entry.id);
        assert.deepEqual(actual, expected, entry.id);
        const svg = createTrainerCaseSvg(entry.previewFace, document);
        const [defs, stickers, outline, dividers] = svg.children;
        const clip = defs.children[0];
        assert.equal(clip.tagName, 'clipPath');
        assert.equal(stickers.attributes.get('clip-path'), `url(#${clip.attributes.get('id')})`);
        assert.equal(clip.children[0].attributes.get('d'), outline.attributes.get('d'));
        assert.equal(outline.attributes.get('d').match(/A/g).length, 12, 'round all four face corners and the eight outer band corners');
        assert.equal(outline.attributes.get('d').match(/M/g).length, 5, 'one face and four continuous side bands');
        assert.equal(dividers.attributes.get('d').match(/M/g).length, 12, 'draw internal grid lines separately from the outlines');
        assert.equal(outline.attributes.get('stroke-width'), String(layout.outlineWidth));
        assert.ok(stickers.children.length <= 7, 'keep grouped sticker geometry compact');
        assert.equal(getTrainerCaseSvgPaths(entry.previewFace), paths, 'reuse geometry across reopens');
    }
    const stats = createTrainerCaseSvg(ZBLL_CASES[0].previewFace, document, { size: 62 });
    assert.equal(stats.attributes.get('viewBox'), '0 0 62 62');
    assert.equal(stats.children[2].attributes.get('stroke-width'), '1.5', 'match the canvas minimum border width at stats size');
    assert.deepEqual(Object.fromEntries(Object.keys(layout).map((key) => [key, getTrainerCaseSvgGeometry()[key]])), layout);
});

test('all four trainers use the same SVGs for cases, stats, and detail previews; family filtering remains specific to ZBLL', () => {
    const previewSource = appSource.slice(appSource.indexOf('function createTrainerCasePreview('), appSource.indexOf('function renderTrainerStatsGrid('));
    const configSource = appSource.slice(appSource.indexOf('const CASE_TRAINER_CONFIGS ='), appSource.indexOf('const TRAINER_CASE_GROUP_ORDER ='));
    const document = svgDocument();
    const noop = () => {};
    const context = vm.createContext({
        document,
        createTrainerCaseSvg: (source, _document, options) => createTrainerCaseSvg(source, document, options),
        OLL_CASE_IDS: [], PLL_CASE_IDS: [], CMLL_CASE_IDS: [], ZBLL_CASE_IDS: [],
        getOllCaseSelection: noop, setOllCaseSelection: noop, getPllCaseSelection: noop, setPllCaseSelection: noop,
        getTrainerCaseSelection: noop, setTrainerCaseSelection: noop,
    });
    const configs = vm.runInContext(configSource + '; CASE_TRAINER_CONFIGS;', context);
    vm.runInContext(previewSource, context);
    for (const [id, cases] of Object.entries({ oll: OLL_CASES, pll: PLL_CASES, cmll: CMLL_CASES, zbll: ZBLL_CASES })) {
        assert.equal(Boolean(configs[id].filterByFamily), id === 'zbll');
        assert.equal(configs[id].previewRenderer, undefined, 'no trainer-specific rendering exceptions');
        for (const entry of cases) {
            for (const [className, size] of [['trainer-case-preview', 108], ['trainer-stat-preview', 62], ['trainer-stats-detail-diagram', 86]]) {
                const svg = context.createTrainerCasePreview(entry, className, configs[id]);
                assert.equal(svg.tagName, 'svg');
                assert.equal(svg.dataset.caseId, entry.id);
                assert.equal(svg.attributes.get('viewBox'), `0 0 ${size} ${size}`);
                assert.equal(svg.children.length, 4, 'rounded diagram is complete before scrolling');
            }
        }
    }
});

test('OLL SVGs preserve yellow/grey recognition diagrams while PLL and CMLL preserve their colour rules', () => {
    for (const entry of OLL_CASES) {
        const cube = applyScramble(entry.setup);
        const yellowCount = [...cube[0], ...cube[1].slice(0, 3), ...cube[2].slice(0, 3), ...cube[4].slice(0, 3), ...cube[5].slice(0, 3)].filter((color) => color === 0).length;
        const paths = getTrainerCaseSvgPaths(entry, 108, { greyNonYellow: true });
        assert.ok(paths.every(({ color }) => color === 0 || color === -1));
        assert.equal(paths.find(({ color }) => color === 0).d.match(/M/g).length, yellowCount);
        assert.equal(paths.reduce((count, { d }) => count + d.match(/M/g).length, 0), 21);
    }
    for (const entry of PLL_CASES) {
        assert.ok(getTrainerCaseSvgPaths(entry).every(({ color }) => color >= 0), 'PLL retains all sticker colours');
    }
    for (const entry of CMLL_CASES) {
        const colors = new Set(getTrainerCaseSvgPaths(entry).map(({ color }) => color));
        assert.ok(colors.has(-1), 'CMLL retains its ignored edges');
        assert.ok(colors.size > 2, 'CMLL retains coloured corners');
    }
});

test('case setup simulation is cached across case, stats, and detail SVGs', () => {
    let reads = 0;
    const entry = { get setup() { reads += 1; return OLL_CASES[0].setup; } };
    const first = getTrainerCaseSvgPaths(entry, 108, { greyNonYellow: true });
    getTrainerCaseSvgPaths(entry, 62, { greyNonYellow: true });
    getTrainerCaseSvgPaths(entry, 86, { greyNonYellow: true });
    assert.equal(getTrainerCaseSvgPaths(entry, 108, { greyNonYellow: true }), first);
    assert.equal(reads, 1);
});

test('stats render once after loading, using the latest family and only its solve count', async () => {
    const grid = {
        setAttribute(name, value) { this[name] = value; },
        replaceChildren(fragment) { this.cards = fragment?.children ?? []; },
    };
    const status = {};
    const element = () => ({
        children: [], dataset: {}, classList: { toggle() {} },
        append(...nodes) { this.children.push(...nodes); },
        appendChild(node) { this.children.push(node); },
    });
    let previews = 0;
    let finish;
    const context = vm.createContext({
        activeCaseTrainerId: 'zbll', trainerStatsScope: 'session', trainerStatsRenderRequestId: 0,
        trainerStatsSelectedCaseId: null, trainerCasesFamilyFilter: '', trainerPreviewObservers: new Map(),
        sessionManager: { getActiveSessionId: () => 'a' },
        document: { createElement: element, createDocumentFragment: element },
        window: { requestAnimationFrame() {} },
        getEl: (id) => id === 'trainer-stats-grid' ? grid : id === 'trainer-stats-status' ? status : null,
        getActiveCaseTrainerConfig: () => ({ cases: ZBLL_CASES, filterByFamily: true }),
        collectTrainerStatsEntries: () => new Promise((resolve) => { finish = resolve; }),
        createTrainerCasePreview: () => { previews += 1; return element(); },
        getTrainerCaseStatsSummary: (entries) => ({ attempts: entries.length }),
        formatTrainerStatValue() {}, syncTrainerStatsControls() {}, syncTrainerCasesScrollbarWidth() {},
        closeTrainerStatsDetailModal() {},
    });
    vm.runInContext(section('function getVisibleTrainerCases(', 'function syncTrainerStatsControls(')
        + section('async function renderTrainerStats()', 'function setTrainerCasesActiveTab('), context);
    const loading = context.renderTrainerStats();
    assert.equal(previews, 0);
    assert.equal(grid['aria-busy'], 'true');
    context.trainerCasesFamilyFilter = 'H';
    finish(new Map([['h4-8', [{}]], ['u1-1', [{}, {}]]]));
    await loading;
    assert.equal(grid['aria-busy'], 'false');
    assert.equal(grid.cards.length, 40);
    assert.equal(grid.cards.at(-1).children[1].children[0].textContent, 'H4-8');
    assert.equal(previews, 40);
    assert.equal(status.textContent, '1 included solve.');
});
