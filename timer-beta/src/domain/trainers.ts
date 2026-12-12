import { CMLL_CASE_DATA, ZBLL_CASE_DATA } from './cstimer-trainer-cases.js';

export interface TrainerCase {
  readonly id: string;
  readonly name: string;
  readonly category?: string;
  readonly gridLabel?: string;
  readonly family?: string;
  readonly previewFace?: string;
  readonly setup?: string;
}
export type TrainerSelection = readonly string[];
export const OLL_CASE_IDS = Object.freeze(Array.from({ length: 57 }, (_, i) => String(i + 1)));
export const PLL_CASE_IDS = Object.freeze([
  'aa',
  'ab',
  'e',
  'f',
  'ga',
  'gb',
  'gc',
  'gd',
  'h',
  'ja',
  'jb',
  'na',
  'nb',
  'ra',
  'rb',
  't',
  'ua',
  'ub',
  'v',
  'y',
  'z',
]);
const ids = (data: readonly (readonly (number | string)[])[]) =>
  Object.freeze(data.map(([label]) => String(label).toLowerCase()));
export const CMLL_CASE_IDS = ids(CMLL_CASE_DATA);
export const ZBLL_CASE_IDS = ids(ZBLL_CASE_DATA);
export const DEFAULT_ZBLL_CASE_IDS = Object.freeze(ZBLL_CASE_IDS.filter((id) => !id.startsWith('o')));

interface Definition {
  order: number;
  label: string;
  scrambleType: string;
  code: number;
  generator: 'trainer' | 'worker';
  caseIds: TrainerSelection;
  defaults: TrainerSelection;
  filter: readonly (string | null)[];
  greyNonYellow: boolean;
  groupByCategory: boolean;
  hideCaseNames: boolean;
  families: readonly string[];
}
// Codes are persisted. Filter positions are csTimer order, independent of UI order.
// The oriented OLL and CMLL O-AUF slots have no corresponding trainer case.
export const trainers = {
  pll: {
    order: 2,
    label: 'PLL',
    scrambleType: 'pll',
    code: 1,
    generator: 'trainer',
    caseIds: PLL_CASE_IDS,
    defaults: PLL_CASE_IDS,
    filter: [
      'h',
      'ua',
      'ub',
      'z',
      'aa',
      'ab',
      'e',
      'f',
      'ga',
      'gb',
      'gc',
      'gd',
      'ja',
      'jb',
      'na',
      'nb',
      'ra',
      'rb',
      't',
      'v',
      'y',
    ],
    greyNonYellow: false,
    groupByCategory: false,
    hideCaseNames: false,
    families: [],
  },
  oll: {
    order: 0,
    label: 'OLL',
    scrambleType: 'll',
    code: 0,
    generator: 'trainer',
    caseIds: OLL_CASE_IDS,
    defaults: OLL_CASE_IDS,
    filter: [null, ...OLL_CASE_IDS],
    greyNonYellow: true,
    groupByCategory: true,
    hideCaseNames: true,
    families: [],
  },
  cmll: {
    order: 1,
    label: 'CMLL',
    scrambleType: 'cmll',
    code: 2,
    generator: 'worker',
    caseIds: CMLL_CASE_IDS,
    defaults: CMLL_CASE_IDS,
    filter: [...CMLL_CASE_IDS, null],
    greyNonYellow: false,
    groupByCategory: true,
    hideCaseNames: false,
    families: [],
  },
  zbll: {
    order: 3,
    label: 'ZBLL',
    scrambleType: 'zbll',
    code: 3,
    generator: 'worker',
    caseIds: ZBLL_CASE_IDS,
    defaults: DEFAULT_ZBLL_CASE_IDS,
    filter: ZBLL_CASE_IDS,
    greyNonYellow: false,
    groupByCategory: true,
    hideCaseNames: false,
    families: ['U', 'T', 'L', 'Anti-S', 'S', 'Pi', 'H', 'PLL'],
  },
} as const satisfies Record<string, Definition>;
export type TrainerId = keyof typeof trainers;
export type TrainerDefinition = (typeof trainers)[TrainerId];
export type TrainerMetadata = { trainerId: TrainerId; caseId: string };
export function isTrainerId(id: unknown): id is TrainerId {
  return typeof id === 'string' && Object.hasOwn(trainers, id);
}
export const trainerIds = Object.freeze(Object.keys(trainers).filter(isTrainerId));
export const selectionKeys = trainerIds.map((id) => id + 'CaseSelection');
function byTrainer<T>(get: (definition: TrainerDefinition) => T) {
  return Object.freeze(
    Object.fromEntries(trainerIds.map((id) => [id, get(trainers[id])])) as Record<TrainerId, T>,
  );
}
export const TRAINER_CASE_IDS = byTrainer((d) => d.caseIds);
export const TRAINER_DEFAULT_CASE_IDS = byTrainer((d) => d.defaults);
export const TRAINER_SCRAMBLE_TYPES = byTrainer((d) => d.scrambleType);
export const SCRAMBLE_TYPE_TRAINERS = Object.freeze(
  Object.fromEntries(trainerIds.map((id) => [trainers[id].scrambleType, id])),
);
const caseSets = byTrainer((d) => new Set<string>(d.caseIds));
export function isTrainerCaseId(id: unknown, value: unknown): value is string {
  return isTrainerId(id) && typeof value === 'string' && caseSets[id].has(value);
}
export function validCaseIds(id: TrainerId, value: unknown) {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value
        .filter((v) => typeof v === 'string' || typeof v === 'number')
        .map((v) => String(v).trim().toLowerCase())
        .filter((v) => isTrainerCaseId(id, v)),
    ),
  ];
}
export function sanitizeTrainerCaseSelection(id: TrainerId, value: unknown) {
  if (!isTrainerId(id)) throw new Error('Unknown trainer: ' + id);
  const selected = validCaseIds(id, value);
  return selected.length ? selected : [...trainers[id].defaults];
}
export function pickTrainerCaseId(caseIds: TrainerSelection, random = Math.random): string {
  if (!Array.isArray(caseIds) || caseIds.length === 0)
    throw new Error('Choose at least one trainer case.');
  return caseIds[Math.min(caseIds.length - 1, Math.max(0, Math.floor(random() * caseIds.length)))];
}
