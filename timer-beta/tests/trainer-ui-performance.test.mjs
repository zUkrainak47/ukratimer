import test from 'node:test';
import assert from 'node:assert/strict';
import { trainers } from '../src/domain/trainers.ts';
import { createPreview } from '../src/features/trainers/preview.ts';
import { CMLL_CASES, ZBLL_CASES } from '../src/features/trainers/workerCases.ts';
import { OLL_CASES } from '../js/oll-cases.js';
import { PLL_CASES } from '../js/pll-cases.js';
import { createTrainerCaseSvg, getTrainerCaseSvgGeometry, getTrainerCaseSvgPaths } from '../src/features/trainers/diagram.ts';
import { applyScramble, getLastLayerPreviewLayout, lastLayerFaceletsToCube } from '../js/cube-display.js';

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
    const document = svgDocument();
    for (const [id, cases] of Object.entries({ oll: OLL_CASES, pll: PLL_CASES, cmll: CMLL_CASES, zbll: ZBLL_CASES })) {
        assert.equal(Boolean(trainers[id].families.length), id === 'zbll');
        for (const entry of cases) {
            for (const [className, size] of [['trainer-case-preview', 108], ['trainer-stat-preview', 62], ['trainer-stats-detail-diagram', 86]]) {
                const svg = createPreview(entry, className, trainers[id], document);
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
