/** Choose a case independently of its scramble generator.
 * All trainers currently use equal probability. Future weighted/sequence modes
 * belong here; algorithm variants and AUF randomization stay in generators.
 */
export function pickTrainerCaseId(caseIds, random = Math.random) {
    if (!Array.isArray(caseIds) || caseIds.length === 0) {
        throw new Error('Choose at least one trainer case.');
    }
    return caseIds[Math.min(caseIds.length - 1, Math.max(0, Math.floor(random() * caseIds.length)))];
}
