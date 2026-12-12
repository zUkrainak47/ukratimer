/* Self-hosted lazy-loading Web Worker for csTimer WCA scramblers. */
'use strict';

self.DEBUG = false;
self.ISCSTIMER = false;
self.$ = {
    isArray: Array.isArray,
    noop: function () {},
    now: function () { return Date.now(); },
};
self.execBoth = function (_funcMain, funcWorker, params) {
    return typeof funcWorker === 'function' ? funcWorker.apply(self, params || []) : {};
};
self.execWorker = function (func, params) {
    return typeof func === 'function' ? func.apply(self, params || []) : {};
};
self.execMain = function () {
    return {};
};
self.kernel = {
    getProp: function (key, def) {
        return self[key] === undefined ? def : self[key];
    },
    setProp: function (key, value) {
        self[key] = value;
    },
};

var _workerParams = new URL(self.location.href).searchParams;
var _assetVersion = _workerParams.get('v') || '';
var _versionSuffix = _assetVersion ? ('?v=' + encodeURIComponent(_assetVersion)) : '';
var _loadedScripts = Object.create(null);

function loadChunk(filename) {
    if (_loadedScripts[filename]) return;
    importScripts(filename + _versionSuffix);
    _loadedScripts[filename] = true;
}

loadChunk('cstimer-core.js');

/* Minimal scrMgr compatible with csTimer scrambler modules (GPL-3.0). */
var scrMgr = (function (rn, rndEl) {
    function mega(turns, suffixes, length) {
        turns = turns || [['']];
        suffixes = suffixes || [''];
        length = length || 0;
        var donemoves = 0;
        var lastaxis = -1;
        var s = [];
        var first, second;
        for (var i = 0; i < length; i++) {
            do {
                first = rn(turns.length);
                second = rn(turns[first].length);
                if (first != lastaxis) {
                    donemoves = 0;
                    lastaxis = first;
                }
            } while (((donemoves >> second) & 1) != 0);
            donemoves |= 1 << second;
            if (Array.isArray(turns[first][second])) {
                s.push(rndEl(turns[first][second]) + rndEl(suffixes));
            } else {
                s.push(turns[first][second] + rndEl(suffixes));
            }
        }
        return s.join(' ');
    }

    var scramblers = {
        blank: function () { return 'N/A'; },
    };
    var extra = {};

    function regScrambler(type, callback, filter_and_probs) {
        if (Array.isArray(type)) {
            for (var i = 0; i < type.length; i++) {
                scramblers[type[i]] = callback;
            }
        } else {
            scramblers[type] = callback;
            if (Array.isArray(filter_and_probs)) {
                extra[type] = function (ret, idx) { return ret[idx]; }.bind(null, filter_and_probs);
            } else if (filter_and_probs) {
                extra[type] = filter_and_probs;
            }
        }
        if (type === '333') {
            scramblers.mrbl = scramblers['333oh'] = scramblers['333ft'] = callback;
        }
        return regScrambler;
    }

    function getExtra(type, idx) {
        if (!(type in extra)) return;
        return extra[type](idx);
    }

    function formatScramble(str) {
        return str.replace(/[$#]\{([^\}]+)\}/g, function (match, p1) {
            if (match[0] === '$') {
                var args = p1[0] === '[' ? JSON.parse(p1) : [p1];
                return scramblers[args[0]].apply(this, args);
            }
            if (match[0] === '#') {
                return mega.apply(this, JSON.parse('[' + p1 + ']'));
            }
            return '';
        });
    }

    function rndState(filter, probs) {
        if (probs === undefined) return undefined;
        var ret = probs.slice();
        if (filter === undefined) filter = ret;
        if (probs[0] === 0) return filter.slice();
        for (var i = 0; i < filter.length; i++) {
            if (!filter[i]) ret[i] = 0;
        }
        return mathlib.rndProb(ret);
    }

    function fixCase(cases, probs) {
        if (cases !== undefined) return cases;
        return mathlib.rndProb(probs);
    }

    function toTxt(scramble) {
        return String(scramble || '')
            .replace(/<span[^>]*>(.*?)<\/span>/ig, '$1 ')
            .replace(/~/g, '')
            .replace(/\\n/g, '\n')
            .replace(/`(.*?)`/g, '$1');
    }

    return {
        reg: regScrambler,
        scramblers: scramblers,
        getExtra: getExtra,
        mega: mega,
        formatScramble: formatScramble,
        rndState: rndState,
        fixCase: fixCase,
        setEqPr: function () {},
        getEqPr: function () { return 0; },
        toTxt: toTxt,
    };
})(mathlib.rn, mathlib.rndEl);

var TYPE_CONFIGS = {
    '333':   { scripts: ['cstimer-333.js'], csType: '333', len: 0 },
    '222':   { scripts: ['cstimer-222.js'], csType: '222so', len: 0 },
    '444':   { scripts: ['cstimer-333.js', 'cstimer-444.js'], csType: '444wca', len: 40 },
    '555':   { scripts: ['cstimer-bigcubes.js'], csType: '555wca', len: 60 },
    '666':   { scripts: ['cstimer-bigcubes.js'], csType: '666wca', len: 80 },
    '777':   { scripts: ['cstimer-bigcubes.js'], csType: '777wca', len: 100 },
    'pyram': { scripts: ['cstimer-pyram.js'], csType: 'pyrso', len: 10 },
    'minx':  { scripts: ['cstimer-util.js'], csType: 'mgmp', len: 70 },
    'skewb': { scripts: ['cstimer-skewb.js'], csType: 'skbso', len: 0 },
    'sq1':   { scripts: ['cstimer-sq1.js'], csType: 'sqrs', len: 0 },
    'clock': { scripts: ['cstimer-util.js'], csType: 'clkwca', len: 0 },
    'fto':   { scripts: ['cstimer-fto.js'], csType: 'ftoso', len: 0 },
    'cmll':  { scripts: ['cstimer-333.js'], csType: 'cmll', len: 0, subsetNoOnlyU: true },
    'zbll':  { scripts: ['cstimer-333.js'], csType: 'zbll', len: 0, subsetNoOnlyU: true },
    'lsll':  { scripts: ['cstimer-333.js'], csType: 'lsll2', len: 0, subsetNoOnlyU: true },
};

var _prewarmedScrambles = Object.create(null);

function normalizeScrambleText(raw) {
    return scrMgr.toTxt(raw)
        .replace(/[`´‘’′]/g, "'")
        .replace(/\s+/g, ' ')
        .trim();
}

function isOnlyUpperFaceTurns(scramble) {
    var tokens = scramble.split(' ');
    if (tokens.length === 0 || !tokens[0]) return false;
    for (var i = 0; i < tokens.length; i++) {
        if (!/^U(?:2|'|)?$/.test(tokens[i])) return false;
    }
    return true;
}

function ensureTypeLoaded(type) {
    var config = TYPE_CONFIGS[type];
    if (!config) {
        throw new Error('Unsupported worker scramble type: ' + type);
    }
    for (var i = 0; i < config.scripts.length; i++) {
        loadChunk(config.scripts[i]);
    }
    return config;
}

function generateSingle(type, caseIndex) {
    var config = ensureTypeLoaded(type);
    var scrambler = scrMgr.scramblers[config.csType];
    if (typeof scrambler !== 'function') {
        throw new Error('Scrambler missing for type: ' + type);
    }

    if (caseIndex !== undefined) {
        var labels = scrMgr.getExtra(config.csType, 0);
        if ((type !== 'cmll' && type !== 'zbll') || !Number.isInteger(caseIndex) || !labels || caseIndex < 0 || caseIndex >= labels.length) {
            throw new Error('Invalid trainer case index.');
        }
        return normalizeScrambleText(scrambler(config.csType, config.len, caseIndex));
    }

    var maxAttempts = config.subsetNoOnlyU ? 24 : 1;
    var last = '';
    for (var attempt = 0; attempt < maxAttempts; attempt++) {
        var raw = config.len > 0
            ? scrambler(config.csType, config.len)
            : scrambler(config.csType);
        var text = normalizeScrambleText(raw);
        if (!config.subsetNoOnlyU || !isOnlyUpperFaceTurns(text)) {
            return text;
        }
        last = text;
    }
    return last;
}

function takeOrGenerate(type) {
    var cached = _prewarmedScrambles[type];
    if (cached && cached.length > 0) {
        return cached.shift();
    }
    return generateSingle(type);
}

var _activeBatchIds = Object.create(null);
var _cancelledBatchIds = Object.create(null);

function runChunkedBatch(id, type, count, caseIndices) {
    var scrambles = new Array(count);
    var completed = 0;
    var lastReported = 0;
    _activeBatchIds[id] = true;

    function finishBatch() {
        delete _activeBatchIds[id];
        delete _cancelledBatchIds[id];
    }

    function step() {
        if (_cancelledBatchIds[id]) {
            finishBatch();
            return;
        }

        try {
            var sliceStart = Date.now();
            while (completed < count) {
                scrambles[completed] = caseIndices ? generateSingle(type, caseIndices[completed]) : takeOrGenerate(type);
                completed += 1;
                if (completed < count && (Date.now() - sliceStart) >= 40) {
                    break;
                }
            }

            if (_cancelledBatchIds[id]) {
                finishBatch();
                return;
            }

            if (completed >= count) {
                finishBatch();
                if (completed !== lastReported) {
                    self.postMessage({
                        id: id,
                        progress: { completed: completed, total: count },
                    });
                }
                self.postMessage({ id: id, ok: true, scrambles: scrambles });
                return;
            }

            if (completed !== lastReported) {
                lastReported = completed;
                self.postMessage({
                    id: id,
                    progress: { completed: completed, total: count },
                });
            }
            setTimeout(step, 0);
        } catch (error) {
            finishBatch();
            self.postMessage({
                id: id,
                ok: false,
                error: error && error.message ? error.message : String(error),
            });
        }
    }

    step();
}

self.onmessage = function (event) {
    var data = event.data || {};
    var id = data.id;
    var action = data.action;
    var type = data.type;

    try {
        if (action === 'cancel') {
            if (id != null && _activeBatchIds[id]) _cancelledBatchIds[id] = true;
            return;
        }

        if (action === 'generate') {
            var scramble = data.caseIndex !== undefined ? generateSingle(type, data.caseIndex) : takeOrGenerate(type);
            self.postMessage({ id: id, ok: true, scramble: scramble });
            return;
        }

        if (action === 'generateBatch') {
            var count = Math.max(0, Math.min(999, Number(data.count) || 0));
            if (count === 0) {
                self.postMessage({ id: id, ok: true, scrambles: [] });
                return;
            }
            if (data.caseIndices !== undefined && (!Array.isArray(data.caseIndices) || data.caseIndices.length !== count || !data.caseIndices.every(Number.isInteger))) {
                throw new Error('Invalid trainer batch cases.');
            }
            runChunkedBatch(id, type, count, data.caseIndices);
            return;
        }

        if (action === 'prewarm') {
            if (type === 'cmll' || type === 'zbll') {
                ensureTypeLoaded(type);
            } else if (TYPE_CONFIGS[type]) {
                if (!_prewarmedScrambles[type]) _prewarmedScrambles[type] = [];
                if (_prewarmedScrambles[type].length === 0) {
                    _prewarmedScrambles[type].push(generateSingle(type));
                }
            }
            if (id != null) {
                self.postMessage({ id: id, ok: true });
            }
            return;
        }

        throw new Error('Unknown scramble worker action: ' + action);
    } catch (error) {
        self.postMessage({
            id: id,
            ok: false,
            error: error && error.message ? error.message : String(error),
        });
    }
};
