import {
  applyScramble,
  getLastLayerPreviewLayout,
  lastLayerFaceletsToCube,
} from '../../../js/cube-display.js';
import type { TrainerCase } from '../../domain/trainers.ts';

type Source = string | Pick<TrainerCase, 'previewFace' | 'setup'>;
type Geometry = ReturnType<typeof getLastLayerPreviewLayout> & { border: string; dividers: string };
type Path = { color: number; fill: string; d: string };

const SVG_NS = 'http://www.w3.org/2000/svg';
const FILLS: Readonly<Record<number, string>> = Object.freeze({
  '-1': '#424242',
  0: 'var(--preview-cube-yellow, #FFFF05)',
  1: 'var(--preview-cube-red, #F00)',
  2: 'var(--preview-cube-green, #33CD32)',
  3: 'var(--preview-cube-white, #FFF)',
  4: 'var(--preview-cube-orange, #FFA503)',
  5: 'var(--preview-cube-blue, #00F)',
});
const pathCache = new Map<string, readonly Path[]>();
const caseCubeCache = new WeakMap<Exclude<Source, string>, number[][]>();
const geometryCache = new Map<number, Geometry>();
let nextClipId = 0;
const number = (value: number) => Number(value.toFixed(5));

function roundedRectPath(x: number, y: number, width: number, height: number, radii: number[]) {
  const [tl, tr, br, bl] = radii.map((radius) => Math.min(radius, width / 2, height / 2));
  const arc = (radius: number, endX: number, endY: number) =>
    radius
      ? `A${number(radius)} ${number(radius)} 0 0 1 ${number(endX)} ${number(endY)}`
      : `L${number(endX)} ${number(endY)}`;
  return (
    `M${number(x + tl)} ${number(y)}H${number(x + width - tr)}` +
    arc(tr, x + width, y + tr) +
    `V${number(y + height - br)}` +
    arc(br, x + width - br, y + height) +
    `H${number(x + bl)}` +
    arc(bl, x, y + height - bl) +
    `V${number(y + tl)}` +
    arc(tl, x + tl, y) +
    'Z'
  );
}

export function getTrainerCaseSvgGeometry(size = 108): Geometry {
  const cached = geometryCache.get(size);
  if (cached) return cached;
  const layout = getLastLayerPreviewLayout(size, size);
  const { cellSize, faceSize, stripSize, faceX: x, faceY: y, faceRadius, stripRadius: r } = layout;
  // Same four rounded outer bands and rounded face as the canvas renderer.
  const border =
    roundedRectPath(x, y - stripSize, faceSize, stripSize, [r, r, 0, 0]) +
    roundedRectPath(x, y + faceSize, faceSize, stripSize, [0, 0, r, r]) +
    roundedRectPath(x - stripSize, y, stripSize, faceSize, [r, 0, 0, r]) +
    roundedRectPath(x + faceSize, y, stripSize, faceSize, [0, r, r, 0]) +
    roundedRectPath(x, y, faceSize, faceSize, [faceRadius, faceRadius, faceRadius, faceRadius]);
  let dividers = '';
  const line = (x1: number, y1: number, x2: number, y2: number) =>
    `M${number(x1)} ${number(y1)}L${number(x2)} ${number(y2)}`;
  for (let index = 1; index < 3; index += 1) {
    const offset = index * cellSize;
    dividers +=
      line(x + offset, y - stripSize, x + offset, y) +
      line(x + offset, y + faceSize, x + offset, y + faceSize + stripSize) +
      line(x - stripSize, y + offset, x, y + offset) +
      line(x + faceSize, y + offset, x + faceSize + stripSize, y + offset) +
      line(x + offset, y, x + offset, y + faceSize) +
      line(x, y + offset, x + faceSize, y + offset);
  }
  const result = Object.freeze({ ...layout, border, dividers });
  geometryCache.set(size, result);
  return result;
}

function getTrainerCaseCube(source: Source): number[][] {
  if (typeof source === 'string') return lastLayerFaceletsToCube(source);
  const cached = caseCubeCache.get(source);
  if (cached) return cached;
  const cube = source.previewFace
    ? lastLayerFaceletsToCube(source.previewFace)
    : applyScramble(source.setup);
  caseCubeCache.set(source, cube);
  return cube;
}

export function getTrainerCaseSvgPaths(source: Source, size = 108, { greyNonYellow = false } = {}) {
  const cube = getTrainerCaseCube(source);
  const colorFor = (color: number) => (greyNonYellow && color !== 0 ? -1 : color);
  const stickers = [
    ...cube[0],
    ...cube[5].slice(0, 3),
    ...cube[2].slice(0, 3),
    ...cube[4].slice(0, 3),
    ...cube[1].slice(0, 3),
  ].map(colorFor);
  const key = `${size}:${stickers.join(',')}`;
  const cached = pathCache.get(key);
  if (cached) return cached;
  const { cellSize, faceSize, stripSize, faceX: x, faceY: y } = getTrainerCaseSvgGeometry(size);
  const paths = new Map<number, string>();
  const add = (color: number, left: number, top: number, width: number, height: number) => {
    const rectangle = `M${number(left)} ${number(top)}h${number(width)}v${number(height)}h-${number(width)}Z`;
    const displayColor = colorFor(color);
    paths.set(displayColor, (paths.get(displayColor) || '') + rectangle);
  };
  cube[0].forEach((color, index) =>
    add(color, x + (index % 3) * cellSize, y + Math.floor(index / 3) * cellSize, cellSize, cellSize),
  );
  for (let index = 0; index < 3; index += 1) {
    add(cube[5][2 - index], x + index * cellSize, y - stripSize, cellSize, stripSize);
    add(cube[2][index], x + index * cellSize, y + faceSize, cellSize, stripSize);
    add(cube[4][index], x - stripSize, y + index * cellSize, stripSize, cellSize);
    add(cube[1][2 - index], x + faceSize, y + index * cellSize, stripSize, cellSize);
  }
  const result = Object.freeze(
    [...paths].map(([color, d]) => Object.freeze({ color, fill: FILLS[color], d })),
  );
  pathCache.set(key, result);
  return result;
}

/** Shared trainer diagrams with rounded outlines, responsive geometry, and CSS theme colours. */
export function createTrainerCaseSvg(
  source: Source,
  ownerDocument = document,
  { size = 108, greyNonYellow = false } = {},
) {
  const create = <K extends keyof SVGElementTagNameMap>(
    tag: K,
    attributes: Record<string, string | number> = {},
  ) => {
    const element = ownerDocument.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
    return element;
  };
  const geometry = getTrainerCaseSvgGeometry(size);
  const svg = create('svg', {
    viewBox: `0 0 ${size} ${size}`,
    'aria-hidden': 'true',
    focusable: 'false',
  });
  const clipId = `trainer-case-clip-${++nextClipId}`;
  const defs = create('defs');
  const clip = create('clipPath', { id: clipId, clipPathUnits: 'userSpaceOnUse' });
  clip.appendChild(create('path', { d: geometry.border }));
  defs.appendChild(clip);
  svg.appendChild(defs);
  const stickers = create('g', { 'clip-path': `url(#${clipId})` });
  for (const { fill, d } of getTrainerCaseSvgPaths(source, size, { greyNonYellow }))
    stickers.appendChild(create('path', { fill, d }));
  svg.appendChild(stickers);
  for (const d of [geometry.border, geometry.dividers]) {
    svg.appendChild(
      create('path', {
        d,
        fill: 'none',
        stroke: '#000',
        'stroke-width': geometry.outlineWidth,
        'stroke-linejoin': 'round',
      }),
    );
  }
  return svg;
}
