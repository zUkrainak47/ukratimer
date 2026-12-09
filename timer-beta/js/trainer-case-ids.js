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
