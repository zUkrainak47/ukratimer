import { applyScramble, getLastLayerPreviewLayout, lastLayerFaceletsToCube } from './cube-display.js?v=2026121203';

const SVG_NS = 'http://www.w3.org/2000/svg';
const FILLS = Object.freeze({
    '-1': '#424242',
    0: 'var(--preview-cube-yellow, #FFFF05)',
    1: 'var(--preview-cube-red, #F00)',
    2: 'var(--preview-cube-green, #33CD32)',
    3: 'var(--preview-cube-white, #FFF)',
    4: 'var(--preview-cube-orange, #FFA503)',
    5: 'var(--preview-cube-blue, #00F)',
});
const pathCache = new Map();
const caseCubeCache = new WeakMap();
const geometryCache = new Map();
let nextClipId = 0;
const number = (value) => Number(value.toFixed(5));

function roundedRectPath(x, y, width, height, radii) {
    const [tl, tr, br, bl] = radii.map((radius) => Math.min(radius, width / 2, height / 2));
    const arc = (radius, endX, endY) => radius
        ? `A${number(radius)} ${number(radius)} 0 0 1 ${number(endX)} ${number(endY)}`
        : `L${number(endX)} ${number(endY)}`;
    return `M${number(x + tl)} ${number(y)}H${number(x + width - tr)}`
        + arc(tr, x + width, y + tr) + `V${number(y + height - br)}`
        + arc(br, x + width - br, y + height) + `H${number(x + bl)}`
        + arc(bl, x, y + height - bl) + `V${number(y + tl)}`
        + arc(tl, x + tl, y) + 'Z';
}

export function getTrainerCaseSvgGeometry(size = 108) {
    if (geometryCache.has(size)) return geometryCache.get(size);
    const layout = getLastLayerPreviewLayout(size, size);
    const { cellSize, faceSize, stripSize, faceX: x, faceY: y, faceRadius, stripRadius: r } = layout;
    // Same four rounded outer bands and rounded face as the canvas renderer.
    const border = roundedRectPath(x, y - stripSize, faceSize, stripSize, [r, r, 0, 0])
        + roundedRectPath(x, y + faceSize, faceSize, stripSize, [0, 0, r, r])
        + roundedRectPath(x - stripSize, y, stripSize, faceSize, [r, 0, 0, r])
        + roundedRectPath(x + faceSize, y, stripSize, faceSize, [0, r, r, 0])
        + roundedRectPath(x, y, faceSize, faceSize, [faceRadius, faceRadius, faceRadius, faceRadius]);
    let dividers = '';
    const line = (x1, y1, x2, y2) => `M${number(x1)} ${number(y1)}L${number(x2)} ${number(y2)}`;
    for (let index = 1; index < 3; index += 1) {
        const offset = index * cellSize;
        dividers += line(x + offset, y - stripSize, x + offset, y)
            + line(x + offset, y + faceSize, x + offset, y + faceSize + stripSize)
            + line(x - stripSize, y + offset, x, y + offset)
            + line(x + faceSize, y + offset, x + faceSize + stripSize, y + offset)
            + line(x + offset, y, x + offset, y + faceSize)
            + line(x, y + offset, x + faceSize, y + offset);
    }
    const result = Object.freeze({ ...layout, border, dividers });
    geometryCache.set(size, result);
    return result;
}

function getTrainerCaseCube(source) {
    if (typeof source === 'string') return lastLayerFaceletsToCube(source);
    if (caseCubeCache.has(source)) return caseCubeCache.get(source);
    const cube = source.previewFace ? lastLayerFaceletsToCube(source.previewFace) : applyScramble(source.setup);
    caseCubeCache.set(source, cube);
    return cube;
}

export function getTrainerCaseSvgPaths(source, size = 108, { greyNonYellow = false } = {}) {
    const cube = getTrainerCaseCube(source);
    const colorFor = (color) => greyNonYellow && color !== 0 ? -1 : color;
    const stickers = [...cube[0], ...cube[5].slice(0, 3), ...cube[2].slice(0, 3), ...cube[4].slice(0, 3), ...cube[1].slice(0, 3)].map(colorFor);
    const key = `${size}:${stickers.join(',')}`;
    if (pathCache.has(key)) return pathCache.get(key);
    const { cellSize, faceSize, stripSize, faceX: x, faceY: y } = getTrainerCaseSvgGeometry(size);
    const paths = new Map();
    const add = (color, left, top, width, height) => {
        const rectangle = `M${number(left)} ${number(top)}h${number(width)}v${number(height)}h-${number(width)}Z`;
        const displayColor = colorFor(color);
        paths.set(displayColor, (paths.get(displayColor) || '') + rectangle);
    };
    cube[0].forEach((color, index) => add(color, x + index % 3 * cellSize, y + Math.floor(index / 3) * cellSize, cellSize, cellSize));
    for (let index = 0; index < 3; index += 1) {
        add(cube[5][2 - index], x + index * cellSize, y - stripSize, cellSize, stripSize);
        add(cube[2][index], x + index * cellSize, y + faceSize, cellSize, stripSize);
        add(cube[4][index], x - stripSize, y + index * cellSize, stripSize, cellSize);
        add(cube[1][2 - index], x + faceSize, y + index * cellSize, stripSize, cellSize);
    }
    const result = Object.freeze([...paths].map(([color, d]) => Object.freeze({ color, fill: FILLS[color], d })));
    pathCache.set(key, result);
    return result;
}

/** Shared trainer diagrams with rounded outlines, responsive geometry, and CSS theme colours. */
export function createTrainerCaseSvg(source, ownerDocument = document, { size = 108, greyNonYellow = false } = {}) {
    const create = (tag, attributes = {}) => {
        const element = ownerDocument.createElementNS(SVG_NS, tag);
        for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
        return element;
    };
    const geometry = getTrainerCaseSvgGeometry(size);
    const svg = create('svg', { viewBox: `0 0 ${size} ${size}`, 'aria-hidden': 'true', focusable: 'false' });
    const clipId = `trainer-case-clip-${++nextClipId}`;
    const defs = create('defs');
    const clip = create('clipPath', { id: clipId, clipPathUnits: 'userSpaceOnUse' });
    clip.appendChild(create('path', { d: geometry.border }));
    defs.appendChild(clip);
    svg.appendChild(defs);
    const stickers = create('g', { 'clip-path': `url(#${clipId})` });
    for (const { fill, d } of getTrainerCaseSvgPaths(source, size, { greyNonYellow })) stickers.appendChild(create('path', { fill, d }));
    svg.appendChild(stickers);
    for (const d of [geometry.border, geometry.dividers]) {
        svg.appendChild(create('path', { d, fill: 'none', stroke: '#000', 'stroke-width': geometry.outlineWidth, 'stroke-linejoin': 'round' }));
    }
    return svg;
}
