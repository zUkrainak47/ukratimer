import {
  pickTrainerCaseId,
  type TrainerId,
  type trainers,
  type TrainerSelection,
  type TrainerCase,
} from '../../domain/trainers.ts';

type LocalId = {
  [K in TrainerId]: (typeof trainers)[K]['generator'] extends 'trainer' ? K : never;
}[TrainerId];
type LocalGenerator = (ids: TrainerSelection) => { text: string; caseId: string };
const local = {
  oll: async () => {
    const m = await import('../../../js/oll-cases.js');
    return { cases: m.OLL_CASES, generate: m.createOllCaseScramble };
  },
  pll: async () => {
    const m = await import('../../../js/pll-cases.js');
    return { cases: m.PLL_CASES, generate: m.createPllCaseScramble };
  },
};
function isLocal(id: TrainerId): id is LocalId {
  return Object.hasOwn(local, id);
}
export async function loadGenerator(id: LocalId): Promise<LocalGenerator> {
  return (await local[id]()).generate;
}
export async function loadCatalogue(id: TrainerId): Promise<readonly TrainerCase[]> {
  if (isLocal(id)) return (await local[id]()).cases;
  return (await import('./workerCases.ts')).WORKER_TRAINER_CASES[id];
}
export async function workerPicker(id: Exclude<TrainerId, LocalId>, allowed: TrainerSelection) {
  const { getWorkerTrainerCase } = await import('./workerCases.ts');
  return () => {
    const caseId = pickTrainerCaseId(allowed);
    const entry = getWorkerTrainerCase(id, caseId);
    if (!entry) throw new Error('Invalid worker case');
    return { caseId, caseIndex: entry.caseIndex };
  };
}
