import {
  trainerIds,
  sanitizeTrainerCaseSelection,
  trainers,
  type TrainerId,
  type TrainerCase,
  type TrainerSelection,
} from '../../domain/trainers.ts';

export function createSelections(
  load: (key: string) => unknown,
  save: (key: string, value: TrainerSelection) => void,
  invalidate: (type: string) => void,
) {
  const current = new Map(
    trainerIds.map((id) => [id, sanitizeTrainerCaseSelection(id, load(id + 'CaseSelection'))]),
  );
  const revisions = new Map<string, number>();
  return {
    get: (id: TrainerId) => [...(current.get(id) ?? [])],
    revision: (type: string) => revisions.get(type) ?? 0,
    set(id: TrainerId, input: unknown) {
      const next = sanitizeTrainerCaseSelection(id, input);
      const previous = current.get(id);
      if (previous?.length === next.length && next.every((v, i) => previous[i] === v)) return false;
      const type = trainers[id].scrambleType;
      save(id + 'CaseSelection', next);
      current.set(id, next);
      revisions.set(type, (revisions.get(type) ?? 0) + 1);
      invalidate(type);
      return true;
    },
  };
}

// Historical OLL recognition order. Other categories retain catalogue order.
const categoryOrder = [
  'P Shapes',
  'T Shapes',
  'Line Shapes',
  'Square Shapes',
  'Fish Shapes',
  'C Shapes',
  'Knight Move Shapes',
  'W Shapes',
  'Awkward Shapes',
  'All Corners Oriented',
  'L Shapes',
  'Lightning Shapes',
  'OCLL',
  'Dot Cases',
];
export function grouped(cases: readonly TrainerCase[]) {
  const groups = new Map<string, TrainerCase[]>();
  for (const entry of cases) {
    const name = entry.category || 'Other';
    const group = groups.get(name) ?? [];
    group.push(entry);
    groups.set(name, group);
  }
  const rank = (name: string) => {
    const index = categoryOrder.indexOf(name);
    return index < 0 ? categoryOrder.length : index;
  };
  return [...groups].sort(([a], [b]) => rank(a) - rank(b));
}
export function bulk(
  draft: Set<string>,
  cases: readonly TrainerCase[],
  action: 'all' | 'none' | 'invert',
) {
  for (const { id } of cases) {
    if (action === 'all' || (action === 'invert' && !draft.has(id))) draft.add(id);
    else draft.delete(id);
  }
}
export function dirty(draft: ReadonlySet<string>, initial: TrainerSelection) {
  return draft.size !== initial.length || initial.some((id) => !draft.has(id));
}
