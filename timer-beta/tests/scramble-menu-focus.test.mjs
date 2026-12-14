import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const positioning = source.slice(source.indexOf('function positionScrambleTypeMenu('), source.indexOf('function closeCustomSelectMenus()'));
const controls = source.slice(source.indexOf('function initScrambleControls()'), source.indexOf('// ──── Table Sorting ────'));

class Element {
    constructor() {
        const classes = new Set();
        this.classList = {
            contains: (name) => classes.has(name),
            add: (...names) => names.forEach((name) => classes.add(name)),
            remove: (...names) => names.forEach((name) => classes.delete(name)),
            toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name),
        };
        this.style = { setProperty() {}, removeProperty() {} };
        this.dataset = {};
        this.listeners = new Map();
        this.offsetHeight = 200;
        this.offsetWidth = this.scrollWidth = 120;
    }
    addEventListener(type, handler) { this.listeners.set(type, handler); }
    setAttribute() {}
    querySelector() { return null; }
    getBoundingClientRect() { return { top: 100, bottom: 300, left: 100, right: 220, width: 120, height: 200 }; }
    async emit(type, target = this) { await this.listeners.get(type)?.({ target, stopPropagation() {} }); }
}

function createMenu(previousType) {
    const scroll = { scrollTop: 0, clientHeight: 200 };
    const types = ['333', '222', '444', '555', '666', '777', 'pyram', 'minx', 'skewb', 'sq1', 'clock', 'fto'];
    const options = types.map((type, row) => {
        const option = new Element();
        option.dataset = { scrambleType: type, scramblePuzzle: type };
        option.closest = (selector) => selector === '.scramble-type-puzzle-option' ? option : null;
        option.scrollIntoView = () => {
            const top = row * 34, bottom = top + 30;
            if (top < scroll.scrollTop) scroll.scrollTop = top;
            else if (bottom > scroll.scrollTop + scroll.clientHeight) scroll.scrollTop = bottom - scroll.clientHeight;
        };
        return option;
    });
    const menu = new Element(), button = new Element(), dropdown = new Element();
    const mainPanel = new Element(), subsetPanel = new Element();
    menu.id = 'scramble-type-menu-desktop';
    menu.querySelector = (selector) => ({ '.scramble-type-btn': button, '.scramble-type-dropdown': dropdown })[selector] || null;
    mainPanel.querySelector = (selector) => selector.endsWith('.active')
        ? options.find((option) => option.classList.contains('active'))
        : options.find((option) => selector.includes(`"${option.dataset.scramblePuzzle}"`));
    dropdown.contains = (option) => options.includes(option);
    const nodes = new Map(['scramble-text', 'scramble-input', 'btn-copy-scramble', 'btn-edit-scramble',
        'btn-prev-scramble', 'btn-next-scramble', 'scramble-container', 'scramble-text-wrapper']
        .map((id) => [id, new Element()]));
    let selectedType = previousType, reloads = 0;
    const syncSelection = () => options.forEach((option) => option.classList.toggle('active', option.dataset.scrambleType === selectedType));
    const context = vm.createContext({
        interactions: { capture: () => () => true },
        canUseAppControls: () => true,
        Element, HTMLElement: Element, HTMLButtonElement: Element,
        window: { innerWidth: 1000, innerHeight: 800, addEventListener() {} },
        document: {
            getElementById: (id) => nodes.get(id) || null,
            querySelectorAll: () => [menu],
            addEventListener() {},
        },
        getEl: (id) => nodes.get(id) || null,
        getComputedStyle: () => ({ getPropertyValue: () => '8px' }),
        ensureScrambleTypeDropdownPanels: () => ({ mainPanel, subsetPanel }),
        mobileViewportQuery: { matches: false },
        coarsePointerQuery: { matches: false },
        battleManager: { isJoined: () => false },
        isBattleEnvironmentActive: false,
        getSelectedScrambleType: () => selectedType,
        getScramblePuzzleId: () => selectedType,
        puzzleHasScrambleSubsets: (type) => type === '333' || type === '222',
        showScrambleSubsetDropdown: (_menu, type) => {
            menu.classList.add('subset-open');
            menu.dataset.subsetPuzzleId = menu.dataset.subsetAnchorPuzzleId = type;
        },
        hideScrambleSubsetDropdown: () => menu.classList.remove('subset-open'),
        closeCustomSelectMenus() {},
        closeScrambleTypeMenus: () => menu.classList.remove('open'),
        syncScrambleTypeMenus: syncSelection,
        applyActiveSessionScrambleType: async (type) => {
            const changed = selectedType !== type;
            selectedType = type;
            syncSelection();
            return changed;
        },
        reloadScrambleForSelectedType: async () => { reloads += 1; },
    });
    vm.runInContext(`${positioning}\n${controls}\ninitScrambleControls();`, context);
    return { scroll, button, dropdown, menu, options, selected: () => selectedType, reloads: () => reloads };
}

for (const previousType of ['sq1', 'clock', 'fto']) {
    for (const nextType of ['333', '222']) {
        test(`first click selects ${nextType} after scrolling up from ${previousType}`, async () => {
            const h = createMenu(previousType);
            await h.button.emit('click');
            assert.ok(h.scroll.scrollTop > 0, 'opening the menu should still reveal its selected puzzle');
            h.scroll.scrollTop = 0; // User scrolls to the top.
            const target = h.options.find((option) => option.dataset.scrambleType === nextType);

            // Browsers focus the pressed button before dispatching its click.
            // Scrolling here moves the release away from the original target.
            await h.dropdown.emit('focusin', target);
            assert.equal(h.scroll.scrollTop, 0, 'focus must leave the pressed option under the pointer');
            assert.equal(h.menu.dataset.subsetPuzzleId, nextType, 'focus should still open the appropriate subset menu');
            await h.dropdown.emit('click', target);
            assert.equal(h.selected(), nextType);
            assert.equal(h.reloads(), 1);
            assert.equal(h.menu.classList.contains('open'), false);
        });
    }
}
