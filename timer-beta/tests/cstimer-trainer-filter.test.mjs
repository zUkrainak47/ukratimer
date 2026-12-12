import test from 'node:test';
import assert from 'node:assert/strict';
import { createStorageHarness } from './helpers/storage-harness.mjs';
import { createScrambleWorkerContext } from './helpers/scramble-worker-harness.mjs';
import { buildCsTimerScrambleFilter, resolveCsTimerTrainerSelections } from '../js/cstimer-trainer-metadata.mjs';
import { TRAINER_CASE_IDS, TRAINER_DEFAULT_CASE_IDS } from '../js/trainer-case-ids.js';

const harness = createStorageHarness();
for (const key of ['indexedDB', 'IDBKeyRange', 'localStorage', 'document']) globalThis[key] = harness[key];
globalThis.window = { setTimeout, clearTimeout, requestIdleCallback() {} };
const { exportCsTimer, importCsTimer } = await import('../js/storage.js');

test('every trainer selection maps to exactly its native csTimer index and back', () => {
    const worker = createScrambleWorkerContext();
    worker.ensureTypeLoaded('333');
    for (const [type, ids] of Object.entries(TRAINER_CASE_IDS)) {
        const labels = Array.from(worker.scrMgr.getExtra(type, 0));
        const key = type + 'CaseSelection';
        for (const id of ids) {
            const index = labels.findIndex((label) => type === 'oll'
                ? label.endsWith('-' + id) : label.toLowerCase() === id);
            assert.ok(index >= 0);
            const filter = buildCsTimerScrambleFilter(type, { [key]: [id] });
            assert.deepEqual(filter, [type, labels.map((_, i) => Number(i === index))]);
            assert.deepEqual(resolveCsTimerTrainerSelections(null, JSON.stringify(filter), type), { [key]: [id] });
            assert.equal(worker.scrMgr.rndState(filter[1], worker.scrMgr.getExtra(type, 1)), index);
        }
    }
});

test('native imports and exports work without UkraTimer metadata and honor later csTimer edits', async () => {
    for (const [type, length, index, id, changedIndex, changedId] of [
        ['oll', 58, 57, '57', 1, '1'], ['pll', 21, 1, 'ua', 4, 'aa'],
        ['cmll', 43, 41, 'o-diag', 0, 'h-1'], ['zbll', 493, 21, 'u1-1', 492, 'h4-8'],
    ]) {
        const key = 'cubetimer_' + type + 'CaseSelection';
        const mask = (i) => JSON.stringify([type, Array.from({ length }, (_, n) => Number(n === i))]);
        const plain = { session1: [], properties: { session: 1, scrType: type, scrFlt: mask(index) } };
        await importCsTimer(plain);
        assert.deepEqual(JSON.parse(localStorage.getItem(key)), [id]);
        const exported = await exportCsTimer();
        assert.equal(exported.properties.scrType, type);
        assert.equal(exported.properties.scrFlt, mask(index));
        exported.properties.scrFlt = mask(changedIndex);
        await importCsTimer(exported, { mode: 'merge' });
        assert.deepEqual(JSON.parse(localStorage.getItem(key)), [changedId]);
        exported.properties.scrFlt = JSON.stringify([type, Array(length).fill(1)]);
        await importCsTimer(exported);
        assert.deepEqual(JSON.parse(localStorage.getItem(key)).sort(), [...TRAINER_CASE_IDS[type]].sort());
    }
});

test('active session overrides global csTimer type and filter independently', async () => {
    const filter = (type, id) => JSON.stringify(buildCsTimerScrambleFilter(type, { [type + 'CaseSelection']: [id] }));
    const localFilter = filter('cmll', 'h-1');
    const globalFilter = filter('cmll', 'h-3');
    const pllFilter = filter('pll', 'ua');
    for (const mode of ['rewrite', 'merge']) {
        for (const [scrType, scrFlt, opt, expected] of [
            ['pll', pllFilter, { scrType: 'cmll', scrFlt: localFilter }, 'h-1'],
            ['cmll', globalFilter, { scrFlt: localFilter }, 'h-1'],
            ['cmll', globalFilter, { scrType: 'cmll' }, 'h-3'],
            ['pll', pllFilter, { scrType: 'cmll' }, 'l-2'],
        ]) {
            const properties = {
                session: 2, scrType, scrFlt,
                sessionData: JSON.stringify({ 1: { name: 'Other' }, 2: { name: 'Active', opt } }),
                ukraTimerMeta: JSON.stringify({
                    version: 5, trainerSelections: { cmllCaseSelection: ['l-2'], pllCaseSelection: ['t'] },
                }),
            };
            await importCsTimer({ session1: [], session2: [], properties }, { mode });
            assert.equal(JSON.parse(localStorage.getItem('cubetimer_scrambleType')), 'cmll');
            assert.deepEqual(JSON.parse(localStorage.getItem('cubetimer_cmllCaseSelection')), [expected]);
            assert.deepEqual(JSON.parse(localStorage.getItem('cubetimer_pllCaseSelection')), ['t']);
            assert.equal((await exportCsTimer()).properties.scrFlt, filter('cmll', expected));
        }
    }
});

test('v4 ZBLL placeholders never replace a saved subset, but real native filters still do', async () => {
    const key = 'cubetimer_zbllCaseSelection';
    const properties = {
        session: 1, scrType: 'zbll', scrFlt: JSON.stringify(['zbll', Array(493).fill(1)]),
        ukraTimerMeta: JSON.stringify({ version: 4, trainerSelections: { ollCaseSelection: ['21'] } }),
    };
    for (const mode of ['rewrite', 'merge']) {
        localStorage.setItem(key, JSON.stringify(['h3-3']));
        await importCsTimer({ session1: [], properties }, { mode });
        assert.deepEqual(JSON.parse(localStorage.getItem(key)), ['h3-3']);
    }
    delete properties.ukraTimerMeta;
    await importCsTimer({ session1: [], properties });
    assert.deepEqual(JSON.parse(localStorage.getItem(key)), [...TRAINER_CASE_IDS.zbll]);
});

test('inactive trainer filters survive native import and export without UkraTimer metadata', async () => {
    const filter = (type, id) => JSON.stringify(buildCsTimerScrambleFilter(type, { [type + 'CaseSelection']: [id] }));
    const sessions = {
        1: { name: 'Regular', opt: { scrType: '333' } },
        2: { name: 'Corners', opt: { scrType: 'cmll', scrFlt: filter('cmll', 'h-1') } },
        3: { name: 'OLL', opt: { scrType: 'oll', scrFlt: filter('oll', '27') } },
        4: { name: 'Same subset', opt: { scrType: 'cmll', scrFlt: filter('cmll', 'h-1') } },
    };
    const properties = { session: 1, scrType: '333', sessionData: JSON.stringify(sessions) };
    for (const mode of ['rewrite', 'merge']) {
        localStorage.setItem('cubetimer_cmllCaseSelection', '["l-2"]');
        localStorage.setItem('cubetimer_ollCaseSelection', '["2"]');
        await importCsTimer({ session1: [], session2: [], session3: [], session4: [], properties }, { mode });
        assert.deepEqual(JSON.parse(localStorage.getItem('cubetimer_cmllCaseSelection')), ['h-1']);
        assert.deepEqual(JSON.parse(localStorage.getItem('cubetimer_ollCaseSelection')), ['27']);
        const exported = await exportCsTimer();
        const data = JSON.parse(exported.properties.sessionData);
        assert.equal(exported.properties.scrFlt, undefined);
        for (const [slot, session] of Object.entries(sessions)) {
            assert.equal(data[slot].opt.scrFlt, session.opt.scrFlt);
        }
        delete exported.properties.ukraTimerMeta;
        localStorage.removeItem('cubetimer_cmllCaseSelection');
        await importCsTimer(exported);
        assert.deepEqual(JSON.parse(localStorage.getItem('cubetimer_cmllCaseSelection')), ['h-1']);
    }
});

test('conflicting inactive filters preserve the fallback unless a valid active filter wins', () => {
    const opt = (id) => ({ scrType: 'cmll', scrFlt: buildCsTimerScrambleFilter('cmll', { cmllCaseSelection: [id] }) });
    const inactive = [opt('h-1'), opt('l-2'), opt('h-1')];
    const metadata = { version: 5, trainerSelections: { cmllCaseSelection: ['h-4'] } };
    assert.deepEqual(resolveCsTimerTrainerSelections(metadata, null, '333', inactive), metadata.trainerSelections);
    assert.deepEqual(resolveCsTimerTrainerSelections(null, null, '333', inactive), {});
    assert.deepEqual(resolveCsTimerTrainerSelections(metadata, opt('h-2').scrFlt, 'cmll', inactive),
        { cmllCaseSelection: ['h-2'] });
    assert.deepEqual(resolveCsTimerTrainerSelections(metadata, null, '333', [
        { ...opt('l-2'), scrType: 'pll' }, { scrType: 'cmll', scrFlt: '{' }, opt('h-1'),
    ]), { cmllCaseSelection: ['h-1'] });
});

test('legacy placeholders, unsupported slots and bad filters preserve fallback selections', () => {
    const trainerSelections = { pllCaseSelection: ['ua'], cmllCaseSelection: ['l-2'], ollCaseSelection: ['21'] };
    const legacy = { version: 4, trainerSelections };
    assert.deepEqual(resolveCsTimerTrainerSelections(legacy, ['pll', Array(21).fill(1)], 'pll'), trainerSelections);
    for (const filter of [
        null, '{', ['pll', []], ['pll', Array(21).fill(0)], ['pll', Array(21).fill('0')],
        ['oll', [1, ...Array(57).fill(0)]], ['cmll', [...Array(42).fill(0), 1]],
        ['unknown', [1]], ['constructor', [1]],
    ]) {
        assert.deepEqual(resolveCsTimerTrainerSelections({ version: 5, trainerSelections }, filter), trainerSelections);
    }
    assert.deepEqual(resolveCsTimerTrainerSelections(legacy, ['pll', [1, ...Array(20).fill(0)]], 'oll'), trainerSelections);
    assert.deepEqual(buildCsTimerScrambleFilter('lsll2', {}), ['lsll2', Array(42).fill(1)]);
    assert.deepEqual(buildCsTimerScrambleFilter('444wca', {}), ['444wca', null]);
    const [, zbll] = buildCsTimerScrambleFilter('zbll', { zbllCaseSelection: TRAINER_DEFAULT_CASE_IDS.zbll });
    assert.deepEqual(zbll, [...Array(21).fill(0), ...Array(472).fill(1)]);
});
