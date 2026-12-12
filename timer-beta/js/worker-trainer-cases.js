import { CMLL_CASE_DATA, ZBLL_CASE_DATA } from './cstimer-trainer-cases.js?v=2026121203';

const FAMILY_NAMES = Object.freeze({ O: 'Oriented', aS: 'Anti-S', Pi: 'Pi' });
function buildCases(type, data) {
    return Object.freeze(data.map(([label, previewFace, weight, caseIndex]) => {
        const familyCode = label.match(/^[A-Za-z]+/)[0];
        const family = type === 'zbll' && familyCode === 'O' ? 'PLL' : (FAMILY_NAMES[familyCode] || familyCode);
        return Object.freeze({
            id: label.toLowerCase(),
            name: `${type.toUpperCase()} ${label}`,
            gridLabel: label,
            category: type === 'zbll' ? label.split('-')[0].replace(/^O/, 'PLL ') : family,
            family,
            previewFace,
            weight,
            caseIndex,
        });
    }));
}
export const CMLL_CASES = buildCases('cmll', CMLL_CASE_DATA);
export const ZBLL_CASES = buildCases('zbll', ZBLL_CASE_DATA);
export const WORKER_TRAINER_CASES = Object.freeze({ cmll: CMLL_CASES, zbll: ZBLL_CASES });
const CASE_MAPS = Object.fromEntries(Object.entries(WORKER_TRAINER_CASES).map(([type, cases]) => [type, new Map(cases.map((entry) => [entry.id, entry]))]));
export function getWorkerTrainerCase(type, id) {
    return CASE_MAPS[type]?.get(id) || null;
}
