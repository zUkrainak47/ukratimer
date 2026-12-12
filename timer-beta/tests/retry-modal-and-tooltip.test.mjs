import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { inferScrambleType } from '../src/domain/scrambles.ts';

const modal = fs.readFileSync(new URL('../js/modal.js', import.meta.url), 'utf8');
const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const toastSource = modal.slice(modal.indexOf('function showMobileExportToast('), modal.indexOf('function clearModalGhostClickGuard('));
const retrySource = modal.slice(modal.indexOf('function renderRetryActions('), modal.indexOf('export function setModalCloseHandler('));
const tooltipSource = app.slice(app.indexOf('function shouldShowShortcutTooltip('), app.indexOf('function shouldHideShortcutTooltipForOpenedMenu('));

function classList() {
    const values = new Set();
    return {
        add: (value) => values.add(value),
        remove: (value) => values.delete(value),
        contains: (value) => values.has(value),
        toggle(value, enabled) { enabled ? values.add(value) : values.delete(value); },
    };
}

function modalHarness({ mobile = false, secondary = false, type = '333', result = 'Leave battle mode to retry a solve.', error = null, onRetry = null } = {}) {
    const source = { type: 'single', solve: { scramble: "R U R' U R U2 R'", sessionId: 'historical-session' } };
    const primaryToast = { classList: classList() };
    const secondaryToast = { classList: classList() };
    const buttons = new Map(['modal', 'modal-secondary'].map((layer) => [layer, { setAttribute() {} }]));
    const overlay = {
        classList: classList(),
        querySelectorAll: (selector) => [buttons.get(selector.includes('modal-secondary') ? 'modal-secondary' : 'modal')],
    };
    overlay.classList.add('active');
    const calls = [];
    const durations = [];
    const context = vm.createContext({
        console: { error() {} },
        document: { getElementById: () => null },
        window: { clearTimeout() {}, setTimeout: (_callback, duration) => durations.push(duration) },
        sessionManager: { getActiveSessionScrambleType: () => type },
        getSolveScrambleType: (solve, preferred) => inferScrambleType(solve?.scramble, preferred),
        SCRAMBLE_TYPE_OPTIONS: [],
        MODAL_LAYER_PRIMARY: 'primary',
        MODAL_LAYER_SECONDARY: 'secondary',
        _overlay: overlay,
        _mobileExportToast: primaryToast,
        _secondaryMobileExportToast: secondaryToast,
        _mobileExportToastTimeout: null,
        _secondaryMobileExportToastTimeout: null,
        getActiveModalLayer: () => secondary ? 'secondary' : 'primary',
        isMobileDetailLayout: () => mobile,
        _currentModalSource: secondary ? null : source,
        _secondaryModalSource: secondary ? source : null,
        _commentInput: null,
        _isRetryingSolve: false,
        _onPrimaryModalClose: null,
        _onRetrySolve: async (solve, selectedType, options) => {
            calls.push({ solve, type: selectedType });
            if (onRetry) return onRetry(options);
            if (error) throw error;
            return result;
        },
        closeSecondaryModal() { context._secondaryModalSource = null; },
        closeModal() { overlay.classList.remove('active'); context._currentModalSource = null; },
    });
    vm.runInContext(toastSource + retrySource, context);
    return {
        source, calls, durations, overlay, primaryToast, secondaryToast, buttons,
        close: () => secondary ? context.closeSecondaryModal() : context.closeModal(),
        replaceSource: () => { context[secondary ? '_secondaryModalSource' : '_currentModalSource'] = { ...source }; },
        retry: () => context.retryModalSolve(secondary ? 'modal-secondary' : 'modal'),
    };
}

test('retry errors are visible on desktop and mobile in the initiating modal layer', async () => {
    for (const mobile of [false, true]) {
        for (const secondary of [false, true]) {
            for (const error of [null, new Error('Persistence failed')]) {
                const h = modalHarness({ mobile, secondary, error });
                await h.retry();
                const toast = secondary ? h.secondaryToast : h.primaryToast;
                const other = secondary ? h.primaryToast : h.secondaryToast;
                assert.equal(toast.textContent, error
                    ? 'Could not retry this solve. Please try again.'
                    : 'Leave battle mode to retry a solve.');
                assert.equal(toast.classList.contains('visible'), true);
                assert.equal(other.classList.contains('visible'), false);
                assert.deepEqual(h.durations, [4000]);
                assert.equal(h.overlay.classList.contains('active'), true);
                assert.equal(h.buttons.get(secondary ? 'modal-secondary' : 'modal').disabled, false);
            }
        }
    }
});

test('pending retries become invalid when either detail layer closes or changes', async () => {
    for (const secondary of [false, true]) {
        for (const action of ['close', 'replaceSource']) {
            let shouldApply, finishRetry;
            const h = modalHarness({
                secondary,
                onRetry: (options) => {
                    shouldApply = options.shouldApply;
                    return new Promise((resolve) => { finishRetry = resolve; });
                },
            });
            const pending = h.retry();
            assert.equal(shouldApply(), true);
            h[action]();
            assert.equal(shouldApply(), false);
            finishRetry('Retry is unavailable right now.');
            await pending;
            assert.equal(h.primaryToast.classList.contains('visible'), false);
            assert.equal(h.secondaryToast.classList.contains('visible'), false);
        }
    }
});

test('ambiguous retries use the active puzzle, and incompatible active puzzles switch', async () => {
    for (const [type, expected] of [['333', '333'], ['222', '222'], ['pll', 'pll'], ['sq1', '333']]) {
        const h = modalHarness({ type, result: true });
        await h.retry();
        assert.equal(h.calls[0].type, expected);
        assert.deepEqual({ ...h.calls[0].solve }, h.source.solve);
        assert.equal(h.overlay.classList.contains('active'), false);
    }
});

test('tooltip updates cannot reposition a hidden or disabled target at the screen origin', () => {
    class Button {
        id = '';
        hidden = false;
        disabled = false;
        displayed = true;
        dataset = { shortcutTooltipAction: 'Include comments' };
        getClientRects() { return this.displayed ? [{}] : []; }
    }
    for (const unavailable of ['hidden', 'disabled', 'displayed']) {
        const positions = [];
        const tooltip = { classList: classList(), dataset: {}, getBoundingClientRect() {} };
        const context = vm.createContext({
            HTMLElement: Button,
            shortcutTooltipEl: tooltip,
            activeShortcutTooltipTarget: null,
            areShortcutTooltipsAvailable: () => true,
            getShortcutTooltipPlacement: () => 'bottom',
            renderShortcutTooltipContent: () => true,
            positionShortcutTooltip: (target) => positions.push(target),
        });
        vm.runInContext(tooltipSource, context);
        const button = new Button();
        context.showShortcutTooltip(button);
        assert.equal(tooltip.classList.contains('active'), true);
        const initialPositions = positions.length;
        button[unavailable] = unavailable !== 'displayed';
        context.showShortcutTooltip(button);
        assert.equal(tooltip.classList.contains('active'), false);
        assert.equal(context.activeShortcutTooltipTarget, null);
        assert.equal(positions.length, initialPositions);
    }
});
