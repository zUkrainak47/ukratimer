import { createTrainerCaseSvg } from './diagram.ts';
import type { TrainerCase, TrainerDefinition } from '../../domain/trainers.ts';

const sizes = {
  'trainer-stat-preview': 62,
  'trainer-stats-detail-diagram': 86,
  'trainer-case-preview': 108,
};
type Kind = keyof typeof sizes;
export function createPreview(
  entry: TrainerCase,
  kind: Kind,
  config: TrainerDefinition,
  doc = document,
) {
  const svg = createTrainerCaseSvg(entry, doc, {
    size: sizes[kind],
    greyNonYellow: config.greyNonYellow,
  });
  svg.classList.add(kind);
  svg.dataset.caseId = entry.id;
  return svg;
}
// One observer per grid. Each action owns a stable placeholder, including during filtering.
export function previewGrid(
  config: TrainerDefinition,
  kind: Kind,
  root: () => HTMLElement,
  large: () => boolean,
) {
  let observer: IntersectionObserver | undefined;
  const pending = new Map<HTMLElement, () => void>();
  let mounted = 0;
  return (node: HTMLElement, entry: TrainerCase) => {
    const draw = () => {
      node.style.display = 'contents';
      node.appendChild(createPreview(entry, kind, config));
    };
    if (++mounted <= 36 || !large() || typeof IntersectionObserver === 'undefined') draw();
    else {
      observer ??= new IntersectionObserver(
        (entries) => {
          for (const { target, isIntersecting } of entries) {
            if (!isIntersecting || !(target instanceof HTMLElement)) continue;
            observer?.unobserve(target);
            pending.get(target)?.();
            pending.delete(target);
          }
        },
        { root: root(), rootMargin: '600px 0px' },
      );
      pending.set(node, draw);
      observer.observe(node);
    }
    return {
      destroy() {
        mounted--;
        if (pending.delete(node)) observer?.unobserve(node);
        if (!mounted) {
          observer?.disconnect();
          observer = undefined;
        }
      },
    };
  };
}

export function scrollbar(node: HTMLElement) {
  const sync = () =>
    node.style.setProperty(
      '--trainer-cases-scrollbar-width',
      Math.max(0, node.offsetWidth - node.clientWidth) + 'px',
    );
  const observer = new ResizeObserver(sync);
  observer.observe(node);
  return { destroy: () => observer.disconnect() };
}

export function detailPreview(
  node: HTMLElement,
  { entry, config }: { entry: TrainerCase; config: TrainerDefinition },
) {
  node.appendChild(createPreview(entry, 'trainer-stats-detail-diagram', config));
}
