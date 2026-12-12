import { CMLL_CASE_DATA, ZBLL_CASE_DATA } from './cstimer-trainer-cases.js?v=2026121203';

export const OLL_CASE_IDS = Object.freeze(
    Array.from({ length: 57 }, (_, index) => String(index + 1)),
);

export const PLL_CASE_IDS = Object.freeze([
    'aa', 'ab', 'e', 'f', 'ga', 'gb', 'gc', 'gd', 'h', 'ja', 'jb',
    'na', 'nb', 'ra', 'rb', 't', 'ua', 'ub', 'v', 'y', 'z',
]);

const OLL_CASE_ID_SET = new Set(OLL_CASE_IDS);
const PLL_CASE_ID_SET = new Set(PLL_CASE_IDS);

export function sanitizeOllCaseSelection(value) {
    if (!Array.isArray(value)) return [...OLL_CASE_IDS];

    const selected = [...new Set(value
        .map((id) => String(id ?? '').trim())
        .filter((id) => OLL_CASE_ID_SET.has(id)))];

    return selected.length > 0 ? selected : [...OLL_CASE_IDS];
}

export function sanitizePllCaseSelection(value) {
    if (!Array.isArray(value)) return [...PLL_CASE_IDS];

    const selected = [...new Set(value
        .map((id) => String(id ?? '').trim().toLowerCase())
        .filter((id) => PLL_CASE_ID_SET.has(id)))];

    return selected.length > 0 ? selected : [...PLL_CASE_IDS];
}

export const CMLL_CASE_IDS = Object.freeze(CMLL_CASE_DATA.map(([label]) => label.toLowerCase()));
export const ZBLL_CASE_IDS = Object.freeze(ZBLL_CASE_DATA.map(([label]) => label.toLowerCase()));
export const DEFAULT_ZBLL_CASE_IDS = Object.freeze(ZBLL_CASE_IDS.filter((id) => !id.startsWith('o')));
export const TRAINER_CASE_IDS = Object.freeze({ oll: OLL_CASE_IDS, pll: PLL_CASE_IDS, cmll: CMLL_CASE_IDS, zbll: ZBLL_CASE_IDS });
export const TRAINER_DEFAULT_CASE_IDS = Object.freeze({ ...TRAINER_CASE_IDS, zbll: DEFAULT_ZBLL_CASE_IDS });
export const TRAINER_SCRAMBLE_TYPES = Object.freeze({ oll: 'll', pll: 'pll', cmll: 'cmll', zbll: 'zbll' });
export const SCRAMBLE_TYPE_TRAINERS = Object.freeze(Object.fromEntries(Object.entries(TRAINER_SCRAMBLE_TYPES).map(([id, type]) => [type, id])));
const TRAINER_CASE_ID_SETS = Object.fromEntries(Object.entries(TRAINER_CASE_IDS).map(([id, ids]) => [id, new Set(ids)]));

export function isTrainerId(id) {
    return Object.hasOwn(TRAINER_CASE_IDS, id);
}

export function isTrainerCaseId(trainerId, caseId) {
    return TRAINER_CASE_ID_SETS[trainerId]?.has(caseId) === true;
}

export function sanitizeTrainerCaseSelection(trainerId, value) {
    if (!isTrainerId(trainerId)) throw new Error(`Unknown trainer: ${trainerId}`);
    const selected = Array.isArray(value) ? [...new Set(value.map((id) => String(id ?? '').trim().toLowerCase()).filter((id) => isTrainerCaseId(trainerId, id)))] : [];
    return selected.length ? selected : [...TRAINER_DEFAULT_CASE_IDS[trainerId]];
}
