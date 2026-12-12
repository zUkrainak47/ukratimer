import { createTrainerCaseSvg } from './trainer-case-svg.js?v=2026121203';
import { timer, State as TimerState } from './timer.js?v=2026121203';
import { SCRAMBLE_TYPE_OPTIONS, generateScrambleBatchForType, generateScrambleForType, getScramble, getCurrentScramble, getCurrentScrambleType, getCurrentTrainerCase, retrySolveScramble, getPrevScramble, getNextScramble, getSelectedScrambleType, setCurrentScramble, setScrambleType, getTrainerCaseSelection, setTrainerCaseSelection, getOllCaseSelection, setOllCaseSelection, getPllCaseSelection, setPllCaseSelection, isCurrentScrambleManual, isScrambleTypeInitializingSolver, hasPrevScramble, isViewingPreviousScramble, preloadScrambleEngines } from './scramble.js?v=2026121203';
import { OLL_CASE_IDS, PLL_CASE_IDS, CMLL_CASE_IDS, ZBLL_CASE_IDS, SCRAMBLE_TYPE_TRAINERS } from './trainer-case-ids.js?v=2026121203';
import { sessionManager } from './session.js?v=2026121203';
import { settings, DEFAULTS, THEME_OPTIONS, THEME_COLOR_SECTIONS, THEME_DEFAULT_ID, THEME_OLED_ID, THEME_CUSTOM_IDS, SETTING_SCOPE_GLOBAL, SETTING_SCOPE_SESSION, SESSION_SCOPABLE_SETTING_KEYS, AUTO_EXPORT_EVERY_100_SOLVES_NEVER, AUTO_EXPORT_EVERY_100_SOLVES_REMIND, AUTO_EXPORT_EVERY_100_SOLVES_GOOGLE_DRIVE, AUTO_EXPORT_EVERY_100_SOLVES_FILE, composeThemeColor, decomposeThemeColor, getLinkedSessionScopeKeys, getThemePresetColors, isCustomThemeId, isInspectionTimeEnabled, normalizeAutoExportEvery100Solves } from './settings.js?v=2026121203';
import { buildRollingBestFlags, buildRollingStatSeries, buildRollingStatValues, getAverageTrimCount, parseGraphStatType, parseRollingStatType, rollingStatAt, StatsCache } from './stats.js?v=2026121203';
import { formatTime, formatSolveTime, formatSolveTimeWithSplits, formatTimerDisplayTime, getEffectiveTime, getSolvePhaseSplits, normalizePhaseCount, formatDate, formatReadableDate, formatDateTime, parseCustomStatsFilter, parseTimeInputToMs, truncateTimeDisplay } from './utils.js?v=2026121203';
import { initModal, showSolveDetail, showAverageDetail, showTextDetail, closeModal, closeMoveSessionMenus, customConfirm, customConfirmChoice, customPrompt, getModalSelectionContext, setModalStatNavigator, setModalCloseHandler, setModalRetryHandler, setModalStatButtons, armModalGhostClickGuard } from './modal.js?v=2026121203';
import { applyFtoScramble, applyMegaminxScramble, applyPyraminxScramble, applyScramble, applySquare1Scramble, applySkewbScramble, applyClockScramble, clearCubeDisplay, drawFtoHalfPreview, drawMegaminxFacePreview, drawSquare1, drawClock, initCubeDisplay, updateCubeDisplay, updateFtoDisplay, updateMegaminxDisplay, updatePyraminxDisplay, updateSquare1Display, updateSkewbDisplay, updateClockDisplay } from './cube-display.js?v=2026121203';
import { initGraph, updateGraph, updateGraphData, setLineVisibility, getLineVisibility, applyAction, graphEvents, getGraphLineDefinitions, setGraphViewMode } from './graph.js?v=2026121203';
import { load, save } from './storage-kv.js?v=2026121203';
import { connectGoogleDrive, consumeAuthSession, exportBackupToGoogleDrive, getGoogleDriveBackupInfo, hasGoogleDriveSession, importBackupFromGoogleDrive, isGoogleDriveSyncConfigured, restoreGoogleDriveSession, signOutOfGoogleDrive } from './google-drive-sync.js?v=2026121203';
import { dailyStreakStore, normalizeDailyStreakGoal } from './streaks.js?v=2026121203';
import { isHardwareTimeEntryMode, isTypingTimeEntryMode, normalizeTimeEntryMode, TIME_ENTRY_MODE_BLUETOOTH, TIME_ENTRY_MODE_STACKMAT, TIME_ENTRY_MODE_TIMER } from './time-entry.js?v=2026121203';
import { battleManager } from './battle.js?v=2026121203';
import { CHANGELOG_ENTRIES, LATEST_CHANGELOG_ENTRY_ID } from './changelog.js?v=2026121203';

const IMPORT_MODE_REWRITE = 'rewrite';
const IMPORT_MODE_MERGE = 'merge';
const BluetoothTimerState = Object.freeze({
    DISCONNECT: 0,
    GET_SET: 1,
    HANDS_OFF: 2,
    RUNNING: 3,
    STOPPED: 4,
    IDLE: 5,
    HANDS_ON: 6,
    FINISHED: 7,
    INSPECTION: 8,
    GAN_RESET: 9,
});

// Lazy-loaded heavy modules (backup import/export, OLL/PLL case tables, hardware timers, modals)
let _storageModulePromise = null;
function ensureStorageModule() {
    if (!_storageModulePromise) {
        _storageModulePromise = import('./storage.js?v=2026121203').catch((error) => {
            _storageModulePromise = null;
            throw error;
        });
    }
    return _storageModulePromise;
}

let _ollCasesModulePromise = null;
let _pllCasesModulePromise = null;
async function ensureTrainerCasesLoaded(trainerId) {
    if (trainerId === 'oll') {
        if (!_ollCasesModulePromise) {
            _ollCasesModulePromise = import('./oll-cases.js?v=2026121203').catch((error) => {
                _ollCasesModulePromise = null;
                throw error;
            });
        }
        const mod = await _ollCasesModulePromise;
        CASE_TRAINER_CONFIGS.oll.cases = mod.OLL_CASES;
        return mod.OLL_CASES;
    }
    if (trainerId === 'pll') {
        if (!_pllCasesModulePromise) {
            _pllCasesModulePromise = import('./pll-cases.js?v=2026121203').catch((error) => {
                _pllCasesModulePromise = null;
                throw error;
            });
        }
        const mod = await _pllCasesModulePromise;
        CASE_TRAINER_CONFIGS.pll.cases = mod.PLL_CASES;
        return mod.PLL_CASES;
    }
    if (trainerId === 'cmll' || trainerId === 'zbll') {
        const { WORKER_TRAINER_CASES } = await import('./worker-trainer-cases.js?v=2026121203');
        CASE_TRAINER_CONFIGS[trainerId].cases = WORKER_TRAINER_CASES[trainerId];
        return WORKER_TRAINER_CASES[trainerId];
    }
    return [];
}

let _stackmatInput = null;
let _stackmatInputPromise = null;
let _stackmatWired = false;
let _bluetoothTimerInput = null;
let _bluetoothTimerInputPromise = null;
let _bluetoothTimerWired = false;

async function ensureStackmatInput() {
    if (!_stackmatInput) {
        if (!_stackmatInputPromise) {
            _stackmatInputPromise = import('./hardware-stackmat.js?v=2026121203')
                .then((mod) => {
                    _stackmatInput = mod.stackmatInput;
                    return _stackmatInput;
                })
                .catch((error) => {
                    _stackmatInputPromise = null;
                    throw error;
                });
        }
        await _stackmatInputPromise;
    }
    if (!_stackmatWired && _stackmatInput) {
        _stackmatWired = true;
        _stackmatInput.on('connected', () => {
            resetStackmatSession({ preserveStreamConnected: true });
            if (getSelectedTimeEntryMode() === TIME_ENTRY_MODE_STACKMAT) {
                refreshHardwareInputStatus();
                void syncStackmatDeviceControls();
            }
        });
        _stackmatInput.on('disconnected', () => {
            resetStackmatSession({ preserveStreamConnected: false });
            if (getSelectedTimeEntryMode() === TIME_ENTRY_MODE_STACKMAT) {
                setHardwareInputStatus('Stackmat microphone disconnected.', {
                    mode: TIME_ENTRY_MODE_STACKMAT,
                    connected: false,
                    error: false,
                    busy: false,
                });
                void syncStackmatDeviceControls();
            }
        });
        _stackmatInput.on('packet', handleStackmatPacket);
    }
    return _stackmatInput;
}

async function ensureBluetoothTimerInput() {
    if (!_bluetoothTimerInput) {
        if (!_bluetoothTimerInputPromise) {
            _bluetoothTimerInputPromise = import('./hardware-bluetooth-timer.js?v=2026121203')
                .then((mod) => {
                    _bluetoothTimerInput = mod.bluetoothTimerInput;
                    return _bluetoothTimerInput;
                })
                .catch((error) => {
                    _bluetoothTimerInputPromise = null;
                    throw error;
                });
        }
        await _bluetoothTimerInputPromise;
    }
    if (!_bluetoothTimerWired && _bluetoothTimerInput) {
        _bluetoothTimerWired = true;
        _bluetoothTimerInput.setMacPromptHandler(async ({
            message,
            defaultValue = '',
            title = 'Bluetooth timer MAC address',
            placeholder = '',
        } = {}) => customPrompt(message, defaultValue, 17, title, placeholder));
        _bluetoothTimerInput.on('connected', (info) => {
            resetBluetoothSession();
            if (getSelectedTimeEntryMode() === TIME_ENTRY_MODE_BLUETOOTH) {
                setHardwareInputStatus(`${info?.name || 'Bluetooth timer'} connected.`, {
                    mode: TIME_ENTRY_MODE_BLUETOOTH,
                    connected: true,
                    error: false,
                    busy: false,
                    deviceName: info?.name || '',
                });
            }
        });
        _bluetoothTimerInput.on('disconnected', ({ expected } = {}) => {
            resetBluetoothSession();
            if (getSelectedTimeEntryMode() === TIME_ENTRY_MODE_BLUETOOTH) {
                setHardwareInputStatus(
                    expected
                        ? 'Bluetooth timer disconnected.'
                        : 'Bluetooth timer disconnected. Press Reconnect to pair again.',
                    {
                        mode: TIME_ENTRY_MODE_BLUETOOTH,
                        connected: false,
                        error: !expected,
                        busy: false,
                    },
                );
            }
            if (expected === false) {
                showHardwareTimerAlert('Bluetooth timer disconnected', { isError: true, duration: 3000 });
            }
        });
        _bluetoothTimerInput.on('event', handleBluetoothTimerEvent);
    }
    return _bluetoothTimerInput;
}

// Lazy-loaded heavy modal modules (loaded on first open so cold boot stays minimal)
let _distributionModule = null;
let _distributionModulePromise = null;
let _distributionInitialized = false;
let _dailyStreakModalModule = null;
let _dailyStreakModalPromise = null;
let _dailyStreakModalInitialized = false;
let _dailyStreakModalInitOptions = null;

async function ensureDistributionModule() {
    if (!_distributionModule) {
        if (!_distributionModulePromise) {
            _distributionModulePromise = import('./distribution.js?v=2026121203')
                .then((mod) => {
                    _distributionModule = mod;
                    return mod;
                })
                .catch((error) => {
                    _distributionModulePromise = null;
                    throw error;
                });
        }
        await _distributionModulePromise;
    }
    if (!_distributionInitialized) {
        _distributionModule.initTimeDistributionModal();
        _distributionInitialized = true;
    }
    return _distributionModule;
}

function isTimeDistributionModalOpen() {
    return Boolean(_distributionModule?.isTimeDistributionModalOpen());
}

function closeTimeDistributionModal(options) {
    _distributionModule?.closeTimeDistributionModal(options);
}

function refreshTimeDistributionData(solves, options) {
    _distributionModule?.refreshTimeDistributionData(solves, options);
}

function refreshTimeDistributionTheme() {
    _distributionModule?.refreshTimeDistributionTheme();
}

async function ensureDailyStreakModalModule() {
    if (!_dailyStreakModalModule) {
        if (!_dailyStreakModalPromise) {
            _dailyStreakModalPromise = import('./daily-streak-modal.js?v=2026121203')
                .then((mod) => {
                    _dailyStreakModalModule = mod;
                    return mod;
                })
                .catch((error) => {
                    _dailyStreakModalPromise = null;
                    throw error;
                });
        }
        await _dailyStreakModalPromise;
    }
    if (!_dailyStreakModalInitialized) {
        _dailyStreakModalModule.initDailyStreakModal(_dailyStreakModalInitOptions || {});
        _dailyStreakModalInitialized = true;
    }
    return _dailyStreakModalModule;
}

function isDailyStreakModalOpen() {
    return Boolean(_dailyStreakModalModule?.isDailyStreakModalOpen());
}

function closeDailyStreakModal(options) {
    _dailyStreakModalModule?.closeDailyStreakModal(options);
}

function refreshDailyStreakModal() {
    _dailyStreakModalModule?.refreshDailyStreakModal();
}

function showDailyStreakModal(options = undefined) {
    void ensureDailyStreakModalModule()
        .then((mod) => {
            if (!canOpenSettingsPanel()) return;
            mod.showDailyStreakModal(options);
        })
        .catch((error) => {
            console.warn('Unable to load daily streak modal:', error);
        });
}

let currentScramble = '';
let scrambleUiRequestId = 0;
let currentSortCol = null;
let currentSortDir = null; // 'asc' or 'desc'
let scrambleCopyTimeout = null;

// Search and selection state
let isSearchActive = false;
let searchFilters = { text: '', indexMin: '', indexMax: '', timeMin: '', timeMax: '' };
let selectedSolveIds = new Set();
let lastSelectedSolveIndex = -1;
let lastSelectedSolveId = null;
let selectionAnchorSolveIndex = -1;
let selectionAnchorSolveId = null;
let activeRangeSelectedSolveIds = new Set();
let bulkActionProgressState = {
    visible: false,
    active: false,
    status: 'idle',
    action: null,
    phase: null,
    percent: 0,
    selectedCount: 0,
    completed: 0,
    total: 0,
    targetSessionName: '',
};
let bulkActionProgressHideTimeout = null;
let importProgressState = {
    visible: false,
    active: false,
    status: 'idle',
    source: null,
    phase: null,
    stage: null,
    percent: 0,
    completed: 0,
    total: 0,
    sessionCount: 0,
    solveCount: 0,
};
let importProgressHideTimeout = null;
let lastAutoExportFailureNoticeKey = '';
let autoExportEvaluationTimeoutId = 0;
let autoExportOperationPromise = null;
let autoExportEvaluationPending = false;
const statsCache = new StatsCache();
let _skipSolveAddedRefresh = false; // set true when commitSolve manages the refresh itself
const GOOGLE_DRIVE_BACKUP_REMINDER_INTERVAL_SOLVES = 100;
const AUTO_EXPORT_TRIGGER_DELAY_MS = 1000;
const GOOGLE_DRIVE_AUTO_EXPORT_DISCONNECTED_MESSAGE = 'Google Drive auto export switched to Remind because your Google account disconnected.';
const CHANGELOG_LAST_SEEN_STORAGE_KEY = 'changelogLastSeenEntryId';
const THEME_EDITOR_MODE_SIMPLE = 'simple';
const THEME_EDITOR_MODE_FULL = 'full';
const MULTI_PHASE_ACTIVE_BODY_CLASS = 'multi-phase-active';
const SIMPLE_THEME_COLOR_SECTIONS = Object.freeze([
    Object.freeze({
        id: 'simple-core',
        title: 'Core Colors',
        items: Object.freeze([
            Object.freeze({ key: 'bgPrimary', label: 'Page background' }),
            Object.freeze({ key: 'surface', label: 'Panel surface' }),
            Object.freeze({ key: 'textPrimary', label: 'Text' }),
            Object.freeze({ key: 'scrambleTopText', label: 'Text #2' }),
            Object.freeze({ key: 'accent', label: 'Accent' }),
            Object.freeze({ key: 'statNewBest', label: 'New best highlight' }),
            Object.freeze({ key: 'timerReady', label: 'Timer ready' }),
            Object.freeze({ key: 'timerHolding', label: 'Timer hold' }),
        ]),
    }),
]);
const SIMPLE_THEME_SEED_KEYS = Object.freeze([
    'bgPrimary',
    'surface',
    'textPrimary',
    'scrambleTopText',
    'accent',
    'timerReady',
    'timerHolding',
]);
const SIMPLE_THEME_SHARED_SECTION_IDS = new Set([
    'graph',
    'scramble-preview-cube',
    'scramble-preview-skewb',
    'scramble-preview-pyraminx',
    'scramble-preview-megaminx',
    'scramble-preview-square1',
    'scramble-preview-clock',
    'scramble-preview-fto',
]);
const THEME_BACKGROUND_IMAGE_SECTION_ID = 'background-image';
const BATTLE_PENDING_SOLVE_SCRAMBLE_RETRY_BASE_MS = 1000;
const BATTLE_PENDING_SOLVE_SCRAMBLE_RETRY_MAX_MS = 10000;
const BATTLE_TABLE_SHOW_WIN_MIN_WIDTH = 460;
const BATTLE_TABLE_SHOW_MEAN_MIN_WIDTH = 545;
const BATTLE_ROOM_LINK_PARAM = 'battle';
const BATTLE_ROOM_ID_PATTERN = /^[a-z0-9](?:[a-z0-9_-]{2,31})$/i;
const RIGHT_PANEL_SECONDARY_GRAPH = 'graph';
const RIGHT_PANEL_SECONDARY_SCRAMBLE = 'scramble';
const SCRAMBLE_GENERATOR_MAX_AMOUNT = 100;
const SCRAMBLE_GENERATOR_DEFAULT_AMOUNT = 12;
const SCRAMBLE_GENERATOR_PREFIX_FORMATTERS = Object.freeze({
    'number-dot': (index) => `${index + 1}. `,
    'number-paren': (index) => `${index + 1}) `,
    'number-wrapped-paren': (index) => `(${index + 1}) `,
    none: () => '',
});
let battleRestoreScrambleType = null;
let isBattleEnvironmentActive = false;
let battleGraphModalOpen = false;
let battleGraphModalCanPersist = false;
let battleGraphCanvasPlaceholder = null;
let battleGraphControlsPlaceholder = null;
let battleGraphCloseRestoreTimer = null;
let battlePendingCreateRoomId = '';
let battlePendingSolveUploadPromise = null;
let battlePendingSolveScrambleRetryTimer = null;
let battlePendingSolveScrambleRetryAttempt = 0;
let scrambleGeneratorOverlayEl = null;
let scrambleGeneratorAbortController = null;
let scrambleGeneratorScrambles = [];
let scrambleGeneratorGeneratedType = '';
let scrambleGeneratorGeneratedCaseSelectionCount = null;
let scrambleGeneratorOutputText = '';
let scrambleGeneratorRequestId = 0;
let battleDeferredSolveUiPreviousStats = null;
let battleFormHydrated = false;
let battleCopyLinkFeedbackTimer = null;

function clampThemeChannel(value) {
    return Math.max(0, Math.min(255, Math.round(Number(value) || 0)));
}

function parseThemeHexToRgb(value, fallback = '#000000') {
    const { hex } = decomposeThemeColor(value, fallback);
    return {
        r: parseInt(hex.slice(1, 3), 16),
        g: parseInt(hex.slice(3, 5), 16),
        b: parseInt(hex.slice(5, 7), 16),
    };
}

function rgbToThemeHex({ r, g, b }) {
    return `#${[r, g, b].map((channel) => clampThemeChannel(channel).toString(16).padStart(2, '0')).join('')}`;
}

function mixThemeRgb(a, b, amount) {
    const weight = Math.max(0, Math.min(1, Number(amount) || 0));
    return {
        r: clampThemeChannel(a.r + ((b.r - a.r) * weight)),
        g: clampThemeChannel(a.g + ((b.g - a.g) * weight)),
        b: clampThemeChannel(a.b + ((b.b - a.b) * weight)),
    };
}

function mixThemeColor(colorA, colorB, amount) {
    return rgbToThemeHex(mixThemeRgb(
        parseThemeHexToRgb(colorA, '#000000'),
        parseThemeHexToRgb(colorB, '#ffffff'),
        amount,
    ));
}

function withThemeAlpha(value, alpha) {
    const { hex } = decomposeThemeColor(value, '#000000');
    return composeThemeColor(hex, Math.max(0, Math.min(100, Math.round((Number(alpha) || 0) * 100))));
}

function scaleThemeAlpha(value, alphaMultiplier = 1, fallback = '#000000') {
    const { hex, alpha } = decomposeThemeColor(value, fallback);
    const multiplier = Math.max(0, Math.min(1, Number(alphaMultiplier) || 0));
    return composeThemeColor(hex, alpha * multiplier);
}

function getThemeLuminance(value) {
    const { r, g, b } = typeof value === 'string' ? parseThemeHexToRgb(value) : value;
    const channels = [r, g, b].map((channel) => {
        const normalized = channel / 255;
        return normalized <= 0.03928
            ? normalized / 12.92
            : ((normalized + 0.055) / 1.055) ** 2.4;
    });

    return (0.2126 * channels[0]) + (0.7152 * channels[1]) + (0.0722 * channels[2]);
}

function deriveSimpleThemeColors(seedColors) {
    const backgroundSeed = decomposeThemeColor(seedColors.bgPrimary, '#0d1117');
    const surfaceSeed = decomposeThemeColor(seedColors.surface, backgroundSeed.css);
    const textSeed = decomposeThemeColor(seedColors.textPrimary, '#e6edf3');
    const scrambleTopTextSeed = decomposeThemeColor(seedColors.scrambleTopText, textSeed.css);
    const accentSeed = decomposeThemeColor(seedColors.accent, '#58a6ff');
    const successSeed = decomposeThemeColor(seedColors.timerReady, '#3fb950');
    const dangerSeed = decomposeThemeColor(seedColors.timerHolding, '#f85149');
    const background = backgroundSeed.css;
    const surface = surfaceSeed.css;
    const text = textSeed.css;
    const scrambleTopText = scrambleTopTextSeed.css;
    const accent = accentSeed.css;
    const success = successSeed.css;
    const danger = dangerSeed.css;
    const simpleDangerPenalty = '#f85149';
    const backgroundAlpha = backgroundSeed.alpha / 100;
    const surfaceAlpha = surfaceSeed.alpha / 100;
    const textAlpha = textSeed.alpha / 100;
    const accentAlpha = accentSeed.alpha / 100;
    const bgRgb = parseThemeHexToRgb(background, '#0d1117');
    const surfaceRgb = parseThemeHexToRgb(surface, background);
    const textRgb = parseThemeHexToRgb(text, '#e6edf3');
    const scrambleTopTextRgb = parseThemeHexToRgb(scrambleTopText, text);
    const isDarkTheme = getThemeLuminance(bgRgb) < 0.32;
    const black = { r: 0, g: 0, b: 0 };
    const blendSurfaceToText = (amount) => rgbToThemeHex(mixThemeRgb(surfaceRgb, scrambleTopTextRgb, amount));
    const blendBackgroundToSurface = (amount) => rgbToThemeHex(mixThemeRgb(bgRgb, surfaceRgb, amount));
    const dimBackground = (amount) => rgbToThemeHex(mixThemeRgb(bgRgb, black, amount));
    const toneTextToBackground = (amount) => rgbToThemeHex(mixThemeRgb(textRgb, bgRgb, amount));
    const surfaceBorder = blendSurfaceToText(isDarkTheme ? 0.18 : 0.24);
    const textSecondary = toneTextToBackground(isDarkTheme ? 0.38 : 0.5);
    const floatingBorder = withThemeAlpha(scrambleTopText, isDarkTheme ? 0.08 : 0.14);
    const floatingBorderStrong = withThemeAlpha(scrambleTopText, isDarkTheme ? 0.14 : 0.22);
    const surfaceGhost = withThemeAlpha(scrambleTopText, isDarkTheme ? 0.05 : 0.08);
    const surfaceGhostHover = withThemeAlpha(scrambleTopText, isDarkTheme ? 0.08 : 0.12);
    const surfaceGhostActive = withThemeAlpha(scrambleTopText, isDarkTheme ? 0.12 : 0.18);
    const surfaceGhostMuted = withThemeAlpha(scrambleTopText, isDarkTheme ? 0.025 : 0.04);
    const pillBackgroundHover = blendBackgroundToSurface(isDarkTheme ? 0.7 : 0.24);

    return {
        bgPrimary: background,
        bgSecondary: scaleThemeAlpha(blendBackgroundToSurface(isDarkTheme ? 0.42 : 0.14), backgroundAlpha),
        bgTertiary: scaleThemeAlpha(blendBackgroundToSurface(isDarkTheme ? 0.7 : 0.24), backgroundAlpha),
        bgOverlay: scaleThemeAlpha(withThemeAlpha(dimBackground(isDarkTheme ? 0.78 : 0.55), isDarkTheme ? 0.68 : 0.5), backgroundAlpha),
        panelSheen: scaleThemeAlpha(withThemeAlpha(text, isDarkTheme ? 0.03 : 0.05), backgroundAlpha),
        panelSheenFade: scaleThemeAlpha(withThemeAlpha(text, 0), backgroundAlpha),
        surface,
        surfaceHover: scaleThemeAlpha(blendSurfaceToText(isDarkTheme ? 0.08 : 0.12), surfaceAlpha),
        surfaceActive: scaleThemeAlpha(blendSurfaceToText(isDarkTheme ? 0.15 : 0.2), surfaceAlpha),
        surfaceBorder: scaleThemeAlpha(surfaceBorder, surfaceAlpha),
        surfaceElevated: scaleThemeAlpha(withThemeAlpha(surface, isDarkTheme ? 0.9 : 0.96), surfaceAlpha),
        floatingSurface: scaleThemeAlpha(withThemeAlpha(blendSurfaceToText(isDarkTheme ? 0.04 : 0.08), 0.98), surfaceAlpha),
        floatingSurfaceHover: scaleThemeAlpha(withThemeAlpha(blendSurfaceToText(isDarkTheme ? 0.12 : 0.16), 0.99), surfaceAlpha),
        floatingSurfaceBorder: scaleThemeAlpha(floatingBorder, surfaceAlpha),
        floatingSurfaceBorderStrong: scaleThemeAlpha(floatingBorderStrong, surfaceAlpha),
        surfaceGhost: scaleThemeAlpha(surfaceGhost, surfaceAlpha),
        surfaceGhostHover: scaleThemeAlpha(surfaceGhostHover, surfaceAlpha),
        surfaceGhostActive: scaleThemeAlpha(surfaceGhostActive, surfaceAlpha),
        surfaceGhostMuted: scaleThemeAlpha(surfaceGhostMuted, surfaceAlpha),
        pillBorder: scaleThemeAlpha(surfaceBorder, surfaceAlpha),
        pillBackgroundHover: scaleThemeAlpha(pillBackgroundHover, surfaceAlpha),
        pillBorderHover: scaleThemeAlpha(blendSurfaceToText(isDarkTheme ? 0.28 : 0.34), surfaceAlpha),
        tooltipSurface: scaleThemeAlpha(withThemeAlpha(surface, isDarkTheme ? 0.96 : 0.94), surfaceAlpha),
        mobileTabsSurface: scaleThemeAlpha(withThemeAlpha(blendBackgroundToSurface(isDarkTheme ? 0.42 : 0.14), isDarkTheme ? 0.86 : 0.93), surfaceAlpha),
        newBestPopupSurface: scaleThemeAlpha(withThemeAlpha(background, isDarkTheme ? 0.94 : 0.9), backgroundAlpha),
        dividerSubtle: scaleThemeAlpha(withThemeAlpha(text, isDarkTheme ? 0.08 : 0.12), textAlpha),
        textPrimary: text,
        scrambleTopText,
        textSecondary: scaleThemeAlpha(textSecondary, textAlpha),
        textTertiary: scaleThemeAlpha(toneTextToBackground(isDarkTheme ? 0.56 : 0.68), textAlpha),
        textMuted: scaleThemeAlpha(toneTextToBackground(isDarkTheme ? 0.72 : 0.82), textAlpha),
        accent,
        accentHover: scaleThemeAlpha(mixThemeColor(accent, text, 0.16), accentAlpha),
        accentSubtle: scaleThemeAlpha(withThemeAlpha(accent, isDarkTheme ? 0.15 : 0.22), accentAlpha),
        timerIdle: scrambleTopText,
        timerHolding: danger,
        timerReady: success,
        timerRunning: text,
        newBestPopup: success,
        dangerPenalty: simpleDangerPenalty,
    };
}

function initSaveRecoveryNotice() {
    const notice = document.createElement('div');
    notice.className = 'save-recovery-notice';
    notice.dataset.noTimerStart = 'true';
    notice.setAttribute('role', 'alert');
    const message = document.createElement('span');
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = 'Retry save';
    const recover = document.createElement('button');
    recover.type = 'button';
    recover.textContent = 'Save in new session';
    notice.append(message, retry, recover);
    document.body.appendChild(notice);
    let busy = false;
    const hasFailure = () => sessionManager.getSolveSaveState().failedCount > 0 || settings.hasSessionSettingsSaveFailure();
    const render = () => {
        const state = sessionManager.getSolveSaveState();
        notice.hidden = !hasFailure();
        recover.hidden = !state.missingSession || state.unsavedCount === 0;
        message.textContent = state.missingSession
            ? `A session was deleted in another tab. ${state.recoverableCount} unsaved solve${state.recoverableCount === 1 ? '' : 's'} can be saved in a new session.`
            : 'Some changes could not be saved. Keep this page open and retry saving.';
        retry.disabled = busy;
        recover.disabled = busy;
    };
    const run = async (action) => {
        if (busy) return;
        busy = true;
        render();
        try {
            await action();
        } catch (error) {
            console.warn('Unable to recover unsaved changes:', error);
        } finally {
            busy = false;
            render();
        }
    };
    retry.addEventListener('click', () => run(async () => {
        const results = await Promise.allSettled([
            sessionManager.retryFailedSolvePersistence(),
            settings.retryFailedSessionSettingsPersistence(),
        ]);
        const rejected = results.find((result) => result.status === 'rejected');
        if (rejected) throw rejected.reason;
    }));
    recover.addEventListener('click', () => run(() => sessionManager.recoverUnsavedSolves()));
    sessionManager.on('saveStateChanged', render);
    settings.on('saveStateChanged', render);
    window.addEventListener('beforeunload', (event) => {
        if (!hasFailure()) return;
        event.preventDefault();
        event.returnValue = '';
    });
    render();
}

function initMissingSessionNotice() {
    let notice = null;
    const dismiss = () => {
        notice?.remove();
        notice = null;
    };
    sessionManager.on('sessionMissing', () => {
        if (notice || sessionManager.getSolveSaveState().missingSession) return;
        notice = document.createElement('div');
        notice.className = 'save-recovery-notice';
        notice.dataset.noTimerStart = 'true';
        notice.setAttribute('role', 'alert');
        const message = document.createElement('span');
        message.textContent = 'This session was deleted in another tab. Choose another session or reload this page to refresh your session list.';
        const close = document.createElement('button');
        close.type = 'button';
        close.textContent = 'Dismiss';
        close.addEventListener('click', dismiss);
        notice.append(message, close);
        document.body.appendChild(notice);
    });
    sessionManager.on('sessionChanged', dismiss);
    sessionManager.on('saveStateChanged', () => {
        if (sessionManager.getSolveSaveState().missingSession) dismiss();
    });
}

let _swUpdateToastWorker = null;
let _swUpdateReloadPending = false;

function syncServiceWorkerUpdateToastState() {
    const toast = document.getElementById('sw-update-toast');
    if (!toast) return;
    const timerActive = !canOpenSettingsPanel();
    toast.classList.toggle('timer-active', timerActive);
    const reloadBtn = toast.querySelector('.sw-update-toast-reload');
    if (reloadBtn) reloadBtn.disabled = _swUpdateReloadPending || timerActive;
}

function syncServiceWorkerUpdateToastPlacement() {
    const toast = document.getElementById('sw-update-toast');
    if (!toast) return;

    const panel = mobileViewportQuery.matches && document.body.dataset.mobilePanel === 'timer'
        ? document.getElementById('right-panel')
        : null;
    const parent = panel || document.body;
    if (toast.parentElement === parent) return;
    if (panel) {
        panel.prepend(toast);
    } else {
        document.body.appendChild(toast);
    }
}

function showServiceWorkerUpdateToast(registration = null, targetWorker = null) {
    if (typeof document === 'undefined' || _swUpdateReloadPending) return;
    const workerKey = targetWorker || registration?.waiting || navigator.serviceWorker?.controller || 'controllerchange';
    if (_swUpdateToastWorker === workerKey) return;
    _swUpdateToastWorker = workerKey;

    const existing = document.getElementById('sw-update-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'sw-update-toast';
    toast.className = 'sw-update-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.dataset.noTimerStart = 'true';

    const label = document.createElement('span');
    label.className = 'sw-update-toast-label';
    label.textContent = 'Update ready';

    const reloadBtn = document.createElement('button');
    reloadBtn.type = 'button';
    reloadBtn.className = 'sw-update-toast-reload';
    reloadBtn.textContent = 'Reload';
    reloadBtn.addEventListener('click', async () => {
        if (reloadBtn.disabled || !canOpenSettingsPanel()) return;
        _swUpdateReloadPending = true;
        reloadBtn.disabled = true;
        reloadBtn.textContent = 'Saving...';
        const waitForPendingSaves = () => Promise.all([
            sessionManager.waitForPendingSolvePersistence({ throwOnError: true }),
            settings.waitForPendingSessionSettingsPersistence({ throwOnError: true }),
        ]);

        try {
            await waitForPendingSaves();
            if (!canOpenSettingsPanel()) throw new Error('The timer is active. Try reloading after the solve.');
            reloadBtn.textContent = 'Reloading...';

            const waitingWorker = registration?.waiting;
            if (waitingWorker) {
                await new Promise((resolve, reject) => {
                    let timeoutId;
                    const cleanup = () => {
                        window.clearTimeout(timeoutId);
                        navigator.serviceWorker.removeEventListener('controllerchange', finish);
                    };
                    const finish = () => {
                        cleanup();
                        resolve();
                    };
                    navigator.serviceWorker.addEventListener('controllerchange', finish, { once: true });
                    timeoutId = window.setTimeout(finish, 1500);
                    try {
                        waitingWorker.postMessage({ type: 'SKIP_WAITING' });
                    } catch (error) {
                        cleanup();
                        reject(error);
                    }
                });
            }

            // Changes can also be queued while the new worker is activating.
            await waitForPendingSaves();
            if (!canOpenSettingsPanel()) throw new Error('The timer is active. Try reloading after the solve.');
            window.location.reload();
        } catch (error) {
            _swUpdateReloadPending = false;
            console.warn('Unable to finish saving before update reload:', error);
            label.textContent = canOpenSettingsPanel()
                ? 'Reload failed. Check unsaved changes and retry.'
                : 'Finish or cancel the current solve before reloading.';
            reloadBtn.textContent = 'Reload';
            syncServiceWorkerUpdateToastState();
        }
    });

    const dismissBtn = document.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.className = 'sw-update-toast-dismiss';
    dismissBtn.setAttribute('aria-label', 'Dismiss update notice');
    dismissBtn.textContent = '✕';
    dismissBtn.addEventListener('click', () => {
        toast.classList.remove('visible');
        window.setTimeout(() => {
            toast.remove();
            scheduleViewportLayoutSync();
        }, 220);
    });

    toast.append(label, reloadBtn, dismissBtn);
    document.body.appendChild(toast);
    syncServiceWorkerUpdateToastState();
    syncServiceWorkerUpdateToastPlacement();
    scheduleViewportLayoutSync();
    window.requestAnimationFrame(() => toast.classList.add('visible'));
}

const APP_BUILD_ID = '2026121203';

function getServiceWorkerBuildId(worker) {
    return new Promise((resolve) => {
        const channel = new MessageChannel();
        let settled = false;
        const finish = (buildId = null) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timeoutId);
            channel.port1.close();
            channel.port2.close();
            resolve(buildId);
        };
        const timeoutId = window.setTimeout(() => finish(), 1500);
        channel.port1.onmessage = ({ data }) => finish(typeof data?.buildId === 'string' ? data.buildId : null);
        try {
            worker.postMessage({ type: 'GET_BUILD_ID' }, [channel.port2]);
        } catch (_error) {
            finish();
        }
    });
}

async function registerServiceWorker() {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    if (window.location?.protocol === 'file:') return;

    try {
        const serviceWorkerUrl = new URL('../sw.js?v=2026121203', import.meta.url);
        const isOwnWorker = (worker) => Boolean(worker?.scriptURL)
            && new URL(worker.scriptURL).pathname === serviceWorkerUrl.pathname;
        const hadOwnController = isOwnWorker(navigator.serviceWorker.controller);
        const registration = await navigator.serviceWorker.register(serviceWorkerUrl);
        const watchedWorkers = new WeakSet();
        const installedWorkers = new WeakSet();
        const handleWorker = async (worker, { activate = false } = {}) => {
            if (!isOwnWorker(worker)) return;
            // scriptURL is not a build identity: an older registration can fetch
            // new worker contents at its existing URL after a deployment.
            const buildId = await getServiceWorkerBuildId(worker);
            if (buildId === APP_BUILD_ID) {
                if (activate && registration.waiting === worker) {
                    worker.postMessage({ type: 'SKIP_WAITING' });
                }
                return;
            }
            if (buildId !== null || hadOwnController) {
                showServiceWorkerUpdateToast(registration, worker);
            }
        };
        const notify = (worker, options) => {
            void handleWorker(worker, options).catch((error) => {
                console.warn('Unable to activate service worker:', error);
                if (hadOwnController) showServiceWorkerUpdateToast(registration, worker);
            });
        };
        const watchInstallingWorker = (installing) => {
            if (!installing || watchedWorkers.has(installing)) return;
            watchedWorkers.add(installing);
            const notifyIfInstalled = () => {
                if (installing.state === 'installed' && !installedWorkers.has(installing)) {
                    installedWorkers.add(installing);
                    notify(installing, { activate: true });
                }
            };
            if (installing.state === 'installed') {
                notifyIfInstalled();
                return;
            }
            installing.addEventListener('statechange', notifyIfInstalled);
        };

        if (registration.waiting) {
            installedWorkers.add(registration.waiting);
            notify(registration.waiting, { activate: true });
        }

        if (registration.installing) {
            watchInstallingWorker(registration.installing);
        }

        navigator.serviceWorker.addEventListener('controllerchange', () => {
            notify(navigator.serviceWorker.controller);
        });

        registration.addEventListener('updatefound', () => {
            watchInstallingWorker(registration.installing);
        });
    } catch (error) {
        console.warn('Service worker registration failed:', error);
    }
}

// ──── Solves table virtualization state ────
const TABLE_ROW_HEIGHT = 30; // px per row, matches CSS
const SOLVES_PANEL_WIDTH_CONSTRAINED_SETTING = 'solvesPanelWidthConstrained';
let _tableScrollHandler = null;
let _tableSortedIndices = null; // cached sorted index order
let _pendingSolvesTableViewportReset = false;
let _tableSolves = null; // reference to current solves array
let _phaseInfoScrollSyncing = false;
let _suppressNextSolvesTableClick = false;
let isSolvesPanelWidthConstrained = settings.get(SOLVES_PANEL_WIDTH_CONSTRAINED_SETTING) === true;
const popupState = {
    inspection: { elementId: 'inspection-alert', hideTimeout: null, clearTimeout: null },
    newBest: { elementId: 'new-best-alert', hideTimeout: null, clearTimeout: null },
    penaltyShortcut: { elementId: 'penalty-shortcut-alert', hideTimeout: null, clearTimeout: null },
    hardwareTimer: { elementId: 'hardware-timer-alert', hideTimeout: null, clearTimeout: null },
    backupReminder: { elementId: 'backup-reminder-alert', hideTimeout: null, clearTimeout: null },
};
const TIMER_POPUP_ELEMENT_IDS = [
    'inspection-alert',
    'new-best-alert',
    'penalty-shortcut-alert',
    'hardware-timer-alert',
    'backup-reminder-alert',
    'cubing-warmup-alert',
    'import-progress',
];
const TIMER_POPUP_STACK_GAP_PX = 10;

const hardwareInputUiState = {
    activeMode: null,
    busy: false,
    connected: false,
    error: false,
    message: '',
    deviceName: '',
};

const stackmatSessionState = {
    streamConnected: false,
    sawSignal: false,
    lastPacket: null,
};

const bluetoothSessionState = {
    lastStopSignature: '',
};

let currentHardwareSelectionTask = 0;
let pendingHardwareModeReconnect = false;
let isSettingScopeModeVisible = false;
let phaseSplitAudioContext = null;
let phaseSplitDisplayHideTimeout = null;
const PHASE_SPLIT_DISPLAY_FADE_OUT_MS = 220;

function syncTimerPopupStacking() {
    syncTimerPopupOverlayPlacement();

    const visiblePopupElements = [];

    TIMER_POPUP_ELEMENT_IDS.forEach((elementId) => {
        const element = document.getElementById(elementId);
        if (!element) return;

        if (!element.classList.contains('visible')) {
            element.style.removeProperty('--timer-popup-stack-offset');
            return;
        }

        visiblePopupElements.push(element);
    });

    let stackOffsetPx = 0;
    visiblePopupElements.forEach((element, index) => {
        element.style.setProperty('--timer-popup-stack-offset', `${stackOffsetPx}px`);

        const elementHeight = Math.ceil(element.getBoundingClientRect().height || element.offsetHeight || 0);
        if (elementHeight > 0) {
            stackOffsetPx += elementHeight + TIMER_POPUP_STACK_GAP_PX;
        } else if (index < visiblePopupElements.length - 1) {
            stackOffsetPx += TIMER_POPUP_STACK_GAP_PX;
        }
    });

    syncTimerPopupOverlayPosition();
}
const SUMMARY_STAT_PRESETS = {
    basic: ['mo3', 'ao5', 'ao12', 'ao100'],
    extended: ['mo3', 'ao5', 'ao12', 'ao25', 'ao50', 'ao100'],
    full: ['mo3', 'ao5', 'ao12', 'ao25', 'ao50', 'ao100', 'ao200', 'ao500', 'ao1000', 'ao2000', 'ao5000', 'ao10000'],
};
const MAX_CUSTOM_SUMMARY_STATS = 12;
const MAX_ROLLING_STAT_INPUT_LENGTH = 7;
const MAX_DELTA_REFERENCE_INPUT_LENGTH = 7;
const SOLVES_TABLE_STAT_SETTING_KEYS = ['solvesTableStat1', 'solvesTableStat2'];
const TIME_TABLE_VERTICAL_GRID_LINES_SETTING = 'timeTableVerticalGridLines';
const TIME_TABLE_VERTICAL_GRID_LINES_MULTI_PHASE_ONLY = 'multi-phase-only';
const TIME_TABLE_VERTICAL_GRID_LINES_ON = 'on';
const MIN_SOLVES_TABLE_COLUMN_WIDTH_PX = 58;
const PHASE_SOURCE_TIME_COLUMN_MIN_WIDTH_PX = 108;
const MOBILE_PHASE_SOURCE_TIME_COLUMN_MIN_WIDTH_PX = 104;
const MOBILE_PHASE_LEADING_COLUMNS_MAX_WIDTH_PX = 360;
const PHASE_LEADING_COLUMN_ADJUSTMENT_PX = 2;
const PHASE_SESSION_INFO_EDGE_ADJUSTMENT_PX = 4;
const SOLVES_TABLE_COMPOSITE_TIME_GAP_EM = 0.35;
const SOLVES_TABLE_TIME_COLUMN_WIDTH_BUFFER_PX = 4;
const DESKTOP_SOLVES_TABLE_STANDARD_INDEX_RATIO = 0.20;
const DESKTOP_SOLVES_TABLE_WIDTHS = Object.freeze({
    phase: 70,
});
const MOBILE_SOLVES_TABLE_WIDTHS = Object.freeze({
    phase: 64,
});
const DELTA_REFERENCE_SINGLE_TOKENS = new Set(['single', 'prev', 'last']);
const DELTA_REFERENCE_MEAN_TOKENS = new Set(['mean', 'session']);
const SHIFT_STAT_SHORTCUT_CODES = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'];
const SHIFT_STAT_SHORTCUT_DISPLAY = {
    Digit1: '1',
    Digit2: '2',
    Digit3: '3',
    Digit4: '4',
    Digit5: '5',
    Digit6: '6',
    Digit7: '7',
    Digit8: '8',
    Digit9: '9',
    Digit0: '0',
    Minus: '-',
    Equal: '=',
    Backquote: '`',
};

function waitForNextPaint() {
    return new Promise((resolve) => {
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
            window.requestAnimationFrame(() => resolve());
            return;
        }

        setTimeout(resolve, 0);
    });
}

function normalizeNonNegativeInteger(value, fallback = 0) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) return fallback;
    return Math.floor(parsed);
}

function getTotalSolveCount() {
    return sessionManager.getSessions().reduce((total, session) => (
        total + normalizeNonNegativeInteger(session?.solveCount, 0)
    ), 0);
}

function getStoredAutoExportSolveSequence() {
    const checkpointSolveSequence = normalizeNonNegativeInteger(settings.get('autoExportCheckpointSolveSequence'), 0);
    const lastReminderSolveSequence = normalizeNonNegativeInteger(
        settings.get('autoExportLastReminderSolveSequence'),
        checkpointSolveSequence,
    );
    return Math.max(
        normalizeNonNegativeInteger(settings.get('autoExportSolveSequence'), 0),
        checkpointSolveSequence,
        lastReminderSolveSequence,
    );
}

function getAutoExportSolveSequence(totalSolveCount = getTotalSolveCount()) {
    const normalizedTotalSolveCount = normalizeNonNegativeInteger(totalSolveCount, 0);
    return Math.max(normalizedTotalSolveCount, getStoredAutoExportSolveSequence());
}

function getAutoExportCheckpointSolveSequence(solveSequence = getAutoExportSolveSequence()) {
    return Math.min(
        normalizeNonNegativeInteger(solveSequence, 0),
        normalizeNonNegativeInteger(settings.get('autoExportCheckpointSolveSequence'), 0),
    );
}

function getAutoExportLastReminderSolveSequence(
    solveSequence = getAutoExportSolveSequence(),
    checkpointSolveSequence = getAutoExportCheckpointSolveSequence(solveSequence),
) {
    return Math.min(
        normalizeNonNegativeInteger(solveSequence, 0),
        Math.max(
            checkpointSolveSequence,
            normalizeNonNegativeInteger(settings.get('autoExportLastReminderSolveSequence'), checkpointSolveSequence),
        ),
    );
}

function persistAutoExportSequenceState({
    solveSequence = getAutoExportSolveSequence(),
    checkpointSolveSequence = getAutoExportCheckpointSolveSequence(solveSequence),
    lastReminderSolveSequence = getAutoExportLastReminderSolveSequence(solveSequence, checkpointSolveSequence),
} = {}) {
    const normalizedSolveSequence = normalizeNonNegativeInteger(solveSequence, 0);
    const normalizedCheckpointSolveSequence = Math.min(
        normalizedSolveSequence,
        normalizeNonNegativeInteger(checkpointSolveSequence, 0),
    );
    const normalizedLastReminderSolveSequence = Math.min(
        normalizedSolveSequence,
        Math.max(
            normalizedCheckpointSolveSequence,
            normalizeNonNegativeInteger(lastReminderSolveSequence, normalizedCheckpointSolveSequence),
        ),
    );

    if (normalizeNonNegativeInteger(settings.get('autoExportSolveSequence'), 0) !== normalizedSolveSequence) {
        settings.set('autoExportSolveSequence', normalizedSolveSequence);
    }
    if (
        normalizeNonNegativeInteger(settings.get('autoExportCheckpointSolveSequence'), 0)
        !== normalizedCheckpointSolveSequence
    ) {
        settings.set('autoExportCheckpointSolveSequence', normalizedCheckpointSolveSequence);
    }
    if (
        normalizeNonNegativeInteger(settings.get('autoExportLastReminderSolveSequence'), normalizedCheckpointSolveSequence)
        !== normalizedLastReminderSolveSequence
    ) {
        settings.set('autoExportLastReminderSolveSequence', normalizedLastReminderSolveSequence);
    }

    return {
        solveSequence: normalizedSolveSequence,
        checkpointSolveSequence: normalizedCheckpointSolveSequence,
        lastReminderSolveSequence: normalizedLastReminderSolveSequence,
    };
}

function ensureAutoExportSolveSequenceFloor(totalSolveCount = getTotalSolveCount()) {
    return persistAutoExportSequenceState({
        solveSequence: getAutoExportSolveSequence(totalSolveCount),
    }).solveSequence;
}

function incrementAutoExportSolveSequence(increment = 1) {
    const normalizedIncrement = normalizeNonNegativeInteger(increment, 0);
    if (normalizedIncrement <= 0) return getAutoExportSolveSequence();

    return persistAutoExportSequenceState({
        solveSequence: getStoredAutoExportSolveSequence() + normalizedIncrement,
    }).solveSequence;
}

function buildAutoExportCheckpointSettings(baseSettings, solveSequence) {
    const normalizedSolveSequence = normalizeNonNegativeInteger(solveSequence, 0);
    const nextSettings = baseSettings && typeof baseSettings === 'object'
        ? { ...baseSettings }
        : {};

    delete nextSettings.zenMode;
    delete nextSettings.googleDriveBackupCheckpointSolveCount;
    delete nextSettings.googleDriveBackupLastReminderSolveCount;
    if (nextSettings.settingScopes && typeof nextSettings.settingScopes === 'object') {
        nextSettings.settingScopes = { ...nextSettings.settingScopes };
        delete nextSettings.settingScopes.zenMode;
    }

    return {
        ...nextSettings,
        autoExportSolveSequence: normalizedSolveSequence,
        autoExportCheckpointSolveSequence: normalizedSolveSequence,
        autoExportLastReminderSolveSequence: normalizedSolveSequence,
    };
}

function stampAutoExportCheckpoint(data, solveSequence = getAutoExportSolveSequence()) {
    const nextData = data && typeof data === 'object' ? data : {};
    const baseSettings = nextData.settings && typeof nextData.settings === 'object'
        ? nextData.settings
        : settings.getAll();
    return {
        ...nextData,
        settings: buildAutoExportCheckpointSettings(baseSettings, solveSequence),
    };
}

function persistAutoExportCheckpoint(solveSequence = getAutoExportSolveSequence()) {
    persistAutoExportSequenceState({
        solveSequence,
        checkpointSolveSequence: solveSequence,
        lastReminderSolveSequence: solveSequence,
    });
    lastAutoExportFailureNoticeKey = '';
}

function getAutoExportEvery100SolvesMode() {
    return normalizeAutoExportEvery100Solves(settings.get('autoExportEvery100Solves'), {
        defaultValue: DEFAULTS.autoExportEvery100Solves,
    });
}

function showGoogleDriveAutoExportPopup(message, duration = 5200) {
    showPopup('backupReminder', message, duration);
}

function maybeShowAutoExportFailurePopup(autoExportMode, milestoneSolveCount, error) {
    const fallbackMessage = autoExportMode === AUTO_EXPORT_EVERY_100_SOLVES_GOOGLE_DRIVE
        ? 'Auto export to Google Drive failed'
        : 'Auto download failed';
    const message = error?.message || fallbackMessage;
    const noticeKey = `${autoExportMode}:${milestoneSolveCount}:${message}`;

    if (lastAutoExportFailureNoticeKey === noticeKey) return;

    lastAutoExportFailureNoticeKey = noticeKey;
    showPopup('backupReminder', message, 5200);
}

function fallbackGoogleDriveAutoExportToRemind({
    popupMessage = GOOGLE_DRIVE_AUTO_EXPORT_DISCONNECTED_MESSAGE,
    showPopupMessage = true,
} = {}) {
    if (getAutoExportEvery100SolvesMode() !== AUTO_EXPORT_EVERY_100_SOLVES_GOOGLE_DRIVE) {
        return false;
    }

    settings.set('autoExportEvery100Solves', AUTO_EXPORT_EVERY_100_SOLVES_REMIND);

    if (showPopupMessage) {
        showGoogleDriveAutoExportPopup(popupMessage);
    }

    return true;
}

function flushPendingAutoExportEvaluation() {
    if (autoExportOperationPromise || !autoExportEvaluationPending) {
        return;
    }

    autoExportEvaluationPending = false;
    scheduleAutoExportEvery100Solves({ delayMs: 0 });
}

async function runSerializedAutoExportOperation(operation) {
    while (autoExportOperationPromise) {
        try {
            await autoExportOperationPromise;
        } catch (_) {
            // The previous export already surfaced its own error to the caller.
        }
    }

    const operationPromise = Promise.resolve().then(() => operation());
    autoExportOperationPromise = operationPromise;

    try {
        return await operationPromise;
    } finally {
        if (autoExportOperationPromise === operationPromise) {
            autoExportOperationPromise = null;
        }
        flushPendingAutoExportEvaluation();
    }
}

function scheduleAutoExportEvery100Solves({ delayMs = AUTO_EXPORT_TRIGGER_DELAY_MS } = {}) {
    if (autoExportEvaluationTimeoutId) {
        clearTimeout(autoExportEvaluationTimeoutId);
    }

    const normalizedDelayMs = normalizeNonNegativeInteger(delayMs, AUTO_EXPORT_TRIGGER_DELAY_MS);
    autoExportEvaluationTimeoutId = window.setTimeout(() => {
        autoExportEvaluationTimeoutId = 0;
        void maybeHandleAutoExportEvery100Solves();
    }, normalizedDelayMs);
}

function buildCsTimerExportFilename(now = new Date()) {
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const secondsPassedToday = (now.getHours() * 3600) + (now.getMinutes() * 60) + now.getSeconds();
    return `ukratimer-${year}-${month}-${day}_${secondsPassedToday}-cstimer-format.txt`;
}

function downloadCsTimerExportFile(data, { now = new Date() } = {}) {
    const blob = new Blob([JSON.stringify(data)], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = buildCsTimerExportFilename(now);
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    window.setTimeout(() => {
        anchor.remove();
        URL.revokeObjectURL(url);
    }, 0);
}

async function exportCsTimerFile({
    solveSequence = null,
    persistCheckpoint = false,
} = {}) {
    return runSerializedAutoExportOperation(async () => {
        const { exportCsTimer } = await ensureStorageModule();
        const data = await exportCsTimer();
        const effectiveSolveSequence = solveSequence == null
            ? getAutoExportSolveSequence()
            : normalizeNonNegativeInteger(solveSequence, getAutoExportSolveSequence());
        downloadCsTimerExportFile(data);
        if (persistCheckpoint) {
            persistAutoExportCheckpoint(effectiveSolveSequence);
        }
        return data;
    });
}

async function ensureGoogleDriveSessionForExport({ onMissingSession = null } = {}) {
    if (hasGoogleDriveSession()) return true;

    const restored = await restoreGoogleDriveSession();
    if (restored) return true;

    if (typeof onMissingSession === 'function') {
        onMissingSession();
    }

    return false;
}

async function exportGoogleDriveBackupAndPersistCheckpoint(
    solveSequence = null,
    { onMissingSession = null } = {},
) {
    return runSerializedAutoExportOperation(async () => {
        if (!isGoogleDriveSyncConfigured()) {
            throw new Error('Google Drive sync is not configured.');
        }

        if (!(await ensureGoogleDriveSessionForExport({ onMissingSession }))) {
            throw new Error('Google Drive needs permission again. Reconnect your account to continue.');
        }

        const { exportAll } = await ensureStorageModule();
        const data = await exportAll();
        const effectiveSolveSequence = solveSequence == null
            ? getAutoExportSolveSequence()
            : normalizeNonNegativeInteger(solveSequence, getAutoExportSolveSequence());
        const stampedData = stampAutoExportCheckpoint(data, effectiveSolveSequence);
        const savedFile = await exportBackupToGoogleDrive(stampedData);
        persistAutoExportCheckpoint(effectiveSolveSequence);
        return savedFile;
    });
}

async function maybeHandleAutoExportEvery100Solves() {
    if (autoExportOperationPromise) {
        autoExportEvaluationPending = true;
        return;
    }

    const autoExportMode = getAutoExportEvery100SolvesMode();
    if (autoExportMode === AUTO_EXPORT_EVERY_100_SOLVES_NEVER) return;

    if (
        autoExportMode === AUTO_EXPORT_EVERY_100_SOLVES_GOOGLE_DRIVE
        && !isGoogleDriveSyncConfigured()
    ) {
        fallbackGoogleDriveAutoExportToRemind({
            popupMessage: 'Google Drive auto export switched to Remind because Google Drive sync is not configured in this build.',
        });
        return;
    }

    const solveSequence = getAutoExportSolveSequence();
    const checkpointSolveSequence = getAutoExportCheckpointSolveSequence(solveSequence);
    const solvesSinceCheckpoint = Math.max(0, solveSequence - checkpointSolveSequence);

    if (solvesSinceCheckpoint < GOOGLE_DRIVE_BACKUP_REMINDER_INTERVAL_SOLVES) return;

    const latestReminderMilestone = checkpointSolveSequence
        + Math.floor(solvesSinceCheckpoint / GOOGLE_DRIVE_BACKUP_REMINDER_INTERVAL_SOLVES) * GOOGLE_DRIVE_BACKUP_REMINDER_INTERVAL_SOLVES;

    if (latestReminderMilestone <= getAutoExportLastReminderSolveSequence(solveSequence, checkpointSolveSequence)) return;

    if (autoExportMode === AUTO_EXPORT_EVERY_100_SOLVES_REMIND) {
        persistAutoExportSequenceState({
            solveSequence,
            checkpointSolveSequence,
            lastReminderSolveSequence: latestReminderMilestone,
        });
        showPopup(
            'backupReminder',
            `${solvesSinceCheckpoint.toLocaleString()} solves since your last export`,
            5200,
        );
        return;
    }

    try {
        if (autoExportMode === AUTO_EXPORT_EVERY_100_SOLVES_GOOGLE_DRIVE) {
            await exportGoogleDriveBackupAndPersistCheckpoint(solveSequence, {
                onMissingSession: () => {
                    fallbackGoogleDriveAutoExportToRemind();
                },
            });
            showPopup('backupReminder', 'Auto exported to Google Drive', 3200);
            return;
        }

        if (autoExportMode === AUTO_EXPORT_EVERY_100_SOLVES_FILE) {
            await exportCsTimerFile({ solveSequence, persistCheckpoint: true });
            showPopup('backupReminder', 'Auto export started a browser download', 3200);
        }
    } catch (error) {
        console.warn('Auto export failed:', error);
        if (
            autoExportMode === AUTO_EXPORT_EVERY_100_SOLVES_GOOGLE_DRIVE
            && getAutoExportEvery100SolvesMode() !== AUTO_EXPORT_EVERY_100_SOLVES_GOOGLE_DRIVE
        ) {
            return;
        }

        maybeShowAutoExportFailurePopup(autoExportMode, latestReminderMilestone, error);
    }
}

function formatBulkActionProgressText(snapshot = bulkActionProgressState) {
    const actionVerb = snapshot.action === 'move' ? 'Moving' : 'Deleting';
    const count = Number.isFinite(snapshot.selectedCount) ? snapshot.selectedCount : 0;
    const countLabel = `${count.toLocaleString()} solve${count === 1 ? '' : 's'}`;

    if (snapshot.status === 'complete') {
        return snapshot.action === 'move'
            ? `Moved ${countLabel}`
            : `Deleted ${countLabel}`;
    }

    if (snapshot.status === 'error') {
        return snapshot.action === 'move'
            ? `Couldn't move ${countLabel}`
            : `Couldn't delete ${countLabel}`;
    }

    switch (snapshot.phase) {
        case 'scanning':
            return `${actionVerb} ${countLabel}: scanning session`;
        case 'merging':
            return `${actionVerb} ${countLabel}: updating ${snapshot.targetSessionName || 'target session'}`;
        case 'writing':
            return snapshot.action === 'move'
                ? `${actionVerb} ${countLabel}: writing ${snapshot.completed.toLocaleString()}/${snapshot.total.toLocaleString()}`
                : `${actionVerb} ${countLabel}: removing ${snapshot.completed.toLocaleString()}/${snapshot.total.toLocaleString()}`;
        case 'starting':
        default:
            return `${actionVerb} ${countLabel}...`;
    }
}

function formatImportProgressText(snapshot = importProgressState) {
    const sourceLabel = snapshot.source === 'cstimer'
        ? 'csTimer'
        : snapshot.source === 'csv'
            ? 'CSV'
            : 'backup';

    if (snapshot.status === 'complete') {
        return `Imported ${snapshot.solveCount.toLocaleString()} solve${snapshot.solveCount === 1 ? '' : 's'}`;
    }

    if (snapshot.status === 'error') {
        return `Import failed`;
    }

    switch (snapshot.phase) {
        case 'parsing':
            return `Importing ${sourceLabel}: parsing data`;
        case 'merging':
            return `Importing ${sourceLabel}: merging with current data`;
        case 'writing':
            if (snapshot.stage === 'clearing') return `Importing ${sourceLabel}: replacing existing data`;
            if (snapshot.stage === 'sessions') return `Importing ${sourceLabel}: saving sessions`;
            return `Importing ${sourceLabel}: saving solves`;
        default:
            return `Importing ${sourceLabel}...`;
    }
}

function updateOperationProgressUI({ baseId, state, formatter }) {
    const container = document.getElementById(baseId);
    const textEl = document.getElementById(`${baseId}-text`);
    const percentEl = document.getElementById(`${baseId}-percent`);
    const trackEl = document.getElementById(`${baseId}-track`);
    const fillEl = document.getElementById(`${baseId}-fill`);
    if (!container || !textEl || !percentEl || !trackEl || !fillEl) return;

    if (!state.visible) {
        container.hidden = true;
        container.classList.remove('visible');
        container.classList.remove('is-active');
        container.classList.remove('is-complete', 'is-error');
        trackEl.setAttribute('aria-valuenow', '0');
        fillEl.style.transition = 'none';
        fillEl.style.transform = 'translateZ(0) scaleX(0)';
        if (container.classList.contains('timer-popup')) {
            syncTimerPopupStacking();
        }
        return;
    }

    const percent = Math.max(0, Math.min(100, Number(state.percent) || 0));
    const isActive = !!state.active && state.status === 'running';
    container.hidden = false;
    container.classList.add('visible');
    container.classList.toggle('is-active', isActive);
    container.classList.toggle('is-complete', state.status === 'complete');
    container.classList.toggle('is-error', state.status === 'error');
    textEl.textContent = formatter(state);
    percentEl.textContent = `${Math.round(percent)}%`;
    trackEl.setAttribute('aria-valuenow', String(Math.round(percent)));
    fillEl.style.transition = isActive ? 'none' : 'transform 120ms linear';
    fillEl.style.transform = `translateZ(0) scaleX(${percent / 100})`;
    if (container.classList.contains('timer-popup')) {
        syncTimerPopupStacking();
    }
}

function updateBulkActionProgressUI() {
    updateOperationProgressUI({
        baseId: 'search-bulk-progress',
        state: bulkActionProgressState,
        formatter: formatBulkActionProgressText,
    });
}

function updateImportProgressUI() {
    updateOperationProgressUI({
        baseId: 'import-progress',
        state: importProgressState,
        formatter: formatImportProgressText,
    });
}

function setBulkActionProgressState(nextState) {
    if (bulkActionProgressHideTimeout) {
        clearTimeout(bulkActionProgressHideTimeout);
        bulkActionProgressHideTimeout = null;
    }

    bulkActionProgressState = {
        ...bulkActionProgressState,
        ...nextState,
    };

    updateBulkActionProgressUI();
    updateSearchBulkActionUI();
}

function hideBulkActionProgress({ delayMs = 0 } = {}) {
    const applyHide = () => {
        bulkActionProgressState = {
            visible: false,
            active: false,
            status: 'idle',
            action: null,
            phase: null,
            percent: 0,
            selectedCount: 0,
            completed: 0,
            total: 0,
            targetSessionName: '',
        };
        updateBulkActionProgressUI();
        updateSearchBulkActionUI();
    };

    if (bulkActionProgressHideTimeout) {
        clearTimeout(bulkActionProgressHideTimeout);
        bulkActionProgressHideTimeout = null;
    }

    if (delayMs > 0) {
        bulkActionProgressHideTimeout = setTimeout(() => {
            bulkActionProgressHideTimeout = null;
            applyHide();
        }, delayMs);
        return;
    }

    applyHide();
}

function setImportProgressState(nextState) {
    if (importProgressHideTimeout) {
        clearTimeout(importProgressHideTimeout);
        importProgressHideTimeout = null;
    }

    importProgressState = {
        ...importProgressState,
        ...nextState,
    };

    updateImportProgressUI();
}

function hideImportProgress({ delayMs = 0 } = {}) {
    const applyHide = () => {
        importProgressState = {
            visible: false,
            active: false,
            status: 'idle',
            source: null,
            phase: null,
            stage: null,
            percent: 0,
            completed: 0,
            total: 0,
            sessionCount: 0,
            solveCount: 0,
        };
        updateImportProgressUI();
    };

    if (importProgressHideTimeout) {
        clearTimeout(importProgressHideTimeout);
        importProgressHideTimeout = null;
    }

    if (delayMs > 0) {
        importProgressHideTimeout = setTimeout(() => {
            importProgressHideTimeout = null;
            applyHide();
        }, delayMs);
        return;
    }

    applyHide();
}

async function beginImportProgress(source = 'backup') {
    if (mobileViewportQuery.matches) {
        setActiveMobilePanel('timer');
    }

    setImportProgressState({
        visible: true,
        active: true,
        status: 'running',
        source,
        phase: 'starting',
        stage: 'starting',
        percent: 0,
        completed: 0,
        total: 0,
        sessionCount: 0,
        solveCount: 0,
    });

    await waitForNextPaint();
}

async function confirmImportMode(message) {
    const choice = await customConfirmChoice(message, {
        optionLabel: 'Merge',
        optionValue: IMPORT_MODE_MERGE,
        okLabel: 'Rewrite',
        okValue: IMPORT_MODE_REWRITE,
        defaultAction: 'option',
    });

    return choice === IMPORT_MODE_MERGE || choice === IMPORT_MODE_REWRITE
        ? choice
        : null;
}

function applyImportProgress(snapshot) {
    setImportProgressState({
        visible: true,
        active: snapshot.phase !== 'complete',
        status: snapshot.phase === 'complete' ? 'complete' : 'running',
        source: snapshot.source,
        phase: snapshot.phase,
        stage: snapshot.stage,
        percent: snapshot.percent,
        completed: snapshot.completed,
        total: snapshot.total,
        sessionCount: snapshot.sessionCount ?? 0,
        solveCount: snapshot.solveCount ?? 0,
    });
}

function failImportProgress(source = importProgressState.source) {
    setImportProgressState({
        visible: true,
        active: false,
        status: 'error',
        source,
        phase: 'complete',
        stage: 'complete',
        percent: 100,
    });
    hideImportProgress({ delayMs: 2200 });
}
const buttonShortcutTooltipBindings = [
    { selector: '#btn-settings', action: 'Settings', binding: ['/'], placement: 'right' },
    { selector: '#scramble-text', action: 'Copy scramble', binding: ['C'] },
    { selector: '#btn-copy-scramble', action: 'Copy scramble', binding: ['C'] },
    { selector: '#btn-prev-scramble', action: 'Previous scramble', binding: [','] },
    { selector: '#btn-next-scramble', action: 'Next scramble', binding: ['.'] },
    { selector: '#btn-scramble-preview', action: 'Scramble preview', binding: ['S'] },
    { selector: '#btn-zen', action: 'Zen mode', binding: ['Z'] },
    { selector: '#timer-action-comment', action: 'Comment on last solve', binding: ['Tab'] },
    { selector: '#btn-graph-distribution', action: 'Time distribution', binding: ['T'] },
    { selector: '#btn-graph-fullscreen', action: 'Open graph full screen', binding: [], placement: 'top' },
    { selector: 'button[data-action="last25"]', action: 'Show last 25 solves', binding: ['Shift', 'Enter'] },
    { selector: 'button[data-action="reset"]', action: 'Reset view', binding: ['Enter'] },
    { selector: 'button[data-action="zoom-x-in"]', action: 'Zoom in horizontally', binding: ['Shift', 'ArrowLeft'], placement: 'top' },
    { selector: 'button[data-action="zoom-x-out"]', action: 'Zoom out horizontally', binding: ['Shift', 'ArrowRight'], placement: 'top' },
    { selector: 'button[data-action="pan-left"]', action: 'Pan left', binding: ['ArrowLeft'], placement: 'top' },
    { selector: 'button[data-action="pan-right"]', action: 'Pan right', binding: ['ArrowRight'], placement: 'top' },
    { selector: 'button[data-action="zoom-y-in"]', action: 'Zoom in vertically', binding: ['Shift', 'ArrowUp'], placement: 'top' },
    { selector: 'button[data-action="zoom-y-out"]', action: 'Zoom out vertically', binding: ['Shift', 'ArrowDown'], placement: 'top' },
    { selector: 'button[data-action="pan-up"]', action: 'Pan up', binding: ['ArrowUp'], placement: 'top' },
    { selector: 'button[data-action="pan-down"]', action: 'Pan down', binding: ['ArrowDown'], placement: 'top' },
    { selector: '#modal-btn-dnf', action: 'DNF', binding: ['-'] },
    { selector: '#modal-btn-plus2', action: '+2', binding: ['+'] },
    { selector: '#modal-btn-delete', action: 'Delete', binding: ['Backspace'] },
];
const keyboardShortcutGroups = [
    {
        title: 'Settings',
        items: [
            {
                action: 'Open keyboard shortcuts',
                bindings: [['Ctrl', '/']],
            },
            {
                action: 'Open settings',
                bindings: [['/']],
            },
        ],
    },
    {
        title: 'Timer',
        items: [
            {
                action: 'Start timer',
                bindings: [['Space']],
            },
            {
                action: 'Stackmat-style start',
                // detail: 'Press both hands together',
                bindings: [['Left Ctrl', 'Right Ctrl']],
            },
            {
                action: 'Stop timer',
                bindings: [['Any key']],
            },
            {
                action: 'Stop timer and mark as DNF',
                // detail: 'While the timer is running',
                bindings: [['Esc'], ['Backspace']],
            },

        ],
    },
    {
        title: 'Solves',
        items: [
            {
                action: 'Comment on last solve',
                bindings: [['Tab']],
            },
            {
                action: 'Delete solve',
                detail: 'Deletes last solve or selected solve',
                bindings: [['Backspace']],
            },
            {
                action: 'Add or remove +2',
                // detail: 'Affects the last solve or selected solve',
                bindings: [['='], ['+']],
            },
            {
                action: 'Add or remove DNF',
                // detail: 'Affects the last solve or selected solve',
                bindings: [['-']],
            },
            {
                action: 'Select all solves',
                // detail: 'Search mode selects all matches',
                bindings: [['Ctrl', 'A']],
            },
            {
                action: 'Open search',
                bindings: [['Ctrl', 'F']],
            },
            {
                action: 'Open single details',
                bindings: [['Shift', '`']],
            },
            {
                action: 'Open configured summary stats',
                detail: 'Shift + 1..0, -, = (based on Summary rows setting)',
                bindings: [['Shift', '1'], ['Shift', '2'], ['Shift', '3'], ['Shift', '4'], ['Shift', '5'], ['Shift', '6'], ['Shift', '7'], ['Shift', '8'], ['Shift', '9'], ['Shift', '0'], ['Shift', '-'], ['Shift', '=']],
            },
        ],
    },
    {
        title: 'Sessions',
        items: [
            {
                action: 'Previous session',
                bindings: [['Alt', 'Up']],
            },
            {
                action: 'Next session',
                bindings: [['Alt', 'Down']],
            },
        ],
    },
    {
        title: 'Scramble and layout',
        items: [
            {
                action: 'Switch to 2x2 through 7x7',
                bindings: [['Alt', '2~7']],
            },
            {
                action: 'Switch to Pyra, Mega, Clock, Skewb, Sq-1',
                bindings: [['Alt', ['P/M/C/S/1']]],
            },
            {
                action: 'Toggle zen mode',
                bindings: [['Z']],
            },
            {
                action: 'Toggle delta display',
                bindings: [['D']],
            },
            {
                action: 'Copy current scramble',
                bindings: [['C']],
            },
            {
                action: 'Previous scramble',
                bindings: [[',']],
            },
            {
                action: 'Next scramble',
                bindings: [['.']],
            },
            {
                action: 'Open scramble preview',
                bindings: [['S']],
            },
            {
                action: 'Open time distribution',
                bindings: [['T']],
            },
        ],
    },
    {
        title: 'Graph',
        items: [
            {
                action: 'Pan graph',
                bindings: [['Arrow keys']],
            },
            {
                action: 'Zoom graph',
                bindings: [['Shift', 'Arrow keys']],
            },
            {
                action: 'Reset graph view',
                bindings: [['Enter']],
            },
            {
                action: 'Show last 25 solves',
                bindings: [['Shift', 'Enter']],
            },
        ],
    },
];
const ALT_SESSION_SHORTCUT_OFFSETS = new Map([
    ['ArrowUp', -1],
    ['ArrowDown', 1],
]);
const ALT_SCRAMBLE_TYPE_SHORTCUTS = new Map([
    ['Digit1', 'sq1'],
    ['Digit2', '222'],
    ['Digit3', '333'],
    ['Digit4', '444'],
    ['Digit5', '555'],
    ['Digit6', '666'],
    ['Digit7', '777'],
    ['KeyP', 'pyram'],
    ['KeyM', 'minx'],
    ['KeyC', 'clock'],
    ['KeyS', 'skewb'],
]);
const blockingOverlayIds = ['modal-overlay', 'session-stats-overlay', 'distribution-overlay', 'daily-streak-overlay', 'scramble-preview-overlay', 'confirm-overlay', 'prompt-overlay', 'shortcuts-overlay', 'chart-image-overlay', 'changelog-overlay', 'theme-customization-overlay', 'battle-overlay', 'graph-overlay', 'battle-create-overlay', 'scramble-generator-overlay', 'trainer-cases-overlay'];
const THEME_OPTION_LABELS = new Map(THEME_OPTIONS.map(({ value, label }) => [value, label]));
let settingsOverlayEl = null;
let shortcutsOverlayEl = null;
let themeCustomizationOverlayEl = null;
let scramblePreviewOverlayEl = null;
let changelogOverlayEl = null;
let trainerCasesOverlayEl = null;
let trainerStatsDetailLayerEl = null;
let activeCaseTrainerId = 'oll';
let trainerCasesReturnFocusEl = null;
let trainerStatsDetailReturnFocusEl = null;
let trainerCasesActiveTab = 'cases';
let trainerStatsScope = 'session';
let trainerStatsSelectedCaseId = null;
let trainerStatsRenderRequestId = 0;
let trainerStatsEntriesContext = null;
let trainerCasesInitialSelection = [];
let trainerCasesDraft = new Set();
let trainerCasesFamilyFilter = '';
const trainerCasesFamilyFilters = new Map();
const trainerPreviewObservers = new Map();
let trainerCasesSelectionInitialized = false;
let trainerCasesCloseConfirmationPending = false;
let scramblePreviewModalCanvas = null;
let scramblePreviewModalSizeFrame = 0;
let scramblePreviewThemeRefreshTimeout = 0;
let battleTableResizeObserver = null;
let themeCustomizationCloseCleanupTimer = 0;
let syncSettingsRowSeparators = () => { };
let shortcutTooltipEl = null;
let shortcutTitleTooltipObserver = null;
let activeShortcutTooltipTarget = null;
let viewportLayoutFrame = null;
let instantTimerTabLayoutCleanupFrame = null;
let desktopScrambleTransitionSyncFrame = null;
let summaryRowsCache = { signature: '', rows: [] };
const rollingStatSummaryCache = new Map();
const MAIN_STATS_SOURCE_TIME = 'time';
const SESSION_STATS_METRIC_SIGMA = 'sigma';
const SESSION_STATS_METRIC_CV = 'cv';
const SESSION_STATS_TEXT_TIMESTAMP_DATE_TIME = 'date-time';
const SESSION_STATS_TEXT_TIMESTAMP_TIME = 'time';
const SESSION_STATS_METRIC_MODES = new Set([SESSION_STATS_METRIC_SIGMA, SESSION_STATS_METRIC_CV]);
const SESSION_STATS_TABLE_FONT_SIZE_PROPERTY = '--session-stats-table-font-size';
const SESSION_STATS_TABLE_MIN_FONT_SIZE_PX = 5;
let selectedMainStatsSource = MAIN_STATS_SOURCE_TIME;
let sessionStatsMetricMode = normalizeSessionStatsMetricMode(settings.get('sessionStatsMetricMode'));
let sessionStatsOverlayEl = null;
let sessionStatsMouseDownTarget = null;
let sessionStatsMouseUpTarget = null;
let sessionStatsTableFitFrame = 0;
let solvesTableTextMeasureContext = null;
let phaseSourceTimeColumnWidthRevision = 0;
const phaseSourceTimeColumnWidthCache = new Map();
const domCache = new Map();
const customSelectControllers = new Map();
const viewportLayoutState = {
    timerTransform: null,
    scrambleTransform: null,
    modeKey: null,
    cameraPanelWidth: null,
};
const mobileScrambleFreezeState = {
    hasSnapshot: false,
    locked: false,
    transform: '',
    fontSize: '',
    maxWidth: '',
    whiteSpace: '',
};
const desktopScrambleTransitionProperties = new Set();
const quickActionsState = {
    visible: false,
    pinned: false,
    swipeVisibilityOverride: false,
    manualEntryActive: false,
    manualEntryHistoryManaged: false,
    manualDigits: '',
    manualEnterGuardUntil: 0,
    restoreVisibleAfterManual: false,
    restorePinnedAfterManual: false,
    swipePointerId: null,
    swipeStartTimerState: null,
    swipeStartTime: 0,
    swipeStartX: 0,
    swipeStartY: 0,
    swipeHandled: false,
};
const mobilePanelIds = new Set(['timer', 'stats', 'trend']);
const mobileViewportQuery = window.matchMedia('(max-width: 1100px), (pointer: coarse)');
const shortMobileLandscapeQuery = window.matchMedia('(max-width: 1100px) and (orientation: landscape) and (max-height: 650px), (pointer: coarse) and (orientation: landscape) and (max-height: 650px)');
const mobileLandscapeQuery = window.matchMedia('(max-width: 1100px) and (orientation: landscape), (pointer: coarse) and (orientation: landscape)');
const touchPrimaryQuery = window.matchMedia('(hover: none) and (pointer: coarse)');
const coarsePointerQuery = window.matchMedia('(pointer: coarse)');
const finePointerQuery = window.matchMedia('(pointer: fine)');
const cameraBackgroundLayoutQuery = window.matchMedia('(min-width: 1101px) and (pointer: fine)');
const CAMERA_BACKGROUND_TIMER_NODE_IDS = Object.freeze(['timer-display-wrapper', 'inspection-cancel-wrap', 'timer-info']);
const CAMERA_BACKGROUND_CONSTRAINTS = Object.freeze({
    audio: false,
    video: {
        width: { ideal: 1920 },
        height: { ideal: 1080 },
    },
});
const cameraBackgroundState = {
    stream: null,
    pending: false,
    error: '',
    taskId: 0,
    displayLayoutKey: '',
};
const INSPECTION_SPEECH_LANG = 'en-US';
const INSPECTION_SAFARI_PREFERRED_VOICE_KEYS = Object.freeze(['samantha', 'alex', 'ava', 'allison', 'aaron', 'daniel']);
const inspectionSpeechUnlockState = {
    required: false,
    unlocked: false,
    inFlight: false,
    dismissed: false,
};
const cubeFaceColors = ['#FFF', '#F00', '#33CD32', '#FFFF05', '#FFA503', '#00F'];
const pyraminxFaceColors = ['#FFFF05', '#33CD32', '#F00', '#00F'];
const INITIAL_NON_333_STARTUP_SCRAMBLE_DELAY_MS = 220;
const STANDARD_CUBE_PREVIEW_SIZES = new Map([
    ['222', 2],
    ['222cll', 2],
    ['222eg1', 2],
    ['222eg2', 2],
    ['333', 3],
    ['444', 4],
    ['555', 5],
    ['666', 6],
    ['777', 7],
]);
const YELLOW_TOP_PREVIEW_TYPES = new Set(['ll', 'pll', 'zbll', 'lsll', 'cmll']);
const CUBE_PREVIEW_SCRAMBLE_TYPES = new Set([
    ...STANDARD_CUBE_PREVIEW_SIZES.keys(),
    ...YELLOW_TOP_PREVIEW_TYPES,
]);
const MEGAMINX_PREVIEW_SCRAMBLE_TYPES = new Set(['minx']);
const PYRAMINX_PREVIEW_SCRAMBLE_TYPES = new Set(['pyram', 'pyrl4e']);
const SKEWB_PREVIEW_SCRAMBLE_TYPES = new Set(['skewb']);
const SQUARE1_PREVIEW_SCRAMBLE_TYPES = new Set(['sq1']);
const CLOCK_PREVIEW_SCRAMBLE_TYPES = new Set(['clock']);
const FTO_PREVIEW_SCRAMBLE_TYPES = new Set(['fto']);
const SCRAMBLE_PREVIEW_TYPES = new Set([
    ...CUBE_PREVIEW_SCRAMBLE_TYPES,
    ...MEGAMINX_PREVIEW_SCRAMBLE_TYPES,
    ...PYRAMINX_PREVIEW_SCRAMBLE_TYPES,
    ...SKEWB_PREVIEW_SCRAMBLE_TYPES,
    ...SQUARE1_PREVIEW_SCRAMBLE_TYPES,
    ...CLOCK_PREVIEW_SCRAMBLE_TYPES,
    ...FTO_PREVIEW_SCRAMBLE_TYPES,
]);
const PYRAMINX_PREVIEW_BUTTON_FACE_INDEX = 1;
const SCRAMBLE_PREVIEW_BUTTON_PLACEHOLDER_SIZE = 3;
const SCRAMBLE_PREVIEW_BUTTON_STICKER_GAP_RATIO = 0.12;
const SCRAMBLE_PREVIEW_BUTTON_STICKER_RADIUS_RATIO = 0.18;
const SCRAMBLE_PREVIEW_BUTTON_OUTLINE = 'rgba(0, 0, 0, 0.35)';
const PYRAMINX_PREVIEW_BUTTON_FACE_SIZE = 3;
const PYRAMINX_PREVIEW_BUTTON_TRIANGLE_HEIGHT_RATIO = Math.sqrt(3) / 2;
const PYRAMINX_PREVIEW_BUTTON_ROTATION_RAD = (2 * Math.PI) / 3;
const yellowTopPreviewFaceMap = Object.freeze({
    U: 'D',
    D: 'U',
    R: 'L',
    L: 'R',
    F: 'F',
    B: 'B',
});
const PYRAMINX_PREVIEW_BUTTON_TRIANGLE_DEFINITIONS = Object.freeze(createPreviewPyraminxTriangleDefinitions());

// ──── History & Back Button ────

let activeHistoryInterception = false;

function getNonInterceptedHistoryState(state = window.history.state) {
    if (!state || typeof state !== 'object') return null;

    const nextState = { ...state };
    delete nextState.isBackIntercepted;
    return Object.keys(nextState).length ? nextState : null;
}

function clearStaleHistoryInterceptionState() {
    if (!window.history.state?.isBackIntercepted || activeHistoryInterception) return;
    window.history.replaceState(getNonInterceptedHistoryState(), '');
}

function pushHistoryState() {
    // Only reuse markers created by this page instance; restored tabs can keep stale marker state.
    if (activeHistoryInterception && window.history.state?.isBackIntercepted) return;
    clearStaleHistoryInterceptionState();
    window.history.pushState({ isBackIntercepted: true }, '');
    activeHistoryInterception = true;
}

function adoptHistoryInterceptionState() {
    if (!window.history.state?.isBackIntercepted) return false;
    activeHistoryInterception = true;
    return true;
}

function backToDismiss() {
    if (activeHistoryInterception && window.history.state?.isBackIntercepted) {
        activeHistoryInterception = false;
        window.history.back();
        return;
    }
    activeHistoryInterception = false;
    clearStaleHistoryInterceptionState();
}

function handlePopState(event) {
    if (event.state?.isBackIntercepted) return;
    activeHistoryInterception = false;

    // Check overlays in order of priority (most specific/blocking first)
    if (document.getElementById('confirm-overlay').classList.contains('active')) {
        // Custom confirm usually needs explicit action, but we can treat back as cancel
        const cancelBtn = document.getElementById('confirm-btn-cancel');
        cancelBtn?.click();
        return;
    }

    if (document.getElementById('prompt-overlay').classList.contains('active')) {
        const cancelBtn = document.getElementById('prompt-btn-cancel');
        cancelBtn?.click();
        return;
    }

    if (changelogOverlayEl?.classList.contains('active')) {
        closeChangelogOverlay({ isPopState: true });
        return;
    }

    if (scrambleGeneratorOverlayEl?.classList.contains('active')) {
        closeScrambleGeneratorOverlay({ isPopState: true });
        return;
    }

    if (document.getElementById('battle-create-overlay')?.classList.contains('active')) {
        closeBattleCreateOverlay();
        return;
    }

    if (battleGraphModalOpen) {
        closeGraphOverlay();
        return;
    }

    if (document.getElementById('battle-overlay')?.classList.contains('active')) {
        closeBattleOverlay();
        return;
    }

    if (isShortcutsOverlayOpen()) {
        closeKeyboardShortcutsOverlay({ isPopState: true });
        return;
    }

    if (isDailyStreakModalOpen()) {
        closeDailyStreakModal({ isPopState: true });
        return;
    }

    if (isSessionStatsModalOpen()) {
        closeSessionStatsModal({ isPopState: true });
        return;
    }

    if (isTrainerStatsDetailModalOpen()) {
        closeTrainerStatsDetailModal();
        if (!adoptHistoryInterceptionState()) pushHistoryState();
        return;
    }

    if (isTrainerCasesModalOpen()) {
        void requestCloseTrainerCasesModal({ isPopState: true });
        return;
    }

    if (settingsOverlayEl?.classList.contains('active')) {
        closeSettingsPanel({ isPopState: true });
        return;
    }

    if (scramblePreviewOverlayEl?.classList.contains('active')) {
        closeScramblePreviewModal({ isPopState: true });
        return;
    }

    if (isTimeDistributionModalOpen()) {
        closeTimeDistributionModal({ isPopState: true });
        return;
    }

    if (document.getElementById('modal-overlay').classList.contains('active')) {
        closeModal({ isPopState: true });
        return;
    }

    if (isManualTimeEntryActive() && !isPersistentTypingEntryModeEnabled()) {
        closeManualTimeEntry({
            restoreQuickActions: isMobileTimerPanelActive(),
            pinned: quickActionsState.restorePinnedAfterManual,
            isPopState: true,
        });
        return;
    }

    // Special case: Timer running
    if (timer.getState() === 'running') {
        // Stop timer without penalty (no DNF)
        timer.stop();
        return;
    }

    // Special case: Timer primed/holding/ready
    const state = timer.getState();
    if (isInspectionState(state)) {
        timer.cancelInspection();
        return;
    }

    if (state === 'holding' || state === 'ready') {
        timer.cancelPendingStart();
    }
}

clearStaleHistoryInterceptionState();
window.addEventListener('popstate', handlePopState);

function isTouchPrimaryInput() {
    return touchPrimaryQuery.matches;
}

function isLikelyIOSDevice() {
    const ua = navigator.userAgent || '';
    return /iPad|iPhone|iPod/.test(ua)
        || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isSafariBrowser() {
    const ua = navigator.userAgent || '';
    const isSafari = /Safari\//.test(ua) && /Version\//.test(ua);
    const isOtherBrowserOnWebKit = /CriOS|FxiOS|EdgiOS|OPiOS|Chrome|Chromium|Firefox|Edg|OPR/.test(ua);
    return isSafari && !isOtherBrowserOnWebKit;
}

function initInspectionSpeechUnlockState() {
    const speechSupported = 'speechSynthesis' in window;
    if (speechSupported) {
        window.speechSynthesis.getVoices();
    }
    const requiresUnlock = speechSupported && isLikelyIOSDevice();
    inspectionSpeechUnlockState.required = requiresUnlock;
    inspectionSpeechUnlockState.unlocked = !requiresUnlock;
    inspectionSpeechUnlockState.inFlight = false;
    inspectionSpeechUnlockState.dismissed = false;
}

function isEnglishInspectionVoice(voice) {
    if (typeof voice?.lang !== 'string') return false;
    const lang = voice.lang.toLowerCase();
    return lang === INSPECTION_SPEECH_LANG.toLowerCase()
        || lang.startsWith('en-')
        || lang === 'en';
}

function findInspectionVoiceByKey(voices, key) {
    const needle = key.toLowerCase();
    return voices.find((voice) => {
        const voiceName = typeof voice?.name === 'string' ? voice.name.toLowerCase() : '';
        const voiceUri = typeof voice?.voiceURI === 'string' ? voice.voiceURI.toLowerCase() : '';
        return voiceName.includes(needle) || voiceUri.includes(needle);
    }) || null;
}

function getInspectionSpeechVoice() {
    if (!('speechSynthesis' in window)) return null;

    const voices = window.speechSynthesis.getVoices();
    if (!Array.isArray(voices) || voices.length === 0) return null;
    const englishVoices = voices.filter((voice) => isEnglishInspectionVoice(voice));

    if (isSafariBrowser()) {
        for (const key of INSPECTION_SAFARI_PREFERRED_VOICE_KEYS) {
            const preferredVoice = findInspectionVoiceByKey(englishVoices, key);
            if (preferredVoice) return preferredVoice;
        }
    }

    return englishVoices.find((voice) => typeof voice.lang === 'string' && voice.lang.toLowerCase() === INSPECTION_SPEECH_LANG.toLowerCase())
        || englishVoices.find((voice) => typeof voice.lang === 'string' && voice.lang.toLowerCase().startsWith('en-'))
        || englishVoices.find((voice) => typeof voice.lang === 'string' && voice.lang.toLowerCase() === 'en')
        || null;
}

function createInspectionSpeechUtterance(text) {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = INSPECTION_SPEECH_LANG;
    const voice = getInspectionSpeechVoice();
    if (voice) utterance.voice = voice;
    return utterance;
}

function shouldShowInspectionSpeechUnlockPrompt() {
    if (!inspectionSpeechUnlockState.required) return false;
    if (!isTouchPrimaryInput()) return false;
    if (inspectionSpeechUnlockState.unlocked) return false;
    if (inspectionSpeechUnlockState.dismissed) return false;
    const timerState = timer.getState();
    if (timerState !== 'idle' && timerState !== 'stopped') return false;
    if (!isInspectionTimeEnabled(settings.get('inspectionTime'))) return false;

    const alertMode = settings.get('inspectionAlerts');
    return alertMode === 'voice' || alertMode === 'both';
}

function syncInspectionSpeechUnlockPromptVisibility() {
    const promptWrap = getEl('inspection-voice-unlock-wrap');
    if (!promptWrap) return;
    promptWrap.hidden = !shouldShowInspectionSpeechUnlockPrompt();
}

function syncInspectionCancelControl(state = timer.getState()) {
    const cancelWrap = getEl('inspection-cancel-wrap');
    if (!cancelWrap) return;

    const shouldShow = mobileViewportQuery.matches
        && document.body.dataset.mobilePanel === 'timer'
        && isInspectionState(state);

    cancelWrap.hidden = !shouldShow;
}

function initInspectionCancelControl() {
    const cancelBtn = getEl('inspection-cancel-btn');
    if (!cancelBtn) return;

    cancelBtn.addEventListener('click', (event) => {
        event.preventDefault();
        timer.cancelInspection();
    });

    syncInspectionCancelControl();
}

function initInspectionSpeechUnlockPrompt() {
    const promptBtn = getEl('inspection-voice-unlock-btn');
    if (!promptBtn) return;

    syncInspectionSpeechUnlockPromptVisibility();

    promptBtn.onclick = async () => {
        inspectionSpeechUnlockState.dismissed = true;
        syncInspectionSpeechUnlockPromptVisibility();
        await unlockInspectionSpeechFromGesture();
    };
}

function unlockInspectionSpeechFromGesture() {
    if (!('speechSynthesis' in window)) return Promise.resolve(false);
    if (!inspectionSpeechUnlockState.required) {
        inspectionSpeechUnlockState.unlocked = true;
        return Promise.resolve(true);
    }
    if (inspectionSpeechUnlockState.unlocked) return Promise.resolve(true);
    if (inspectionSpeechUnlockState.inFlight) return Promise.resolve(false);

    inspectionSpeechUnlockState.inFlight = true;

    return new Promise((resolve) => {
        let settled = false;

        const finish = (ok) => {
            if (settled) return;
            settled = true;
            inspectionSpeechUnlockState.inFlight = false;
            if (ok) inspectionSpeechUnlockState.unlocked = true;
            resolve(ok);
        };

        try {
            window.speechSynthesis.cancel();
            const utterance = createInspectionSpeechUtterance('Voice alerts enabled');
            utterance.volume = 0;
            utterance.rate = 1;
            utterance.onstart = () => finish(true);
            utterance.onend = () => finish(true);
            utterance.onerror = () => finish(false);
            window.speechSynthesis.speak(utterance);

            setTimeout(() => {
                finish(inspectionSpeechUnlockState.unlocked);
            }, 900);
        } catch (error) {
            finish(false);
        }
    });
}

function areShortcutTooltipsAvailable() {
    return !coarsePointerQuery.matches;
}

function getEl(id) {
    if (!domCache.has(id)) {
        domCache.set(id, document.getElementById(id));
    }
    return domCache.get(id);
}

function getBattleManagedControlElements() {
    return [
        getEl('btn-scramble-type-desktop'),
        getEl('btn-scramble-type-mobile'),
        getEl('btn-edit-scramble'),
        getEl('btn-prev-scramble'),
        getEl('btn-next-scramble'),
    ].filter(Boolean);
}

function syncScrambleNavigationButtons({ locked = battleManager.isJoined() || isBattleEnvironmentActive } = {}) {
    const editBtn = getEl('btn-edit-scramble');
    const prevBtn = getEl('btn-prev-scramble');
    const nextBtn = getEl('btn-next-scramble');
    const controlsLocked = Boolean(locked);

    if (editBtn) {
        editBtn.disabled = controlsLocked;
        editBtn.hidden = controlsLocked;
    }
    if (prevBtn) {
        prevBtn.disabled = controlsLocked || !hasPrevScramble();
        prevBtn.hidden = controlsLocked;
    }
    if (nextBtn) {
        nextBtn.disabled = controlsLocked;
        nextBtn.hidden = controlsLocked;
    }
}

function setBattleManagedControlsLocked(locked) {
    getBattleManagedControlElements().forEach((element) => {
        element.disabled = Boolean(locked);
    });
    syncScrambleNavigationButtons({ locked });
    performBattleManagedControlLockVisuals(locked);
    if (locked) {
        closeScrambleTypeMenus();
    }
}

function openBattleOverlay() {
    const overlay = getEl('battle-overlay');
    if (!overlay) return;
    overlay.classList.add('active');
    overlay.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(syncBattleTableColumnVisibilityAll);
}

function closeBattleOverlay() {
    const overlay = getEl('battle-overlay');
    if (!overlay) return;
    overlay.classList.remove('active');
    overlay.setAttribute('aria-hidden', 'true');
    closeBattleCreateOverlay();
}

function openBattleCreateOverlay() {
    const overlay = getEl('battle-create-overlay');
    if (!overlay) return;
    overlay.classList.add('active');
    overlay.setAttribute('aria-hidden', 'false');
}

function closeBattleCreateOverlay() {
    const overlay = getEl('battle-create-overlay');
    if (!overlay) return;
    overlay.classList.remove('active');
    overlay.setAttribute('aria-hidden', 'true');
    battlePendingCreateRoomId = '';
}

function isScrambleGeneratorOpen() {
    return scrambleGeneratorOverlayEl?.classList.contains('active');
}

function cancelScrambleGeneratorRequest() {
    scrambleGeneratorRequestId += 1;
    scrambleGeneratorAbortController?.abort();
    scrambleGeneratorAbortController = null;
}

function sanitizeScrambleGeneratorAmountValue(value) {
    return String(value ?? '').replace(/\D+/g, '').slice(0, 3);
}

function parseScrambleGeneratorAmount(value) {
    const sanitized = sanitizeScrambleGeneratorAmountValue(value);
    if (!sanitized) return 0;
    const parsed = Number.parseInt(sanitized, 10);
    return Number.isFinite(parsed) ? Math.min(SCRAMBLE_GENERATOR_MAX_AMOUNT, parsed) : 0;
}

function getScrambleGeneratorPrefixFormatter(value) {
    return SCRAMBLE_GENERATOR_PREFIX_FORMATTERS[value] || SCRAMBLE_GENERATOR_PREFIX_FORMATTERS['number-dot'];
}

function buildScrambleGeneratorOutput(scrambles, prefixStyle) {
    const prefixFormatter = getScrambleGeneratorPrefixFormatter(prefixStyle);
    return scrambles.map((scramble, index) => `${prefixFormatter(index)}${scramble}`).join('\n');
}

function getScrambleGeneratorTypeLabel(type) {
    return SCRAMBLE_TYPE_OPTIONS.find((option) => option.id === type)?.menuLabel || 'Scramble';
}

function getScrambleGeneratorIdleStatusText() {
    return `Generate up to ${SCRAMBLE_GENERATOR_MAX_AMOUNT} scrambles at a time.`;
}

function buildScrambleGeneratorDownloadFilename(type, count) {
    const typeToken = getScrambleGeneratorTypeLabel(type)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        || 'scrambles';
    return `ukratimer-${typeToken}-${count}-scrambles-${formatDate(Date.now())}.txt`;
}

function openScrambleGeneratorOverlay({ isSwitching = false } = {}) {
    if (!scrambleGeneratorOverlayEl) return false;
    if (!scrambleGeneratorOverlayEl.classList.contains('active') && !canOpenSettingsPanel()) return false;

    if (!isSwitching) pushHistoryState();
    scrambleGeneratorOverlayEl.classList.add('active');
    scrambleGeneratorOverlayEl.setAttribute('aria-hidden', 'false');
    return true;
}

function closeScrambleGeneratorOverlay({ isPopState = false, isSwitching = false } = {}) {
    if (!scrambleGeneratorOverlayEl) return;
    if (!isPopState && !isSwitching) backToDismiss();

    cancelScrambleGeneratorRequest();
    scrambleGeneratorOverlayEl.classList.remove('active');
    scrambleGeneratorOverlayEl.setAttribute('aria-hidden', 'true');
    if (document.activeElement) document.activeElement.blur();
}

function getLatestChangelogEntryId() {
    return LATEST_CHANGELOG_ENTRY_ID || getLatestChangelogEntry()?.id || '';
}

function getLatestChangelogEntry() {
    return CHANGELOG_ENTRIES.find((entry) => entry?.id && entry?.title) || null;
}

function getLastSeenChangelogEntryId() {
    const value = load(CHANGELOG_LAST_SEEN_STORAGE_KEY, '');
    return typeof value === 'string' ? value : '';
}

function hasUnreadChangelogEntry() {
    const latestId = getLatestChangelogEntryId();
    return Boolean(latestId && getLastSeenChangelogEntryId() !== latestId);
}

function markChangelogSeen() {
    const latestId = getLatestChangelogEntryId();
    if (!latestId) return;

    save(CHANGELOG_LAST_SEEN_STORAGE_KEY, latestId);
    syncChangelogUnreadUI();
}

function syncChangelogUnreadUI() {
    const unread = hasUnreadChangelogEntry();
    const calloutEl = getEl('settings-changelog-callout');
    const calloutTitleEl = getEl('settings-changelog-callout-title');
    const calloutDateEl = getEl('settings-changelog-callout-date');
    const latestEntry = getLatestChangelogEntry();

    if (calloutTitleEl) {
        calloutTitleEl.textContent = latestEntry?.title || 'What\'s new';
    }

    if (calloutDateEl) {
        const formattedDate = formatChangelogDate(latestEntry?.date);
        calloutDateEl.textContent = formattedDate;
        calloutDateEl.hidden = !formattedDate;
    }

    if (calloutEl) {
        calloutEl.hidden = !unread;
    }

    syncSettingsRowSeparators();
}

function formatChangelogDate(value) {
    const text = String(value || '').trim();
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (!match) return text;

    const months = [
        'January',
        'February',
        'March',
        'April',
        'May',
        'June',
        'July',
        'August',
        'September',
        'October',
        'November',
        'December',
    ];
    const monthIndex = Number(match[2]) - 1;
    const month = months[monthIndex] || match[2];
    return `${Number(match[3])} ${month} ${match[1]}`;
}

function renderChangelogEntries() {
    const listEl = getEl('changelog-list');
    if (!listEl) return;

    listEl.replaceChildren();

    const entries = CHANGELOG_ENTRIES.filter((entry) => entry?.id && entry?.title);
    if (!entries.length) {
        const emptyEl = document.createElement('p');
        emptyEl.className = 'changelog-empty';
        emptyEl.textContent = 'No updates yet.';
        listEl.append(emptyEl);
        return;
    }

    entries.forEach((entry, index) => {
        const entryEl = document.createElement('article');
        entryEl.className = 'changelog-entry';

        const headerEl = document.createElement('div');
        headerEl.className = 'changelog-entry-header';

        const titleWrapEl = document.createElement('div');
        titleWrapEl.className = 'changelog-entry-title-wrap';

        const titleEl = document.createElement('h3');
        titleEl.textContent = entry.title;
        titleWrapEl.append(titleEl);

        const metaEl = document.createElement('div');
        metaEl.className = 'changelog-entry-meta';
        const formattedDate = formatChangelogDate(entry.date);
        if (formattedDate) {
            const dateEl = document.createElement('span');
            dateEl.textContent = formattedDate;
            metaEl.append(dateEl);
        }
        if (index === 0) {
            const latestEl = document.createElement('span');
            latestEl.className = 'changelog-latest-badge';
            latestEl.textContent = 'Latest';
            metaEl.append(latestEl);
        }

        headerEl.append(titleWrapEl, metaEl);
        entryEl.append(headerEl);

        if (entry.summary) {
            const summaryEl = document.createElement('p');
            summaryEl.className = 'changelog-entry-summary';
            summaryEl.textContent = entry.summary;
            entryEl.append(summaryEl);
        }

        if (entry.items.length) {
            const itemListEl = document.createElement('ul');
            itemListEl.className = 'changelog-entry-items';
            entry.items.forEach((item) => {
                const itemEl = document.createElement('li');
                itemEl.textContent = item;
                itemListEl.append(itemEl);
            });
            entryEl.append(itemListEl);
        }

        listEl.append(entryEl);
    });
}

function isChangelogOpen() {
    return changelogOverlayEl?.classList.contains('active');
}

function openChangelogOverlay({ isSwitching = false } = {}) {
    if (!changelogOverlayEl) return false;
    if (!changelogOverlayEl.classList.contains('active') && !canOpenSettingsPanel()) return false;

    if (!isSwitching) pushHistoryState();
    renderChangelogEntries();
    changelogOverlayEl.classList.add('active');
    changelogOverlayEl.setAttribute('aria-hidden', 'false');
    markChangelogSeen();
    blurManualTimeInput();
    return true;
}

function closeChangelogOverlay({ isPopState = false, isSwitching = false } = {}) {
    if (!changelogOverlayEl) return;
    if (!isPopState && !isSwitching) backToDismiss();

    changelogOverlayEl.classList.remove('active');
    changelogOverlayEl.setAttribute('aria-hidden', 'true');
    if (document.activeElement) document.activeElement.blur();
}

function ensureGraphOverlayModal() {
    const overlay = getEl('graph-overlay');
    if (!overlay) return null;

    let modalBox = overlay.querySelector('.battle-graph-modal-box');
    let legendSlot = overlay.querySelector('.battle-graph-modal-legend');
    let modalBody = overlay.querySelector('.battle-graph-modal-body');

    if (!modalBox || !legendSlot || !modalBody) {
        overlay.replaceChildren();

        modalBox = document.createElement('div');
        modalBox.className = 'modal-box battle-graph-modal-box';

        const header = document.createElement('div');
        header.className = 'panel-header battle-graph-modal-header';

        legendSlot = document.createElement('div');
        legendSlot.className = 'battle-graph-modal-legend';
        header.appendChild(legendSlot);

        modalBody = document.createElement('div');
        modalBody.className = 'modal-body battle-graph-modal-body';

        modalBox.append(header, modalBody);
        overlay.appendChild(modalBox);
    }

    return { overlay, modalBox, legendSlot, modalBody };
}

function sanitizeGraphOverlayPlaceholderIds(root) {
    if (!(root instanceof Element)) return;
    if (root.id) root.removeAttribute('id');
    root.querySelectorAll('[id]').forEach((element) => {
        element.removeAttribute('id');
    });
    root.querySelectorAll('button, [href], input, select, textarea, [tabindex]').forEach((element) => {
        element.setAttribute('tabindex', '-1');
    });
}

function copyGraphCanvasSnapshot(sourceRoot, cloneRoot) {
    const sourceCanvas = sourceRoot?.querySelector?.('canvas');
    const cloneCanvas = cloneRoot?.querySelector?.('canvas');
    if (!(sourceCanvas instanceof HTMLCanvasElement) || !(cloneCanvas instanceof HTMLCanvasElement)) return;
    if (sourceCanvas.width <= 0 || sourceCanvas.height <= 0) return;

    cloneCanvas.width = sourceCanvas.width;
    cloneCanvas.height = sourceCanvas.height;
    const context = cloneCanvas.getContext('2d');
    if (!context) return;
    context.drawImage(sourceCanvas, 0, 0);
}

function createGraphOverlayPlaceholder(sourceElement, placeholderClass) {
    if (!(sourceElement instanceof HTMLElement)) return null;

    const placeholder = sourceElement.cloneNode(true);
    placeholder.classList.add('graph-modal-source-placeholder', placeholderClass);
    placeholder.setAttribute('aria-hidden', 'true');
    placeholder.setAttribute('inert', '');
    sanitizeGraphOverlayPlaceholderIds(placeholder);
    copyGraphCanvasSnapshot(sourceElement, placeholder);
    return placeholder;
}

function restoreGraphOverlayContent() {
    const graphBody = getEl('graph-body');
    const graphCanvasContainer = getEl('graph-canvas-container');
    const graphControls = getEl('graph-controls');
    if (!graphBody || !graphCanvasContainer || !graphControls) return;

    if (battleGraphCanvasPlaceholder?.parentNode) {
        battleGraphCanvasPlaceholder.parentNode.insertBefore(graphCanvasContainer, battleGraphCanvasPlaceholder);
        battleGraphCanvasPlaceholder.remove();
        battleGraphCanvasPlaceholder = null;
    } else if (graphCanvasContainer.parentElement !== graphBody) {
        graphBody.appendChild(graphCanvasContainer);
    }

    if (battleGraphControlsPlaceholder?.parentNode) {
        battleGraphControlsPlaceholder.parentNode.insertBefore(graphControls, battleGraphControlsPlaceholder);
        battleGraphControlsPlaceholder.remove();
        battleGraphControlsPlaceholder = null;
    } else if (graphControls.parentElement !== graphBody) {
        graphBody.appendChild(graphControls);
    }
}

function openGraphOverlay({ persistWithoutBattleAction = false } = {}) {
    const graphPanel = getEl('graph-panel');
    const graphBody = getEl('graph-body');
    const graphCanvasContainer = getEl('graph-canvas-container');
    const graphControls = getEl('graph-controls');
    const graphLegend = graphPanel?.querySelector('.graph-legend');
    const modal = ensureGraphOverlayModal();
    if (!graphPanel || !graphBody || !graphCanvasContainer || !graphControls || !modal) return;
    if (battleGraphCloseRestoreTimer != null) {
        window.clearTimeout(battleGraphCloseRestoreTimer);
        battleGraphCloseRestoreTimer = null;
    }

    if (!battleGraphCanvasPlaceholder) {
        battleGraphCanvasPlaceholder = createGraphOverlayPlaceholder(
            graphCanvasContainer,
            'graph-canvas-container-placeholder',
        );
        if (battleGraphCanvasPlaceholder) {
            graphCanvasContainer.parentElement?.insertBefore(battleGraphCanvasPlaceholder, graphCanvasContainer);
        }
    }
    if (!battleGraphControlsPlaceholder) {
        battleGraphControlsPlaceholder = createGraphOverlayPlaceholder(
            graphControls,
            'graph-controls-placeholder',
        );
        if (battleGraphControlsPlaceholder) {
            graphControls.parentElement?.insertBefore(battleGraphControlsPlaceholder, graphControls);
        }
    }

    modal.legendSlot.replaceChildren(graphLegend ? graphLegend.cloneNode(true) : document.createTextNode('Time Trend'));
    modal.modalBody.append(graphCanvasContainer, graphControls);
    setGraphViewMode('modal', { initializeModalFromPanel: true });

    battleGraphModalOpen = true;
    battleGraphModalCanPersist = Boolean(persistWithoutBattleAction);
    document.body.classList.add('battle-graph-modal-open');
    modal.overlay.classList.add('active');
    modal.overlay.setAttribute('aria-hidden', 'false');
    syncGraphFullscreenButton();
    syncBattleAuxButtons();
}

function closeGraphOverlay() {
    const overlay = getEl('graph-overlay');
    if (!overlay) return;
    battleGraphModalOpen = false;
    battleGraphModalCanPersist = false;
    document.body.classList.remove('battle-graph-modal-open');
    overlay.classList.remove('active');
    overlay.setAttribute('aria-hidden', 'true');
    if (battleGraphCloseRestoreTimer != null) {
        window.clearTimeout(battleGraphCloseRestoreTimer);
    }
    battleGraphCloseRestoreTimer = window.setTimeout(() => {
        battleGraphCloseRestoreTimer = null;
        if (battleGraphModalOpen) return;
        setGraphViewMode('panel');
        restoreGraphOverlayContent();
    }, 200);
    syncGraphFullscreenButton();
    syncBattleAuxButtons();
}

function syncGraphFullscreenButton() {
    const fullscreenButton = getEl('btn-graph-fullscreen');
    if (!fullscreenButton) return;

    const fullscreenLabel = battleGraphModalOpen
        ? 'Close full screen graph'
        : 'Open graph full screen';
    fullscreenButton.setAttribute('aria-label', fullscreenLabel);
    fullscreenButton.setAttribute('aria-pressed', String(battleGraphModalOpen));
    fullscreenButton.dataset.shortcutTooltipAction = fullscreenLabel;
}

function applyBattleScramble(scramble) {
    const nextScramble = String(scramble ?? '').trim();
    if (!nextScramble) return;
    currentScramble = nextScramble;
    setCurrentScramble(nextScramble);
    updateScrambleUI(nextScramble);
}

function syncBattleScrambleDisplay(state = battleManager.getState()) {
    if (!state?.joined) return;
    if (state.pendingSolveUpload) {
        renderMutedScrambleMessage('Uploading battle solve');
        return;
    }
    if (state.submittedRoundId === state.currentRoundId) {
        renderMutedScrambleMessage('Waiting for everyone to finish');
        return;
    }

    const battleScramble = String(state.currentScramble ?? '').trim();
    if (battleScramble) {
        applyBattleScramble(battleScramble);
        return;
    }

    renderMutedScrambleMessage('Waiting for room scramble');
}

function clearPendingBattleSolveScrambleRetry({ resetAttempt = true } = {}) {
    if (battlePendingSolveScrambleRetryTimer != null) {
        window.clearTimeout(battlePendingSolveScrambleRetryTimer);
        battlePendingSolveScrambleRetryTimer = null;
    }
    if (resetAttempt) {
        battlePendingSolveScrambleRetryAttempt = 0;
    }
}

function schedulePendingBattleSolveScrambleRetry() {
    if (battlePendingSolveScrambleRetryTimer != null) return;
    if (!battleManager.isJoined() || !battleManager.hasPendingSolveUpload()) return;
    if (!battleManager.needsPendingSolveNextScramble()) return;

    const delay = Math.min(
        BATTLE_PENDING_SOLVE_SCRAMBLE_RETRY_BASE_MS * Math.pow(2, battlePendingSolveScrambleRetryAttempt),
        BATTLE_PENDING_SOLVE_SCRAMBLE_RETRY_MAX_MS,
    );
    battlePendingSolveScrambleRetryAttempt += 1;
    battlePendingSolveScrambleRetryTimer = window.setTimeout(() => {
        battlePendingSolveScrambleRetryTimer = null;
        void flushPendingBattleSolveUpload();
    }, delay);
}

async function flushPendingBattleSolveUpload({ throwOnFailure = false } = {}) {
    if (!battleManager.isJoined() || !battleManager.hasPendingSolveUpload()) {
        clearPendingBattleSolveScrambleRetry();
        return false;
    }
    if (battlePendingSolveUploadPromise) return battlePendingSolveUploadPromise;
    clearPendingBattleSolveScrambleRetry({ resetAttempt: false });

    battlePendingSolveUploadPromise = (async () => {
        let nextBattleScramble;
        if (battleManager.needsPendingSolveNextScramble()) {
            try {
                nextBattleScramble = await generateScrambleForType(battleManager.getScrambleType(), { ignoreCaseSelection: true });
            } catch (error) {
                console.error('Failed to generate next battle scramble:', error);
                schedulePendingBattleSolveScrambleRetry();
                let pendingUploadError = null;
                try {
                    await battleManager.uploadPendingSolve();
                } catch (uploadError) {
                    pendingUploadError = uploadError;
                    console.error('Failed to upload battle solve:', uploadError);
                }
                if (throwOnFailure) {
                    throw pendingUploadError || error;
                }
                return false;
            }
        }

        try {
            await battleManager.uploadPendingSolve(
                nextBattleScramble !== undefined ? { nextScramble: nextBattleScramble } : {}
            );
            clearPendingBattleSolveScrambleRetry();
            return true;
        } catch (error) {
            console.error('Failed to upload battle solve:', error);
            if (battleManager.needsPendingSolveNextScramble()) {
                schedulePendingBattleSolveScrambleRetry();
            }
            if (throwOnFailure) {
                throw error;
            }
            return false;
        }
    })().finally(() => {
        battlePendingSolveUploadPromise = null;
    });

    return battlePendingSolveUploadPromise;
}

async function finalizeDeferredBattleSolveUiRefresh() {
    if (!battleDeferredSolveUiPreviousStats) return;

    const previousStats = battleDeferredSolveUiPreviousStats;
    battleDeferredSolveUiPreviousStats = null;
    syncStatsCacheWithFilteredSolves();
    const currentStats = statsCache.getStats();
    maybeShowNewBestAlert(previousStats, currentStats);
    refreshSessionList();
    refreshUI();
    await loadNewScramble();
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function syncBattleTableColumnVisibility(shell) {
    if (!shell) return;
    const width = shell.clientWidth || shell.getBoundingClientRect?.().width || 0;
    const showWin = width >= BATTLE_TABLE_SHOW_WIN_MIN_WIDTH;
    const showMean = width >= BATTLE_TABLE_SHOW_MEAN_MIN_WIDTH;

    shell.classList.toggle('battle-table-show-win', showWin);
    shell.classList.toggle('battle-table-show-mean', showMean);
    syncBattleEmptyRowColspan(shell, { showWin, showMean });
}

function syncBattleTableColumnVisibilityAll() {
    document.querySelectorAll('.battle-table-shell').forEach(syncBattleTableColumnVisibility);
}

function initBattleTableColumnVisibility() {
    syncBattleTableColumnVisibilityAll();
    if (typeof ResizeObserver !== 'function') {
        window.addEventListener('resize', syncBattleTableColumnVisibilityAll);
        return;
    }

    battleTableResizeObserver = new ResizeObserver((entries) => {
        entries.forEach((entry) => syncBattleTableColumnVisibility(entry.target));
    });
    document.querySelectorAll('.battle-table-shell').forEach((shell) => {
        battleTableResizeObserver.observe(shell);
    });
}

function getBattleVisibleColumnCount({ compact = false, showWin = false, showMean = false } = {}) {
    const baseColumnCount = compact ? 4 : 5;
    return baseColumnCount + (showWin ? 1 : 0) + (showMean ? 1 : 0);
}

function getBattleTableColumnVisibility(shell) {
    const width = shell?.clientWidth || shell?.getBoundingClientRect?.().width || 0;
    return {
        showWin: width >= BATTLE_TABLE_SHOW_WIN_MIN_WIDTH,
        showMean: width >= BATTLE_TABLE_SHOW_MEAN_MIN_WIDTH,
    };
}

function syncBattleEmptyRowColspan(shell, visibility = getBattleTableColumnVisibility(shell)) {
    if (!shell) return;
    const table = shell.querySelector('.battle-table');
    const emptyCell = shell.querySelector('.battle-empty-cell');
    if (!table || !emptyCell) return;

    emptyCell.colSpan = getBattleVisibleColumnCount({
        compact: table.classList.contains('battle-table-compact'),
        showWin: visibility.showWin,
        showMean: visibility.showMean,
    });
}

function renderBattleRows(targetId, rows = [], emptyMessage = 'Join a room to start battling.', { compact = false } = {}) {
    const tbody = getEl(targetId);
    if (!tbody) return;
    const shell = tbody.closest('.battle-table-shell');
    const visibility = getBattleTableColumnVisibility(shell);
    const columnCount = getBattleVisibleColumnCount({ compact, ...visibility });

    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="${columnCount}" class="battle-empty-cell">${escapeHtml(emptyMessage)}</td></tr>`;
        syncBattleTableColumnVisibility(shell);
        return;
    }

    tbody.innerHTML = rows.map((row) => `
        <tr class="${row.isLocal ? 'is-local-player' : ''}">
            ${compact ? '' : `<td class="battle-table-rank">${row.rank}</td>`}
            <td class="battle-table-player battle-player-name ${row.isDisconnected ? 'is-disconnected' : ''}" title="${escapeHtml(row.isDisconnected ? `${row.nickname} (disconnected)` : row.nickname)}"><span class="battle-player-name-text">${escapeHtml(row.nickname)}</span></td>
            <td class="battle-table-mean">${escapeHtml(row.meanTimeText || '-')}</td>
            <td class="battle-table-elo">${row.elo}</td>
            <td class="battle-table-win">${escapeHtml(row.winRateText || '0/0')}</td>
            <td class="battle-table-status"><span class="battle-status-pill" data-battle-status="${escapeHtml(row.status)}">${escapeHtml(row.statusLabel)}</span></td>
            <td class="battle-table-time ${row.dimSolve ? 'is-muted-time' : ''}">${row.solveText}</td>
        </tr>
    `).join('');
    syncBattleTableColumnVisibility(shell);
}

function getBattleRoundTitle(state = battleManager.getState()) {
    const scrambleType = state.scrambleType || '333';
    return `${getScrambleTypeButtonDescription(scrambleType)} - Round ${Math.max(1, state.currentRoundId || 1)}`;
}

function normalizeBattleRoomId(value) {
    return String(value ?? '').trim().toLowerCase();
}

function normalizeBattleRoomLinkId(value) {
    return String(value ?? '').trim();
}

function buildBattleRoomShareUrl(roomId) {
    const normalizedRoomId = normalizeBattleRoomLinkId(roomId);
    if (!BATTLE_ROOM_ID_PATTERN.test(normalizedRoomId)) return '';

    const url = new URL(window.location.href);
    url.search = '';
    url.hash = `${BATTLE_ROOM_LINK_PARAM}=${encodeURIComponent(normalizedRoomId)}`;
    return url.toString();
}

function getBattleRoomLinkIdFromUrl(urlValue = window.location.href) {
    let url;
    try {
        url = new URL(urlValue, window.location.href);
    } catch {
        return '';
    }

    const hashValue = String(url.hash || '').replace(/^#/, '');
    const hashParams = new URLSearchParams(hashValue.startsWith('?') ? hashValue.slice(1) : hashValue);
    const candidate = normalizeBattleRoomLinkId(
        hashParams.get(BATTLE_ROOM_LINK_PARAM)
        || url.searchParams.get(BATTLE_ROOM_LINK_PARAM)
        || ''
    );

    return BATTLE_ROOM_ID_PATTERN.test(candidate) ? candidate : '';
}

function removeBattleRoomLinkFromUrl() {
    let url;
    try {
        url = new URL(window.location.href);
    } catch {
        return;
    }

    let changed = false;
    if (url.searchParams.has(BATTLE_ROOM_LINK_PARAM)) {
        url.searchParams.delete(BATTLE_ROOM_LINK_PARAM);
        changed = true;
    }

    const hashValue = String(url.hash || '').replace(/^#/, '');
    if (hashValue) {
        const hashHasQueryPrefix = hashValue.startsWith('?');
        const hashParams = new URLSearchParams(hashHasQueryPrefix ? hashValue.slice(1) : hashValue);
        if (hashParams.has(BATTLE_ROOM_LINK_PARAM)) {
            hashParams.delete(BATTLE_ROOM_LINK_PARAM);
            const cleanHash = hashParams.toString();
            url.hash = cleanHash ? `${hashHasQueryPrefix ? '?' : ''}${cleanHash}` : '';
            changed = true;
        }
    }

    if (!changed) return;
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
}

function setBattleCopyLinkFeedback(button, label, duration = 1200) {
    if (!button) return;
    if (battleCopyLinkFeedbackTimer != null) {
        window.clearTimeout(battleCopyLinkFeedbackTimer);
        battleCopyLinkFeedbackTimer = null;
    }

    button.dataset.feedbackActive = 'true';
    button.textContent = label;
    battleCopyLinkFeedbackTimer = window.setTimeout(() => {
        battleCopyLinkFeedbackTimer = null;
        delete button.dataset.feedbackActive;
        button.textContent = 'Copy Link';
    }, duration);
}

async function copyBattleRoomLink(button = getEl('battle-copy-link')) {
    const shareUrl = buildBattleRoomShareUrl(battleManager.getRoomId());
    if (!shareUrl) return;

    try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard copy unavailable.');
        await navigator.clipboard.writeText(shareUrl);
        setBattleCopyLinkFeedback(button, 'Copied');
    } catch {
        await customPrompt('Clipboard copy was blocked. Copy the room link below.', shareUrl, 2000, 'Copy Battle Link');
    }
}

function applyBattleRoomLinkFromUrl() {
    const linkedRoomId = getBattleRoomLinkIdFromUrl();
    if (!linkedRoomId) return false;

    removeBattleRoomLinkFromUrl();
    openBattleOverlay();
    if (battleManager.isJoined()) return true;

    const roomInput = getEl('battle-room-input');
    const nicknameInput = getEl('battle-nickname-input');
    const roomButton = getEl('battle-room-action');
    if (roomInput) {
        roomInput.value = linkedRoomId;
    }
    battlePendingCreateRoomId = '';
    closeBattleCreateOverlay();

    window.requestAnimationFrame(() => {
        if (!nicknameInput?.value.trim()) {
            nicknameInput?.focus();
        } else {
            roomButton?.focus();
        }
    });
    return true;
}

function normalizeRightPanelSecondary(value, fallback = RIGHT_PANEL_SECONDARY_GRAPH) {
    return value === RIGHT_PANEL_SECONDARY_SCRAMBLE
        ? RIGHT_PANEL_SECONDARY_SCRAMBLE
        : fallback;
}

function getCameraRightPanelSecondary() {
    return normalizeRightPanelSecondary(settings.get('cameraRightPanelSecondary'));
}

function getBattleRightPanelSecondary() {
    return normalizeRightPanelSecondary(settings.get('battleRightPanelSecondary'));
}

function shouldUseCameraScrambleSecondary() {
    return !mobileViewportQuery.matches
        && wantsCameraBackground()
        && !battleManager.isJoined()
        && getCameraRightPanelSecondary() === RIGHT_PANEL_SECONDARY_SCRAMBLE;
}

function shouldUseBattleScrambleSecondary(state = battleManager.getState()) {
    return !mobileViewportQuery.matches
        && Boolean(state?.joined)
        && !wantsCameraBackground()
        && getBattleRightPanelSecondary() === RIGHT_PANEL_SECONDARY_SCRAMBLE;
}

function isGraphPanelVisibleInCurrentLayout() {
    const graphPanel = getEl('graph-panel');
    if (!graphPanel) return false;
    if (document.body.classList.contains('camera-background-active')
        && graphPanel.classList.contains('camera-background-hosting-timer')) {
        return false;
    }
    return !graphPanel.classList.contains('secondary-scramble-preview-active');
}

function isScramblePreviewPanelVisibleInCurrentLayout() {
    const cubeCanvasContainer = getEl('cube-canvas-container');
    const hostPanel = cubeCanvasContainer?.closest('.panel');
    if (!cubeCanvasContainer || !hostPanel) return false;
    if (cubeCanvasContainer.hidden) return false;
    return !(document.body.classList.contains('camera-background-active')
        && hostPanel.classList.contains('camera-background-hosting-timer'));
}

function shouldUseRightPanelScrambleSecondary(state = battleManager.getState()) {
    return shouldUseCameraScrambleSecondary() || shouldUseBattleScrambleSecondary(state);
}

function syncRightPanelSecondaryContent(state = battleManager.getState()) {
    const cubeBody = getEl('cube-body');
    const cubeCanvasContainer = getEl('cube-canvas-container');
    const graphPanel = getEl('graph-panel');
    const graphBody = getEl('graph-body');
    const graphCanvasContainer = getEl('graph-canvas-container');
    const graphTitle = graphPanel?.querySelector('.graph-title');
    if (!cubeBody || !cubeCanvasContainer || !graphPanel || !graphBody || !graphCanvasContainer) return;

    const shouldShowScramblePreviewInGraph = shouldUseRightPanelScrambleSecondary(state);
    if (shouldShowScramblePreviewInGraph) {
        if (cubeCanvasContainer.parentElement !== graphBody) {
            graphBody.insertBefore(cubeCanvasContainer, graphCanvasContainer);
        }
    } else if (cubeCanvasContainer.parentElement !== cubeBody) {
        cubeBody.appendChild(cubeCanvasContainer);
    }

    graphPanel.classList.toggle('secondary-scramble-preview-active', shouldShowScramblePreviewInGraph);
    if (graphTitle) {
        graphTitle.textContent = shouldShowScramblePreviewInGraph ? 'Scramble Preview' : 'Time Trend';
    }
}

function selectRightPanelSecondary(panelType) {
    if (mobileViewportQuery.matches) return false;

    const nextPanelType = normalizeRightPanelSecondary(panelType);
    const isBattleSecondaryLayout = battleManager.isJoined() && !wantsCameraBackground();
    const isCameraSecondaryLayout = wantsCameraBackground() && !battleManager.isJoined();

    if (isBattleSecondaryLayout) {
        settings.set('battleRightPanelSecondary', nextPanelType);
        ensurePanelExpanded('graph-panel');
        renderBattlePreviewPanel();
        scheduleViewportLayoutSync();
        return true;
    }

    if (isCameraSecondaryLayout) {
        settings.set('cameraRightPanelSecondary', nextPanelType);
        ensurePanelExpanded('graph-panel');
        syncCameraBackgroundTimerPlacement();
        scheduleViewportLayoutSync();
        return true;
    }

    return false;
}

function shouldUseBattleGraphOverlayAction(state = battleManager.getState()) {
    return !mobileViewportQuery.matches
        && Boolean(state?.joined)
        && document.body.classList.contains('camera-background-active');
}

function syncBattleAuxButtons() {
    const previewButton = getEl('btn-scramble-preview');
    const graphButton = getEl('btn-battle-graph');
    const roomLaunchButton = getEl('btn-battle-room-launch');
    const roomLaunchValue = getEl('battle-room-launch-value');
    const battleState = battleManager.getState();
    const isJoined = battleState.joined;
    const isMobileLayout = mobileViewportQuery.matches;
    const isCameraBackgroundActive = document.body.classList.contains('camera-background-active');
    const canSwapRightPanelContent = !isMobileLayout && (
        (isCameraBackgroundActive && !isJoined)
        || (isJoined && !isCameraBackgroundActive)
    );
    const showPreview = isMobileLayout
        ? !isScramblePreviewPanelVisibleInCurrentLayout()
        : (isCameraBackgroundActive || isJoined) && !isScramblePreviewPanelVisibleInCurrentLayout();
    const showGraphPanelAction = !isMobileLayout
        && !isGraphPanelVisibleInCurrentLayout()
        && canSwapRightPanelContent;
    const showGraphOverlayAction = shouldUseBattleGraphOverlayAction(battleState);
    const showGraph = showGraphPanelAction || showGraphOverlayAction;
    const localElo = Number.isFinite(Number(battleState.localPlayer?.elo))
        ? Math.round(Number(battleState.localPlayer.elo))
        : 1000;

    if (previewButton) {
        previewButton.hidden = !showPreview;
        const previewLabel = canSwapRightPanelContent
            ? 'Show scramble preview panel'
            : 'Open scramble preview';
        previewButton.setAttribute('aria-label', previewLabel);
        registerShortcutTooltip(previewButton, canSwapRightPanelContent ? [] : ['S'], 'bottom', previewLabel);
    }
    if (graphButton) {
        graphButton.hidden = !showGraph;
        graphButton.setAttribute('aria-pressed', String(showGraphOverlayAction && battleGraphModalOpen));
        const graphLabel = showGraphOverlayAction
            ? 'Open graph'
            : 'Show graph panel';
        graphButton.setAttribute('aria-label', graphLabel);
        registerShortcutTooltip(graphButton, [], 'bottom', graphLabel);
    }
    document.body.classList.toggle(
        'battle-swap-buttons-dual-visible',
        Boolean(isJoined && !isMobileLayout && !previewButton?.hidden && !graphButton?.hidden),
    );
    if (roomLaunchButton) {
        roomLaunchButton.hidden = !isJoined;
        const roomLabel = isJoined
            ? `Online battle room. ELO = ${localElo}.`
            : 'Online battle room';
        roomLaunchButton.setAttribute('aria-label', roomLabel);
        registerShortcutTooltip(roomLaunchButton, [], 'bottom', roomLabel);
    }
    if (roomLaunchValue) {
        roomLaunchValue.textContent = String(localElo);
    }

    if (!showGraph && battleGraphModalOpen && !battleGraphModalCanPersist) {
        closeGraphOverlay();
        return;
    }

    syncGraphFullscreenButton();
}

function performBattleManagedControlLockVisuals(locked) {
    ['scramble-type-menu-desktop', 'scramble-type-menu-mobile'].forEach((id) => {
        const menu = getEl(id);
        if (!menu) return;
        menu.classList.toggle('battle-control-locked', Boolean(locked));
        menu.toggleAttribute('inert', Boolean(locked));
        menu.setAttribute('aria-disabled', String(Boolean(locked)));
    });
}

function renderBattlePreviewPanel(state = battleManager.getState()) {
    const cubePanel = getEl('cube-panel');
    const cubeTitle = getEl('cube-panel-title');
    const cubeCanvasContainer = getEl('cube-canvas-container');
    const cubeBody = getEl('cube-body');
    const battlePreview = getEl('battle-preview-panel');

    if (!cubePanel || !cubeTitle || !cubeCanvasContainer || !cubeBody || !battlePreview) return;

    const isBattle = state.joined;
    syncRightPanelSecondaryContent(state);
    const showBattleScrambleSecondary = shouldUseBattleScrambleSecondary(state);
    cubePanel.classList.toggle('battle-preview-active', isBattle);
    cubeTitle.textContent = isBattle ? getBattleRoundTitle(state) : 'Scramble Preview';
    cubeCanvasContainer.hidden = isBattle && !showBattleScrambleSecondary && cubeCanvasContainer.parentElement === cubeBody;
    battlePreview.hidden = !isBattle;

    if (!isBattle) {
        syncBattleAuxButtons();
        return;
    }

    renderBattleRows('battle-preview-body', state.rows, 'Waiting for players to join.', { compact: true });
    syncBattleAuxButtons();
}

function syncBattleScrambleType(type = battleManager.getScrambleType()) {
    const nextType = String(type ?? '333').trim().toLowerCase() || '333';
    setScrambleType(nextType);
    syncScrambleTypeMenus(nextType);
}

function getBattleSelectedType() {
    return getEl('battle-create-scramble-type')?.value || battleManager.getScrambleType() || getSelectedScrambleType();
}

function renderBattleUi(state = battleManager.getState()) {
    const titleEl = getEl('battle-title');
    const summaryEl = getEl('battle-room-summary');
    const formGrid = getEl('battle-form-grid');
    const nicknameInput = getEl('battle-nickname-input');
    const roomInput = getEl('battle-room-input');
    const roomButton = getEl('battle-room-action');
    const copyLinkButton = getEl('battle-copy-link');
    const statusEl = getEl('battle-connection-status');
    const preserveDraftInputs = !state.joined && state.connectionState === 'error';
    const shouldSyncInputs = (state.joined || !battleFormHydrated) && !preserveDraftInputs;

    if (titleEl) {
        titleEl.textContent = state.joined ? getBattleRoundTitle(state) : 'Online Battle';
    }

    if (nicknameInput && document.activeElement !== nicknameInput && shouldSyncInputs) {
        nicknameInput.value = state.nickname || '';
    }
    if (roomInput && document.activeElement !== roomInput && shouldSyncInputs) {
        roomInput.value = state.roomId || '';
    }
    if (shouldSyncInputs) {
        battleFormHydrated = true;
    }

    if (summaryEl) {
        summaryEl.textContent = state.joined
            ? `Room ${state.roomId}`
            : 'Join an existing room or enter a new room name.';
    }

    if (formGrid) {
        formGrid.hidden = state.joined;
        formGrid.style.display = state.joined ? 'none' : '';
    }

    const inputsDisabled = state.connectionState === 'connecting' || state.joined;
    nicknameInput && (nicknameInput.disabled = inputsDisabled);
    roomInput && (roomInput.disabled = inputsDisabled);

    if (roomButton) {
        roomButton.disabled = state.connectionState === 'connecting';
        roomButton.textContent = state.connectionState === 'connecting'
            ? 'Joining...'
            : (state.joined ? 'Leave Room' : 'Join Room');
    }

    if (copyLinkButton) {
        copyLinkButton.hidden = !state.joined;
        copyLinkButton.disabled = !state.joined;
        if (copyLinkButton.dataset.feedbackActive !== 'true') {
            copyLinkButton.textContent = 'Copy Link';
        }
    }

    if (statusEl) {
        const hasError = state.connectionState === 'error' && state.connectionMessage;
        const isReconnecting = state.connectionState === 'reconnecting' && state.connectionMessage;
        const showStatus = hasError || isReconnecting;
        statusEl.hidden = !showStatus;
        statusEl.textContent = showStatus ? state.connectionMessage : '';
        statusEl.classList.toggle('is-error', Boolean(hasError));
        statusEl.classList.toggle('is-reconnecting', Boolean(isReconnecting));
    }

    renderBattleRows('battle-players-body', state.rows);
    renderBattlePreviewPanel(state);
}

function beginBattleMode(initialType = getSelectedScrambleType()) {
    if (!isBattleEnvironmentActive) {
        battleRestoreScrambleType = getSelectedScrambleType();
    }
    isBattleEnvironmentActive = true;
    setBattleManagedControlsLocked(true);
    syncBattleScrambleType(initialType);
}

async function restoreAfterBattle() {
    setBattleManagedControlsLocked(false);
    isBattleEnvironmentActive = false;
    battlePendingCreateRoomId = '';

    if (battleRestoreScrambleType) {
        const restoreType = battleRestoreScrambleType;
        battleRestoreScrambleType = null;
        setScrambleType(restoreType);
        syncScrambleTypeMenus(restoreType);
    }

    syncBattleAuxButtons();
    syncScrambleNavigationButtons({ locked: false });

    const state = timer.getState();
    if (state !== 'running' && state !== 'holding' && state !== 'ready' && !isInspectionState(state)) {
        await loadNewScramble();
    }
}

function getSelectedTimeEntryMode() {
    return normalizeTimeEntryMode(settings.get('timeEntryMode'));
}

function getHardwareModeLabel(mode = getSelectedTimeEntryMode()) {
    if (mode === TIME_ENTRY_MODE_STACKMAT) return 'Stackmat';
    if (mode === TIME_ENTRY_MODE_BLUETOOTH) return 'Bluetooth timer';
    return 'Hardware timer';
}

function getActiveHardwareInput(mode = getSelectedTimeEntryMode()) {
    if (mode === TIME_ENTRY_MODE_STACKMAT) return _stackmatInput;
    if (mode === TIME_ENTRY_MODE_BLUETOOTH) return _bluetoothTimerInput;
    return null;
}

function formatHardwareTimeDisplay(timeMs) {
    return formatTime(Math.max(0, Number(timeMs) || 0));
}

function setHardwareInputStatus(message, {
    mode = getSelectedTimeEntryMode(),
    connected = false,
    error = false,
    busy = false,
    deviceName = '',
} = {}) {
    hardwareInputUiState.activeMode = isHardwareTimeEntryMode(mode) ? mode : null;
    hardwareInputUiState.busy = busy;
    hardwareInputUiState.connected = connected;
    hardwareInputUiState.error = error;
    hardwareInputUiState.message = message;
    hardwareInputUiState.deviceName = deviceName;
    syncHardwareInputControls();
}

function syncHardwareInputControls() {
    const row = getEl('setting-hardware-input-row');
    const title = getEl('setting-hardware-input-title');
    const status = getEl('setting-hardware-input-status');
    const button = getEl('setting-hardware-input-btn');

    if (!row || !title || !status || !button) return;

    const mode = getSelectedTimeEntryMode();
    const isHardwareMode = isHardwareTimeEntryMode(mode);
    row.hidden = !isHardwareMode;
    row.style.display = isHardwareMode ? '' : 'none';
    syncSettingsRowSeparators();

    if (!isHardwareMode) return;

    const label = getHardwareModeLabel(mode);
    title.textContent = label;
    status.textContent = hardwareInputUiState.message
        || (mode === TIME_ENTRY_MODE_STACKMAT
            ? 'Connect the microphone input from your Stackmat cable.'
            : 'Connect a supported Bluetooth timer in a Chromium-based browser.');
    status.classList.toggle('is-error', hardwareInputUiState.error);

    button.disabled = hardwareInputUiState.busy || isSettingScopeModeVisible;
    if (hardwareInputUiState.busy) {
        button.textContent = 'Connecting...';
    } else if (hardwareInputUiState.connected) {
        button.textContent = 'Disconnect';
    } else {
        button.textContent = hardwareInputUiState.error ? 'Reconnect' : 'Connect';
    }
    button.setAttribute('aria-label', `${button.textContent} ${label}`);
}

async function syncStackmatDeviceControls() {
    const row = getEl('setting-stackmat-device-row');
    const select = getEl('setting-stackmat-input-select');
    const status = getEl('setting-stackmat-device-status');

    if (!row || !select || !status) return;

    const isStackmatMode = getSelectedTimeEntryMode() === TIME_ENTRY_MODE_STACKMAT;
    row.hidden = !isStackmatMode;
    row.style.display = isStackmatMode ? '' : 'none';
    if (!isStackmatMode) {
        syncSettingsRowSeparators();
        return;
    }

    const savedDeviceId = String(settings.get('stackmatInputDeviceId') || '');
    const previousValue = select.value;
    const preferredValue = savedDeviceId || previousValue || '';

    let devices = [];
    let hasError = false;
    let stackmat = null;
    try {
        stackmat = await ensureStackmatInput();
        devices = await stackmat.listInputDevices();
    } catch {
        hasError = true;
    }

    const optionMarkup = ['<option value="">Default microphone</option>']
        .concat(devices.map((device) => {
            const escapedId = device.id.replace(/"/g, '&quot;');
            const escapedLabel = String(device.label || 'Microphone').replace(/[&<>"]/g, (char) => (
                char === '&' ? '&amp;'
                    : char === '<' ? '&lt;'
                        : char === '>' ? '&gt;'
                            : '&quot;'
            ));
            return `<option value="${escapedId}">${escapedLabel}</option>`;
        }))
        .join('');
    select.innerHTML = optionMarkup;

    const hasPreferredDevice = preferredValue && devices.some((device) => device.id === preferredValue);
    select.value = hasPreferredDevice ? preferredValue : '';

    status.classList.toggle('is-error', hasError);
    if (hasError) {
        status.textContent = 'Could not list microphones. Connect once to grant audio permission, then try again.';
    } else if (devices.length === 0) {
        status.textContent = 'No microphones found yet. Connect once to grant audio permission if needed.';
    } else if (stackmat?.isConnected?.()) {
        status.textContent = 'Choose the Stackmat microphone. Changing it reconnects the audio input.';
    } else {
        status.textContent = 'Choose the audio input used for the Stackmat signal.';
    }

    select.disabled = hasError || hardwareInputUiState.busy;
    syncSettingsRowSeparators();
}

function isCameraBackgroundEligible() {
    return cameraBackgroundLayoutQuery.matches;
}

function shouldShowCameraBackgroundToggleButton() {
    return settings.get('cameraBackgroundEnabled') === true && isCameraBackgroundEligible();
}

function isCameraBackgroundSuspended() {
    return settings.get('cameraBackgroundSuspended') === true;
}

function setCameraBackgroundSuspended(suspended) {
    settings.set('cameraBackgroundSuspended', suspended === true);
}

function wantsCameraBackground() {
    return shouldShowCameraBackgroundToggleButton() && !isCameraBackgroundSuspended();
}

function getCameraBackgroundVideoEl() {
    return getEl('camera-background-video');
}

function describeCameraBackgroundError(error) {
    const name = String(error?.name || '');
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        return 'Camera access was denied.';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        return 'No camera was found.';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
        return 'The camera is already in use by another app.';
    }
    if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
        return 'The selected camera could not satisfy the requested resolution.';
    }
    return 'Could not start the camera background.';
}

function stopMediaStreamTracks(stream) {
    stream?.getTracks?.().forEach((track) => track.stop());
}

function stopCameraBackgroundStream({ preserveError = false } = {}) {
    cameraBackgroundState.taskId += 1;
    cameraBackgroundState.pending = false;
    cameraBackgroundState.displayLayoutKey = '';
    if (!preserveError) {
        cameraBackgroundState.error = '';
    }

    const videoEl = getCameraBackgroundVideoEl();
    if (videoEl) {
        videoEl.hidden = true;
        videoEl.pause();
        videoEl.srcObject = null;
    }

    if (cameraBackgroundState.stream) {
        stopMediaStreamTracks(cameraBackgroundState.stream);
        cameraBackgroundState.stream = null;
    }

    document.body.classList.remove('camera-background-live');
}

function syncTimerPopupOverlayPlacement() {
    syncTimerPopupOverlayPosition();
}

function getMobileManualTimePopupAnchorElement() {
    if (!isMobileTimerPanelActive() || !isManualTimeEntryActive()) return null;

    const manualDisplay = getEl('manual-time-entry-display');
    const manualRect = manualDisplay?.getBoundingClientRect();
    if (manualRect && (manualRect.width > 0 || manualRect.height > 0)) return manualDisplay;

    return getEl('timer-display-wrapper');
}

function resolveTimerLayoutTargets({
    timerDisplayWrapper = getEl('timer-display-wrapper'),
    timerDisplay = getEl('timer-display'),
    quickActions = getEl('timer-quick-actions'),
    rightPanel = getEl('right-panel'),
    zenButton = getEl('btn-zen'),
    scrambleContainer = getEl('scramble-container'),
    scrambleText = getEl('scramble-text'),
    scrambleTextWrapper = getEl('scramble-text-wrapper'),
    cubeTimerSlot = getEl('cube-camera-timer-slot'),
    graphTimerSlot = getEl('graph-camera-timer-slot'),
} = {}) {
    if (!timerDisplayWrapper) return null;

    const state = timer.getState();
    const isZen = document.body.classList.contains('zen');
    const isSolving = document.body.classList.contains('solving');
    const activeCameraTimerHost = [cubeTimerSlot, graphTimerSlot]
        .find((slot) => slot?.contains(timerDisplayWrapper)) || null;
    const isCameraTimerHost = document.body.classList.contains('camera-background-active')
        && Boolean(activeCameraTimerHost);
    const isMobileTimerView = mobileViewportQuery.matches && document.body.dataset.mobilePanel === 'timer';
    const centerTimerEnabled = settings.get('centerTimer');
    const hideUIWhileSolving = settings.get('hideUIWhileSolving');
    const effectiveCenterTimer = mobileViewportQuery.matches ? centerTimerEnabled : (centerTimerEnabled && hideUIWhileSolving);
    const shouldApplyMobileTimerPositioning = isMobileTimerView && (centerTimerEnabled || isZen);
    const shouldFocusTimer = state === 'running' || state === 'ready' || isInspectionState(state);
    const shouldViewportCenterTimer = shouldFocusTimer && (effectiveCenterTimer || (isMobileTimerView && isZen));
    const shouldPositionIdleMobileTimer = shouldApplyMobileTimerPositioning && !shouldFocusTimer;
    const shouldPositionMobileScramble = isMobileTimerView
        && !isSolving
        && scrambleContainer
        && scrambleTextWrapper
        && zenButton;
    const shouldFreezeMobileManualEntryLayout = isMobileTimerView
        && quickActionsState.manualEntryActive
        && !isPersistentTypingEntryModeEnabled();

    if (shouldFreezeMobileManualEntryLayout) {
        return {
            isMobileTimerView,
            isSolving,
            shouldFreezeMobileManualEntryLayout,
            shouldPositionMobileScramble,
            state,
            targetScrambleCenterY: null,
            targetTimerCenterY: null,
            timerTransform: timerDisplayWrapper.style.transform || viewportLayoutState.timerTransform || '',
        };
    }

    let targetTimerCenterY = null;
    let targetTimerCenterX = null;
    let targetTimerRect = null;
    let targetScrambleCenterY = null;

    if (shouldViewportCenterTimer) {
        if (!isMobileTimerView && isCameraTimerHost) {
            const hostRect = getLayoutRect(activeCameraTimerHost);
            if (hostRect) {
                targetTimerCenterX = hostRect.left + hostRect.width / 2;
                targetTimerCenterY = hostRect.top + hostRect.height / 2;
                targetTimerRect = getLayoutRect(timerDisplay || timerDisplayWrapper);
            } else {
                targetTimerCenterY = window.innerHeight / 2;
            }
        } else {
            if (isMobileTimerView) targetTimerCenterX = window.innerWidth / 2;
            targetTimerCenterY = window.innerHeight / 2;
        }
    } else if (isMobileTimerView && !shouldFocusTimer) {
        const rightRect = rightPanel?.getBoundingClientRect();
        const zenRect = zenButton?.getBoundingClientRect();
        const scrambleRect = getLayoutRect(scrambleText || scrambleTextWrapper);
        const timerRect = getLayoutRect(timerDisplay || timerDisplayWrapper);
        const quickActionsRect = quickActions && !quickActions.hidden
            ? getLayoutRect(quickActions)
            : null;
        const duetRect = combineLayoutRects(timerRect, quickActionsRect);
        const zenCenterY = zenRect ? zenRect.top + zenRect.height / 2 : 0;
        const freeBottom = rightRect?.top ?? window.innerHeight;
        const preservedScrambleCenterY = scrambleRect
            ? ((3 * zenCenterY) + (freeBottom - 12)) / 4
            : zenCenterY;

        if (isZen) {
            if (mobileLandscapeQuery.matches) {
                targetScrambleCenterY = preservedScrambleCenterY;
            }
            if (shouldPositionIdleMobileTimer) {
                targetTimerCenterX = window.innerWidth / 2;
                targetTimerCenterY = window.innerHeight / 2;
            }
        } else {
            targetScrambleCenterY = preservedScrambleCenterY;
            if (shouldPositionIdleMobileTimer) {
                const scrambleBottom = scrambleRect
                    ? preservedScrambleCenterY + (scrambleRect.height / 2)
                    : zenCenterY;
                targetTimerCenterY = (scrambleBottom + freeBottom) / 2;
                targetTimerRect = duetRect || timerRect;
            }
        }
    }

    let timerTransform = '';

    if (targetTimerCenterY != null) {
        if (isMobileTimerView && shortMobileLandscapeQuery.matches && (state === 'idle' || state === 'stopped' || state === 'holding')) {
            targetTimerCenterY += 30;
        }

        const targetRect = targetTimerRect || getLayoutRect(timerDisplay || timerDisplayWrapper);
        if (targetRect) {
            const timerCenterX = targetRect.left + targetRect.width / 2;
            const timerCenterY = targetRect.top + targetRect.height / 2;
            const offsetX = targetTimerCenterX != null && targetRect.width < window.innerWidth - 24
                ? targetTimerCenterX - timerCenterX
                : 0;
            const offsetY = targetTimerCenterY - timerCenterY;
            timerTransform = `translate(${Math.round(offsetX * 10) / 10}px, ${Math.round(offsetY * 10) / 10}px)`;
        }
    }

    return {
        isMobileTimerView,
        isSolving,
        shouldFreezeMobileManualEntryLayout,
        shouldPositionMobileScramble,
        state,
        targetScrambleCenterY,
        targetTimerCenterY,
        timerTransform,
    };
}

function syncTimerPopupOverlayPosition() {
    const overlay = getEl('timer-popup-overlay');
    if (!overlay) return;

    const centerPanel = getEl('center-panel');
    const timerDisplayWrapper = getEl('timer-display-wrapper');

    if (!centerPanel || !timerDisplayWrapper) {
        overlay.style.visibility = 'hidden';
        return;
    }

    const usesCameraAnchor = wantsCameraBackground();
    if (usesCameraAnchor) {
        overlay.style.removeProperty('--timer-popup-overlay-font-size');
    } else {
        const timerFontSize = getComputedStyle(timerDisplayWrapper).fontSize;
        if (timerFontSize) {
            overlay.style.setProperty('--timer-popup-overlay-font-size', timerFontSize);
        }
    }

    const mobileManualAnchorEl = usesCameraAnchor ? null : getMobileManualTimePopupAnchorElement();
    if (mobileManualAnchorEl) {
        if (overlay.parentElement !== mobileManualAnchorEl) {
            mobileManualAnchorEl.appendChild(overlay);
        }
        overlay.style.position = 'absolute';
        overlay.style.setProperty('--timer-popup-overlay-left', '50%');
        overlay.style.setProperty('--timer-popup-overlay-top', '0px');
        overlay.style.removeProperty('visibility');
        return;
    }

    if (document.body && overlay.parentElement !== document.body) {
        document.body.appendChild(overlay);
    }
    overlay.style.removeProperty('position');

    const anchorRect = usesCameraAnchor
        ? (getLayoutRect(centerPanel) || centerPanel.getBoundingClientRect())
        : (getLayoutRect(timerDisplayWrapper) || timerDisplayWrapper.getBoundingClientRect());
    if (!anchorRect || (!anchorRect.width && !anchorRect.height)) {
        overlay.style.visibility = 'hidden';
        return;
    }

    overlay.style.removeProperty('visibility');

    const targetTransform = usesCameraAnchor
        ? ''
        : (resolveTimerLayoutTargets({ timerDisplayWrapper })?.timerTransform || '');
    const targetTranslate = getTransformTranslate(targetTransform);
    const anchorLeft = anchorRect.left + (anchorRect.width / 2);
    const anchorTop = usesCameraAnchor
        ? anchorRect.top + (anchorRect.height * 0.25)
        : anchorRect.top;

    if (Number.isFinite(anchorLeft)) {
        overlay.style.setProperty('--timer-popup-overlay-left', `${Math.round((anchorLeft + targetTranslate.x) * 10) / 10}px`);
    }
    if (Number.isFinite(anchorTop)) {
        overlay.style.setProperty('--timer-popup-overlay-top', `${Math.round((anchorTop + targetTranslate.y) * 10) / 10}px`);
    }
}

function syncCameraBackgroundTimerPlacement() {
    const centerSlot = getEl('center-panel-timer-slot');
    const cubeSlot = getEl('cube-camera-timer-slot');
    const graphSlot = getEl('graph-camera-timer-slot');
    const cubePanel = getEl('cube-panel');
    const graphPanel = getEl('graph-panel');
    if (!centerSlot || !cubeSlot || !graphSlot || !cubePanel || !graphPanel) return;

    const useCameraBackground = wantsCameraBackground();
    const useGraphTimerSlot = useCameraBackground && battleManager.isJoined();
    const targetSlot = useGraphTimerSlot
        ? graphSlot
        : (useCameraBackground ? cubeSlot : centerSlot);

    CAMERA_BACKGROUND_TIMER_NODE_IDS.forEach((id) => {
        const node = getEl(id);
        if (!node || node.parentElement === targetSlot) return;
        targetSlot.appendChild(node);
    });

    cubeSlot.hidden = targetSlot !== cubeSlot;
    graphSlot.hidden = targetSlot !== graphSlot;
    cubePanel.classList.toggle('camera-background-hosting-timer', targetSlot === cubeSlot);
    graphPanel.classList.toggle('camera-background-hosting-timer', targetSlot === graphSlot);
    document.body.classList.toggle('camera-background-active', useCameraBackground);
    syncRightPanelSecondaryContent();
    syncTimerPopupOverlayPlacement();
    syncBattleAuxButtons();
}

function syncCameraBackgroundSettingControls() {
    const row = getEl('setting-camera-background-row');
    const toggle = getEl('setting-camera-background');
    const status = getEl('setting-camera-background-status');
    if (!row || !toggle || !status) return;

    const eligible = isCameraBackgroundEligible();
    row.hidden = !eligible;
    row.style.display = eligible ? '' : 'none';
    toggle.checked = settings.get('cameraBackgroundEnabled') === true;
    toggle.disabled = !eligible;

    status.classList.toggle('is-error', Boolean(cameraBackgroundState.error));
    if (cameraBackgroundState.error) {
        status.textContent = cameraBackgroundState.error;
    } else if (cameraBackgroundState.pending) {
        status.textContent = 'Requesting camera access...';
    } else if (shouldShowCameraBackgroundToggleButton() && isCameraBackgroundSuspended()) {
        status.textContent = 'Camera background is enabled, live feed temporarily hidden.';
    } else if (document.body.classList.contains('camera-background-live')) {
        status.textContent = 'Live camera feed is active.';
    } else {
        status.textContent = 'Show a live camera feed behind the timer layout.';
    }

    syncSettingsRowSeparators();
}

function syncCameraBackgroundToggleButtonState() {
    const btn = getEl('btn-camera-background-toggle');
    const icon = getEl('icon-camera-background-toggle');
    if (!btn || !icon) return;

    const shouldShow = shouldShowCameraBackgroundToggleButton();
    document.body.classList.toggle('camera-background-toggle-visible', shouldShow);
    btn.hidden = !shouldShow;
    if (!shouldShow) {
        if (activeShortcutTooltipTarget === btn) hideShortcutTooltip();
        return;
    }

    const isActive = wantsCameraBackground();
    const label = isActive ? 'Turn camera background off' : 'Turn camera background on';

    btn.classList.toggle('is-active', isActive);
    btn.setAttribute('aria-label', label);
    btn.setAttribute('title', label);
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    registerShortcutTooltip(btn, null, 'bottom', label);

    icon.classList.toggle('icon-mask-camera-video', isActive);
    icon.classList.toggle('icon-mask-camera-video-off', !isActive);
}

function getCameraBackgroundDisplayLayoutKey(displayText) {
    return String(displayText || '').replace(/\d/g, '0');
}

function onTimerDisplayChange({ displayText } = {}) {
    if (!document.body.classList.contains('camera-background-active')) return;

    const nextLayoutKey = getCameraBackgroundDisplayLayoutKey(displayText);
    if (nextLayoutKey === cameraBackgroundState.displayLayoutKey) return;

    cameraBackgroundState.displayLayoutKey = nextLayoutKey;
    scheduleViewportLayoutSync();
}

async function syncCameraBackgroundMode() {
    syncCameraBackgroundTimerPlacement();
    syncCameraBackgroundSettingControls();
    syncCameraBackgroundToggleButtonState();

    if (!wantsCameraBackground()) {
        stopCameraBackgroundStream({ preserveError: Boolean(cameraBackgroundState.error) });
        syncCameraBackgroundSettingControls();
        syncCameraBackgroundToggleButtonState();
        scheduleViewportLayoutSync();
        return;
    }

    const videoEl = getCameraBackgroundVideoEl();
    if (!videoEl || !navigator.mediaDevices?.getUserMedia) {
        cameraBackgroundState.error = 'Camera background is not supported in this browser.';
        syncCameraBackgroundSettingControls();
        syncCameraBackgroundToggleButtonState();
        if (settings.get('cameraBackgroundEnabled') === true) {
            settings.set('cameraBackgroundEnabled', false);
            setCameraBackgroundSuspended(false);
        }
        return;
    }

    if (cameraBackgroundState.stream) {
        videoEl.srcObject = cameraBackgroundState.stream;
        videoEl.hidden = false;
        document.body.classList.add('camera-background-live');
        syncCameraBackgroundSettingControls();
        syncCameraBackgroundToggleButtonState();
        scheduleViewportLayoutSync();
        return;
    }

    cameraBackgroundState.pending = true;
    cameraBackgroundState.error = '';
    syncCameraBackgroundSettingControls();
    syncCameraBackgroundToggleButtonState();
    const requestTaskId = ++cameraBackgroundState.taskId;

    try {
        const stream = await navigator.mediaDevices.getUserMedia(CAMERA_BACKGROUND_CONSTRAINTS);
        if (requestTaskId !== cameraBackgroundState.taskId || !wantsCameraBackground()) {
            stopMediaStreamTracks(stream);
            return;
        }

        cameraBackgroundState.stream = stream;
        cameraBackgroundState.pending = false;
        videoEl.srcObject = stream;
        videoEl.hidden = false;
        document.body.classList.add('camera-background-live');
        try {
            await videoEl.play();
        } catch {
            // Browsers may reject autoplay until the first frame is ready; srcObject is enough.
        }
    } catch (error) {
        if (requestTaskId !== cameraBackgroundState.taskId) return;

        cameraBackgroundState.pending = false;
        cameraBackgroundState.error = describeCameraBackgroundError(error);
        stopCameraBackgroundStream({ preserveError: true });
        syncCameraBackgroundSettingControls();
        syncCameraBackgroundToggleButtonState();
        if (settings.get('cameraBackgroundEnabled') === true) {
            settings.set('cameraBackgroundEnabled', false);
            setCameraBackgroundSuspended(false);
        }
        return;
    }

    syncCameraBackgroundTimerPlacement();
    syncCameraBackgroundSettingControls();
    syncCameraBackgroundToggleButtonState();
    cameraBackgroundState.displayLayoutKey = getCameraBackgroundDisplayLayoutKey(getEl('timer-display')?.textContent);
    scheduleViewportLayoutSync();
}

function isMobileTimerPanelActive() {
    return mobileViewportQuery.matches && document.body.dataset.mobilePanel === 'timer';
}

function isQuickActionsSwipeOpenState(state) {
    return state === 'idle'
        || state === 'stopped';
}

function isPersistentTypingEntryModeEnabled() {
    return isTypingTimeEntryMode(getSelectedTimeEntryMode());
}

function isManualTimeEntryActive() {
    return quickActionsState.manualEntryActive;
}

function isManualTimeInputFocused() {
    const hiddenInput = getEl('manual-time-hidden-input');
    return Boolean(hiddenInput) && document.activeElement === hiddenInput;
}

function syncManualTimeInputFocusState() {
    document.body.classList.toggle('manual-time-input-focused', isManualTimeInputFocused());
}

function sanitizeManualDigits(value) {
    return String(value ?? '').replace(/\D/g, '').slice(0, 7);
}

function setManualTimeInputCaretToEnd(input = getEl('manual-time-hidden-input')) {
    if (!input || typeof input.setSelectionRange !== 'function') return;
    const len = input.value.length;
    if (input.selectionStart === len && input.selectionEnd === len) return;
    input.setSelectionRange(len, len);
}

function setManualTimeDigits(nextDigits) {
    quickActionsState.manualDigits = sanitizeManualDigits(nextDigits);
    updateManualTimeEntryUI();
}

function appendManualTimeDigits(value) {
    const digits = sanitizeManualDigits(value);
    if (!digits) {
        updateManualTimeEntryUI();
        return false;
    }

    setManualTimeDigits(`${quickActionsState.manualDigits}${digits}`);
    return true;
}

function getManualTimeInputEventText(event) {
    return event.data ?? event.dataTransfer?.getData?.('text') ?? '';
}

function preventManualTimeInputEvent(event) {
    if (!event.cancelable) return false;
    event.preventDefault();
    return event.defaultPrevented;
}

function removeManualTimeDigitsFromEnd(count = 1) {
    const removeCount = Math.max(1, count);
    setManualTimeDigits(quickActionsState.manualDigits.slice(0, -removeCount));
}

function getInsertedManualDigits(previousDigits, nextDigits) {
    const previous = sanitizeManualDigits(previousDigits);
    const next = sanitizeManualDigits(nextDigits);
    let start = 0;

    while (start < previous.length && start < next.length && previous[start] === next[start]) {
        start += 1;
    }

    let previousEnd = previous.length - 1;
    let nextEnd = next.length - 1;
    while (previousEnd >= start && nextEnd >= start && previous[previousEnd] === next[nextEnd]) {
        previousEnd -= 1;
        nextEnd -= 1;
    }

    return next.slice(start, nextEnd + 1);
}

function getManualTimeParts(digits) {
    const sanitized = sanitizeManualDigits(digits);
    const fractionSource = sanitized.slice(-2);
    const fractionText = fractionSource.padStart(2, '0') || '00';

    if (sanitized.length > 6) {
        const hourSource = sanitized.slice(0, -6);
        const minuteSource = sanitized.slice(-6, -4);
        const secondSource = sanitized.slice(-4, -2);

        return {
            sanitized,
            hasHours: true,
            hasMinutes: true,
            hourText: hourSource,
            minuteText: minuteSource,
            secondText: secondSource,
            fractionText,
            hourTypedCount: hourSource.length,
            minuteTypedCount: minuteSource.length,
            secondTypedCount: secondSource.length,
            fractionTypedCount: fractionSource.length,
        };
    }

    if (sanitized.length > 4) {
        const minuteSource = sanitized.slice(0, -4);
        const secondSource = sanitized.slice(-4, -2);

        return {
            sanitized,
            hasHours: false,
            hasMinutes: true,
            minuteText: minuteSource,
            secondText: secondSource,
            fractionText,
            minuteTypedCount: minuteSource.length,
            secondTypedCount: secondSource.length,
            fractionTypedCount: fractionSource.length,
        };
    }

    const integerSource = sanitized.slice(0, -2);

    return {
        sanitized,
        hasHours: false,
        hasMinutes: false,
        integerText: integerSource || '0',
        fractionText,
        integerTypedCount: integerSource.length,
        fractionTypedCount: fractionSource.length,
    };
}

function getManualElapsedMs(digits) {
    const sanitized = sanitizeManualDigits(digits);
    if (!sanitized) return 0;
    if (sanitized.length <= 4) return Number(sanitized) * 10;
    if (sanitized.length <= 6) {
        const minutes = Number(sanitized.slice(0, -4));
        const seconds = Number(sanitized.slice(-4, -2));
        const centiseconds = Number(sanitized.slice(-2));

        return (minutes * 60 * 1000) + (seconds * 1000) + (centiseconds * 10);
    }

    const hours = Number(sanitized.slice(0, -6));
    const minutes = Number(sanitized.slice(-6, -4));
    const seconds = Number(sanitized.slice(-4, -2));
    const centiseconds = Number(sanitized.slice(-2));

    return (hours * 60 * 60 * 1000)
        + (minutes * 60 * 1000)
        + (seconds * 1000)
        + (centiseconds * 10);
}

function formatManualTimeDigits(digits) {
    const parts = getManualTimeParts(digits);

    if (parts.hasHours) {
        return `${parts.hourText}:${parts.minuteText}:${parts.secondText}.${parts.fractionText}`;
    }

    if (parts.hasMinutes) {
        return `${parts.minuteText}:${parts.secondText}.${parts.fractionText}`;
    }

    return `${parts.integerText}.${parts.fractionText}`;
}

function renderManualTimeMarkup(digits) {
    const parts = getManualTimeParts(digits);
    const fractionTypedStart = Math.max(0, parts.fractionText.length - parts.fractionTypedCount);
    const fractionMarkup = Array.from(parts.fractionText, (char, index) => (
        `<span class="manual-time-char${index >= fractionTypedStart ? ' is-typed' : ''}">${char}</span>`
    )).join('');

    if (parts.hasHours) {
        const hourMarkup = Array.from(parts.hourText, (char) => (
            '<span class="manual-time-char is-typed">' + char + '</span>'
        )).join('');
        const firstColonMarkup = '<span class="manual-time-char is-typed">:</span>';
        const minuteMarkup = Array.from(parts.minuteText, (char) => (
            '<span class="manual-time-char is-typed">' + char + '</span>'
        )).join('');
        const secondColonMarkup = '<span class="manual-time-char is-typed">:</span>';
        const secondMarkup = Array.from(parts.secondText, (char) => (
            '<span class="manual-time-char is-typed">' + char + '</span>'
        )).join('');
        const dotMarkup = '<span class="manual-time-char is-typed">.</span>';

        return `${hourMarkup}${firstColonMarkup}${minuteMarkup}${secondColonMarkup}${secondMarkup}${dotMarkup}${fractionMarkup}`;
    }

    if (parts.hasMinutes) {
        const minuteMarkup = Array.from(parts.minuteText, (char) => (
            '<span class="manual-time-char is-typed">' + char + '</span>'
        )).join('');
        const colonMarkup = '<span class="manual-time-char is-typed">:</span>';
        const secondMarkup = Array.from(parts.secondText, (char) => (
            '<span class="manual-time-char is-typed">' + char + '</span>'
        )).join('');
        const dotMarkup = '<span class="manual-time-char is-typed">.</span>';

        return `${minuteMarkup}${colonMarkup}${secondMarkup}${dotMarkup}${fractionMarkup}`;
    }

    const integerTypedStart = Math.max(0, parts.integerText.length - parts.integerTypedCount);
    const integerMarkup = Array.from(parts.integerText, (char, index) => (
        `<span class="manual-time-char${index >= integerTypedStart ? ' is-typed' : ''}">${char}</span>`
    )).join('');
    const dotIsTyped = parts.integerTypedCount > 0 && parts.fractionTypedCount > 0;
    const dotMarkup = `<span class="manual-time-char${dotIsTyped ? ' is-typed' : ''}">.</span>`;

    return `${integerMarkup}${dotMarkup}${fractionMarkup}`;
}

function getLastSessionSolve() {
    const session = sessionManager.getActiveSession();
    if (!session || session.solves.length === 0) return null;
    return session.solves[session.solves.length - 1];
}

function promptForSolveComment(solve, title = 'Comment on last solve') {
    if (!solve) return Promise.resolve();

    return customPrompt('', solve.comment || '', 1000, title, 'Type a comment and press Enter...').then(comment => {
        if (comment !== null && comment !== (solve.comment || '')) {
            sessionManager.setSolveComment(solve.id, comment);
        }
    });
}

function toggleLastSolvePenaltyFromMainTimerShortcut(penalty) {
    const session = sessionManager.getActiveSession();
    if (!session || session.solves.length === 0) return;

    const lastSolve = session.solves[session.solves.length - 1];
    const solveNumber = session.solves.length;

    const previousPenalty = lastSolve.penalty;
    const updatedSolve = sessionManager.togglePenalty(lastSolve.id, penalty);
    if (!updatedSolve) return;

    if (mobileViewportQuery.matches) return;

    if (updatedSolve.penalty === penalty) {
        showPenaltyShortcutAlert('applied', penalty, solveNumber);
        return;
    }

    if (previousPenalty === penalty && updatedSolve.penalty == null) {
        showPenaltyShortcutAlert('cleared', null, solveNumber);
    }
}

function syncBattlePenalty(roundId, penalty) {
    if (roundId == null) return;
    void battleManager.updatePenalty(roundId, penalty);
}

function ensurePanelExpanded(panelId) {
    const panel = getEl(panelId);
    const body = panel?.querySelector('.collapsible-body');
    const header = panel?.querySelector('.panel-header');
    if (!panel?.classList.contains('collapsed')) return;

    if (panel.id === 'graph-panel' && mobileViewportQuery.matches && body) {
        panel.classList.remove('collapsed');
        body.style.maxHeight = 'none';
        settings.set('graphCollapsed', false);
        return;
    }

    if (header) {
        header.click();
    }
}

function hideMobileScrambleActions() {
    getEl('scramble-container')?.classList.remove('scramble-actions-visible');
}

function getSessionSelects() {
    return Array.from(document.querySelectorAll('#session-select, #mobile-session-select'));
}

function getLayoutRect(el) {
    if (!el) return null;

    const width = el.offsetWidth;
    const height = el.offsetHeight;
    if (!width && !height) return el.getBoundingClientRect();

    let left = 0;
    let top = 0;
    let node = el;
    while (node) {
        left += node.offsetLeft || 0;
        top += node.offsetTop || 0;
        node = node.offsetParent;
    }

    left -= window.scrollX;
    top -= window.scrollY;

    return {
        left,
        top,
        width,
        height,
        right: left + width,
        bottom: top + height,
    };
}

function combineLayoutRects(...rects) {
    const validRects = rects.filter(Boolean);
    if (!validRects.length) return null;

    const left = Math.min(...validRects.map((rect) => rect.left));
    const top = Math.min(...validRects.map((rect) => rect.top));
    const right = Math.max(...validRects.map((rect) => rect.right));
    const bottom = Math.max(...validRects.map((rect) => rect.bottom));

    return {
        left,
        top,
        width: right - left,
        height: bottom - top,
        right,
        bottom,
    };
}

function getProjectedMobileTimerTop() {
    if (!mobileViewportQuery.matches || document.body.dataset.mobilePanel !== 'timer') return null;

    const timerDisplayWrapper = getEl('timer-display-wrapper');
    const timerDisplay = getEl('timer-display');
    const timerAnchor = timerDisplay || timerDisplayWrapper;
    const timerRect = getLayoutRect(timerAnchor);
    const timerVisualRect = timerDisplay?.getBoundingClientRect()
        || timerDisplayWrapper?.getBoundingClientRect();

    if (!timerRect?.height) return timerVisualRect?.top ?? null;

    const state = timer.getState();
    const isZen = document.body.classList.contains('zen');
    const centerTimerEnabled = settings.get('centerTimer');
    const shouldFocusTimer = state === 'running' || state === 'ready' || isInspectionState(state);
    const shouldApplyMobileTimerPositioning = centerTimerEnabled || isZen;
    const shouldViewportCenterTimer = shouldFocusTimer && (centerTimerEnabled || isZen);
    const shouldPositionIdleMobileTimer = shouldApplyMobileTimerPositioning && !shouldFocusTimer;
    let targetTimerCenterY = null;
    let sourcePositioningRect = timerRect;

    if (shouldViewportCenterTimer) {
        targetTimerCenterY = window.innerHeight / 2;
    } else if (!shouldPositionIdleMobileTimer) {
        return timerVisualRect?.top ?? timerRect.top;
    } else if (isZen) {
        targetTimerCenterY = window.innerHeight / 2;
    } else {
        const rightPanelRect = getEl('right-panel')?.getBoundingClientRect();
        const zenRect = getEl('btn-zen')?.getBoundingClientRect();
        const scrambleRect = getMobileScrambleTextLayoutRect();
        const quickActions = getEl('timer-quick-actions');
        const quickActionsRect = quickActions && !quickActions.hidden
            ? getLayoutRect(quickActions)
            : null;
        const duetRect = combineLayoutRects(timerRect, quickActionsRect);
        const freeBottom = rightPanelRect?.top ?? window.innerHeight;
        sourcePositioningRect = duetRect || timerRect;

        const zenCenterY = zenRect ? zenRect.top + (zenRect.height / 2) : 0;
        const preservedScrambleCenterY = scrambleRect
            ? ((3 * zenCenterY) + (freeBottom - 12)) / 4
            : zenCenterY;
        const scrambleBottom = scrambleRect
            ? preservedScrambleCenterY + (scrambleRect.height / 2)
            : zenCenterY;
        targetTimerCenterY = (scrambleBottom + freeBottom) / 2;
    }

    // Mirror the real mobile timer transform so scramble fitting uses the timer display's
    // actual projected top edge, not the taller timer-plus-actions block.
    if (shortMobileLandscapeQuery.matches && (state === 'idle' || state === 'stopped' || state === 'holding')) {
        targetTimerCenterY += 30;
    }

    const sourceCenterY = sourcePositioningRect.top + (sourcePositioningRect.height / 2);
    const offsetY = targetTimerCenterY - sourceCenterY;
    return timerRect.top + offsetY;
}

function getMobileScrambleTextLayoutRect() {
    const scrambleText = getEl('scramble-text');
    const scrambleTextWrapper = getEl('scramble-text-wrapper');
    return getLayoutRect(scrambleText && scrambleText.style.display !== 'none'
        ? scrambleText
        : scrambleTextWrapper);
}

function resetMobileScrambleLayoutFreeze({ clearSnapshot = false } = {}) {
    mobileScrambleFreezeState.locked = false;

    if (!clearSnapshot) return;

    mobileScrambleFreezeState.hasSnapshot = false;
    mobileScrambleFreezeState.transform = '';
    mobileScrambleFreezeState.fontSize = '';
    mobileScrambleFreezeState.maxWidth = '';
    mobileScrambleFreezeState.whiteSpace = '';
}

function lockMobileScrambleLayoutFreeze() {
    if (!mobileScrambleFreezeState.hasSnapshot) return;
    mobileScrambleFreezeState.locked = true;
}

function shouldApplyFrozenMobileScrambleLayout() {
    return mobileViewportQuery.matches
        && document.body.dataset.mobilePanel === 'timer'
        && mobileScrambleFreezeState.locked
        && mobileScrambleFreezeState.hasSnapshot;
}

function applyFrozenMobileScrambleTextLayout() {
    const scrambleText = getEl('scramble-text');
    if (!scrambleText || !mobileScrambleFreezeState.hasSnapshot) return false;

    scrambleText.style.fontSize = mobileScrambleFreezeState.fontSize;

    if (mobileScrambleFreezeState.maxWidth) {
        scrambleText.style.maxWidth = mobileScrambleFreezeState.maxWidth;
    } else {
        scrambleText.style.removeProperty('max-width');
    }

    if (mobileScrambleFreezeState.whiteSpace) {
        scrambleText.style.whiteSpace = mobileScrambleFreezeState.whiteSpace;
    } else {
        scrambleText.style.removeProperty('white-space');
    }

    return true;
}

function captureMobileScrambleLayoutSnapshot() {
    const scrambleContainer = getEl('scramble-container');
    const scrambleText = getEl('scramble-text');
    if (!scrambleContainer || !scrambleText) return;

    mobileScrambleFreezeState.transform = scrambleContainer.style.transform || '';
    mobileScrambleFreezeState.fontSize = scrambleText.style.fontSize || '';
    mobileScrambleFreezeState.maxWidth = scrambleText.style.maxWidth || '';
    mobileScrambleFreezeState.whiteSpace = scrambleText.style.whiteSpace || '';
    mobileScrambleFreezeState.hasSnapshot = true;
}

function getMobileScrambleVerticalBounds() {
    const scrambleText = getEl('scramble-text');
    const topRowRect = getEl('scramble-top-row')?.getBoundingClientRect();
    const rightPanelRect = getEl('right-panel')?.getBoundingClientRect();
    const isLandscapeMegaminx = mobileLandscapeQuery.matches
        && scrambleText?.dataset.scrambleLayout === 'megaminx-rows';
    const topGap = isLandscapeMegaminx ? -6 : 8;
    const timerGap = 8;
    const panelGap = 12;
    const projectedTimerTop = getProjectedMobileTimerTop();
    const currentTimerTop = getEl('timer-display')?.getBoundingClientRect()?.top
        ?? getEl('timer-display-wrapper')?.getBoundingClientRect()?.top
        ?? null;
    const timerTop = [projectedTimerTop, currentTimerTop]
        .filter((value) => Number.isFinite(value))
        .reduce((smallest, value) => Math.min(smallest, value), Number.POSITIVE_INFINITY);
    const topLimit = (topRowRect?.bottom ?? 0) + topGap;
    let bottomLimit = (rightPanelRect?.top ?? window.innerHeight) - panelGap;

    if (Number.isFinite(timerTop)) {
        bottomLimit = Math.min(bottomLimit, timerTop - timerGap);
    }

    return {
        topLimit,
        bottomLimit,
        availableHeight: bottomLimit - topLimit,
    };
}

function updateManualTimeEntryUI() {
    const hiddenInput = getEl('manual-time-hidden-input');
    const formattedEl = getEl('manual-time-formatted');
    const submitBtn = getEl('manual-time-submit');
    const parts = getManualTimeParts(quickActionsState.manualDigits);
    const hasValue = Number(quickActionsState.manualDigits || 0) > 0;
    const submitBlocked = Boolean(battleManager.getStartBlockReason());

    if (hiddenInput && hiddenInput.value !== quickActionsState.manualDigits) {
        hiddenInput.value = quickActionsState.manualDigits;
    }
    if (hiddenInput && document.activeElement === hiddenInput) {
        setManualTimeInputCaretToEnd(hiddenInput);
    }
    if (formattedEl) formattedEl.innerHTML = renderManualTimeMarkup(quickActionsState.manualDigits);
    if (submitBtn) submitBtn.disabled = !hasValue || submitBlocked;
    document.body.classList.toggle('manual-time-has-hours', parts.hasHours);
    scheduleViewportLayoutSync();
}

function updateQuickActionButtons() {
    const lastSolve = getLastSessionSolve();
    const plus2Btn = getEl('timer-action-plus2');
    const dnfBtn = getEl('timer-action-dnf');
    const deleteBtn = getEl('timer-action-delete');
    const commentBtn = getEl('timer-action-comment');
    if (plus2Btn) {
        plus2Btn.disabled = !lastSolve;
        plus2Btn.classList.toggle('is-active', lastSolve?.penalty === '+2');
    }

    if (dnfBtn) {
        dnfBtn.disabled = !lastSolve;
        dnfBtn.classList.toggle('is-active', lastSolve?.penalty === 'DNF');
    }

    if (deleteBtn) {
        deleteBtn.disabled = !lastSolve;
        deleteBtn.classList.remove('is-active');
    }

    if (commentBtn) {
        commentBtn.disabled = !lastSolve;
        commentBtn.classList.toggle('is-active', Boolean(lastSolve?.comment?.trim()));
    }
}

function syncQuickActionsUI() {
    const quickActionsEl = getEl('timer-quick-actions');
    if (!quickActionsEl) return;

    const shouldReserveMobileQuickActionsSpace = isMobileTimerPanelActive();
    const shouldShow = quickActionsState.visible
        && coarsePointerQuery.matches
        && shouldReserveMobileQuickActionsSpace
        && (!quickActionsState.manualEntryActive || isPersistentTypingEntryModeEnabled());
    quickActionsEl.hidden = !shouldReserveMobileQuickActionsSpace;
    quickActionsEl.classList.toggle('is-visible', shouldShow);
    quickActionsEl.setAttribute('aria-hidden', shouldShow ? 'false' : 'true');
    document.body.classList.toggle('timer-quick-actions-visible', shouldShow);
    updateQuickActionButtons();
    scheduleViewportLayoutSync();
}

function setQuickActionsVisible(visible, { pinned = quickActionsState.pinned } = {}) {
    quickActionsState.visible = Boolean(visible);
    quickActionsState.pinned = quickActionsState.visible ? Boolean(pinned) : false;
    if (!quickActionsState.visible) quickActionsState.swipeVisibilityOverride = false;
    syncQuickActionsUI();
}

function syncManualTimeInputMode() {
    const hiddenInput = getEl('manual-time-hidden-input');
    if (!hiddenInput) return;
    hiddenInput.tabIndex = isPersistentTypingEntryModeEnabled() ? -1 : 0;
    syncManualTimeInputFocusState();
}

function focusManualTimeInput() {
    const hiddenInput = getEl('manual-time-hidden-input');
    if (!hiddenInput) return;
    hiddenInput.focus({ preventScroll: true });
    setManualTimeInputCaretToEnd(hiddenInput);
    syncManualTimeInputFocusState();
}

function blurManualTimeInput() {
    const hiddenInput = getEl('manual-time-hidden-input');
    if (!hiddenInput) return;
    if (document.activeElement === hiddenInput) hiddenInput.blur();
    syncManualTimeInputFocusState();
}

function openManualTimeEntry({ initialDigits = '', focusStrategy = 'deferred' } = {}) {
    if (timer.getState() !== 'idle' && timer.getState() !== 'stopped') return;

    const manualEntryEl = getEl('manual-time-entry');
    if (!manualEntryEl) return;

    const shouldManageHistory = !isPersistentTypingEntryModeEnabled();

    if (!quickActionsState.manualEntryActive && shouldManageHistory) {
        pushHistoryState();
    }

    if (!quickActionsState.manualEntryActive) {
        quickActionsState.restoreVisibleAfterManual = quickActionsState.visible;
        quickActionsState.restorePinnedAfterManual = quickActionsState.pinned;
    }

    quickActionsState.manualEntryActive = true;
    quickActionsState.manualEntryHistoryManaged = shouldManageHistory;
    quickActionsState.manualDigits = sanitizeManualDigits(initialDigits || quickActionsState.manualDigits);
    manualEntryEl.hidden = false;
    document.body.classList.add('manual-time-entry-active');
    syncManualTimeInputMode();
    updateManualTimeEntryUI();
    syncQuickActionsUI();
    syncManualTimeInputFocusState();

    if (focusStrategy === 'immediate') {
        focusManualTimeInput();
        return;
    }

    if (focusStrategy === 'none') return;

    window.requestAnimationFrame(() => {
        if (!isManualTimeInputFocused()) focusManualTimeInput();
    });
}

function closeManualTimeEntry({ restoreQuickActions = quickActionsState.restoreVisibleAfterManual, pinned = quickActionsState.restorePinnedAfterManual, resetDigits = true, isPopState = false } = {}) {
    if (!isPopState && quickActionsState.manualEntryHistoryManaged) {
        backToDismiss();
    }

    const manualEntryEl = getEl('manual-time-entry');
    const hiddenInput = getEl('manual-time-hidden-input');

    quickActionsState.manualEntryActive = false;
    quickActionsState.manualEntryHistoryManaged = false;
    document.body.classList.remove('manual-time-entry-active');
    document.body.classList.remove('manual-time-has-hours');

    if (manualEntryEl) manualEntryEl.hidden = true;
    if (hiddenInput && document.activeElement === hiddenInput) hiddenInput.blur();

    if (resetDigits) quickActionsState.manualDigits = '';
    syncManualTimeInputMode();
    syncManualTimeInputFocusState();
    updateManualTimeEntryUI();

    if (restoreQuickActions && isMobileTimerPanelActive()) {
        setQuickActionsVisible(true, { pinned });
    } else {
        setQuickActionsVisible(false);
    }
}

function syncPersistentManualEntryMode() {
    syncManualTimeInputMode();

    if (isPersistentTypingEntryModeEnabled()) {
        openManualTimeEntry({
            focusStrategy: (!mobileViewportQuery.matches || isMobileTimerPanelActive()) ? 'deferred' : 'none',
        });
        return;
    }

    // Close the persistent typing UI immediately when typing mode is turned off,
    // but keep mobile quick-action manual entry flows intact.
    if (quickActionsState.manualEntryActive && !quickActionsState.manualEntryHistoryManaged) {
        closeManualTimeEntry({ restoreQuickActions: false });
    }
}

async function commitSolve(elapsed, penalty = null, { isManual = false, phaseSplits = [], phaseCount = 1 } = {}) {
    syncStatsCacheWithFilteredSolves();
    const previousStats = {
        best: {
            time: statsCache.getBestTime(),
        },
    };
    _skipSolveAddedRefresh = true;
    const trainerCase = getCurrentTrainerCase();
    const solve = sessionManager.addSolve(elapsed, currentScramble, isManual, penalty, {
        phaseSplits,
        phaseCount,
        trainerCase,
        scrambleType: getCurrentScrambleType(),
    });
    _skipSolveAddedRefresh = false;
    if (!Array.isArray(phaseSplits) || phaseSplits.length < 2) {
        renderPhaseSplitDisplay([]);
    }
    if (battleManager.isJoined()) {
        try {
            if (battleManager.stageLocalSolve(solve)) {
                const uploaded = await flushPendingBattleSolveUpload({ throwOnFailure: true });
                if (!uploaded) {
                    battleDeferredSolveUiPreviousStats = previousStats;
                    if (!battleManager.hasPendingSolveUpload()) {
                        void finalizeDeferredBattleSolveUiRefresh();
                    }
                    return;
                }
            }
        } catch (error) {
            console.error('Failed to submit battle solve:', error);
            battleDeferredSolveUiPreviousStats = previousStats;
            if (!battleManager.hasPendingSolveUpload()) {
                void finalizeDeferredBattleSolveUiRefresh();
            }
            return;
        }
    }
    statsCache.append(solve, sessionManager.getStatsMutationGeneration());
    const nextScramblePromise = loadNewScramble();
    syncStatsCacheWithFilteredSolves();
    const currentStats = statsCache.getStats();
    maybeShowNewBestAlert(previousStats, currentStats);
    refreshUI();
    await nextScramblePromise;
}

async function submitManualTimeEntry({ closeEntry = false } = {}) {
    const digits = quickActionsState.manualDigits;
    const blockReason = battleManager.getStartBlockReason();
    if (Number(digits || 0) <= 0) return;
    if (blockReason) {
        if (battleManager.isJoined()) {
            renderBattleUi({
                ...battleManager.getState(),
                connectionState: 'error',
                connectionMessage: String(blockReason),
            });
        }
        updateManualTimeEntryUI();
        return;
    }

    if (isPersistentTypingEntryModeEnabled()) {
        const elapsed = getManualElapsedMs(digits);
        quickActionsState.manualDigits = '';
        updateManualTimeEntryUI();
        await commitSolve(elapsed, null, { isManual: true });
        return;
    }

    if (closeEntry) {
        closeManualTimeEntry({
            restoreQuickActions: isMobileTimerPanelActive(),
            pinned: true,
        });
    } else {
        // Keep open and clear digits for rapid entry
        quickActionsState.manualDigits = '';
        updateManualTimeEntryUI();
    }

    await commitSolve(getManualElapsedMs(digits), null, { isManual: true });

    if (isMobileTimerPanelActive() && closeEntry) {
        setQuickActionsVisible(true, { pinned: true });
    }
}

function handleManualTimeEntryEnter() {
    const now = performance.now();
    if (now < quickActionsState.manualEnterGuardUntil) return;
    quickActionsState.manualEnterGuardUntil = now + 200;

    if (quickActionsState.manualDigits) {
        void submitManualTimeEntry({ closeEntry: false });
        return;
    }

    if (!isPersistentTypingEntryModeEnabled()) return;

    void loadNextScramble({ preserveManualTimeFocus: true });
}

function applyCachedTransform(el, stateKey, transform) {
    const normalizedTransform = transform || '';
    if (!el || viewportLayoutState[stateKey] === normalizedTransform) return;
    el.style.transform = normalizedTransform;
    viewportLayoutState[stateKey] = normalizedTransform;
}

function applyCachedRootStyle(stateKey, propertyName, value) {
    const root = document.documentElement;
    const normalizedValue = value || '';
    if (!root || viewportLayoutState[stateKey] === normalizedValue) return;
    if (normalizedValue) {
        root.style.setProperty(propertyName, normalizedValue);
    } else {
        root.style.removeProperty(propertyName);
    }
    viewportLayoutState[stateKey] = normalizedValue;
}

function syncCameraBackgroundPanelWidth() {
    const isDesktopCameraLayout = !mobileViewportQuery.matches && document.body.classList.contains('camera-background-active');
    if (!isDesktopCameraLayout) {
        applyCachedRootStyle('cameraPanelWidth', '--camera-panel-width', '');
        return;
    }

    const cubeSlot = getEl('cube-camera-timer-slot');
    const graphSlot = getEl('graph-camera-timer-slot');
    const timerDisplay = getEl('timer-display');
    const timerDisplayWrapper = getEl('timer-display-wrapper');
    const timerInfo = getEl('timer-info');
    const manualEntry = getEl('manual-time-entry');
    const manualEntryDisplay = getEl('manual-time-entry-display');
    const manualFormatted = getEl('manual-time-formatted');
    const activeTimerSlot = graphSlot && !graphSlot.hidden ? graphSlot : cubeSlot;
    if (!activeTimerSlot || !timerDisplayWrapper) {
        applyCachedRootStyle('cameraPanelWidth', '--camera-panel-width', '');
        return;
    }

    const rootStyles = getComputedStyle(document.documentElement);
    const slotStyles = getComputedStyle(activeTimerSlot);
    const defaultPanelWidth = parseFloat(rootStyles.getPropertyValue('--right-panel-width')) || 300;
    const paddingLeft = parseFloat(slotStyles.paddingLeft) || 0;
    const paddingRight = parseFloat(slotStyles.paddingRight) || 0;
    const horizontalPadding = paddingLeft + paddingRight;
    const isDesktopTypingEntryActive = document.body.classList.contains('typing-entry-mode')
        && document.body.classList.contains('manual-time-entry-active');
    const manualEntryWidth = Math.max(
        Math.ceil(manualEntry?.scrollWidth || 0),
        Math.ceil(manualEntry?.getBoundingClientRect?.().width || 0),
        Math.ceil(manualEntryDisplay?.scrollWidth || 0),
        Math.ceil(manualEntryDisplay?.getBoundingClientRect?.().width || 0) + 18,
        Math.ceil(manualFormatted?.scrollWidth || 0),
        Math.ceil(manualFormatted?.getBoundingClientRect?.().width || 0),
    );
    const timerDisplayWidth = isDesktopTypingEntryActive
        ? 0
        : Math.max(
            Math.ceil(timerDisplay?.scrollWidth || 0),
            Math.ceil(timerDisplay?.getBoundingClientRect?.().width || 0),
            Math.ceil(timerDisplayWrapper.scrollWidth || timerDisplayWrapper.getBoundingClientRect().width || 0),
        );
    const contentWidth = Math.max(
        timerDisplayWidth,
        Math.ceil(timerInfo?.scrollWidth || 0),
        manualEntryWidth,
    );
    const targetWidth = Math.max(defaultPanelWidth, Math.ceil(contentWidth + horizontalPadding + 2));
    applyCachedRootStyle('cameraPanelWidth', '--camera-panel-width', `${targetWidth}px`);
}

function getViewportLayoutModeKey() {
    if (!mobileViewportQuery.matches) return 'desktop';
    return mobileLandscapeQuery.matches ? 'mobile-landscape' : 'mobile-portrait';
}

function syncViewportLayoutModeState() {
    const nextModeKey = getViewportLayoutModeKey();
    const previousModeKey = viewportLayoutState.modeKey;

    viewportLayoutState.modeKey = nextModeKey;

    if (previousModeKey == null || previousModeKey === nextModeKey) return;

    resetMobileScrambleLayoutFreeze({ clearSnapshot: true });
}

function scheduleViewportLayoutSync() {
    if (viewportLayoutFrame != null) return;
    viewportLayoutFrame = window.requestAnimationFrame(() => {
        viewportLayoutFrame = null;
        syncViewportLayout();
        syncPhaseSplitDisplayPosition();
        syncTimerPopupOverlayPosition();
    });
}

function isDesktopScrambleWidthTransitionProperty(propertyName) {
    return propertyName === 'width' || propertyName === 'max-width';
}

function queueDesktopScrambleTransitionSync() {
    if (desktopScrambleTransitionSyncFrame != null) return;

    desktopScrambleTransitionSyncFrame = window.requestAnimationFrame(() => {
        desktopScrambleTransitionSyncFrame = null;
        if (!mobileViewportQuery.matches) {
            syncDesktopLargeScrambleTextFit();
        }

        if (desktopScrambleTransitionProperties.size > 0) {
            queueDesktopScrambleTransitionSync();
        }
    });
}

function startDesktopScrambleTransitionSync(propertyName) {
    if (!isDesktopScrambleWidthTransitionProperty(propertyName)) return;
    desktopScrambleTransitionProperties.add(propertyName);
    scheduleViewportLayoutSync();
    queueDesktopScrambleTransitionSync();
}

function stopDesktopScrambleTransitionSync(propertyName) {
    if (!isDesktopScrambleWidthTransitionProperty(propertyName)) return;
    desktopScrambleTransitionProperties.delete(propertyName);
    scheduleViewportLayoutSync();
}

function syncTimerTabLayoutWithoutAnimation() {
    if (instantTimerTabLayoutCleanupFrame != null) {
        window.cancelAnimationFrame(instantTimerTabLayoutCleanupFrame);
        instantTimerTabLayoutCleanupFrame = null;
    }

    document.body.classList.add('instant-mobile-timer-layout');
    syncViewportLayout();

    instantTimerTabLayoutCleanupFrame = window.requestAnimationFrame(() => {
        syncViewportLayout();
        document.body.classList.remove('instant-mobile-timer-layout');
        instantTimerTabLayoutCleanupFrame = null;
    });
}

function syncDesktopPanelScale() {
    const root = document.documentElement;
    if (!root) return;

    if (mobileViewportQuery.matches) {
        root.style.setProperty('--desktop-panel-scale', '1');
        return;
    }

    const minViewportHeight = 250;
    const maxViewportHeight = 850;
    const minScale = 0.25;
    const maxScale = 1;
    const viewportHeight = window.innerHeight;
    const ratio = (viewportHeight - minViewportHeight) / (maxViewportHeight - minViewportHeight);
    const clampedRatio = Math.min(1, Math.max(0, ratio));
    const scale = minScale + ((maxScale - minScale) * clampedRatio);

    root.style.setProperty('--desktop-panel-scale', scale.toFixed(4));
}

function getVisibleLayoutRectById(id) {
    const el = getEl(id);
    if (!(el instanceof HTMLElement)) return null;
    if (el.hidden) return null;

    const styles = getComputedStyle(el);
    if (styles.display === 'none' || styles.visibility === 'hidden') return null;

    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return rect;
}

function getDesktopScrambleTrailingActionOverhang() {
    const actions = [
        { id: 'btn-prev-scramble', offset: 20 },
        { id: 'btn-next-scramble', offset: 58 },
    ];

    return actions.reduce((maxOverhang, { id, offset }) => {
        const rect = getVisibleLayoutRectById(id);
        return rect ? Math.max(maxOverhang, offset + rect.width) : maxOverhang;
    }, 0);
}

function syncDesktopScrambleBounds() {
    const scrambleContainer = getEl('scramble-container');
    const scrambleBar = getEl('scramble-bar');
    if (!scrambleContainer || !scrambleBar) return;

    if (mobileViewportQuery.matches) {
        scrambleContainer.style.removeProperty('--desktop-scramble-text-width');
        scrambleContainer.style.removeProperty('--desktop-scramble-text-half-width');
        scrambleContainer.style.removeProperty('--desktop-scramble-type-right-edge');
        scrambleContainer.style.removeProperty('--desktop-scramble-prev-left-edge');
        scrambleContainer.style.removeProperty('--desktop-scramble-type-width');
        return;
    }

    const scrambleBarStyles = getComputedStyle(scrambleBar);
    const paddingLeft = parseFloat(scrambleBarStyles.paddingLeft) || 0;
    const paddingRight = parseFloat(scrambleBarStyles.paddingRight) || 0;
    const scrambleBarInnerWidth = Math.max(0, scrambleBar.clientWidth - paddingLeft - paddingRight);
    const isZen = document.body.classList.contains('zen');
    let nextWidth = Math.min(scrambleBarInnerWidth, Math.round(window.innerWidth * 0.8));
    const scrambleBarRect = scrambleBar.getBoundingClientRect();
    const scrambleContainerRect = scrambleContainer.getBoundingClientRect();
    const centerX = scrambleBarRect.left + (scrambleBarRect.width / 2);
    const controlGap = 16;
    const minimumTopRightButtonCount = 2;
    const topRightButtonSlotPitch = 36;
    const leftLimit = scrambleBarRect.left + paddingLeft;
    const rightLimit = scrambleBarRect.right - paddingRight;
    const leftPanelRect = getVisibleLayoutRectById('left-panel');
    const rightPanelRect = getVisibleLayoutRectById('right-panel');
    const rootStyles = getComputedStyle(document.documentElement);
    const sidebarWidth = parseFloat(rootStyles.getPropertyValue('--sidebar-width')) || 300;
    const rightPanelWidth = parseFloat(rootStyles.getPropertyValue('--right-panel-width')) || 300;
    const panelScale = parseFloat(rootStyles.getPropertyValue('--desktop-panel-scale')) || 1;
    const leftPanelAnchorRight = leftPanelRect
        ? leftPanelRect.left + (sidebarWidth * panelScale)
        : null;
    const rightPanelAnchorLeft = rightPanelRect
        ? rightPanelRect.right - (rightPanelWidth * panelScale)
        : null;
    const leadingTopControls = [
        'btn-settings',
        'btn-phase-panel-width-toggle',
    ];
    const topControls = [
        'btn-zen',
        'btn-camera-background-toggle',
        'btn-scramble-preview',
        'btn-battle-graph',
        'btn-battle-room-launch',
    ];
    let leftContentLimit = leftLimit;
    let rightContentLimit = rightLimit;
    const visibleRightControlRects = [];
    const trailingActionOverhang = getDesktopScrambleTrailingActionOverhang();

    leadingTopControls.forEach((id) => {
        const controlRect = getVisibleLayoutRectById(id);
        if (!controlRect) return;
        leftContentLimit = Math.max(leftContentLimit, controlRect.right + controlGap);
    });

    topControls.forEach((id) => {
        const controlRect = getVisibleLayoutRectById(id);
        if (!controlRect) return;

        if (controlRect.right <= centerX) {
            leftContentLimit = Math.max(leftContentLimit, controlRect.right + controlGap);
            return;
        }

        if (controlRect.left >= centerX) {
            visibleRightControlRects.push(controlRect);
            rightContentLimit = Math.min(rightContentLimit, controlRect.left - controlGap);
        }
    });

    const missingTopRightButtons = Math.max(0, minimumTopRightButtonCount - visibleRightControlRects.length);
    if (missingTopRightButtons > 0) {
        rightContentLimit = Math.min(
            rightContentLimit,
            rightContentLimit - (missingTopRightButtons * topRightButtonSlotPitch),
        );
    }

    if (isZen) {
        const halfWidthLimit = Math.max(
            0,
            Math.min(centerX - leftContentLimit, rightContentLimit - centerX),
        );
        if (halfWidthLimit > 0) {
            nextWidth = Math.min(nextWidth, Math.floor(halfWidthLimit * 2));
        }
    } else {
        nextWidth = scrambleBarInnerWidth;
        const panelMargin = 24;
        if (leftPanelAnchorRight != null && rightPanelAnchorLeft != null) {
            nextWidth = Math.min(
                nextWidth,
                Math.max(0, rightPanelAnchorLeft - leftPanelAnchorRight - (panelMargin * 2)),
            );
        }

        const halfWidthLimit = Math.max(
            0,
            Math.min(
                centerX - leftContentLimit,
                rightContentLimit - centerX - trailingActionOverhang,
            ),
        );
        nextWidth = Math.min(nextWidth, Math.floor(halfWidthLimit * 2));
    }

    const nextWidthPx = Math.round(Math.max(0, nextWidth));
    const centerRelativeX = centerX - scrambleContainerRect.left;
    const textLeftEdge = centerRelativeX - (nextWidthPx / 2);
    const textRightEdge = centerRelativeX + (nextWidthPx / 2);
    const typeButtonRect = getEl('btn-scramble-type-desktop')?.getBoundingClientRect();
    const typeButtonWidth = Math.ceil(typeButtonRect?.width || 84);
    const panelControlGap = 0;
    const typeRightFallback = textLeftEdge - panelControlGap;
    const prevLeftFallback = textRightEdge + panelControlGap;
    const editButtonRect = getVisibleLayoutRectById('btn-edit-scramble');
    const scrambleControlGap = 8;
    const leadingActionOverhang = typeButtonWidth
        + (editButtonRect ? editButtonRect.width + scrambleControlGap : 0);
    const leadingControlsLimit = leftContentLimit > leftLimit
        ? leftContentLimit + leadingActionOverhang
        : null;
    const leadingPanelAnchorRight = Math.max(
        leftPanelAnchorRight ?? Number.NEGATIVE_INFINITY,
        leadingControlsLimit ?? Number.NEGATIVE_INFINITY,
    );
    const panelTypeRight = Number.isFinite(leadingPanelAnchorRight)
        ? leadingPanelAnchorRight - scrambleContainerRect.left
        : typeRightFallback;
    const panelPrevLeft = rightPanelRect
        ? rightPanelRect.left - scrambleContainerRect.left
        : prevLeftFallback;
    const trailingControlsLimit = rightContentLimit - trailingActionOverhang - scrambleContainerRect.left;
    const clampedPanelPrevLeft = Number.isFinite(trailingControlsLimit)
        ? Math.min(panelPrevLeft, trailingControlsLimit)
        : panelPrevLeft;
    const typeRightEdge = Math.round(Math.min(panelTypeRight, typeRightFallback));
    const prevLeftEdge = Math.round(Math.max(clampedPanelPrevLeft, prevLeftFallback));

    scrambleContainer.style.setProperty('--desktop-scramble-text-width', `${nextWidthPx}px`);
    scrambleContainer.style.setProperty('--desktop-scramble-text-half-width', `${Math.round(nextWidthPx / 2)}px`);
    scrambleContainer.style.setProperty('--desktop-scramble-type-right-edge', `${typeRightEdge}px`);
    scrambleContainer.style.setProperty('--desktop-scramble-prev-left-edge', `${prevLeftEdge}px`);
    scrambleContainer.style.setProperty('--desktop-scramble-type-width', `${typeButtonWidth}px`);
}

function syncDesktopInlineScrambleInputHeight(scrambleInput = getEl('scramble-input'), scrambleTextWrapper = getEl('scramble-text-wrapper')) {
    if (mobileViewportQuery.matches) {
        scrambleTextWrapper?.style.removeProperty('--desktop-scramble-input-offset-y');
        return;
    }

    if (!scrambleInput || scrambleInput.style.display === 'none') {
        scrambleTextWrapper?.style.removeProperty('--desktop-scramble-input-offset-y');
        return;
    }

    scrambleInput.style.height = 'auto';
    scrambleInput.style.height = `${scrambleInput.scrollHeight}px`;

    const rowHeight = parseFloat(getComputedStyle(scrambleTextWrapper).getPropertyValue('--desktop-scramble-row-height')) || 32;
    const inputStyles = getComputedStyle(scrambleInput);
    const lineHeight = parseFloat(inputStyles.lineHeight) || parseFloat(getComputedStyle(scrambleTextWrapper).getPropertyValue('--desktop-scramble-line-height')) || rowHeight;
    const topInset = (parseFloat(inputStyles.borderTopWidth) || 0) + (parseFloat(inputStyles.paddingTop) || 0);
    const firstLineOffset = Math.round(((((rowHeight - lineHeight) / 2) - topInset) * 10)) / 10;
    scrambleTextWrapper?.style.setProperty('--desktop-scramble-input-offset-y', `${firstLineOffset}px`);
    syncScrambleSurfaceFrame(scrambleTextWrapper, getEl('scramble-text'), scrambleInput);
}

function setDesktopLargeScrambleFontSize(fontSizePx, scrambleText = getEl('scramble-text'), scrambleInput = getEl('scramble-input'), scrambleTextWrapper = getEl('scramble-text-wrapper')) {
    if (mobileViewportQuery.matches) return;
    const fontSizeValue = typeof fontSizePx === 'number' ? `${fontSizePx}px` : '';

    if (scrambleText) {
        if (fontSizeValue) scrambleText.style.fontSize = fontSizeValue;
        else scrambleText.style.removeProperty('font-size');
    }

    if (scrambleInput) {
        if (fontSizeValue) scrambleInput.style.fontSize = fontSizeValue;
        else scrambleInput.style.removeProperty('font-size');
    }

    if (scrambleTextWrapper) {
        if (fontSizeValue) scrambleTextWrapper.style.setProperty('--desktop-scramble-font-size', fontSizeValue);
        else scrambleTextWrapper.style.removeProperty('--desktop-scramble-font-size');
    }

    syncDesktopInlineScrambleInputHeight(scrambleInput, scrambleTextWrapper);
}

function clearDesktopLargeScrambleTextFit(scrambleText = getEl('scramble-text'), scrambleInput = getEl('scramble-input')) {
    if (mobileViewportQuery.matches) return;
    setDesktopLargeScrambleFontSize(null, scrambleText, scrambleInput);
}

function getTransformTranslate(transformValue) {
    if (!transformValue || transformValue === 'none') {
        return { x: 0, y: 0 };
    }

    if (typeof DOMMatrixReadOnly === 'function') {
        const matrix = new DOMMatrixReadOnly(transformValue);
        return { x: matrix.m41, y: matrix.m42 };
    }

    const matrix3dMatch = transformValue.match(/^matrix3d\((.+)\)$/);
    if (matrix3dMatch) {
        const values = matrix3dMatch[1].split(',').map((value) => Number.parseFloat(value.trim()));
        return {
            x: values[12] || 0,
            y: values[13] || 0,
        };
    }

    const matrixMatch = transformValue.match(/^matrix\((.+)\)$/);
    if (matrixMatch) {
        const values = matrixMatch[1].split(',').map((value) => Number.parseFloat(value.trim()));
        return {
            x: values[4] || 0,
            y: values[5] || 0,
        };
    }

    const translateMatch = transformValue.match(/^translate(?:3d)?\((.+)\)$/);
    if (translateMatch) {
        const values = translateMatch[1].split(',').map((value) => Number.parseFloat(value.trim()));
        return {
            x: values[0] || 0,
            y: values[1] || 0,
        };
    }

    return { x: 0, y: 0 };
}

function isDesktopCameraBackgroundLive() {
    return !mobileViewportQuery.matches && document.body.classList.contains('camera-background-live');
}

function syncScrambleSurfaceFrame(
    scrambleTextWrapper = getEl('scramble-text-wrapper'),
    scrambleText = getEl('scramble-text'),
    scrambleInput = getEl('scramble-input'),
) {
    if (!scrambleTextWrapper) return;

    const activeEl = scrambleInput && scrambleInput.style.display !== 'none'
        ? scrambleInput
        : scrambleText;

    if (!(activeEl instanceof HTMLElement) || activeEl.style.display === 'none') {
        scrambleTextWrapper.style.removeProperty('--scramble-surface-frame-top');
        scrambleTextWrapper.style.removeProperty('--scramble-surface-frame-bottom');
        return;
    }

    if (!isDesktopCameraBackgroundLive()) {
        scrambleTextWrapper.style.removeProperty('--scramble-surface-frame-top');
        scrambleTextWrapper.style.removeProperty('--scramble-surface-frame-bottom');
        return;
    }

    scrambleTextWrapper.style.setProperty('--scramble-surface-frame-top', '0px');
    scrambleTextWrapper.style.setProperty('--scramble-surface-frame-bottom', '0px');
}

function doesDesktopLargeScrambleTextFit(
    scrambleText,
    timerDisplay,
    timerDisplayWrapper = getEl('timer-display-wrapper'),
    scrambleTextWrapper = getEl('scramble-text-wrapper'),
) {
    if (!scrambleText || !timerDisplay) return true;

    const fitTarget = isDesktopCameraBackgroundLive() && scrambleTextWrapper
        ? scrambleTextWrapper
        : scrambleText;
    const scrambleRect = fitTarget.getBoundingClientRect();
    const timerRect = timerDisplay.getBoundingClientRect();
    const wrapperTransform = timerDisplayWrapper ? getComputedStyle(timerDisplayWrapper).transform : 'none';
    const timerTransform = getComputedStyle(timerDisplay).transform;
    const { y: wrapperTranslateY } = getTransformTranslate(wrapperTransform);
    const { y: timerTranslateY } = getTransformTranslate(timerTransform);
    const baselineTimerTop = timerRect.top - wrapperTranslateY - timerTranslateY;

    let fits = scrambleRect.bottom <= baselineTimerTop + 0.5;

    if (fits && scrambleText.dataset.scrambleLayout === 'megaminx-rows') {
        fits = scrambleText.scrollWidth <= scrambleText.clientWidth + 1;
    }

    return fits;
}

function syncDesktopLargeScrambleTextFit() {
    const scrambleText = getEl('scramble-text');
    const scrambleInput = getEl('scramble-input');
    const timerDisplay = getEl('timer-display');
    const timerDisplayWrapper = getEl('timer-display-wrapper');
    if (!scrambleText || !scrambleInput || !timerDisplay) return;

    if (mobileViewportQuery.matches) {
        clearDesktopLargeScrambleTextFit(scrambleText, scrambleInput);
        return;
    }

    if (scrambleInput.style.display !== 'none') {
        const currentFontSizePx = parseFloat(scrambleText.style.fontSize) || parseFloat(getComputedStyle(scrambleText).fontSize) || 0;
        if (currentFontSizePx > 0) {
            setDesktopLargeScrambleFontSize(currentFontSizePx, scrambleText, scrambleInput);
        } else {
            clearDesktopLargeScrambleTextFit(scrambleText, scrambleInput);
        }
        return;
    }

    if (scrambleText.style.display === 'none') {
        clearDesktopLargeScrambleTextFit(scrambleText, scrambleInput);
        return;
    }

    clearDesktopLargeScrambleTextFit(scrambleText, scrambleInput);

    const defaultFontSizePx = parseFloat(getComputedStyle(scrambleText).fontSize) || 0;
    if (defaultFontSizePx <= 0) return;

    const largeScrambleTextEnabled = settings.get('largeScrambleText');
    const minFontSizePx = 1;
    const maxFontSizePx = largeScrambleTextEnabled ? (defaultFontSizePx * 2) : defaultFontSizePx;
    let low = minFontSizePx;
    let high = maxFontSizePx;
    let bestFontSizePx = minFontSizePx;

    for (let iteration = 0; iteration < 14; iteration += 1) {
        const mid = (low + high) / 2;
        setDesktopLargeScrambleFontSize(mid, scrambleText, scrambleInput);

        if (doesDesktopLargeScrambleTextFit(scrambleText, timerDisplay, timerDisplayWrapper)) {
            bestFontSizePx = mid;
            low = mid;
        } else {
            high = mid;
        }
    }

    const resolvedFontSizePx = Math.max(minFontSizePx, Math.min(maxFontSizePx, Math.floor(bestFontSizePx * 100) / 100));
    if (Math.abs(resolvedFontSizePx - defaultFontSizePx) <= 0.05) {
        clearDesktopLargeScrambleTextFit(scrambleText, scrambleInput);
        return;
    }

    setDesktopLargeScrambleFontSize(resolvedFontSizePx, scrambleText, scrambleInput);
}

function syncLandscapeMobileScrambleSingleLineFit() {
    const scrambleText = getEl('scramble-text');
    const scrambleTextWrapper = getEl('scramble-text-wrapper');
    const appLayout = getEl('app-layout');
    if (!scrambleText || !scrambleTextWrapper) return;

    const isStructuredMegaminx = scrambleText.dataset.scrambleLayout === 'megaminx-rows'
        && scrambleText.style.display !== 'none';
    const isMobileTimerView = mobileViewportQuery.matches && document.body.dataset.mobilePanel === 'timer';

    if (shouldApplyFrozenMobileScrambleLayout() && applyFrozenMobileScrambleTextLayout()) {
        return;
    }

    scrambleText.style.fontSize = '';
    scrambleText.style.removeProperty('max-width');
    scrambleText.style.removeProperty('white-space');

    const shouldForceLandscapeSingleLine = mobileLandscapeQuery.matches
        && mobileViewportQuery.matches
        && !isStructuredMegaminx
        && scrambleText.style.display !== 'none';

    if (shouldForceLandscapeSingleLine) {
        let appLayoutContentWidth = 0;
        if (appLayout) {
            const appLayoutStyles = getComputedStyle(appLayout);
            const paddingLeft = parseFloat(appLayoutStyles.paddingLeft) || 0;
            const paddingRight = parseFloat(appLayoutStyles.paddingRight) || 0;
            appLayoutContentWidth = Math.max(0, appLayout.clientWidth - paddingLeft - paddingRight);
        }

        const widthBasis = appLayoutContentWidth > 0 ? appLayoutContentWidth : window.innerWidth;
        const designatedWidthPx = Math.floor(widthBasis * 0.86);
        const availableWidth = Math.max(0, Math.min(scrambleTextWrapper.clientWidth, designatedWidthPx, widthBasis));
        if (availableWidth > 0) {
            scrambleText.style.maxWidth = `${availableWidth}px`;
            scrambleText.style.whiteSpace = 'nowrap';

            if (scrambleText.scrollWidth > scrambleText.clientWidth + 0.5) {
                const rootFontSize = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
                const minFontSizePx = rootFontSize * 0.72;
                let currentFontSizePx = parseFloat(getComputedStyle(scrambleText).fontSize) || rootFontSize;

                while (currentFontSizePx > minFontSizePx && scrambleText.scrollWidth > scrambleText.clientWidth + 0.5) {
                    currentFontSizePx -= 0.25;
                    scrambleText.style.fontSize = `${currentFontSizePx}px`;
                }

                if (scrambleText.scrollWidth > scrambleText.clientWidth + 0.5) {
                    scrambleText.style.whiteSpace = 'normal';
                }
            }
        }
    }

    if (!isMobileTimerView || scrambleText.style.display === 'none') return;

    const { availableHeight } = getMobileScrambleVerticalBounds();
    if (availableHeight <= 0) return;

    const measuredHeightEl = scrambleText;
    const measuredHeight = measuredHeightEl.offsetHeight;
    if (!measuredHeight || measuredHeight <= availableHeight + 0.5) return;

    const rootFontSize = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const minFontSizePx = Math.max(6, Math.min(window.innerWidth, window.innerHeight) * 0.018);
    let currentFontSizePx = parseFloat(getComputedStyle(scrambleText).fontSize) || rootFontSize;
    const proportionalFontSizePx = currentFontSizePx * (availableHeight / measuredHeight);
    currentFontSizePx = Math.max(minFontSizePx, Math.floor(proportionalFontSizePx * 100) / 100);
    scrambleText.style.fontSize = `${currentFontSizePx}px`;

    while (currentFontSizePx > minFontSizePx && measuredHeightEl.offsetHeight > availableHeight + 0.5) {
        currentFontSizePx -= 0.25;
        scrambleText.style.fontSize = `${currentFontSizePx}px`;
    }
}

function syncViewportLayout() {
    syncCameraBackgroundPanelWidth();
    syncViewportLayoutModeState();
    syncDesktopPanelScale();
    syncDesktopScrambleBounds();
    syncLandscapeMobileScrambleSingleLineFit();

    const timerDisplayWrapper = getEl('timer-display-wrapper');
    const timerDisplay = getEl('timer-display');
    const scrambleContainer = getEl('scramble-container');
    const scrambleText = getEl('scramble-text');
    const scrambleTextWrapper = getEl('scramble-text-wrapper');
    const quickActions = getEl('timer-quick-actions');
    const rightPanel = getEl('right-panel');
    const zenButton = getEl('btn-zen');
    const cubeTimerSlot = getEl('cube-camera-timer-slot');
    const graphTimerSlot = getEl('graph-camera-timer-slot');

    if (!timerDisplayWrapper) return;

    const timerLayoutTargets = resolveTimerLayoutTargets({
        timerDisplayWrapper,
        timerDisplay,
        quickActions,
        rightPanel,
        zenButton,
        scrambleContainer,
        scrambleText,
        scrambleTextWrapper,
        cubeTimerSlot,
        graphTimerSlot,
    });
    if (!timerLayoutTargets) return;

    const {
        isMobileTimerView,
        isSolving,
        shouldFreezeMobileManualEntryLayout,
        shouldPositionMobileScramble,
        state,
        targetScrambleCenterY,
        targetTimerCenterY,
        timerTransform,
    } = timerLayoutTargets;

    if (shouldFreezeMobileManualEntryLayout) {
        syncTimerPopupOverlayPosition();
        return;
    }

    applyCachedTransform(timerDisplayWrapper, 'timerTransform', timerTransform);

    syncDesktopLargeScrambleTextFit();
    syncScrambleSurfaceFrame(scrambleTextWrapper);

    if (shouldApplyFrozenMobileScrambleLayout()) {
        applyCachedTransform(scrambleContainer, 'scrambleTransform', mobileScrambleFreezeState.transform);
        syncTimerPopupOverlayPosition();
        return;
    }

    if (!shouldPositionMobileScramble || (targetScrambleCenterY == null && targetTimerCenterY == null)) {
        if (!isSolving) applyCachedTransform(scrambleContainer, 'scrambleTransform', '');
        if (isMobileTimerView && !mobileScrambleFreezeState.locked && (state === 'idle' || state === 'stopped')) {
            captureMobileScrambleLayoutSnapshot();
        }
        syncTimerPopupOverlayPosition();
        return;
    }

    const zenRect = zenButton.getBoundingClientRect();
    const scrambleRect = getLayoutRect(scrambleTextWrapper);
    const resolvedScrambleCenterY = targetScrambleCenterY ?? (((zenRect.top + zenRect.height / 2) + targetTimerCenterY) / 2);
    let scrambleOffsetY = resolvedScrambleCenterY - (scrambleRect.top + scrambleRect.height / 2);
    if (isMobileTimerView) {
        const { topLimit, bottomLimit } = getMobileScrambleVerticalBounds();
        const scrambleCollisionRect = getMobileScrambleTextLayoutRect() || scrambleRect;
        const minOffsetY = topLimit - scrambleRect.top;
        const maxOffsetY = bottomLimit - scrambleCollisionRect.bottom;
        scrambleOffsetY = maxOffsetY < minOffsetY
            ? minOffsetY
            : Math.min(Math.max(scrambleOffsetY, minOffsetY), maxOffsetY);
    }
    applyCachedTransform(
        scrambleContainer,
        'scrambleTransform',
        `translateY(${Math.round(scrambleOffsetY * 10) / 10}px)`,
    );

    if (isMobileTimerView && !mobileScrambleFreezeState.locked && (state === 'idle' || state === 'stopped')) {
        captureMobileScrambleLayoutSnapshot();
    }
    syncTimerPopupOverlayPosition();
}

function setActiveMobilePanel(panel) {
    if (!mobilePanelIds.has(panel)) return;
    const previousPanel = document.body.dataset.mobilePanel;

    if (panel !== 'timer' && quickActionsState.manualEntryActive) {
        if (isPersistentTypingEntryModeEnabled()) {
            blurManualTimeInput();
            setQuickActionsVisible(false);
        } else {
            closeManualTimeEntry({ restoreQuickActions: false });
        }
    }

    document.body.dataset.mobilePanel = panel;
    syncServiceWorkerUpdateToastPlacement();
    syncSessionInfoPlacement();
    document.querySelectorAll('.mobile-panel-tab').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.mobilePanel === panel);
    });
    hideMobileScrambleActions();
    closeDailyStreakMobilePopup();
    syncQuickActionsUI();
    syncInspectionCancelControl();

    if (mobileViewportQuery.matches) {
        if (panel === 'timer') ensurePanelExpanded('cube-panel');
        if (panel === 'trend') ensurePanelExpanded('graph-panel');
    }

    if (mobileViewportQuery.matches && panel === 'timer' && previousPanel && previousPanel !== 'timer') {
        syncTimerTabLayoutWithoutAnimation();
        return;
    }

    if (mobileViewportQuery.matches && panel === 'stats') {
        window.requestAnimationFrame(() => renderSolvesTable());
    }

    scheduleViewportLayoutSync();
}

function syncMobilePanelState() {
    const isMobileViewport = mobileViewportQuery.matches;
    const isCoarsePointer = coarsePointerQuery.matches;
    hideShortcutTooltip();
    document.body.classList.toggle('coarse-pointer', isCoarsePointer);
    document.body.classList.toggle('mobile-viewport', isMobileViewport);
    syncManualTimeInputMode();
    syncCameraBackgroundTimerPlacement();
    renderBattlePreviewPanel();

    if (!isMobileViewport) {
        if (quickActionsState.manualEntryActive) {
            closeManualTimeEntry({ restoreQuickActions: false });
        }
        delete document.body.dataset.mobilePanel;
        syncServiceWorkerUpdateToastPlacement();
        syncSessionInfoPlacement();
        document.querySelectorAll('.mobile-panel-tab').forEach((btn) => btn.classList.remove('active'));
        hideMobileScrambleActions();
        closeDailyStreakMobilePopup();
        syncQuickActionsUI();
        syncInspectionCancelControl();
        syncPersistentManualEntryMode();
        syncBattleAuxButtons();
        scheduleViewportLayoutSync();
        return;
    }

    const activePanel = mobilePanelIds.has(document.body.dataset.mobilePanel)
        ? document.body.dataset.mobilePanel
        : 'timer';
    setActiveMobilePanel(activePanel);
    syncInspectionCancelControl();

    syncPersistentManualEntryMode();
    syncBattleAuxButtons();
}

function isScramblePreviewModalOpen() {
    return Boolean(scramblePreviewOverlayEl?.classList.contains('active'));
}

function getScramblePreviewOrientation(type = getCurrentScrambleType()) {
    return YELLOW_TOP_PREVIEW_TYPES.has(type) ? 'yellow-top' : 'standard';
}

function getScramblePreviewSize(type = getCurrentScrambleType()) {
    return STANDARD_CUBE_PREVIEW_SIZES.get(type) || 3;
}

function supportsCubePreview(type = getCurrentScrambleType()) {
    return CUBE_PREVIEW_SCRAMBLE_TYPES.has(type);
}

function supportsMegaminxPreview(type = getCurrentScrambleType()) {
    return MEGAMINX_PREVIEW_SCRAMBLE_TYPES.has(type);
}

function supportsPyraminxPreview(type = getCurrentScrambleType()) {
    return PYRAMINX_PREVIEW_SCRAMBLE_TYPES.has(type);
}

function supportsSkewbPreview(type = getCurrentScrambleType()) {
    return SKEWB_PREVIEW_SCRAMBLE_TYPES.has(type);
}

function supportsSquare1Preview(type = getCurrentScrambleType()) {
    return SQUARE1_PREVIEW_SCRAMBLE_TYPES.has(type);
}

function supportsClockPreview(type = getCurrentScrambleType()) {
    return CLOCK_PREVIEW_SCRAMBLE_TYPES.has(type);
}

function supportsFtoPreview(type = getCurrentScrambleType()) {
    return FTO_PREVIEW_SCRAMBLE_TYPES.has(type);
}

function supportsScramblePreview(type = getCurrentScrambleType()) {
    return SCRAMBLE_PREVIEW_TYPES.has(type);
}

function getScramblePreviewModalCanvasContainer() {
    const container = getEl('scramble-preview-modal-canvas-container');
    return container instanceof HTMLElement ? container : null;
}

function getScramblePreviewModalBox() {
    const box = scramblePreviewOverlayEl?.querySelector('.scramble-preview-modal-box');
    return box instanceof HTMLElement ? box : null;
}

function syncScramblePreviewModalSize() {
    const box = getScramblePreviewModalBox();
    const container = getScramblePreviewModalCanvasContainer();
    const body = box?.querySelector('.scramble-preview-modal-body');
    if (!box || !container || !(body instanceof HTMLElement)) return;

    box.style.removeProperty('width');
    container.style.removeProperty('width');

    const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
    const maxBoxHeight = viewportHeight * 0.95;
    const preferredBoxWidth = box.getBoundingClientRect().width;
    const boxStyles = window.getComputedStyle(box);
    const bodyStyles = window.getComputedStyle(body);
    const horizontalInsets = (parseFloat(bodyStyles.paddingLeft) || 0)
        + (parseFloat(bodyStyles.paddingRight) || 0)
        + (parseFloat(boxStyles.borderLeftWidth) || 0)
        + (parseFloat(boxStyles.borderRightWidth) || 0);
    const verticalInsets = (parseFloat(bodyStyles.paddingTop) || 0)
        + (parseFloat(bodyStyles.paddingBottom) || 0)
        + (parseFloat(boxStyles.borderTopWidth) || 0)
        + (parseFloat(boxStyles.borderBottomWidth) || 0);
    const aspectRatio = parseFloat(
        window.getComputedStyle(container).getPropertyValue('--scramble-preview-modal-aspect-ratio'),
    );

    if (
        !Number.isFinite(preferredBoxWidth)
        || preferredBoxWidth <= 0
        || !Number.isFinite(maxBoxHeight)
        || maxBoxHeight <= 0
        || !Number.isFinite(aspectRatio)
        || aspectRatio <= 0
    ) {
        return;
    }

    const preferredContentWidth = Math.max(0, preferredBoxWidth - horizontalInsets);
    const preferredBoxHeight = (preferredContentWidth / aspectRatio) + verticalInsets;

    if (preferredBoxHeight > maxBoxHeight) {
        const resolvedContentHeight = Math.max(0, maxBoxHeight - verticalInsets);
        const resolvedBoxWidth = (resolvedContentHeight * aspectRatio) + horizontalInsets;
        box.style.width = `${resolvedBoxWidth}px`;
    }
}

function scheduleScramblePreviewModalSizeSync() {
    if (scramblePreviewModalSizeFrame) return;

    scramblePreviewModalSizeFrame = window.requestAnimationFrame(() => {
        scramblePreviewModalSizeFrame = 0;
        syncScramblePreviewModalSize();
    });
}

function syncScramblePreviewCanvasLayout(type = getCurrentScrambleType()) {
    const useMegaminxLayout = supportsMegaminxPreview(type);
    const usePyraminxLayout = supportsPyraminxPreview(type);
    const useSkewbLayout = supportsSkewbPreview(type);
    const useSquare1Layout = supportsSquare1Preview(type);
    const useClockLayout = supportsClockPreview(type);
    const useFtoLayout = supportsFtoPreview(type);

    const panelCanvasContainer = getEl('cube-canvas-container');
    panelCanvasContainer?.classList.toggle('megaminx-preview-layout', useMegaminxLayout);
    panelCanvasContainer?.classList.toggle('pyraminx-preview-layout', usePyraminxLayout);
    panelCanvasContainer?.classList.toggle('skewb-preview-layout', useSkewbLayout);
    panelCanvasContainer?.classList.toggle('square1-preview-layout', useSquare1Layout);
    panelCanvasContainer?.classList.toggle('clock-preview-layout', useClockLayout);
    panelCanvasContainer?.classList.toggle('fto-preview-layout', useFtoLayout);

    const modalCanvasContainer = getScramblePreviewModalCanvasContainer();
    modalCanvasContainer?.classList.toggle('megaminx-preview-layout', useMegaminxLayout);
    modalCanvasContainer?.classList.toggle('pyraminx-preview-layout', usePyraminxLayout);
    modalCanvasContainer?.classList.toggle('skewb-preview-layout', useSkewbLayout);
    modalCanvasContainer?.classList.toggle('square1-preview-layout', useSquare1Layout);
    modalCanvasContainer?.classList.toggle('clock-preview-layout', useClockLayout);
    modalCanvasContainer?.classList.toggle('fto-preview-layout', useFtoLayout);

    const promptCanvasContainer = getEl('prompt-scramble-preview-container');
    promptCanvasContainer?.classList.toggle('megaminx-preview-layout', useMegaminxLayout);
    promptCanvasContainer?.classList.toggle('pyraminx-preview-layout', usePyraminxLayout);
    promptCanvasContainer?.classList.toggle('skewb-preview-layout', useSkewbLayout);
    promptCanvasContainer?.classList.toggle('square1-preview-layout', useSquare1Layout);
    promptCanvasContainer?.classList.toggle('fto-preview-layout', useFtoLayout);

    scheduleScramblePreviewModalSizeSync();
}

function mapScrambleForPreview(scramble, type = getCurrentScrambleType()) {
    const normalizedScramble = String(scramble ?? '').trim().replace(/\s+/g, ' ');
    if (!normalizedScramble) return normalizedScramble;
    if (!supportsCubePreview(type)) return normalizedScramble;
    if (!YELLOW_TOP_PREVIEW_TYPES.has(type)) return normalizedScramble;

    return normalizedScramble
        .split(' ')
        .map((token) => {
            // Conjugate whole-cube rotations by z2 so yellow-top previews stay oriented correctly (e.g. CMLL x/x')
            const rotationMatch = token.match(/^([xyXY])(['`´‘’′]?)$/);
            if (rotationMatch) {
                const [, axis, modifier] = rotationMatch;
                return modifier ? axis : `${axis}'`;
            }
            const mappedFace = yellowTopPreviewFaceMap[token[0]];
            if (!mappedFace) return token;
            return mappedFace + token.slice(1);
        })
        .join(' ');
}

function getScramblePreviewButtonCanvas() {
    const canvas = getEl('btn-scramble-preview')?.querySelector('.scramble-preview-face-icon');
    return canvas instanceof HTMLCanvasElement ? canvas : null;
}

function prepareScramblePreviewButtonCanvas(canvas) {
    if (!(canvas instanceof HTMLCanvasElement)) return null;

    const pixelRatio = window.devicePixelRatio || 1;
    const styles = window.getComputedStyle(canvas);
    const cssWidth = Math.max(parseFloat(styles.width) || canvas.clientWidth || 18, 1);
    const cssHeight = Math.max(parseFloat(styles.height) || canvas.clientHeight || cssWidth, 1);
    const pixelWidth = Math.max(1, Math.round(cssWidth * pixelRatio));
    const pixelHeight = Math.max(1, Math.round(cssHeight * pixelRatio));

    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.clearRect(0, 0, cssWidth, cssHeight);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    return {
        ctx,
        width: cssWidth,
        height: cssHeight,
    };
}

function traceCanvasPolygon(ctx, points) {
    if (!Array.isArray(points) || points.length === 0) return;

    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);

    for (let index = 1; index < points.length; index += 1) {
        ctx.lineTo(points[index][0], points[index][1]);
    }

    ctx.closePath();
}

function drawScramblePreviewButtonSticker(ctx, x, y, size, color) {
    const radius = Math.max(0.35, size * SCRAMBLE_PREVIEW_BUTTON_STICKER_RADIUS_RATIO);

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + size, y, x + size, y + size, radius);
    ctx.arcTo(x + size, y + size, x, y + size, radius);
    ctx.arcTo(x, y + size, x, y, radius);
    ctx.arcTo(x, y, x + size, y, radius);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = SCRAMBLE_PREVIEW_BUTTON_OUTLINE;
    ctx.lineWidth = Math.max(0.35, Math.min(0.75, size * 0.08));
    ctx.stroke();
}

function drawCubePreviewButtonFace(face, faceSize) {
    const canvas = getScramblePreviewButtonCanvas();
    const prepared = prepareScramblePreviewButtonCanvas(canvas);
    if (!prepared) return;

    const { ctx, width, height } = prepared;
    const resolvedFaceSize = Math.max(2, Math.round(faceSize) || SCRAMBLE_PREVIEW_BUTTON_PLACEHOLDER_SIZE);
    const padding = Math.max(0.6, Math.min(width, height) * 0.04);
    const gridSize = Math.max(0, Math.min(width, height) - (padding * 2));
    const cellSize = gridSize / resolvedFaceSize;
    const stickerGap = Math.min(0.9, Math.max(0.12, cellSize * SCRAMBLE_PREVIEW_BUTTON_STICKER_GAP_RATIO));
    const stickerInset = stickerGap / 2;
    const resolvedGridSize = cellSize * resolvedFaceSize;
    const offsetX = (width - resolvedGridSize) / 2;
    const offsetY = (height - resolvedGridSize) / 2;

    for (let row = 0; row < resolvedFaceSize; row += 1) {
        for (let col = 0; col < resolvedFaceSize; col += 1) {
            const faceIndex = face[(row * resolvedFaceSize) + col];
            const x = offsetX + (col * cellSize) + stickerInset;
            const y = offsetY + (row * cellSize) + stickerInset;
            const size = Math.max(0.4, cellSize - stickerGap);
            drawScramblePreviewButtonSticker(
                ctx,
                x,
                y,
                size,
                cubeFaceColors[faceIndex] || cubeFaceColors[0],
            );
        }
    }
}

function drawSkewbPreviewButtonFace(face) {
    const canvas = getScramblePreviewButtonCanvas();
    const prepared = prepareScramblePreviewButtonCanvas(canvas);
    if (!prepared) return;

    const { ctx, width, height } = prepared;
    const padding = Math.max(0.6, Math.min(width, height) * 0.04);
    const gridSize = Math.max(0, Math.min(width, height) - (padding * 2));
    const cellSize = gridSize / 2;
    const stickerGap = Math.min(0.9, Math.max(0.12, cellSize * SCRAMBLE_PREVIEW_BUTTON_STICKER_GAP_RATIO));
    const offsetX = (width - gridSize) / 2;
    const offsetY = (height - gridSize) / 2;

    const S = gridSize;

    const tl = [offsetX, offsetY];
    const tr = [offsetX + S, offsetY];
    const br = [offsetX + S, offsetY + S];
    const bl = [offsetX, offsetY + S];
    const midTop = [offsetX + S / 2, offsetY];
    const midRight = [offsetX + S, offsetY + S / 2];
    const midBottom = [offsetX + S / 2, offsetY + S];
    const midLeft = [offsetX, offsetY + S / 2];

    const polygons = [
        [midTop, midRight, midBottom, midLeft], // 0: Center
        [tl, midTop, midLeft],                  // 1: Top-Left
        [tr, midRight, midTop],                 // 2: Top-Right
        [br, midBottom, midRight],              // 3: Bottom-Right
        [bl, midLeft, midBottom],               // 4: Bottom-Left
    ];

    const outlineWidth = Math.max(0.35, Math.min(0.75, cellSize * 0.08));

    polygons.forEach((points, index) => {
        const centroid = average2DPoints(points);
        const maxDist = Math.max(...points.map(p => Math.hypot(p[0] - centroid[0], p[1] - centroid[1])));
        const scale = maxDist > 0 ? Math.max(0, 1 - ((stickerGap / 2) / maxDist)) : 1;

        const insetPoints = points.map(p => [
            centroid[0] + (p[0] - centroid[0]) * scale,
            centroid[1] + (p[1] - centroid[1]) * scale
        ]);

        ctx.fillStyle = cubeFaceColors[face[index]] || cubeFaceColors[0];

        ctx.beginPath();
        ctx.moveTo(insetPoints[0][0], insetPoints[0][1]);
        for (let i = 1; i < insetPoints.length; i++) {
            ctx.lineTo(insetPoints[i][0], insetPoints[i][1]);
        }
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = SCRAMBLE_PREVIEW_BUTTON_OUTLINE;
        ctx.lineWidth = outlineWidth;
        ctx.stroke();
    });
}

function average2DPoints(points) {
    if (!Array.isArray(points) || points.length === 0) return [0, 0];

    const sums = points.reduce(
        (acc, [x, y]) => [acc[0] + x, acc[1] + y],
        [0, 0],
    );

    return [sums[0] / points.length, sums[1] / points.length];
}

function rotatePoint2D(point, center, angle) {
    const dx = point[0] - center[0];
    const dy = point[1] - center[1];
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);

    return [
        center[0] + (dx * cos) - (dy * sin),
        center[1] + (dx * sin) + (dy * cos),
    ];
}

function interpolateTrianglePoint2D(a, b, c, u, v, size = PYRAMINX_PREVIEW_BUTTON_FACE_SIZE) {
    const uRatio = u / size;
    const vRatio = v / size;

    return [
        a[0] + ((b[0] - a[0]) * uRatio) + ((c[0] - a[0]) * vRatio),
        a[1] + ((b[1] - a[1]) * uRatio) + ((c[1] - a[1]) * vRatio),
    ];
}

function createPreviewPyraminxTriangleDefinitions(size = PYRAMINX_PREVIEW_BUTTON_FACE_SIZE) {
    const referenceA = [0, 0];
    const referenceB = [1, 0];
    const referenceC = [0.5, PYRAMINX_PREVIEW_BUTTON_TRIANGLE_HEIGHT_RATIO];
    const definitions = [];

    const pushTriangle = (gridPoints) => {
        const centroid = average2DPoints(
            gridPoints.map(([u, v]) => interpolateTrianglePoint2D(referenceA, referenceB, referenceC, u, v, size)),
        );
        definitions.push({ gridPoints, centroid });
    };

    for (let row = 0; row < size; row += 1) {
        for (let col = 0; col < size - row; col += 1) {
            pushTriangle([
                [row, col],
                [row + 1, col],
                [row, col + 1],
            ]);
        }
    }

    for (let row = 0; row < size - 1; row += 1) {
        for (let col = 0; col < size - 1 - row; col += 1) {
            pushTriangle([
                [row + 1, col],
                [row + 1, col + 1],
                [row, col + 1],
            ]);
        }
    }

    return definitions
        .sort((a, b) => {
            const verticalDelta = a.centroid[1] - b.centroid[1];
            if (Math.abs(verticalDelta) > 1e-9) return verticalDelta;
            return a.centroid[0] - b.centroid[0];
        })
        .map(({ gridPoints }) => gridPoints);
}

function distanceBetweenPoints(a, b) {
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function insetTriangle(points, insetDistance) {
    const centroid = average2DPoints(points);
    const sideLength = distanceBetweenPoints(points[0], points[1]);
    const inradius = (sideLength * Math.sqrt(3)) / 6;
    const scale = inradius > 0 ? Math.max(0, 1 - (insetDistance / inradius)) : 1;

    return points.map((point) => [
        centroid[0] + ((point[0] - centroid[0]) * scale),
        centroid[1] + ((point[1] - centroid[1]) * scale),
    ]);
}

function drawPyraminxPreviewButtonFace(face) {
    const canvas = getScramblePreviewButtonCanvas();
    const prepared = prepareScramblePreviewButtonCanvas(canvas);
    if (!prepared) return;

    const { ctx, width, height } = prepared;
    const padding = Math.max(0.75, Math.min(width, height) * 0.05);
    const maxTriangleHeight = (height / 2 - padding) / 0.59;
    const sideLength = Math.max(
        0,
        Math.min(
            width - (padding * 2),
            maxTriangleHeight / PYRAMINX_PREVIEW_BUTTON_TRIANGLE_HEIGHT_RATIO,
        ),
    );
    const triangleHeight = sideLength * PYRAMINX_PREVIEW_BUTTON_TRIANGLE_HEIGHT_RATIO;
    const originX = (width - sideLength) / 2;
    const originY = (height / 2) - (triangleHeight * 0.59);
    const a = [originX, originY + triangleHeight];
    const b = [originX + sideLength, originY + triangleHeight];
    const c = [originX + (sideLength / 2), originY];
    const stickerInset = Math.min(0.5, Math.max(0.14, sideLength * 0.018)) * 0.5;
    const outlineWidth = Math.max(0.32, Math.min(0.65, sideLength * 0.03));
    const triangleCenter = average2DPoints([a, b, c]);

    PYRAMINX_PREVIEW_BUTTON_TRIANGLE_DEFINITIONS.forEach((triangle, index) => {
        const stickerPoints = insetTriangle(
            triangle.map(([u, v]) => interpolateTrianglePoint2D(a, b, c, u, v)),
            stickerInset,
        ).map((point) => rotatePoint2D(point, triangleCenter, PYRAMINX_PREVIEW_BUTTON_ROTATION_RAD));

        ctx.fillStyle = pyraminxFaceColors[face[index]] || pyraminxFaceColors[0];
        traceCanvasPolygon(ctx, stickerPoints);
        ctx.fill();

        ctx.strokeStyle = SCRAMBLE_PREVIEW_BUTTON_OUTLINE;
        ctx.lineWidth = outlineWidth;
        ctx.stroke();
    });
}

function drawMegaminxPreviewButtonFace(face) {
    const canvas = getScramblePreviewButtonCanvas();
    const prepared = prepareScramblePreviewButtonCanvas(canvas);
    if (!prepared || !(canvas instanceof HTMLCanvasElement)) return;

    drawMegaminxFacePreview(canvas, face);
}

function drawPlaceholderPreviewButtonFace() {
    drawCubePreviewButtonFace(
        new Array(SCRAMBLE_PREVIEW_BUTTON_PLACEHOLDER_SIZE ** 2).fill(0),
        SCRAMBLE_PREVIEW_BUTTON_PLACEHOLDER_SIZE,
    );
}

function updateScramblePreviewButtonFace(scramble, type = getCurrentScrambleType()) {
    _updateScramblePreviewButtonFace(scramble, type);
    requestAnimationFrame(updateFaviconFromScramblePreviewButton);
}

function updateFaviconFromScramblePreviewButton() {
    const canvas = getScramblePreviewButtonCanvas();
    if (!canvas) return;
    const favicon = document.querySelector('link[rel="icon"]');
    if (favicon) {
        favicon.href = canvas.toDataURL('image/png');
    }
}

function _updateScramblePreviewButtonFace(scramble, type) {
    if (!supportsScramblePreview(type)) {
        drawPlaceholderPreviewButtonFace();
        return;
    }

    if (supportsMegaminxPreview(type)) {
        const megaminx = applyMegaminxScramble(scramble);
        const previewFace = megaminx?.[0];
        if (!Array.isArray(previewFace) || previewFace.length !== 11) {
            drawPlaceholderPreviewButtonFace();
            return;
        }

        drawMegaminxPreviewButtonFace(previewFace);
        return;
    }

    if (supportsPyraminxPreview(type)) {
        const pyraminx = applyPyraminxScramble(scramble);
        const previewFace = pyraminx?.[PYRAMINX_PREVIEW_BUTTON_FACE_INDEX];
        if (!Array.isArray(previewFace) || previewFace.length !== (PYRAMINX_PREVIEW_BUTTON_FACE_SIZE ** 2)) {
            drawPlaceholderPreviewButtonFace();
            return;
        }

        drawPyraminxPreviewButtonFace(previewFace);
        return;
    }

    if (supportsSkewbPreview(type)) {
        const skewb = applySkewbScramble(scramble);
        const upFace = skewb?.[0];
        if (!Array.isArray(upFace) || upFace.length !== 5) {
            drawPlaceholderPreviewButtonFace();
            return;
        }

        drawSkewbPreviewButtonFace(upFace);
        return;
    }

    if (supportsSquare1Preview(type)) {
        const canvas = getScramblePreviewButtonCanvas();
        if (!(canvas instanceof HTMLCanvasElement)) return;
        if (!prepareScramblePreviewButtonCanvas(canvas)) return;

        drawSquare1(
            canvas,
            applySquare1Scramble(scramble),
            { topOnly: true },
        );
        return;
    }

    if (supportsClockPreview(type)) {
        const canvas = getScramblePreviewButtonCanvas();
        if (!(canvas instanceof HTMLCanvasElement)) return;
        if (!prepareScramblePreviewButtonCanvas(canvas)) return;

        drawClock(
            canvas,
            applyClockScramble(scramble),
            { previewOnly: true },
        );
        return;
    }

    if (supportsFtoPreview(type)) {
        const canvas = getScramblePreviewButtonCanvas();
        if (!(canvas instanceof HTMLCanvasElement)) return;
        if (!prepareScramblePreviewButtonCanvas(canvas)) return;

        drawFtoHalfPreview(canvas, applyFtoScramble(scramble));
        return;
    }

    const previewScramble = mapScrambleForPreview(scramble, type);
    const cube = applyScramble(
        previewScramble,
        getScramblePreviewOrientation(type),
        getScramblePreviewSize(type),
    );
    const upFace = cube?.[0];
    if (!Array.isArray(upFace) || upFace.length === 0) {
        drawPlaceholderPreviewButtonFace();
        return;
    }

    const faceSize = Math.max(2, Math.round(Math.sqrt(upFace.length)));
    drawCubePreviewButtonFace(upFace, faceSize);
}

function renderScramblePreviewDisplays(scramble, type = getCurrentScrambleType()) {
    const normalizedScramble = String(scramble ?? '');
    const mainCanvas = getEl('cube-canvas');
    const promptCanvas = getEl('prompt-scramble-canvas');
    syncScramblePreviewCanvasLayout(type);

    if (!supportsScramblePreview(type)) {
        if (mainCanvas) clearCubeDisplay(mainCanvas);
        if (scramblePreviewModalCanvas) clearCubeDisplay(scramblePreviewModalCanvas);
        if (promptCanvas && promptCanvas.offsetParent !== null) clearCubeDisplay(promptCanvas);
        updateScramblePreviewButtonFace(normalizedScramble, type);
        return;
    }

    if (supportsMegaminxPreview(type)) {
        if (mainCanvas) updateMegaminxDisplay(mainCanvas, normalizedScramble);
        if (scramblePreviewModalCanvas) updateMegaminxDisplay(scramblePreviewModalCanvas, normalizedScramble);
        if (promptCanvas && promptCanvas.offsetParent !== null) updateMegaminxDisplay(promptCanvas, normalizedScramble);
        updateScramblePreviewButtonFace(normalizedScramble, type);
        return;
    }

    if (supportsPyraminxPreview(type)) {
        if (mainCanvas) updatePyraminxDisplay(mainCanvas, normalizedScramble);
        if (scramblePreviewModalCanvas) updatePyraminxDisplay(scramblePreviewModalCanvas, normalizedScramble);
        if (promptCanvas && promptCanvas.offsetParent !== null) updatePyraminxDisplay(promptCanvas, normalizedScramble);
        updateScramblePreviewButtonFace(normalizedScramble, type);
        return;
    }

    if (supportsSkewbPreview(type)) {
        if (mainCanvas) updateSkewbDisplay(mainCanvas, normalizedScramble);
        if (scramblePreviewModalCanvas) updateSkewbDisplay(scramblePreviewModalCanvas, normalizedScramble);
        if (promptCanvas && promptCanvas.offsetParent !== null) updateSkewbDisplay(promptCanvas, normalizedScramble);
        updateScramblePreviewButtonFace(normalizedScramble, type);
        return;
    }

    if (supportsSquare1Preview(type)) {
        if (mainCanvas) updateSquare1Display(mainCanvas, normalizedScramble);
        if (scramblePreviewModalCanvas) updateSquare1Display(scramblePreviewModalCanvas, normalizedScramble);
        if (promptCanvas && promptCanvas.offsetParent !== null) updateSquare1Display(promptCanvas, normalizedScramble);
        updateScramblePreviewButtonFace(normalizedScramble, type);
        return;
    }

    if (supportsClockPreview(type)) {
        if (mainCanvas) updateClockDisplay(mainCanvas, normalizedScramble);
        if (scramblePreviewModalCanvas) updateClockDisplay(scramblePreviewModalCanvas, normalizedScramble);
        if (promptCanvas && promptCanvas.offsetParent !== null) updateClockDisplay(promptCanvas, normalizedScramble);
        updateScramblePreviewButtonFace(normalizedScramble, type);
        return;
    }

    if (supportsFtoPreview(type)) {
        if (mainCanvas) updateFtoDisplay(mainCanvas, normalizedScramble);
        if (scramblePreviewModalCanvas) updateFtoDisplay(scramblePreviewModalCanvas, normalizedScramble);
        if (promptCanvas && promptCanvas.offsetParent !== null) updateFtoDisplay(promptCanvas, normalizedScramble);
        updateScramblePreviewButtonFace(normalizedScramble, type);
        return;
    }

    const previewScramble = mapScrambleForPreview(normalizedScramble, type);
    const orientation = getScramblePreviewOrientation(type);
    const previewSize = getScramblePreviewSize(type);
    if (mainCanvas) updateCubeDisplay(mainCanvas, previewScramble, orientation, previewSize);
    if (scramblePreviewModalCanvas) updateCubeDisplay(scramblePreviewModalCanvas, previewScramble, orientation, previewSize);
    if (promptCanvas && promptCanvas.offsetParent !== null) updateCubeDisplay(promptCanvas, previewScramble, orientation, previewSize);
    updateScramblePreviewButtonFace(normalizedScramble, type);
}

function scheduleScramblePreviewThemeRefresh() {
    if (scramblePreviewThemeRefreshTimeout) {
        window.clearTimeout(scramblePreviewThemeRefreshTimeout);
    }

    scramblePreviewThemeRefreshTimeout = window.setTimeout(() => {
        scramblePreviewThemeRefreshTimeout = 0;
        renderScramblePreviewDisplays(currentScramble, getCurrentScrambleType());
    }, 24);
}

function openScramblePreviewModal() {
    if (!scramblePreviewOverlayEl || isScramblePreviewModalOpen()) return;
    pushHistoryState();
    scramblePreviewOverlayEl.classList.add('active');
    blurManualTimeInput();
    scheduleScramblePreviewModalSizeSync();
    renderScramblePreviewDisplays(currentScramble);
}

function closeScramblePreviewModal({ isPopState = false } = {}) {
    if (!scramblePreviewOverlayEl || !isScramblePreviewModalOpen()) return;
    if (!isPopState) backToDismiss();
    scramblePreviewOverlayEl.classList.remove('active');
}

function initScramblePreviewModal() {
    scramblePreviewOverlayEl = getEl('scramble-preview-overlay');
    scramblePreviewModalCanvas = getEl('scramble-preview-modal-canvas');

    if (!scramblePreviewOverlayEl || !scramblePreviewModalCanvas) return;

    initCubeDisplay(scramblePreviewModalCanvas);

    const openBtn = getEl('btn-scramble-preview');
    const panelPreviewTrigger = getEl('cube-canvas-container');
    const closeBtn = getEl('scramble-preview-close');

    openBtn?.addEventListener('click', () => {
        if (selectRightPanelSecondary(RIGHT_PANEL_SECONDARY_SCRAMBLE)) {
            hideShortcutTooltip();
            openBtn.blur();
            return;
        }
        openScramblePreviewModal();
        hideShortcutTooltip();
        openBtn.blur();
    });

    panelPreviewTrigger?.addEventListener('click', () => {
        openScramblePreviewModal();
    });

    closeBtn?.addEventListener('click', () => {
        closeScramblePreviewModal();
    });

    let _scramblePreviewMouseDownTarget = null;
    let _scramblePreviewMouseUpTarget = null;
    scramblePreviewOverlayEl.addEventListener('mousedown', (event) => {
        _scramblePreviewMouseDownTarget = event.target;
    });
    scramblePreviewOverlayEl.addEventListener('mouseup', (event) => {
        _scramblePreviewMouseUpTarget = event.target;
    });
    scramblePreviewOverlayEl.addEventListener('click', (event) => {
        if (_scramblePreviewMouseDownTarget === scramblePreviewOverlayEl && _scramblePreviewMouseUpTarget === scramblePreviewOverlayEl) closeScramblePreviewModal();
        _scramblePreviewMouseDownTarget = null;
        _scramblePreviewMouseUpTarget = null;
    });

    document.addEventListener('keydown', (event) => {
        if (event.code !== 'Escape') return;
        if (!isScramblePreviewModalOpen()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        closeScramblePreviewModal();
    });

    const syncPreviewButtonFace = () => {
        scheduleScramblePreviewModalSizeSync();
        window.requestAnimationFrame(() => {
            updateScramblePreviewButtonFace(currentScramble, getCurrentScrambleType());
        });
    };

    window.addEventListener('resize', syncPreviewButtonFace);
    window.addEventListener('orientationchange', syncPreviewButtonFace);
    window.visualViewport?.addEventListener('resize', syncPreviewButtonFace);
    syncPreviewButtonFace();
}

const CASE_TRAINER_CONFIGS = Object.freeze({
    oll: {
        label: 'OLL',
        scrambleType: 'll',
        greyNonYellow: true,
        groupByCategory: true,
        hideCaseNames: true,
        cases: [],
        caseIds: OLL_CASE_IDS,
        getSelection: getOllCaseSelection,
        setSelection: setOllCaseSelection,
    },
    pll: {
        label: 'PLL',
        scrambleType: 'pll',
        greyNonYellow: false,
        groupByCategory: false,
        hideCaseNames: false,
        cases: [],
        caseIds: PLL_CASE_IDS,
        getSelection: getPllCaseSelection,
        setSelection: setPllCaseSelection,
    },
    cmll: {
        label: 'CMLL', scrambleType: 'cmll', greyNonYellow: false,
        groupByCategory: true, hideCaseNames: false,
        cases: [], caseIds: CMLL_CASE_IDS,
        getSelection: () => getTrainerCaseSelection('cmll'),
        setSelection: (ids) => setTrainerCaseSelection('cmll', ids),
    },
    zbll: {
        label: 'ZBLL', scrambleType: 'zbll', greyNonYellow: false,
        groupByCategory: true, hideCaseNames: false, filterByFamily: true,
        cases: [], caseIds: ZBLL_CASE_IDS,
        getSelection: () => getTrainerCaseSelection('zbll'),
        setSelection: (ids) => setTrainerCaseSelection('zbll', ids),
    },
});

const TRAINER_CASE_GROUP_ORDER = Object.freeze([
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
]);

function getTrainerCaseStatsSummary(entries) {
    const finiteTimes = entries
        .map(({ solve }) => getEffectiveTime(solve))
        .filter(Number.isFinite);
    const mean = finiteTimes.length > 0
        ? finiteTimes.reduce((sum, time) => sum + time, 0) / finiteTimes.length
        : null;
    const best = finiteTimes.length > 0
        ? finiteTimes.reduce((currentBest, time) => Math.min(currentBest, time), Infinity)
        : null;
    return {
        attempts: entries.length,
        mean,
        best,
    };
}

function formatTrainerStatValue(value) {
    return Number.isFinite(value) ? formatTime(value) : '—';
}

function createTrainerCasePreview(trainerCase, className, config = getActiveCaseTrainerConfig()) {
    const size = className === 'trainer-stat-preview' ? 62 : className === 'trainer-stats-detail-diagram' ? 86 : 108;
    const preview = createTrainerCaseSvg(trainerCase, document, { size, greyNonYellow: config.greyNonYellow });
    preview.classList.add(className);
    preview.dataset.caseId = trainerCase.id;
    preview.setAttribute('aria-hidden', 'true');
    return preview;
}

function getVisibleTrainerCases(config) {
    return config.filterByFamily && trainerCasesFamilyFilter
        ? config.cases.filter((entry) => entry.family === trainerCasesFamilyFilter)
        : config.cases;
}

// Keep checkboxes and keyboard navigation available throughout the full ZBLL
// list. Only create the more expensive SVGs as their rows approach the viewport.
function createGridPreviewRenderer(config, root, className) {
    trainerPreviewObservers.get(root)?.disconnect();
    trainerPreviewObservers.delete(root);
    const render = (entry) => createTrainerCasePreview(entry, className, config);
    if (!config.filterByFamily || trainerCasesFamilyFilter || typeof IntersectionObserver !== 'function') return render;

    const pending = new WeakMap();
    const observer = new IntersectionObserver((entries) => {
        for (const { target, isIntersecting } of entries) {
            if (!isIntersecting || !pending.has(target)) continue;
            observer.unobserve(target);
            target.replaceWith(render(pending.get(target)));
            pending.delete(target);
        }
    }, { root, rootMargin: '600px 0px' });
    trainerPreviewObservers.set(root, observer);
    let count = 0;
    return (entry) => {
        if (++count <= 36) return render(entry);
        const placeholder = document.createElement('span');
        placeholder.className = className;
        placeholder.setAttribute('aria-hidden', 'true');
        pending.set(placeholder, entry);
        observer.observe(placeholder);
        return placeholder;
    };
}

function renderTrainerStatsGrid(config, entriesByCase) {
    const gridEl = getEl('trainer-stats-grid');
    if (!gridEl) return;

    const previewFor = createGridPreviewRenderer(config, getEl('trainer-stats-overview'), 'trainer-stat-preview');
    const fragment = document.createDocumentFragment();
    let totalAttempts = 0;
    getVisibleTrainerCases(config).forEach((trainerCase) => {
        const entries = entriesByCase.get(trainerCase.id) || [];
        totalAttempts += entries.length;
        const summary = getTrainerCaseStatsSummary(entries);
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'trainer-stat-card';
        card.classList.toggle('has-solves', summary.attempts > 0);
        card.dataset.caseId = trainerCase.id;
        const preview = previewFor(trainerCase);

        const info = document.createElement('span');
        info.className = 'trainer-stat-info';

        const name = document.createElement('span');
        name.className = 'trainer-stat-name';
        name.textContent = trainerCase.gridLabel ?? trainerCase.name;

        const attempts = document.createElement('span');
        attempts.className = 'trainer-stat-attempts';
        attempts.textContent = `${summary.attempts} solve${summary.attempts === 1 ? '' : 's'}`;

        const mean = document.createElement('span');
        mean.className = 'trainer-stat-metric';
        mean.innerHTML = `mean <strong>${formatTrainerStatValue(summary.mean)}</strong>`;

        const best = document.createElement('span');
        best.className = 'trainer-stat-metric';
        best.innerHTML = `best <strong>${formatTrainerStatValue(summary.best)}</strong>`;

        info.append(name, attempts, mean, best);
        card.append(preview, info);
        fragment.appendChild(card);
    });
    gridEl.replaceChildren(fragment);
    const statusEl = getEl('trainer-stats-status');
    if (statusEl) statusEl.textContent = `${totalAttempts} included solve${totalAttempts === 1 ? '' : 's'}.`;
    window.requestAnimationFrame(syncTrainerCasesScrollbarWidth);
}

function syncTrainerStatsControls() {
    ['session', 'all'].forEach((scope) => {
        const button = getEl(`trainer-stats-scope-${scope}`);
        const active = trainerStatsScope === scope;
        button?.classList.toggle('active', active);
        button?.setAttribute('aria-pressed', String(active));
    });
}

async function collectTrainerStatsEntries(config, { scope, trainerId, sessionId = null }) {
    const caseIdSet = new Set(config.caseIds);
    const entriesByCase = new Map(config.caseIds.map((caseId) => [caseId, []]));
    const solveEntries = scope === 'all'
        ? (await sessionManager.getTrainerCaseSolvesSnapshot(trainerId)).map((solve) => ({
            solve,
            sessionId: solve.sessionId,
        }))
        : ((await sessionManager.ensureSessionSolvesLoaded(sessionId))?.solves || [])
            .map((solve, solveIndex) => ({
                solve,
                solveIndex,
                sessionId: solve.sessionId,
            }));

    solveEntries.forEach(({ solve, solveIndex, sessionId }) => {
        const metadata = solve?.trainerCase;
        if (metadata?.trainerId !== trainerId) return;
        const caseId = String(metadata.caseId ?? '').trim().toLowerCase();
        if (!caseIdSet.has(caseId)) return;
        entriesByCase.get(caseId).push({
            solve,
            solveIndex,
            sessionId,
        });
    });

    return entriesByCase;
}

function closeTrainerStatsDetailModal({ restoreFocus = true } = {}) {
    trainerStatsSelectedCaseId = null;
    trainerCasesOverlayEl?.classList.remove('secondary-active');
    if (trainerStatsDetailLayerEl) {
        trainerStatsDetailLayerEl.hidden = true;
        trainerStatsDetailLayerEl.setAttribute('aria-hidden', 'true');
    }
    const returnFocusEl = trainerStatsDetailReturnFocusEl;
    trainerStatsDetailReturnFocusEl = null;
    window.requestAnimationFrame(syncTrainerCasesScrollbarWidth);
    if (restoreFocus && returnFocusEl?.isConnected) {
        window.requestAnimationFrame(() => {
            if (!returnFocusEl.isConnected || !isTrainerCasesModalOpen()
                || trainerCasesActiveTab !== 'stats' || isTrainerStatsDetailModalOpen()) return;
            // Opening a solve rebuilds the overview, so its card can be offscreen.
            returnFocusEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            returnFocusEl.focus({ preventScroll: true });
        });
    }
}

function renderTrainerStatsDetail(caseId, entriesByCase, returnFocusEl = null) {
    const config = getActiveCaseTrainerConfig();
    const trainerCase = config.cases.find((entry) => entry.id === caseId);
    if (!trainerCase) {
        closeTrainerStatsDetailModal();
        return;
    }

    trainerStatsSelectedCaseId = caseId;
    if (returnFocusEl instanceof HTMLElement) trainerStatsDetailReturnFocusEl = returnFocusEl;
    const entries = [...(entriesByCase.get(caseId) || [])]
        .sort((left, right) => (right.solve.timestamp || 0) - (left.solve.timestamp || 0));
    const summary = getTrainerCaseStatsSummary(entries);
    const titleEl = getEl('trainer-stats-detail-title');
    const summaryEl = getEl('trainer-stats-detail-summary');
    const previewEl = getEl('trainer-stats-detail-preview');
    const timesEl = getEl('trainer-stats-times');
    previewEl?.replaceChildren(createTrainerCasePreview(trainerCase, 'trainer-stats-detail-diagram', config));
    if (titleEl) titleEl.textContent = `${trainerCase.name} Stats`;
    if (summaryEl) {
        summaryEl.textContent = `${summary.attempts} attempt${summary.attempts === 1 ? '' : 's'} · mean ${formatTrainerStatValue(summary.mean)} · best ${formatTrainerStatValue(summary.best)}`;
    }
    trainerCasesOverlayEl?.classList.add('secondary-active');
    if (trainerStatsDetailLayerEl) {
        trainerStatsDetailLayerEl.hidden = false;
        trainerStatsDetailLayerEl.setAttribute('aria-hidden', 'false');
    }
    window.requestAnimationFrame(() => {
        getEl('trainer-stats-detail-close')?.focus({ preventScroll: true });
    });
    if (!timesEl) return;

    if (entries.length === 0) {
        const emptyEl = document.createElement('p');
        emptyEl.className = 'trainer-stats-empty';
        emptyEl.textContent = 'No recorded solves for this case yet.';
        timesEl.replaceChildren(emptyEl);
        return;
    }

    const fragment = document.createDocumentFragment();
    entries.forEach(({ solve, sessionId }) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'trainer-stat-time';
        button.dataset.solveId = solve.id;
        button.dataset.sessionId = sessionId;

        const timeEl = document.createElement('span');
        timeEl.className = 'trainer-stat-time-value';
        timeEl.textContent = formatSolveTime(solve);

        button.appendChild(timeEl);
        fragment.appendChild(button);
    });
    timesEl.replaceChildren(fragment);
}

async function renderTrainerStats() {
    const config = getActiveCaseTrainerConfig();
    const trainerId = activeCaseTrainerId;
    const scope = trainerStatsScope;
    const sessionId = scope === 'session' ? sessionManager.getActiveSessionId() : null;
    const gridEl = getEl('trainer-stats-grid');
    const statusEl = getEl('trainer-stats-status');
    if (!gridEl) return;

    const requestId = ++trainerStatsRenderRequestId;
    trainerStatsEntriesContext = null;
    gridEl.setAttribute('aria-busy', 'true');
    gridEl.replaceChildren();
    trainerPreviewObservers.get(getEl('trainer-stats-overview'))?.disconnect();
    syncTrainerStatsControls();
    if (statusEl) statusEl.textContent = scope === 'all' ? 'Loading all sessions…' : 'Loading session…';

    let entriesByCase;
    try {
        entriesByCase = await collectTrainerStatsEntries(config, { scope, trainerId, sessionId });
    } catch (error) {
        if (requestId === trainerStatsRenderRequestId
            && activeCaseTrainerId === trainerId
            && trainerStatsScope === scope) {
            if (scope === 'session' && sessionManager.getActiveSessionId() !== sessionId) {
                void renderTrainerStats();
                return;
            }
            gridEl.setAttribute('aria-busy', 'false');
            if (statusEl) statusEl.textContent = 'Could not load trainer stats.';
        }
        console.error('Failed to load trainer stats:', error);
        return;
    }
    if (requestId !== trainerStatsRenderRequestId
        || activeCaseTrainerId !== trainerId
        || trainerStatsScope !== scope) return;
    if (scope === 'session' && sessionManager.getActiveSessionId() !== sessionId) {
        void renderTrainerStats();
        return;
    }

    trainerStatsEntriesContext = { trainerId, scope, sessionId, entriesByCase };
    gridEl.setAttribute('aria-busy', 'false');

    renderTrainerStatsGrid(config, entriesByCase);

    if (trainerStatsSelectedCaseId) {
        const selectedCard = gridEl.querySelector(`.trainer-stat-card[data-case-id="${trainerStatsSelectedCaseId}"]`);
        renderTrainerStatsDetail(trainerStatsSelectedCaseId, entriesByCase, selectedCard);
    } else {
        closeTrainerStatsDetailModal({ restoreFocus: false });
    }
}

function setTrainerCasesActiveTab(tabId) {
    trainerCasesActiveTab = tabId === 'stats' ? 'stats' : 'cases';
    ['cases', 'stats'].forEach((tab) => {
        const active = tab === trainerCasesActiveTab;
        const button = getEl(`trainer-cases-tab-${tab}`);
        const panel = getEl(`trainer-cases-panel-${tab}`);
        button?.classList.toggle('active', active);
        button?.setAttribute('aria-selected', String(active));
        if (button) button.tabIndex = active ? 0 : -1;
        panel?.classList.toggle('active', active);
        if (panel) panel.hidden = !active;
    });

    const config = getActiveCaseTrainerConfig();
    const summaryEl = getEl('trainer-cases-summary');
    if (summaryEl) {
        summaryEl.textContent = trainerCasesActiveTab === 'stats'
            ? `Review performance for each ${config.label} case.`
            : `Choose the cases that can appear when ${config.label} is selected.`;
    }

    if (trainerCasesActiveTab === 'stats') {
        void renderTrainerStats();
    } else {
        trainerStatsRenderRequestId += 1;
        trainerStatsEntriesContext = null;
        getEl('trainer-stats-grid')?.setAttribute('aria-busy', 'false');
        if (!trainerCasesSelectionInitialized) {
            renderTrainerCaseGrid();
        }
        window.requestAnimationFrame(syncTrainerCasesScrollbarWidth);
    }
}

function getActiveCaseTrainerConfig() {
    return CASE_TRAINER_CONFIGS[activeCaseTrainerId] || CASE_TRAINER_CONFIGS.oll;
}

function isTrainerCasesModalOpen() {
    return trainerCasesOverlayEl?.classList.contains('active') === true;
}

function isTrainerStatsDetailModalOpen() {
    return isTrainerCasesModalOpen()
        && trainerStatsDetailLayerEl != null
        && !trainerStatsDetailLayerEl.hidden;
}

function getTrainerCasesModalDraftSelection() {
    return getActiveCaseTrainerConfig().caseIds.filter((id) => trainerCasesDraft.has(id));
}

function isTrainerCasesSelectionDirty() {
    return trainerCasesDraft.size !== trainerCasesInitialSelection.length
        || trainerCasesInitialSelection.some((id) => !trainerCasesDraft.has(id));
}

function syncTrainerCaseGroupToggles() {
    document.querySelectorAll('#trainer-cases-grid .trainer-case-group').forEach((groupEl) => {
        const inputs = Array.from(groupEl.querySelectorAll('input[data-case-id]'));
        const selectedCount = inputs.filter((input) => input.checked).length;
        const allSelected = inputs.length > 0 && selectedCount === inputs.length;
        const noneSelected = selectedCount === 0;
        const toggleEl = groupEl.querySelector('.trainer-case-group-toggle');

        groupEl.classList.toggle('is-all-selected', allSelected);
        groupEl.classList.toggle('is-none-selected', noneSelected);
        groupEl.classList.toggle('is-partially-selected', !allSelected && !noneSelected);
        if (toggleEl) {
            toggleEl.setAttribute('aria-pressed', allSelected ? 'true' : (noneSelected ? 'false' : 'mixed'));
            toggleEl.setAttribute('aria-label', `${allSelected ? 'Disable' : 'Enable'} all ${groupEl.dataset.groupName} cases`);
        }
    });
}

function syncTrainerCasesModalCount() {
    const selectedCount = trainerCasesDraft.size;
    const config = getActiveCaseTrainerConfig();
    const countEl = getEl('trainer-cases-count');
    const saveButton = getEl('trainer-cases-save');

    if (countEl) countEl.textContent = `${selectedCount} of ${config.caseIds.length} selected`;
    if (saveButton) {
        saveButton.disabled = selectedCount === 0;
        saveButton.textContent = getSelectedScrambleType() === config.scrambleType
            ? 'Save cases'
            : `Save & switch to ${config.label}`;
    }
    syncTrainerCaseGroupToggles();
}

function setTrainerInputChecked(input, checked) {
    input.checked = checked;
    if (checked) trainerCasesDraft.add(input.dataset.caseId);
    else trainerCasesDraft.delete(input.dataset.caseId);
}

function applyTrainerBulkSelection(action) {
    document.querySelectorAll('#trainer-cases-grid input[data-case-id]').forEach((input) => {
        setTrainerInputChecked(input, action === 'all' ? true : action === 'none' ? false : !input.checked);
    });
    syncTrainerCasesModalCount();
}

function renderTrainerCaseGrid() {
    const config = getActiveCaseTrainerConfig();
    const gridEl = getEl('trainer-cases-grid');
    if (!gridEl) return;

    const cases = getVisibleTrainerCases(config);
    getEl('trainer-cases-selection-hint').textContent = trainerCasesFamilyFilter
        ? `Bulk actions affect only the ${trainerCasesFamilyFilter} family.`
        : '';
    const previewFor = createGridPreviewRenderer(config, gridEl, 'trainer-case-preview');
    const createCaseOption = (trainerCase) => {
        const optionEl = document.createElement('label');
        optionEl.className = 'trainer-case-option';
        if (config.hideCaseNames) optionEl.classList.add('trainer-case-option-preview-only');
        optionEl.title = config.hideCaseNames ? trainerCase.name : (trainerCase.category || trainerCase.name);

        const inputEl = document.createElement('input');
        inputEl.type = 'checkbox';
        inputEl.className = 'trainer-case-input';
        inputEl.dataset.caseId = trainerCase.id;
        inputEl.setAttribute('aria-label', trainerCase.name);

        inputEl.checked = trainerCasesDraft.has(trainerCase.id);
        const previewEl = previewFor(trainerCase);

        optionEl.append(inputEl, previewEl);
        if (!config.hideCaseNames) {
            const nameEl = document.createElement('span');
            nameEl.className = 'trainer-case-name';
            nameEl.textContent = trainerCase.gridLabel ?? trainerCase.name;
            optionEl.appendChild(nameEl);
        }
        return optionEl;
    };

    const fragment = document.createDocumentFragment();
    gridEl.classList.toggle('is-grouped', config.groupByCategory);
    if (config.groupByCategory) {
        const groupedCases = new Map();
        cases.forEach((trainerCase) => {
            const groupName = trainerCase.category || 'Other';
            if (!groupedCases.has(groupName)) groupedCases.set(groupName, []);
            groupedCases.get(groupName).push(trainerCase);
        });

        Array.from(groupedCases.entries())
            .sort(([firstGroupName], [secondGroupName]) => {
                const firstIndex = TRAINER_CASE_GROUP_ORDER.indexOf(firstGroupName);
                const secondIndex = TRAINER_CASE_GROUP_ORDER.indexOf(secondGroupName);
                const fallbackIndex = TRAINER_CASE_GROUP_ORDER.length;
                return (firstIndex === -1 ? fallbackIndex : firstIndex)
                    - (secondIndex === -1 ? fallbackIndex : secondIndex);
            })
            .forEach(([groupName, trainerCases]) => {
                const groupEl = document.createElement('section');
                groupEl.className = 'trainer-case-group';
                groupEl.dataset.groupName = groupName;
                groupEl.style.setProperty('--trainer-case-group-columns', Math.min(trainerCases.length, 6));

                const toggleEl = document.createElement('button');
                toggleEl.type = 'button';
                toggleEl.className = 'trainer-case-group-toggle';

                const titleEl = document.createElement('span');
                titleEl.className = 'trainer-case-group-title';
                titleEl.textContent = groupName;
                toggleEl.appendChild(titleEl);

                const groupGridEl = document.createElement('div');
                groupGridEl.className = 'trainer-case-group-grid';
                trainerCases.forEach((trainerCase) => groupGridEl.appendChild(createCaseOption(trainerCase)));
                groupEl.append(toggleEl, groupGridEl);
                fragment.appendChild(groupEl);
            });
    } else {
        cases.forEach((trainerCase) => fragment.appendChild(createCaseOption(trainerCase)));
    }
    gridEl.replaceChildren(fragment);
    trainerCasesSelectionInitialized = true;
    syncTrainerCasesModalCount();
}

function setupTrainerFamilyFilter(config) {
    const wrapper = getEl('trainer-family-filter');
    const select = getEl('trainer-family-select');
    trainerCasesFamilyFilter = config.filterByFamily ? (trainerCasesFamilyFilters.get(config.scrambleType) ?? '') : '';
    if (!wrapper || !select) return;
    wrapper.hidden = !config.filterByFamily;
    if (wrapper.hidden) return;
    const families = ['U', 'T', 'L', 'Anti-S', 'S', 'Pi', 'H', 'PLL'];
    select.replaceChildren(...['', ...families].map((family) => {
        const option = document.createElement('option');
        option.value = family;
        option.textContent = family || 'All families';
        return option;
    }));
    select.value = trainerCasesFamilyFilter;
}

function syncTrainerCasesScrollbarWidth() {
    [getEl('trainer-cases-grid'), getEl('trainer-stats-overview')].filter(Boolean).forEach((scrollEl) => {
        const scrollbarWidth = Math.max(0, scrollEl.offsetWidth - scrollEl.clientWidth);
        scrollEl.style.setProperty('--trainer-cases-scrollbar-width', `${scrollbarWidth}px`);
    });
}

let trainerCasesOpenRequestId = 0;

async function openTrainerCasesModal(trainerId, returnFocusEl = null, {
    initialTab = 'cases',
    initialCaseId = null,
    preserveHistoryState = false,
} = {}) {
    if (!trainerCasesOverlayEl || !CASE_TRAINER_CONFIGS[trainerId]) return;
    const requestId = ++trainerCasesOpenRequestId;
    await ensureTrainerCasesLoaded(trainerId);
    if (requestId !== trainerCasesOpenRequestId || !canOpenSettingsPanel()) return;
    if (!isTrainerCasesModalOpen()) {
        if (!preserveHistoryState || !adoptHistoryInterceptionState()) pushHistoryState();
    }
    activeCaseTrainerId = trainerId;
    trainerCasesReturnFocusEl = returnFocusEl instanceof HTMLElement ? returnFocusEl : null;
    const config = getActiveCaseTrainerConfig();
    setupTrainerFamilyFilter(config);
    trainerCasesInitialSelection = config.getSelection();
    trainerCasesDraft = new Set(trainerCasesInitialSelection);
    trainerCasesSelectionInitialized = false;
    getEl('trainer-cases-grid')?.replaceChildren();
    syncTrainerCasesModalCount();
    trainerCasesActiveTab = initialTab === 'stats' ? 'stats' : 'cases';
    trainerStatsEntriesContext = null;
    closeTrainerStatsDetailModal({ restoreFocus: false });
    trainerStatsSelectedCaseId = initialCaseId;
    trainerStatsRenderRequestId += 1;
    getEl('trainer-cases-title').textContent = `${config.label} Trainer`;
    setTrainerCasesActiveTab(trainerCasesActiveTab);
    if (getEl('trainer-cases-grid')) getEl('trainer-cases-grid').scrollTop = 0;
    if (getEl('trainer-stats-overview')) getEl('trainer-stats-overview').scrollTop = 0;
    trainerCasesOverlayEl.classList.add('active');
    trainerCasesOverlayEl.setAttribute('aria-hidden', 'false');
    window.requestAnimationFrame(() => {
        if (!isTrainerCasesModalOpen()) return;
        syncTrainerCasesScrollbarWidth();
        getEl('trainer-cases-close')?.focus({ preventScroll: true });
    });
}

function closeTrainerCasesModal({ isPopState = false, preserveHistoryState = false } = {}) {
    if (!isTrainerCasesModalOpen()) return;
    if (!isPopState && !preserveHistoryState) backToDismiss();
    closeTrainerStatsDetailModal({ restoreFocus: false });
    trainerStatsRenderRequestId += 1;
    trainerStatsEntriesContext = null;
    getEl('trainer-stats-grid')?.setAttribute('aria-busy', 'false');
    const returnFocusEl = trainerCasesReturnFocusEl;
    trainerCasesReturnFocusEl = null;
    trainerPreviewObservers.forEach((observer) => observer.disconnect());
    trainerPreviewObservers.clear();
    trainerCasesOverlayEl.classList.remove('active');
    trainerCasesOverlayEl.setAttribute('aria-hidden', 'true');
    window.requestAnimationFrame(() => {
        if (!isTrainerCasesModalOpen() && returnFocusEl?.isConnected) {
            returnFocusEl.focus({ preventScroll: true });
        }
    });
}

async function confirmTrainerCasesModalClose() {
    if (!isTrainerCasesSelectionDirty()) return true;
    if (trainerCasesCloseConfirmationPending) return false;

    trainerCasesCloseConfirmationPending = true;
    const returnFocusEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    try {
        const shouldDiscard = await customConfirmChoice('Discard unsaved case selection changes?', {
            cancelLabel: 'Keep editing',
            okLabel: 'Discard changes',
            okValue: true,
            okClassName: 'btn-danger',
            defaultAction: 'cancel',
        });
        if (shouldDiscard === true) return true;
        if (returnFocusEl?.isConnected) {
            window.requestAnimationFrame(() => returnFocusEl.focus({ preventScroll: true }));
        }
        return false;
    } finally {
        trainerCasesCloseConfirmationPending = false;
    }
}

async function requestCloseTrainerCasesModal({ isPopState = false } = {}) {
    if (!(await confirmTrainerCasesModalClose())) {
        if (!adoptHistoryInterceptionState()) pushHistoryState();
        return false;
    }

    // A dirty modal's confirmation creates a replacement marker after Back
    // consumes the original. Adopt and dismiss it just like an explicit close.
    if (isPopState && adoptHistoryInterceptionState()) {
        closeTrainerCasesModal();
        return true;
    }

    closeTrainerCasesModal({ isPopState });
    return true;
}

function initTrainerCasesModal() {
    trainerCasesOverlayEl = getEl('trainer-cases-overlay');
    trainerStatsDetailLayerEl = getEl('trainer-stats-detail-layer');
    const gridEl = getEl('trainer-cases-grid');
    const trainerStatsButton = getEl('btn-trainer-stats');
    if (!trainerCasesOverlayEl || !gridEl) return;

    window.addEventListener('resize', syncTrainerCasesScrollbarWidth);
    trainerStatsButton?.addEventListener('click', () => {
        const trainerId = trainerStatsButton.dataset.trainerId;
        if (!trainerId || !CASE_TRAINER_CONFIGS[trainerId]) return;
        closeScrambleTypeMenus();
        hideShortcutTooltip();
        openTrainerCasesModal(trainerId, trainerStatsButton, { initialTab: 'stats' });
    });
    getEl('trainer-family-select')?.addEventListener('change', (event) => {
        trainerCasesFamilyFilter = event.target.value;
        trainerCasesFamilyFilters.set(getActiveCaseTrainerConfig().scrambleType, trainerCasesFamilyFilter);
        trainerCasesSelectionInitialized = false;
        if (trainerCasesActiveTab === 'cases') renderTrainerCaseGrid();
        else if (trainerStatsEntriesContext) {
            renderTrainerStatsGrid(getActiveCaseTrainerConfig(), trainerStatsEntriesContext.entriesByCase);
        }
        getEl('trainer-cases-grid').scrollTop = 0;
        getEl('trainer-stats-overview').scrollTop = 0;
        window.requestAnimationFrame(syncTrainerCasesScrollbarWidth);
    });
    gridEl.addEventListener('change', (event) => {
        if (!event.target.matches('input[data-case-id]')) return;
        setTrainerInputChecked(event.target, event.target.checked);
        syncTrainerCasesModalCount();
    });
    gridEl.addEventListener('click', (event) => {
        const toggleEl = event.target.closest('.trainer-case-group-toggle');
        if (!toggleEl || !gridEl.contains(toggleEl)) return;
        const groupEl = toggleEl.closest('.trainer-case-group');
        const inputs = Array.from(groupEl?.querySelectorAll('input[data-case-id]') || []);
        const shouldSelect = !inputs.every((input) => input.checked);
        inputs.forEach((input) => setTrainerInputChecked(input, shouldSelect));
        syncTrainerCasesModalCount();
    });
    getEl('trainer-cases-select-all')?.addEventListener('click', () => applyTrainerBulkSelection('all'));
    getEl('trainer-cases-select-none')?.addEventListener('click', () => applyTrainerBulkSelection('none'));
    getEl('trainer-cases-invert')?.addEventListener('click', () => applyTrainerBulkSelection('invert'));
    getEl('trainer-cases-close')?.addEventListener('click', () => void requestCloseTrainerCasesModal());
    getEl('trainer-cases-cancel')?.addEventListener('click', () => void requestCloseTrainerCasesModal());
    getEl('trainer-cases-tab-cases')?.addEventListener('click', () => setTrainerCasesActiveTab('cases'));
    getEl('trainer-cases-tab-stats')?.addEventListener('click', () => setTrainerCasesActiveTab('stats'));
    getEl('trainer-cases-overlay')?.querySelector('.trainer-cases-tabs')?.addEventListener('keydown', (event) => {
        const tabs = ['cases', 'stats'];
        const currentIndex = tabs.indexOf(trainerCasesActiveTab);
        let nextIndex = currentIndex;

        if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
        else if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabs.length;
        else if (event.key === 'Home') nextIndex = 0;
        else if (event.key === 'End') nextIndex = tabs.length - 1;
        else return;

        event.preventDefault();
        const nextTab = tabs[nextIndex];
        setTrainerCasesActiveTab(nextTab);
        getEl(`trainer-cases-tab-${nextTab}`)?.focus({ preventScroll: true });
    });
    getEl('trainer-stats-scope-session')?.addEventListener('click', () => {
        if (trainerStatsScope === 'session') return;
        trainerStatsScope = 'session';
        trainerStatsSelectedCaseId = null;
        void renderTrainerStats();
    });
    getEl('trainer-stats-scope-all')?.addEventListener('click', () => {
        if (trainerStatsScope === 'all') return;
        trainerStatsScope = 'all';
        trainerStatsSelectedCaseId = null;
        void renderTrainerStats();
    });
    getEl('trainer-stats-grid')?.addEventListener('click', (event) => {
        const card = event.target.closest('.trainer-stat-card[data-case-id]');
        if (!card) return;
        const caseId = card.dataset.caseId;
        const context = trainerStatsEntriesContext;
        if (!context
            || context.trainerId !== activeCaseTrainerId
            || context.scope !== trainerStatsScope
            || (context.scope === 'session' && context.sessionId !== sessionManager.getActiveSessionId())
            || !isTrainerCasesModalOpen()
            || trainerCasesActiveTab !== 'stats') return;
        renderTrainerStatsDetail(caseId, context.entriesByCase, card);
    });
    getEl('trainer-stats-detail-close')?.addEventListener('click', closeTrainerStatsDetailModal);
    getEl('trainer-stats-times')?.addEventListener('click', async (event) => {
        const button = event.target.closest('.trainer-stat-time[data-solve-id]');
        if (!button) return;
        const trainerId = activeCaseTrainerId;
        const caseId = trainerStatsSelectedCaseId;
        const session = await sessionManager.ensureSessionSolvesLoaded(button.dataset.sessionId);
        if (!isTrainerCasesModalOpen() || activeCaseTrainerId !== trainerId || trainerStatsSelectedCaseId !== caseId) return;
        const solveIndex = session?.solves?.findIndex((solve) => solve.id === button.dataset.solveId) ?? -1;
        const solve = solveIndex >= 0 ? session.solves[solveIndex] : null;
        if (!solve) return;
        const config = getActiveCaseTrainerConfig();
        const trainerCase = config.cases.find((entry) => entry.id === trainerStatsSelectedCaseId);
        const returnContext = {
            trainerId: activeCaseTrainerId,
            caseId: trainerStatsSelectedCaseId,
            scope: trainerStatsScope,
            returnFocusEl: trainerCasesReturnFocusEl,
        };
        if (!(await confirmTrainerCasesModalClose())) return;
        trainerCasesReturnFocusEl = null;
        closeTrainerCasesModal({ preserveHistoryState: true });
        setModalCloseHandler(async () => {
            trainerStatsScope = returnContext.scope;
            await openTrainerCasesModal(returnContext.trainerId, returnContext.returnFocusEl, {
                initialTab: 'stats',
                initialCaseId: returnContext.caseId,
                preserveHistoryState: true,
            });
        });
        showSolveDetail(solve, solveIndex, null, {
            enableStatNavigation: false,
            detailLabel: trainerCase?.name || config.label,
        });
    });
    getEl('trainer-cases-save')?.addEventListener('click', async () => {
        const config = getActiveCaseTrainerConfig();
        const selection = getTrainerCasesModalDraftSelection();
        if (selection.length === 0) return;
        config.setSelection(selection);
        await applyActiveSessionScrambleType(config.scrambleType, {
            loadScramble: false,
            allowWhileLoading: true,
        });
        closeTrainerCasesModal();

        if (getSelectedScrambleType() === config.scrambleType && !battleManager.isJoined()) {
            await reloadScrambleForSelectedType();
        }
    });

    let trainerCasesMouseDownTarget = null;
    let trainerCasesMouseUpTarget = null;
    trainerCasesOverlayEl.addEventListener('mousedown', (event) => {
        trainerCasesMouseDownTarget = event.target;
    });
    trainerCasesOverlayEl.addEventListener('mouseup', (event) => {
        trainerCasesMouseUpTarget = event.target;
    });
    trainerCasesOverlayEl.addEventListener('click', () => {
        if (trainerCasesMouseDownTarget === trainerCasesOverlayEl
            && trainerCasesMouseUpTarget === trainerCasesOverlayEl) {
            void requestCloseTrainerCasesModal();
        }
        trainerCasesMouseDownTarget = null;
        trainerCasesMouseUpTarget = null;
    });
    let trainerStatsDetailMouseDownTarget = null;
    let trainerStatsDetailMouseUpTarget = null;
    trainerStatsDetailLayerEl?.addEventListener('mousedown', (event) => {
        trainerStatsDetailMouseDownTarget = event.target;
    });
    trainerStatsDetailLayerEl?.addEventListener('mouseup', (event) => {
        trainerStatsDetailMouseUpTarget = event.target;
    });
    trainerStatsDetailLayerEl?.addEventListener('click', () => {
        if (trainerStatsDetailMouseDownTarget === trainerStatsDetailLayerEl
            && trainerStatsDetailMouseUpTarget === trainerStatsDetailLayerEl) {
            closeTrainerStatsDetailModal();
        }
        trainerStatsDetailMouseDownTarget = null;
        trainerStatsDetailMouseUpTarget = null;
    });
    document.addEventListener('keydown', (event) => {
        if (!isTrainerCasesModalOpen()) return;
        if (event.code === 'Escape') {
            event.preventDefault();
            event.stopImmediatePropagation();
            if (trainerStatsDetailLayerEl && !trainerStatsDetailLayerEl.hidden) {
                closeTrainerStatsDetailModal();
            } else {
                void requestCloseTrainerCasesModal();
            }
            return;
        }
        if (event.key !== 'Tab') return;

        const focusRoot = trainerStatsDetailLayerEl && !trainerStatsDetailLayerEl.hidden
            ? trainerStatsDetailLayerEl
            : trainerCasesOverlayEl;
        const focusableEls = Array.from(focusRoot.querySelectorAll(
            'button:not(:disabled), input:not(:disabled), select:not(:disabled), [href], [tabindex]:not([tabindex="-1"])',
        )).filter((element) => element instanceof HTMLElement && element.tabIndex >= 0 && !element.closest('[hidden]'));
        if (focusableEls.length === 0) {
            event.preventDefault();
            return;
        }

        const firstEl = focusableEls[0];
        const lastEl = focusableEls[focusableEls.length - 1];
        if (!focusRoot.contains(document.activeElement)) {
            event.preventDefault();
            firstEl.focus();
        } else if (event.shiftKey && document.activeElement === firstEl) {
            event.preventDefault();
            lastEl.focus();
        } else if (!event.shiftKey && document.activeElement === lastEl) {
            event.preventDefault();
            firstEl.focus();
        }
    });
}

// ──── Bootstrap ────
let storageUpgradeBlockedAlertShown = false;

function initStorageUpgradeBlockedAlert() {
    window.addEventListener('ukratimer:dbUpgradeBlocked', (event) => {
        if (storageUpgradeBlockedAlertShown) return;
        storageUpgradeBlockedAlertShown = true;
        window.alert(event.detail?.message || 'UkraTimer storage upgrade is blocked. Close other UkraTimer tabs, then reload this page.');
    }, { once: true });
}

function scheduleIdleTaskWhenNotSolving(task, { idleTimeout = 2500, fallbackDelay = 1000, retryDelay = 1000 } = {}) {
    const run = () => {
        if (document.body?.classList.contains('solving')) {
            window.setTimeout(() => {
                scheduleIdleTaskWhenNotSolving(task, { idleTimeout, fallbackDelay: retryDelay, retryDelay });
            }, retryDelay);
            return;
        }
        task();
    };

    if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(run, { timeout: idleTimeout });
    } else {
        window.setTimeout(run, fallbackDelay);
    }
}

function scheduleDeferredServiceWorkerRegistration() {
    const start = () => {
        scheduleIdleTaskWhenNotSolving(() => {
            void registerServiceWorker();
        }, { idleTimeout: 2500, fallbackDelay: 1000 });
    };

    if (document.readyState === 'complete') {
        start();
    } else {
        window.addEventListener('load', start, { once: true });
    }
}

function scheduleBackgroundDailyStreakHydration() {
    const isEnabled = normalizeDailyStreakGoal(settings.get('dailyStreakGoal')) > 0;
    dailyStreakStore.setTrackingEnabled(isEnabled);
    if (!isEnabled) return;

    scheduleIdleTaskWhenNotSolving(() => {
        if (normalizeDailyStreakGoal(settings.get('dailyStreakGoal')) <= 0) return;
        void dailyStreakStore.init().then(() => {
            updateDailyStreakUI();
        }).catch((error) => {
            console.warn('Unable to refresh daily streak entries in background:', error);
        });
    }, { idleTimeout: 2000, fallbackDelay: 300 });
}

async function init() {
    initStorageUpgradeBlockedAlert();
    initInspectionSpeechUnlockState();
    scheduleDeferredServiceWorkerRegistration();
    const sessionInitPromise = sessionManager.init();
    initCubeDisplay(document.getElementById('cube-canvas'));
    initScramblePreviewModal();
    initTrainerCasesModal();
    populateScrambleTypeMenus();
    void preloadScrambleEngines();
    await sessionInitPromise;
    initThemeBackgroundImage();
    await syncScrambleTypeWithActiveSession();
    if (sessionManager.getSessions().some((session) => session?.scrambleType === '444')) {
        void preloadScrambleEngines(getSelectedScrambleType(), { preCache444: true });
    }
    const shouldLoadInitialScramble = !syncInitialScrambleUI();
    if (shouldLoadInitialScramble) {
        // Kick off initial scramble immediately without waiting for secondary UI/modal wiring
        void loadNewScramble();
    }
    initModal();
    setModalRetryHandler(retrySolveFromDetail);
    initSaveRecoveryNotice();
    initMissingSessionNotice();
    _dailyStreakModalInitOptions = {
        requestHistoryState: pushHistoryState,
        dismissHistoryState: backToDismiss,
    };
    setModalStatNavigator(openShortcutStatDetail);
    initShortcutTooltips();
    syncModalStatNavigation();
    timer.init(
        document.getElementById('timer-display'),
        [
            document.getElementById('timer-display'),
            document.getElementById('center-panel'),
            document.getElementById('scramble-bar'),
        ],
    );
    timer.setStartGuard(() => _swUpdateReloadPending
        ? 'Reloading for an update.'
        : battleManager.getStartBlockReason());
    initGraph(document.getElementById('graph-canvas'));
    syncScrambleTypeMenus();
    initBattleControls();

    // Wire events
    timer.on('stopped', onSolveComplete);
    timer.on('started', onTimerStarted);
    timer.on('started', closeDailyStreakMobilePopup);
    timer.on('phaseSplit', onTimerPhaseSplit);
    timer.on('stateChange', onTimerStateChange);
    timer.on('displayChange', onTimerDisplayChange);
    timer.on('inspectionAlert', onInspectionAlert);
    timer.on('typingInspectionDone', () => {
        if (isPersistentTypingEntryModeEnabled()) {
            syncPersistentManualEntryMode();
        }
    });

    if (getSelectedTimeEntryMode() === TIME_ENTRY_MODE_STACKMAT) {
        void ensureStackmatInput();
    } else if (getSelectedTimeEntryMode() === TIME_ENTRY_MODE_BLUETOOTH) {
        void ensureBluetoothTimerInput();
    }

    dailyStreakStore.setTrackingEnabled(normalizeDailyStreakGoal(settings.get('dailyStreakGoal')) > 0);
    dailyStreakStore.onChange(() => {
        updateDailyStreakUI();
    });

    sessionManager.on('solveAdded', (solve) => {
        dailyStreakStore.upsertSolve(solve);
        refreshSessionList();
        if (!_skipSolveAddedRefresh) refreshUI();
    });
    sessionManager.on('solvesRecovered', (solves) => {
        solves.forEach((solve) => dailyStreakStore.upsertSolve(solve));
    });
    sessionManager.on('solvePersisted', () => {
        incrementAutoExportSolveSequence();
        scheduleAutoExportEvery100Solves();
    });
    sessionManager.on('solveUpdated', (solve, updateInfo = {}) => {
        dailyStreakStore.updateSolve(solve);
        if (updateInfo.affectsStats !== false) {
            updateSolveInStatsCache(solve, updateInfo);
        }

        const battleRoundId = battleManager.getLocalSolveRoundId(solve.timestamp);
        if (battleRoundId != null) {
            syncBattlePenalty(battleRoundId, solve.penalty);
        }

        refreshUI();
    });
    sessionManager.on('solveDeleted', (solveIdOrIds) => {
        dailyStreakStore.deleteSolve(solveIdOrIds);
        battleManager.handleLocalSolveDeleted(solveIdOrIds);
        if (window._isBulkAction) return;
        refreshSessionList();
        rebuildStatsCache();
        refreshUI();
    });
    sessionManager.on('solveMoved', ({ solve, solves } = {}) => {
        const movedSolves = Array.isArray(solves) ? solves : (solve ? [solve] : []);
        dailyStreakStore.updateMovedSolves(movedSolves);
        if (window._isBulkAction) return;
        refreshSessionList();
        rebuildStatsCache();
        refreshUI();
    });
    sessionManager.on('sessionChanged', onSessionChanged);
    sessionManager.on('sessionDeleted', ({ solveIds } = {}) => {
        if (Array.isArray(solveIds) && solveIds.length > 0) {
            dailyStreakStore.deleteSolve(solveIds);
            battleManager.handleLocalSolveDeleted(solveIds);
        }
        refreshSessionList();
        rebuildStatsCache();
        refreshUI();
    });
    ensureAutoExportSolveSequenceFloor();
    syncMultiPhaseBodyClass();

    settings.on('change', (key, _value, signalType = 'modify') => {
        const isSessionContextChange = signalType === 'session';
        if (key === 'inspectionAlerts') clearInspectionAlert();
        if (key === 'inspectionAlerts' || key === 'inspectionTime') {
            syncInspectionSpeechUnlockPromptVisibility();
        }
        if (key === 'newBestPopupEnabled' && !settings.get('newBestPopupEnabled')) clearNewBestAlert();
        if (key === 'dailyStreakGoal') {
            scheduleBackgroundDailyStreakHydration();
        }
        if (key === 'statsFilter' || key === 'customFilterDuration' || key === 'showDelta' || key === 'deltaReference' || key === 'theme' || key === 'customThemes' || key.startsWith('graphColor') || key.startsWith('graphLine') || key === 'graphTooltipDateEnabled' || key === 'newBestColor' || key === 'summaryStatsPreset' || key === 'summaryStatsCustom' || key === 'summaryStatsList' || key === 'mainStatsSource' || key.startsWith('solvesTableStat') || key === TIME_TABLE_VERTICAL_GRID_LINES_SETTING || key === 'multiPhaseCount' || key === 'dailyStreakGoal') {
            if (key === 'statsFilter' || key === 'customFilterDuration') rebuildStatsCache();
            if (key === 'summaryStatsPreset' || key === 'summaryStatsCustom' || key === 'summaryStatsList') {
                syncModalStatNavigation();
                renderKeyboardShortcuts();
            }
            if (key.startsWith('graphLine')) {
                syncGraphLineLabels();
            }
            if (!isSessionContextChange) {
                refreshUI();
            }
        }
        if (key === SOLVES_PANEL_WIDTH_CONSTRAINED_SETTING) {
            syncSolvesPanelWidthPreferenceFromSettings();
            renderSolvesTable();
            scheduleViewportLayoutSync();
        }
        if (key === 'multiPhaseCount') {
            const configuredPhaseCount = getConfiguredPhaseCount();
            syncMultiPhaseBodyClass(configuredPhaseCount);
            if (configuredPhaseCount <= 1) {
                renderPhaseSplitDisplay([]);
            } else {
                syncPhaseSplitDisplayFromSolves();
            }
        }
        if (key === 'timeEntryMode') {
            clearPenaltyShortcutAlert();
            syncPersistentManualEntryMode();
            const attemptConnect = pendingHardwareModeReconnect && isHardwareTimeEntryMode(getSelectedTimeEntryMode());
            pendingHardwareModeReconnect = false;
            void reconcileHardwareTimeEntryMode({ attemptConnect });
        }
        if (key === 'cameraBackgroundEnabled' || key === 'cameraBackgroundSuspended') {
            void syncCameraBackgroundMode();
            renderBattlePreviewPanel();
            scheduleViewportLayoutSync();
        }
        if (key === 'cameraRightPanelSecondary') {
            syncCameraBackgroundTimerPlacement();
            syncBattleAuxButtons();
            scheduleViewportLayoutSync();
        }
        if (key === 'battleRightPanelSecondary') {
            renderBattlePreviewPanel();
            scheduleViewportLayoutSync();
        }
        if (key === 'centerTimer' || key === 'displayFont' || key === 'pillSize' || key === 'largeScrambleText') {
            scheduleViewportLayoutSync();
            if (key === 'pillSize') syncDesktopTimerInfoPills();
        }
    });
    settings.on('reset', () => {
        invalidatePhaseSourceTimeColumnWidthCache();
        const configuredPhaseCount = getConfiguredPhaseCount();
        syncMultiPhaseBodyClass(configuredPhaseCount);
        if (configuredPhaseCount <= 1) {
            renderPhaseSplitDisplay([]);
        } else {
            syncPhaseSplitDisplayFromSolves();
        }
        syncSolvesPanelWidthPreferenceFromSettings();
        renderSolvesTable();
        clearPenaltyShortcutAlert();
        syncPersistentManualEntryMode();
        void reconcileHardwareTimeEntryMode();
        void syncCameraBackgroundMode();
        renderBattlePreviewPanel();
        scheduleViewportLayoutSync();
    });

    // Init UI
    initCustomSelectMenus();
    refreshSessionList();
    rebuildStatsCache();
    refreshHardwareInputStatus();
    refreshUI();
    scheduleLazySettingsPanelInit();
    initScrambleGeneratorControls();
    initChangelogControls();
    void syncCameraBackgroundMode();
    initInspectionSpeechUnlockPrompt();
    initInspectionCancelControl();
    initShortcutsOverlay();
    initSessionControls();
    initFilterControls();
    initSearchMenu();
    initCollapsiblePanels();
    initZenMode();
    initCameraBackgroundToggleButton();
    initScrambleControls();
    initDailyStreakMobileControl();
    initTimerInfoControls();
    initTableSorting();
    initPhaseInfoScrollSync();
    initPhaseInfoBoundedHorizontalScroll();
    initSolvesPanelWidthToggle();
    initGraphLineToggles();
    initGraphDistributionButton();
    initSessionStatsModal();
    initMobilePanels();
    initTimerQuickActions();
    syncPersistentManualEntryMode();
    initKeyboardShortcuts();
    initTimerClick();
    let _viewportResizeRafId = 0;
    let _resizeTableTimerId = 0;
    const handleViewportResize = () => {
        if (!_viewportResizeRafId) {
            _viewportResizeRafId = window.requestAnimationFrame(() => {
                _viewportResizeRafId = 0;
                scheduleViewportLayoutSync();
                syncMobileSummaryDisplays();
                syncDesktopTimerInfoPills();
                syncTimerPopupStacking();
                syncSessionInfoPlacement();
            });
        }
        window.clearTimeout(_resizeTableTimerId);
        _resizeTableTimerId = window.setTimeout(() => {
            _resizeTableTimerId = 0;
            renderSolvesTable();
        }, 80);
    };
    window.addEventListener('resize', handleViewportResize, { passive: true });
    window.addEventListener('orientationchange', handleViewportResize, { passive: true });
    scheduleViewportLayoutSync();
    scheduleBackgroundDailyStreakHydration();

    graphEvents.on('nodeClick', (payload) => {
        const interaction = typeof payload === 'number' ? { idx: payload } : payload;
        const solves = sessionManager.getFilteredSolves();
        const stats = statsCache.getStats();
        let idx = interaction?.idx;
        if (interaction?.solveId) {
            const resolvedIndex = solves.findIndex((solve) => solve.id === interaction.solveId);
            if (resolvedIndex >= 0) {
                idx = resolvedIndex;
            }
        }
        if (idx >= 0 && idx < solves.length) {
            if (interaction?.source === 'touch') {
                armModalGhostClickGuard({
                    x: interaction.clientX,
                    y: interaction.clientY,
                });
            }
            const isBest = getEffectiveTime(solves[idx]) === stats.best.time;
            showSolveDetail(solves[idx], idx, isBest);
        }
    });
}

function initMobilePanels() {
    document.querySelectorAll('.mobile-panel-tab').forEach((btn) => {
        btn.addEventListener('click', () => {
            setActiveMobilePanel(btn.dataset.mobilePanel);
        });
    });

    document.querySelectorAll('#mobile-summary-card [data-mobile-summary-action]').forEach((cell) => {
        cell.addEventListener('click', () => {
            if (!mobileViewportQuery.matches) return;

            const action = cell.dataset.mobileSummaryAction;
            if (action === 'stats') {
                setActiveMobilePanel('stats');
                return;
            }

            const solves = sessionManager.getFilteredSolves();
            if (solves.length === 0) return;

            const stats = statsCache.getStats();
            openStatDetailAtIndex(action, solves, stats, solves.length - 1);
        });
    });

    const handleViewportChange = () => syncMobilePanelState();
    if (typeof mobileViewportQuery.addEventListener === 'function') {
        mobileViewportQuery.addEventListener('change', handleViewportChange);
    } else {
        mobileViewportQuery.addListener(handleViewportChange);
    }

    if (typeof coarsePointerQuery.addEventListener === 'function') {
        coarsePointerQuery.addEventListener('change', handleViewportChange);
    } else {
        coarsePointerQuery.addListener(handleViewportChange);
    }

    syncMobilePanelState();
}

// ──── Graph Line Toggles ────
function syncGraphLineLabels(timeLabelOverride = null) {
    const source = getSelectedMainStatsSource(sessionManager.getFilteredSolves());
    const timeLabel = timeLabelOverride || getMainStatsSourceLabel(source);
    const legendTimeLabelEl = document.getElementById('graph-legend-time-label');
    if (legendTimeLabelEl) legendTimeLabelEl.textContent = timeLabel;

    const timeToggleBtn = document.querySelector('.graph-line-toggle[data-line="time"]');
    if (timeToggleBtn) {
        timeToggleBtn.dataset.mobileLabel = timeLabel.toUpperCase();
        timeToggleBtn.title = `Toggle ${timeLabel} line`;
        timeToggleBtn.setAttribute('aria-label', `Toggle ${timeLabel} line`);
    }

    const lineDefs = getGraphLineDefinitions();
    lineDefs.forEach(({ id, statType }) => {
        const legendLabelEl = document.getElementById(`graph-legend-${id}-label`);
        if (legendLabelEl) legendLabelEl.textContent = statType;

        const toggleBtn = document.getElementById(`graph-line-toggle-${id}`);
        if (!toggleBtn) return;
        toggleBtn.dataset.mobileLabel = statType.toUpperCase();
        toggleBtn.title = `Toggle ${statType} line`;
    });
}

function initGraphLineToggles() {
    const vis = getLineVisibility();
    document.querySelectorAll('.graph-line-toggle').forEach(btn => {
        const line = btn.dataset.line;
        // Restore persisted state
        if (!vis[line]) btn.classList.remove('active');

        btn.addEventListener('click', () => {
            const isActive = btn.classList.toggle('active');
            setLineVisibility(line, isActive);
        });
    });

    syncGraphLineLabels();
}

function initGraphDistributionButton() {
    const button = document.getElementById('btn-graph-distribution');
    if (!button) return;

    button.addEventListener('click', showScopedTimeDistribution);
}

// ──── Timer Info Click ────
function initTimerInfoControls() {
    const ao5Box = document.getElementById('info-ao5-box');
    const ao12Box = document.getElementById('info-ao12-box');

    ao5Box.addEventListener('click', () => {
        const solves = sessionManager.getFilteredSolves();
        if (solves.length === 0) return;
        const stats = statsCache.getStats();
        openStatDetailAtIndex('ao5', solves, stats, solves.length - 1);
    });

    ao12Box.addEventListener('click', () => {
        const solves = sessionManager.getFilteredSolves();
        if (solves.length === 0) return;
        const stats = statsCache.getStats();
        openStatDetailAtIndex('ao12', solves, stats, solves.length - 1);
    });
}

// ──── Timer Click ────
function initTimerClick() {
    const timerDisplay = document.getElementById('timer-display');
    if (!timerDisplay) return;

    timerDisplay.addEventListener('click', () => {
        if (mobileViewportQuery.matches) return;
        if (settings.get('backgroundSpacebarEnabled') && getSelectedTimeEntryMode() === TIME_ENTRY_MODE_TIMER) return;
        const state = timer.getState();
        // Open modal when timer is not actively solving.
        if (state === 'idle' || state === 'stopped') {
            const solves = sessionManager.getFilteredSolves();
            if (solves.length > 0) {
                // Open the most recent solve (at the end of the array)
                const idx = solves.length - 1;
                const stats = statsCache.getStats();
                const isBest = getEffectiveTime(solves[idx]) === stats.best.time;
                showSolveDetail(solves[idx], idx, isBest);
            }
        }
    });
}

function initTimerQuickActions() {
    const centerPanel = getEl('center-panel');
    const manualEntryEl = getEl('manual-time-entry');
    const hiddenInput = getEl('manual-time-hidden-input');
    const submitBtn = getEl('manual-time-submit');
    const quickActionsEl = getEl('timer-quick-actions');
    const plus2Btn = getEl('timer-action-plus2');
    const dnfBtn = getEl('timer-action-dnf');
    const deleteBtn = getEl('timer-action-delete');
    const commentBtn = getEl('timer-action-comment');
    if (!centerPanel || !manualEntryEl || !hiddenInput) return;

    plus2Btn?.addEventListener('click', () => {
        const lastSolve = getLastSessionSolve();
        if (!lastSolve) return;
        sessionManager.togglePenalty(lastSolve.id, '+2');
        updateQuickActionButtons();
    });

    dnfBtn?.addEventListener('click', () => {
        const lastSolve = getLastSessionSolve();
        if (!lastSolve) return;
        sessionManager.togglePenalty(lastSolve.id, 'DNF');
        updateQuickActionButtons();
    });

    deleteBtn?.addEventListener('click', async () => {
        const lastSolve = getLastSessionSolve();
        if (!lastSolve) return;
        const confirmed = await customConfirm('Are you sure you want to delete the last solve?');
        if (!confirmed) return;
        sessionManager.deleteSolve(lastSolve.id);
        updateQuickActionButtons();
    });

    commentBtn?.addEventListener('click', () => {
        promptForSolveComment(getLastSessionSolve());
    });

    manualEntryEl.addEventListener('click', (event) => {
        if (!quickActionsState.manualEntryActive) return;
        if (isSettingsPanelBlocking() || hasBlockingOverlayOpen()) return;
        if (event.target instanceof Element && event.target.closest('button')) return;
        focusManualTimeInput();
    });

    hiddenInput.addEventListener('focus', () => {
        setManualTimeInputCaretToEnd(hiddenInput);
        syncManualTimeInputFocusState();
    });

    hiddenInput.addEventListener('blur', () => {
        syncManualTimeInputFocusState();
    });

    document.addEventListener('selectionchange', () => {
        if (document.activeElement !== hiddenInput) return;
        setManualTimeInputCaretToEnd(hiddenInput);
    });

    hiddenInput.addEventListener('beforeinput', (event) => {
        const inputType = event.inputType || '';

        if (inputType === 'insertLineBreak') {
            if (!preventManualTimeInputEvent(event)) return;
            handleManualTimeEntryEnter();
            return;
        }

        if (inputType.startsWith('insert')) {
            const insertedText = getManualTimeInputEventText(event);
            if (!insertedText) {
                setManualTimeInputCaretToEnd(hiddenInput);
                return;
            }

            if (!preventManualTimeInputEvent(event)) return;
            setManualTimeInputCaretToEnd(hiddenInput);
            appendManualTimeDigits(insertedText);
            return;
        }

        if (inputType.startsWith('delete')) {
            if (!preventManualTimeInputEvent(event)) return;
            setManualTimeInputCaretToEnd(hiddenInput);
            removeManualTimeDigitsFromEnd();
        }
    });

    hiddenInput.addEventListener('paste', (event) => {
        if (!preventManualTimeInputEvent(event)) return;
        setManualTimeInputCaretToEnd(hiddenInput);
        appendManualTimeDigits(event.clipboardData?.getData('text') || '');
    });

    hiddenInput.addEventListener('input', (event) => {
        const previousDigits = quickActionsState.manualDigits;
        const nativeDigits = sanitizeManualDigits(event.target.value);
        const inputType = event.inputType || '';

        if (inputType.startsWith('insert')) {
            const insertedDigits = sanitizeManualDigits(getManualTimeInputEventText(event))
                || getInsertedManualDigits(previousDigits, nativeDigits);
            appendManualTimeDigits(insertedDigits);
            return;
        }

        if (inputType.startsWith('delete')) {
            const removedCount = Math.max(1, previousDigits.length - nativeDigits.length);
            removeManualTimeDigitsFromEnd(removedCount);
            return;
        }

        if (nativeDigits.length > previousDigits.length) {
            appendManualTimeDigits(getInsertedManualDigits(previousDigits, nativeDigits));
            return;
        }

        if (nativeDigits.length < previousDigits.length) {
            removeManualTimeDigitsFromEnd(previousDigits.length - nativeDigits.length);
            return;
        }

        setManualTimeDigits(nativeDigits);
    });

    hiddenInput.addEventListener('keydown', (event) => {
        setManualTimeInputCaretToEnd(hiddenInput);

        if (event.key === '.' || event.key === ',') {
            event.preventDefault();
            return;
        }

        if (event.key === 'Enter') {
            event.preventDefault();
            handleManualTimeEntryEnter();
            return;
        }

        if (event.key === 'Escape') {
            event.preventDefault();
            if (isPersistentTypingEntryModeEnabled()) {
                hiddenInput.blur();
                return;
            }
            closeManualTimeEntry({
                restoreQuickActions: isMobileTimerPanelActive(),
                pinned: quickActionsState.restorePinnedAfterManual,
            });
        }
    });

    submitBtn?.addEventListener('click', () => {
        submitManualTimeEntry({ closeEntry: !isPersistentTypingEntryModeEnabled() });
    });

    document.addEventListener('pointerdown', (event) => {
        if (!isPersistentTypingEntryModeEnabled()) return;
        if (!isManualTimeEntryActive() || !isManualTimeInputFocused()) return;
        if (!(event.target instanceof Node)) return;
        if (manualEntryEl.contains(event.target)) return;
        if (quickActionsEl?.contains(event.target)) return;
        hiddenInput.blur();
    });

    const isQuickActionsSwipeIgnoredTarget = (target) => target instanceof Element
        && Boolean(target.closest('.scramble-type-menu, .custom-select-menu'));

    const handleQuickActionsSwipeStart = (event) => {
        if (!isMobileTimerPanelActive()) return;
        if (hasBlockingOverlayOpen() || isSettingsPanelBlocking()) return;
        if (quickActionsState.manualEntryActive && !isPersistentTypingEntryModeEnabled()) return;
        if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
        if (isQuickActionsSwipeIgnoredTarget(event.target)) return;
        if (event.target instanceof Element && event.target.closest('input[type="text"], input[type="search"], input[type="number"], input[type="email"], input[type="url"], input[type="tel"], textarea, [contenteditable="true"]')) return;
        if (!quickActionsState.visible && !settings.get('swipeDownGestureEnabled')) return;

        quickActionsState.swipeVisibilityOverride = false;

        const swipeStartTimerState = timer.getState();
        if (!quickActionsState.visible && !isQuickActionsSwipeOpenState(swipeStartTimerState)) return;

        quickActionsState.swipePointerId = event.pointerId;
        quickActionsState.swipeStartTimerState = swipeStartTimerState;
        quickActionsState.swipeStartTime = performance.now();
        quickActionsState.swipeStartX = event.clientX;
        quickActionsState.swipeStartY = event.clientY;
        quickActionsState.swipeHandled = false;
    };

    document.addEventListener('pointerdown', handleQuickActionsSwipeStart, { capture: true });

    document.addEventListener('pointermove', (event) => {
        if (!isMobileTimerPanelActive()) return;
        if (quickActionsState.swipePointerId !== event.pointerId) return;
        if (quickActionsState.swipeHandled) return;

        const deltaX = event.clientX - quickActionsState.swipeStartX;
        const deltaY = event.clientY - quickActionsState.swipeStartY;

        if (performance.now() - quickActionsState.swipeStartTime > 300) return;

        const canOpenQuickActions = isQuickActionsSwipeOpenState(quickActionsState.swipeStartTimerState);

        if (Math.abs(deltaY) < 18 || Math.abs(deltaY) < Math.abs(deltaX) + 6) return;

        if (deltaY > 0) {
            if (!canOpenQuickActions) return;
            quickActionsState.swipeHandled = true;
            quickActionsState.swipeVisibilityOverride = true;
            timer.cancelPendingStart();
            setQuickActionsVisible(true, { pinned: true });
            return;
        }

        if (deltaY < 0 && quickActionsState.visible) {
            quickActionsState.swipeHandled = true;
            timer.cancelPendingStart();
            setQuickActionsVisible(false);
        }
    }, { capture: true });

    const resetSwipeState = (event) => {
        if (event && quickActionsState.swipePointerId !== event.pointerId) return;
        quickActionsState.swipePointerId = null;
        quickActionsState.swipeStartTimerState = null;
        quickActionsState.swipeHandled = false;
    };

    document.addEventListener('pointerup', resetSwipeState, { capture: true });
    document.addEventListener('pointercancel', resetSwipeState, { capture: true });

    document.addEventListener('pointerdown', (event) => {
        if (!quickActionsState.manualEntryActive) return;
        if (manualEntryEl.contains(event.target)) return;

        if (isPersistentTypingEntryModeEnabled()) {
            if (event.target instanceof Node && quickActionsEl?.contains(event.target)) return;
            blurManualTimeInput();
            return;
        }

        closeManualTimeEntry({
            restoreQuickActions: isMobileTimerPanelActive(),
            pinned: quickActionsState.restorePinnedAfterManual || quickActionsState.pinned,
        });
    });

    updateManualTimeEntryUI();
    syncQuickActionsUI();
}

// ──── Collapsible Panels ────
function initCollapsiblePanels() {
    document.querySelectorAll('.panel.collapsible').forEach(panel => {
        const header = panel.querySelector('.panel-header');
        const body = panel.querySelector('.collapsible-body');
        if (!body || !header) return;

        // Load persisted state
        let isCollapsed = false;
        if (panel.id === 'cube-panel') {
            isCollapsed = settings.get('cubeCollapsed');
        } else if (panel.id === 'graph-panel') {
            isCollapsed = settings.get('graphCollapsed');
        } else {
            isCollapsed = panel.classList.contains('collapsed');
        }

        if (panel.id === 'graph-panel' && mobileViewportQuery.matches) {
            isCollapsed = false;
        }

        if (isCollapsed) panel.classList.add('collapsed');
        else panel.classList.remove('collapsed');

        // Set initial state
        if (isCollapsed) {
            body.style.maxHeight = '0px';
        } else {
            body.style.maxHeight = 'none';
        }

        // After expand transition completes, remove max-height constraint
        body.addEventListener('transitionend', (e) => {
            if (e.propertyName === 'max-height' && !panel.classList.contains('collapsed')) {
                body.style.maxHeight = 'none';
            }
        });

        header.addEventListener('click', () => {
            if (panel.id === 'graph-panel' && mobileViewportQuery.matches) return;

            if (panel.classList.contains('collapsed')) {
                // EXPAND: 0 → scrollHeight → (transitionend) → none
                panel.classList.remove('collapsed');
                // Start from 0
                body.style.maxHeight = '0px';
                // Force reflow so browser sees the 0
                body.offsetHeight;
                // Now animate to full height
                body.style.maxHeight = body.scrollHeight + 'px';

                if (panel.id === 'cube-panel') settings.set('cubeCollapsed', false);
                if (panel.id === 'graph-panel') settings.set('graphCollapsed', false);
            } else {
                // COLLAPSE: none → scrollHeight → 0
                // First set to explicit value (can't transition from 'none')
                body.style.maxHeight = body.scrollHeight + 'px';
                // Force reflow
                body.offsetHeight;
                // Now collapse
                panel.classList.add('collapsed');
                body.style.maxHeight = '0px';

                if (panel.id === 'cube-panel') settings.set('cubeCollapsed', true);
                if (panel.id === 'graph-panel') {
                    settings.set('graphCollapsed', true);
                    const toggleBtn = document.getElementById('btn-graph-tools');
                    const drawer = document.getElementById('graph-tools-drawer');
                    if (toggleBtn && drawer && !drawer.classList.contains('collapsed')) {
                        toggleBtn.click();
                    }
                }
            }
        });
    });
}

// ──── Zen Mode ────
function syncZenButtonState() {
    const btn = getEl('btn-zen');
    if (!btn) return;

    const isZen = document.body.classList.contains('zen');
    btn.textContent = isZen ? '✕' : '✦';
    btn.removeAttribute('title');
    btn.setAttribute('aria-label', isZen ? 'Exit zen mode' : 'Zen mode (hide panels)');
    btn.classList.toggle('is-active', isZen);
}

function setZenMode(isZen) {
    const nextZen = Boolean(isZen);
    const didChange = document.body.classList.contains('zen') !== nextZen;
    document.body.classList.toggle('zen', nextZen);
    if (nextZen) {
        closeDailyStreakMobilePopup();
    }
    settings.set('zenMode', nextZen);
    syncZenButtonState();
    if (didChange) {
        resetMobileScrambleLayoutFreeze({ clearSnapshot: true });
        if (typeof timer.refreshDisplayRules === 'function') {
            timer.refreshDisplayRules();
        }
    }
    scheduleViewportLayoutSync();
}

function toggleZenMode() {
    setZenMode(!document.body.classList.contains('zen'));
}

function initZenMode() {
    const btn = getEl('btn-zen');
    document.body.classList.toggle('zen', Boolean(settings.get('zenMode')));
    syncZenButtonState();
    scheduleViewportLayoutSync();

    btn?.addEventListener('click', () => {
        toggleZenMode();
        btn.blur();
    });
}

function initCameraBackgroundToggleButton() {
    const btn = getEl('btn-camera-background-toggle');
    syncCameraBackgroundToggleButtonState();

    btn?.addEventListener('click', () => {
        if (!shouldShowCameraBackgroundToggleButton()) return;
        setCameraBackgroundSuspended(!isCameraBackgroundSuspended());
        btn.blur();
    });
}

// ──── Scramble ────
const SCRAMBLE_SUBSET_PARENT_BY_TYPE = new Map([
    ['ll', '333'],
    ['cmll', '333'],
    ['pll', '333'],
    ['zbll', '333'],
    ['lsll', '333'],
    ['222cll', '222'],
    ['222eg1', '222'],
    ['222eg2', '222'],
    ['pyrl4e', 'pyram'],
]);
const SCRAMBLE_SUBSET_OPTIONS_BY_PUZZLE = Object.freeze({
    333: Object.freeze([
        Object.freeze({ id: 'll', menuLabel: 'OLL' }),
        Object.freeze({ id: 'pll', menuLabel: 'PLL' }),
        Object.freeze({ id: 'zbll', menuLabel: 'ZBLL' }),
        Object.freeze({ id: 'lsll', menuLabel: 'LSLL' }),
        Object.freeze({ id: 'cmll', menuLabel: 'CMLL' }),
    ]),
    222: Object.freeze([
        Object.freeze({ id: '222cll', menuLabel: 'CLL' }),
        Object.freeze({ id: '222eg1', menuLabel: 'EG1' }),
        Object.freeze({ id: '222eg2', menuLabel: 'EG2' }),
    ]),
    pyram: Object.freeze([
        Object.freeze({ id: 'pyrl4e', menuLabel: 'L4E' }),
    ]),
});
const SCRAMBLE_PUZZLE_OPTIONS = Object.freeze(
    SCRAMBLE_TYPE_OPTIONS.filter((option) => !SCRAMBLE_SUBSET_PARENT_BY_TYPE.has(option.id)),
);
const EMPTY_SCRAMBLE_SUBSET_OPTIONS = Object.freeze([]);

function getScrambleTypeMeta(type = getSelectedScrambleType()) {
    return SCRAMBLE_TYPE_OPTIONS.find((option) => option.id === type) || SCRAMBLE_TYPE_OPTIONS[0];
}

function getScramblePuzzleId(type = getSelectedScrambleType()) {
    const activeType = getScrambleTypeMeta(type).id;
    return SCRAMBLE_SUBSET_PARENT_BY_TYPE.get(activeType) || activeType;
}

function getScramblePuzzleMeta(type = getSelectedScrambleType()) {
    const puzzleId = getScramblePuzzleId(type);
    return SCRAMBLE_PUZZLE_OPTIONS.find((option) => option.id === puzzleId) || SCRAMBLE_PUZZLE_OPTIONS[0];
}

function getScrambleSubsetOptions(puzzleId) {
    return SCRAMBLE_SUBSET_OPTIONS_BY_PUZZLE[puzzleId] || EMPTY_SCRAMBLE_SUBSET_OPTIONS;
}

function puzzleHasScrambleSubsets(puzzleId) {
    return getScrambleSubsetOptions(puzzleId).length > 0;
}

function getScrambleTypeButtonLabel(type = getSelectedScrambleType()) {
    return getScrambleTypeMeta(type).buttonLabel;
}

function getScrambleTypeButtonDescription(type = getSelectedScrambleType()) {
    return getScrambleTypeMeta(type).menuLabel;
}

function ensureDropdownScrollContainer(dropdownEl, className) {
    if (!(dropdownEl instanceof HTMLElement)) return null;

    let scrollEl = Array.from(dropdownEl.children).find((child) => child.classList.contains(className));

    if (!(scrollEl instanceof HTMLElement)) {
        scrollEl = document.createElement('div');
        scrollEl.className = className;
        scrollEl.append(...Array.from(dropdownEl.childNodes));
        dropdownEl.replaceChildren(scrollEl);
    }

    return scrollEl;
}

function ensureScrambleTypeDropdownPanels(dropdownEl) {
    if (!(dropdownEl instanceof HTMLElement)) return null;

    let mainPanel = Array.from(dropdownEl.children)
        .find((child) => child.classList.contains('scramble-type-dropdown-main'));
    let subsetPanel = Array.from(dropdownEl.children)
        .find((child) => child.classList.contains('scramble-type-subset-dropdown'));

    const looseNodes = Array.from(dropdownEl.childNodes).filter((node) =>
        !(node instanceof HTMLElement
            && (node.classList.contains('scramble-type-dropdown-main')
                || node.classList.contains('scramble-type-subset-dropdown'))),
    );

    if (!(mainPanel instanceof HTMLElement)) {
        mainPanel = document.createElement('div');
        mainPanel.className = 'scramble-type-dropdown-panel scramble-type-dropdown-main';
        dropdownEl.prepend(mainPanel);
    }

    if (looseNodes.length > 0) {
        mainPanel.append(...looseNodes);
    }

    if (!(subsetPanel instanceof HTMLElement)) {
        subsetPanel = document.createElement('div');
        subsetPanel.className = 'scramble-type-dropdown-panel scramble-type-subset-dropdown';
        dropdownEl.append(subsetPanel);
    }

    const mainScrollEl = ensureDropdownScrollContainer(mainPanel, 'scramble-type-dropdown-scroll');
    const subsetScrollEl = ensureDropdownScrollContainer(subsetPanel, 'scramble-type-dropdown-scroll');

    if (!(mainScrollEl instanceof HTMLElement) || !(subsetScrollEl instanceof HTMLElement)) {
        return null;
    }

    return {
        mainPanel,
        subsetPanel,
        mainScrollEl,
        subsetScrollEl,
    };
}

function renderScrambleSubsetOptions(menuEl, puzzleId = '') {
    const dropdownEl = menuEl?.querySelector('.scramble-type-dropdown');
    const panels = ensureScrambleTypeDropdownPanels(dropdownEl);
    if (!panels) return null;

    const { subsetPanel, subsetScrollEl } = panels;
    const subsetOptions = getScrambleSubsetOptions(puzzleId);

    subsetPanel.dataset.scramblePuzzle = puzzleId;
    subsetPanel.setAttribute(
        'aria-label',
        puzzleId ? `${getScramblePuzzleMeta(puzzleId).menuLabel} subset options` : 'Scramble subset options',
    );

    if (subsetOptions.length === 0) {
        subsetScrollEl.replaceChildren();
        return panels;
    }

    const fragment = document.createDocumentFragment();

    subsetOptions.forEach((option) => {
        const trainerEntry = Object.entries(CASE_TRAINER_CONFIGS)
            .find(([, config]) => config.scrambleType === option.id) || null;
        const optionButton = document.createElement('button');
        optionButton.type = 'button';
        optionButton.className = 'scramble-type-option scramble-type-subset-option';
        optionButton.dataset.scrambleType = option.id;
        optionButton.dataset.scramblePuzzle = puzzleId;
        optionButton.setAttribute('role', 'menuitemradio');
        optionButton.setAttribute('aria-checked', 'false');
        optionButton.textContent = option.menuLabel;

        if (puzzleId === '333' && trainerEntry) {
            const [trainerId, config] = trainerEntry;
            const rowEl = document.createElement('div');
            rowEl.className = 'scramble-type-option-row';
            rowEl.setAttribute('role', 'none');

            const configureButton = document.createElement('button');
            configureButton.type = 'button';
            configureButton.className = 'scramble-type-option scramble-case-configure-option scramble-case-count-option';
            configureButton.dataset.configureCases = trainerId;
            configureButton.setAttribute('role', 'menuitem');
            const selectedCount = config.getSelection().length;
            configureButton.setAttribute(
                'aria-label',
                `Edit ${config.label} cases, ${selectedCount} of ${config.caseIds.length} selected`,
            );
            configureButton.title = `Edit ${config.label} cases`;

            const countEl = document.createElement('span');
            countEl.textContent = `${selectedCount}/${config.caseIds.length}`;

            const indicatorEl = document.createElement('span');
            indicatorEl.className = 'scramble-case-count-indicator';
            indicatorEl.setAttribute('aria-hidden', 'true');
            indicatorEl.textContent = '›';

            configureButton.append(countEl, indicatorEl);
            rowEl.append(optionButton, configureButton);
            fragment.appendChild(rowEl);
            return;
        }

        fragment.appendChild(optionButton);
    });

    subsetScrollEl.replaceChildren(fragment);
    return panels;
}

function showScrambleSubsetDropdown(menuEl, puzzleId, { ensureActiveVisible = false } = {}) {
    if (!menuEl) return;

    const subsetOptions = getScrambleSubsetOptions(puzzleId);
    if (subsetOptions.length === 0) {
        hideScrambleSubsetDropdown(menuEl);
        return;
    }

    if (menuEl.classList.contains('subset-open') && menuEl.dataset.subsetPuzzleId === puzzleId) {
        if (!ensureActiveVisible) return;

        const activeOptionEl = menuEl.querySelector('.scramble-type-subset-option.active');
        if (activeOptionEl instanceof HTMLElement) {
            activeOptionEl.scrollIntoView({ block: 'nearest' });
        }
        return;
    }

    renderScrambleSubsetOptions(menuEl, puzzleId);
    menuEl.dataset.subsetPuzzleId = puzzleId;
    menuEl.dataset.subsetAnchorPuzzleId = puzzleId;
    menuEl.classList.add('subset-open');

    syncScrambleTypeMenus();

    if (!ensureActiveVisible) return;

    const activeOptionEl = menuEl.querySelector('.scramble-type-subset-option.active');
    if (activeOptionEl instanceof HTMLElement) {
        activeOptionEl.scrollIntoView({ block: 'nearest' });
    }
}

function hideScrambleSubsetDropdown(menuEl) {
    if (!menuEl) return;
    if (!menuEl.classList.contains('subset-open') && !menuEl.dataset.subsetPuzzleId) return;

    menuEl.classList.remove('subset-open');
    delete menuEl.dataset.subsetPuzzleId;
}

function populateScrambleTypeMenus() {
    document.querySelectorAll('.scramble-type-menu').forEach((menuEl) => {
        const dropdownEl = menuEl.querySelector('.scramble-type-dropdown');
        const panels = ensureScrambleTypeDropdownPanels(dropdownEl);
        if (!panels) return;
        const fragment = document.createDocumentFragment();

        SCRAMBLE_PUZZLE_OPTIONS.forEach((option) => {
            const optionButton = document.createElement('button');
            optionButton.type = 'button';
            optionButton.className = 'scramble-type-option scramble-type-puzzle-option';
            optionButton.dataset.scrambleType = option.id;
            optionButton.dataset.scramblePuzzle = option.id;
            const hasSubsets = puzzleHasScrambleSubsets(option.id);

            optionButton.setAttribute('role', 'menuitemradio');
            optionButton.setAttribute('aria-checked', 'false');
            if (hasSubsets) {
                optionButton.classList.add('has-subsets');
                optionButton.setAttribute('aria-haspopup', 'menu');
            }

            const labelEl = document.createElement('span');
            labelEl.className = 'scramble-type-option-label';
            labelEl.textContent = option.menuLabel;
            optionButton.append(labelEl);

            if (hasSubsets) {
                const indicatorEl = document.createElement('span');
                indicatorEl.className = 'scramble-type-option-indicator';
                indicatorEl.setAttribute('aria-hidden', 'true');
                indicatorEl.textContent = '▸';
                optionButton.append(indicatorEl);
            }

            fragment.appendChild(optionButton);
        });

        panels.mainScrollEl.replaceChildren(fragment);
        renderScrambleSubsetOptions(menuEl, '');
    });
}

function closeScrambleTypeMenus() {
    document.querySelectorAll('.scramble-type-menu').forEach((menuEl) => {
        menuEl.classList.remove('open');
        menuEl.classList.remove('dropdown-up');
        hideScrambleSubsetDropdown(menuEl);
        menuEl.querySelector('.scramble-type-btn')?.setAttribute('aria-expanded', 'false');
        menuEl.querySelector('.scramble-type-dropdown')?.style.removeProperty('--scramble-type-dropdown-max-height');
    });
}

function positionScrambleTypeMenu(menuEl, { ensureActiveVisible = false } = {}) {
    const buttonEl = menuEl?.querySelector('.scramble-type-btn');
    const dropdownEl = menuEl?.querySelector('.scramble-type-dropdown');
    const panels = ensureScrambleTypeDropdownPanels(dropdownEl);

    if (!(buttonEl instanceof HTMLElement) || !(dropdownEl instanceof HTMLElement) || !panels) return;

    const viewport = window.visualViewport;
    const viewportLeft = viewport?.offsetLeft || 0;
    const viewportTop = viewport?.offsetTop || 0;
    const viewportWidth = viewport?.width || window.innerWidth;
    const viewportHeight = viewport?.height || window.innerHeight;
    const viewportRight = viewportLeft + viewportWidth;
    const viewportBottom = viewportTop + viewportHeight;
    const buttonRect = buttonEl.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(menuEl).getPropertyValue('--scramble-type-dropdown-gap')) || 8;
    const submenuGap = parseFloat(getComputedStyle(menuEl).getPropertyValue('--scramble-type-submenu-gap')) || gap;
    const viewportPadding = 12;
    const preferredMaxHeight = 360;
    const availableAbove = Math.max(0, Math.floor(buttonRect.top - viewportTop - gap - viewportPadding));
    const availableBelow = Math.max(0, Math.floor(viewportBottom - buttonRect.bottom - gap - viewportPadding));
    const shouldOpenUp = availableBelow < preferredMaxHeight && availableAbove > availableBelow;
    const availableSpace = shouldOpenUp ? availableAbove : availableBelow;
    const maxHeight = availableSpace > 0 ? Math.min(preferredMaxHeight, availableSpace) : null;

    menuEl.classList.toggle('dropdown-up', shouldOpenUp && availableAbove > 0);

    if (typeof maxHeight === 'number') {
        dropdownEl.style.setProperty('--scramble-type-dropdown-max-height', `${maxHeight}px`);
    } else {
        dropdownEl.style.removeProperty('--scramble-type-dropdown-max-height');
    }

    if (menuEl.id === 'scramble-type-menu-mobile') {
        dropdownEl.style.setProperty('--scramble-type-mobile-offset-x', '0px');
        const zenButtonEl = getEl('btn-zen');
        const zenButtonRect = zenButtonEl?.getBoundingClientRect();
        if (zenButtonRect?.width > 0) {
            const unclampedDropdownRect = dropdownEl.getBoundingClientRect();
            const offsetX = Math.min(0, Math.floor(zenButtonRect.right - unclampedDropdownRect.right));
            dropdownEl.style.setProperty('--scramble-type-mobile-offset-x', `${offsetX}px`);
        }
    } else {
        dropdownEl.style.removeProperty('--scramble-type-mobile-offset-x');
    }

    const activeOptionEl = panels.mainPanel.querySelector('.scramble-type-puzzle-option.active');
    if (ensureActiveVisible && activeOptionEl instanceof HTMLElement) {
        activeOptionEl.scrollIntoView({ block: 'nearest' });
    }

    if (!menuEl.classList.contains('subset-open')) {
        return;
    }

    const subsetWidth = Math.max(
        panels.subsetPanel.offsetWidth,
        panels.subsetPanel.scrollWidth,
        panels.subsetPanel.getBoundingClientRect().width,
    );
    const dropdownRect = dropdownEl.getBoundingClientRect();
    const mainRect = panels.mainPanel.getBoundingClientRect();
    const availableRight = Math.max(0, Math.floor(viewportRight - mainRect.right - submenuGap - viewportPadding));
    const availableLeft = Math.max(0, Math.floor(mainRect.left - viewportLeft - submenuGap - viewportPadding));
    const shouldOpenLeft = subsetWidth > availableRight && availableLeft > availableRight;
    const anchorPuzzleId = menuEl.dataset.subsetAnchorPuzzleId || menuEl.dataset.subsetPuzzleId || '';
    const anchorOptionEl = anchorPuzzleId
        ? panels.mainPanel.querySelector(`.scramble-type-puzzle-option[data-scramble-puzzle="${anchorPuzzleId}"]`)
        : null;

    if (anchorOptionEl instanceof HTMLElement) {
        const anchorRect = anchorOptionEl.getBoundingClientRect();
        const desiredTop = anchorRect.top - dropdownRect.top;
        const maxTop = Math.max(0, dropdownEl.offsetHeight - panels.subsetPanel.offsetHeight);
        const resolvedTop = Math.max(0, Math.min(desiredTop, maxTop));
        panels.subsetPanel.style.top = `${resolvedTop}px`;
    }

    dropdownEl.classList.toggle('subset-left', shouldOpenLeft && availableLeft > 0);

    const activeSubsetOptionEl = panels.subsetPanel.querySelector('.scramble-type-subset-option.active');
    if (ensureActiveVisible && activeSubsetOptionEl instanceof HTMLElement) {
        activeSubsetOptionEl.scrollIntoView({ block: 'nearest' });
    }
}


function closeCustomSelectMenus() {
    document.querySelectorAll('.custom-select-menu').forEach((menuEl) => {
        menuEl.classList.remove('open');
        menuEl.querySelector('.custom-select-btn')?.setAttribute('aria-expanded', 'false');
    });
    closeMoveSessionMenus();
    syncCustomSelectOverflowState();
}

function syncCustomSelectMenu(selectId) {
    customSelectControllers.get(selectId)?.sync();
}

function syncCustomSelectOverflowState() {
    const hasOpenCustomSelect = Boolean(document.querySelector('.custom-select-menu.open'));
    getEl('left-panel')?.classList.toggle('custom-select-open', hasOpenCustomSelect);
    getEl('stats-panel')?.classList.toggle('custom-select-open', hasOpenCustomSelect);
}

function registerCustomSelectMenu({ selectId, menuId, buttonId, dropdownId, ariaLabel }) {
    const selectEl = getEl(selectId);
    const menuEl = getEl(menuId);
    const buttonEl = getEl(buttonId);
    const dropdownEl = getEl(dropdownId);
    const labelEl = buttonEl?.querySelector('.custom-select-label');

    if (!selectEl || !menuEl || !buttonEl || !dropdownEl || !labelEl) return;

    const sync = () => {
        const options = Array.from(selectEl.options);
        const selectedOption = options.find((option) => option.value === selectEl.value) || options[0] || null;
        const interactiveOptions = options.filter((option) => !option.hidden && !option.disabled);
        const scrollEl = ensureDropdownScrollContainer(dropdownEl, 'custom-select-dropdown-scroll');

        if (!(scrollEl instanceof HTMLElement)) return;

        labelEl.textContent = selectedOption?.textContent || '';
        buttonEl.title = selectedOption?.textContent || '';
        buttonEl.setAttribute('aria-label', selectedOption ? `${ariaLabel}: ${selectedOption.textContent}` : ariaLabel);
        buttonEl.disabled = selectEl.disabled || interactiveOptions.length === 0;

        const fragment = document.createDocumentFragment();
        options.forEach((option) => {
            if (option.hidden) return;
            const optionButton = document.createElement('button');
            optionButton.type = 'button';
            optionButton.className = 'custom-select-option';
            optionButton.dataset.value = option.value;
            optionButton.setAttribute('role', 'option');
            optionButton.disabled = option.disabled;

            const isActive = option.value === selectEl.value;
            optionButton.classList.toggle('active', isActive);
            optionButton.setAttribute('aria-selected', String(isActive));
            optionButton.textContent = option.textContent;
            fragment.appendChild(optionButton);
        });

        scrollEl.replaceChildren(fragment);
    };

    buttonEl.addEventListener('click', (event) => {
        event.stopPropagation();
        const shouldOpen = !menuEl.classList.contains('open');
        closeScrambleTypeMenus();
        closeCustomSelectMenus();
        if (!shouldOpen || buttonEl.disabled) return;
        menuEl.classList.add('open');
        buttonEl.setAttribute('aria-expanded', 'true');
        syncCustomSelectOverflowState();
    });

    dropdownEl.addEventListener('click', (event) => {
        const optionButton = event.target instanceof Element
            ? event.target.closest('.custom-select-option')
            : null;
        if (!(optionButton instanceof HTMLButtonElement)) return;

        const nextValue = optionButton.dataset.value || '';
        closeCustomSelectMenus();

        if (selectEl.value !== nextValue) {
            selectEl.value = nextValue;
            selectEl.dispatchEvent(new Event('change', { bubbles: true }));
        } else {
            sync();
        }

        buttonEl.blur();
    });

    selectEl.addEventListener('change', sync);
    customSelectControllers.set(selectId, { sync });
    sync();
}

function initCustomSelectMenus() {
    registerCustomSelectMenu({
        selectId: 'mobile-session-select',
        menuId: 'mobile-session-select-menu',
        buttonId: 'btn-mobile-session-select',
        dropdownId: 'mobile-session-select-dropdown',
        ariaLabel: 'Session',
    });

    registerCustomSelectMenu({
        selectId: 'session-select',
        menuId: 'session-select-menu',
        buttonId: 'btn-session-select',
        dropdownId: 'session-select-dropdown',
        ariaLabel: 'Session',
    });

    registerCustomSelectMenu({
        selectId: 'stats-filter-select',
        menuId: 'stats-filter-menu',
        buttonId: 'btn-stats-filter-select',
        dropdownId: 'stats-filter-dropdown',
        ariaLabel: 'Stats filter',
    });

    registerCustomSelectMenu({
        selectId: 'search-bulk-move-select',
        menuId: 'search-bulk-move-menu',
        buttonId: 'btn-search-bulk-move',
        dropdownId: 'search-bulk-move-dropdown',
        ariaLabel: 'Move selected solves',
    });

    document.addEventListener('pointerdown', (event) => {
        if (event.target instanceof Element && (event.target.closest('.custom-select-menu') || event.target.closest('.floating-move-session-dropdown'))) return;
        closeCustomSelectMenus();
    }, true);

    document.addEventListener('keydown', (event) => {
        if (event.code !== 'Escape') return;
        closeCustomSelectMenus();
        closeScrambleTypeMenus();
    });
}

function syncScrambleTypeMenus(type = getSelectedScrambleType()) {
    const activeType = getScrambleTypeMeta(type).id;
    const activePuzzleMeta = getScramblePuzzleMeta(activeType);
    const previewButton = getEl('btn-scramble-preview');
    const battleCreateScrambleTypeSelect = getEl('battle-create-scramble-type');
    const buttonLabel = getScrambleTypeButtonLabel(activeType);
    const buttonDescription = getScrambleTypeButtonDescription(activeType);
    const trainerEntry = Object.entries(CASE_TRAINER_CONFIGS)
        .find(([, config]) => config.scrambleType === activeType) || null;
    const trainerStatsButton = getEl('btn-trainer-stats');
    const sessionInfo = getEl('session-info');

    if (trainerStatsButton) {
        const isVisible = Boolean(trainerEntry) && !battleManager.isJoined() && !isBattleEnvironmentActive;
        trainerStatsButton.hidden = !isVisible;
        sessionInfo?.classList.toggle('trainer-stats-available', isVisible);
        if (trainerEntry) {
            const [trainerId, config] = trainerEntry;
            trainerStatsButton.dataset.trainerId = trainerId;
            trainerStatsButton.setAttribute('aria-label', `Open ${config.label} trainer stats`);
            const labelEl = trainerStatsButton.querySelector('.trainer-stats-launch-label');
            if (labelEl) labelEl.textContent = `${config.label} stats`;
        } else {
            delete trainerStatsButton.dataset.trainerId;
        }
    }

    document.querySelectorAll('.scramble-type-menu').forEach((menuEl) => {
        const visibleSubsetPuzzleId = menuEl.dataset.subsetPuzzleId || '';
        if (visibleSubsetPuzzleId) {
            renderScrambleSubsetOptions(menuEl, visibleSubsetPuzzleId);
        }
    });

    document.querySelectorAll('.scramble-type-btn').forEach((buttonEl) => {
        buttonEl.textContent = buttonLabel;
        buttonEl.setAttribute('aria-label', `Scramble type: ${buttonDescription}`);
    });

    document.querySelectorAll('.scramble-type-puzzle-option').forEach((optionEl) => {
        const isActive = optionEl.dataset.scramblePuzzle === activePuzzleMeta.id;
        optionEl.classList.toggle('active', isActive);
        optionEl.setAttribute('aria-checked', String(isActive));
    });

    document.querySelectorAll('.scramble-type-subset-option').forEach((optionEl) => {
        const isActive = optionEl.dataset.scrambleType === activeType;
        optionEl.classList.toggle('active', isActive);
        optionEl.setAttribute('aria-checked', String(isActive));
    });

    previewButton?.classList.toggle('square1-preview-type', activePuzzleMeta.id === 'sq1');
    previewButton?.classList.toggle('pyraminx-preview-type', activePuzzleMeta.id === 'pyram');
    previewButton?.classList.toggle('clock-preview-type', activePuzzleMeta.id === 'clock');
    previewButton?.classList.toggle('megaminx-preview-type', activePuzzleMeta.id === 'minx');
    if (battleCreateScrambleTypeSelect && document.activeElement !== battleCreateScrambleTypeSelect) {
        battleCreateScrambleTypeSelect.value = activeType;
    }
}

async function retrySolveFromDetail(solve, type, { shouldApply = () => true } = {}) {
    if (battleManager.isJoined() || isBattleEnvironmentActive) {
        return 'Leave battle mode to retry a solve.';
    }
    if (!canOpenSettingsPanel()) return 'Stop the timer before retrying a solve.';
    const sessionId = sessionManager.getActiveSessionId();
    const requestId = scrambleUiRequestId;
    const canRetry = () => shouldApply() && requestId === scrambleUiRequestId
        && sessionId === sessionManager.getActiveSessionId()
        && canOpenSettingsPanel() && !battleManager.isJoined() && !isBattleEnvironmentActive;
    // Cancelled selections restore the session's persisted puzzle as well as
    // leaving the active scramble and its history intact.
    if (sessionId) await sessionManager.setSessionScrambleType(sessionId, type, { shouldApply: canRetry });
    if (!canRetry()) return 'Retry is unavailable right now.';
    if (sessionId !== sessionManager.getActiveSessionId()
        || sessionManager.getActiveSessionScrambleType() !== type) {
        return 'Could not select the puzzle. Please try again.';
    }
    if (!retrySolveScramble(solve, type)) return 'This solve has no scramble to retry.';
    ++scrambleUiRequestId;
    updateScrambleUI(getCurrentScramble());
    if (mobileViewportQuery.matches) setActiveMobilePanel('timer');
    return true;
}

async function reloadScrambleForSelectedType() {
    const textEl = document.getElementById('scramble-text');
    const prevBtn = document.getElementById('btn-prev-scramble');

    currentScramble = '';
    clearStructuredScrambleLayout(textEl);
    if (textEl) {
        textEl.textContent = '';
        textEl.classList.add('loading');
    }
    renderScramblePreviewDisplays('');
    if (prevBtn) prevBtn.disabled = true;
    scheduleViewportLayoutSync();
    await loadNewScramble();
}

async function applyActiveSessionScrambleType(nextType, {
    loadScramble = true,
    allowWhileLoading = false,
} = {}) {
    if (!allowWhileLoading && document.getElementById('scramble-text')?.classList.contains('loading')) return false;
    if (battleManager.isJoined()) return false;

    const activeSessionId = sessionManager.getActiveSessionId();
    if (activeSessionId) {
        await sessionManager.setSessionScrambleType(activeSessionId, nextType);
        if (sessionManager.getActiveSessionScrambleType() !== nextType) return false;
    }

    const changed = setScrambleType(nextType);
    syncScrambleTypeMenus(nextType);

    if (loadScramble && changed) {
        await reloadScrambleForSelectedType();
    }

    return changed;
}

async function syncScrambleTypeWithActiveSession({ loadScramble = false } = {}) {
    const nextType = sessionManager.getActiveSessionScrambleType();
    const changed = setScrambleType(nextType);
    syncScrambleTypeMenus(nextType);

    if (loadScramble && changed) {
        await reloadScrambleForSelectedType();
    }

    return changed;
}

async function loadNewScramble() {
    const el = document.getElementById('scramble-text');
    const requestId = ++scrambleUiRequestId;
    if (battleManager.isJoined()) {
        if (battleManager.hasPendingSolveUpload()) {
            renderMutedScrambleMessage('Uploading battle solve');
            return '';
        }
        if (battleManager.isWaitingForOthers()) {
            renderMutedScrambleMessage('Waiting for everyone to finish');
            return '';
        }

        const battleScramble = battleManager.getCurrentScramble();
        if (battleScramble) {
            applyBattleScramble(battleScramble);
            return battleScramble;
        }

        renderMutedScrambleMessage('Waiting for room scramble');
        return '';
    }

    const requestedType = getSelectedScrambleType();
    const isInitializingHeavySolver = isScrambleTypeInitializingSolver(requestedType);
    const loadingLabel = isInitializingHeavySolver
        ? `Initializing ${getScrambleGeneratorTypeLabel(requestedType)} solver...`
        : 'Generating...';

    let loadingTimer = window.setTimeout(() => {
        if (requestId !== scrambleUiRequestId) return;
        clearStructuredScrambleLayout(el);
        el.textContent = loadingLabel;
        el.classList.add('loading');
    }, 120);

    try {
        const nextScramble = await getScramble();
        if (requestId !== scrambleUiRequestId || nextScramble == null) return '';
        currentScramble = nextScramble;
        updateScrambleUI(nextScramble);
    } catch (error) {
        if (requestId !== scrambleUiRequestId) return '';
        console.error('Failed to load scramble:', error);
        clearStructuredScrambleLayout(el);
        el.textContent = 'Scrambler unavailable';
        el.classList.remove('loading');
    } finally {
        window.clearTimeout(loadingTimer);
    }
}

function syncInitialScrambleUI() {
    const initialScramble = getCurrentScramble();
    if (!initialScramble) return false;

    updateScrambleUI(initialScramble);
    return true;
}

function clearStructuredScrambleLayout(el) {
    if (!el) return;
    delete el.dataset.scrambleLayout;
}

function renderMutedScrambleMessage(message) {
    const el = getEl('scramble-text');
    if (!el) return;

    currentScramble = '';
    setCurrentScramble('');
    clearStructuredScrambleLayout(el);
    el.innerHTML = `<span style="color: var(--text-muted); font-style: italic;">${escapeHtml(message)}</span>`;
    el.classList.remove('loading');
    el.classList.remove('is-previous-selected');
    renderScramblePreviewDisplays('');
    syncScrambleNavigationButtons();
    scheduleViewportLayoutSync();
}

function isStandardMegaminxScramble(tokens) {
    if (!Array.isArray(tokens) || tokens.length === 0 || tokens.length % 11 !== 0) return false;

    for (let index = 0; index < tokens.length; index += 11) {
        const rowTokens = tokens.slice(index, index + 11);
        if (rowTokens.length !== 11) return false;

        const rowMoves = rowTokens.slice(0, 10);
        if (!rowMoves.every((token) => /^[RD](?:\+\+|--)$/i.test(token))) return false;
        if (!/^U'?$/i.test(rowTokens[10])) return false;
    }

    return true;
}

function renderScrambleText(scrambleStr, type = getCurrentScrambleType()) {
    const el = document.getElementById('scramble-text');
    if (!el) return;

    clearStructuredScrambleLayout(el);

    const normalizedScramble = String(scrambleStr ?? '').trim();

    if (!normalizedScramble) {
        const emptyMessages = [
            "Such empty...",
            "Nothing but crickets...",
            "It's quiet in here...",
            "You found 💥Easter Egg💥",
            "Don't quit your day job",
            "Wait. That's illegal.",
            "The Vault Keeper's name is 'Spooky'...",
            "Try Ctrl+/",
            "Ping @zukrainak47 on discord to suggest more quotes to put here"
        ];
        const randomMsg = emptyMessages[Math.floor(Math.random() * emptyMessages.length)];
        el.innerHTML = `<span style="color: var(--text-muted); font-style: italic;">${randomMsg}</span>`;
        return;
    }

    if (type !== 'sq1' && type !== 'minx') {
        el.textContent = scrambleStr;
        return;
    }

    const tokens = normalizedScramble.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) {
        el.textContent = normalizedScramble;
        return;
    }

    if (type === 'minx' && isStandardMegaminxScramble(tokens)) {
        el.dataset.scrambleLayout = 'megaminx-rows';

        const fragment = document.createDocumentFragment();
        const blockEl = document.createElement('span');
        blockEl.className = 'megaminx-scramble-block';

        for (let index = 0; index < tokens.length; index += 11) {
            const rowEl = document.createElement('span');
            rowEl.className = 'megaminx-scramble-row';
            rowEl.textContent = tokens.slice(index, index + 11).join(' ');
            blockEl.append(rowEl);
        }

        fragment.append(blockEl);
        el.replaceChildren(fragment);
        return;
    }

    if (type !== 'sq1') {
        el.textContent = normalizedScramble;
        return;
    }

    const fragment = document.createDocumentFragment();
    const slashSegments = normalizedScramble.split('/');

    slashSegments.forEach((segment, index) => {
        const isLastSegment = index === slashSegments.length - 1;
        const chunkText = isLastSegment ? segment : `${segment}/`;
        if (chunkText) {
            const chunkEl = document.createElement('span');
            chunkEl.className = 'sq1-scramble-chunk';
            chunkEl.textContent = chunkText;
            fragment.append(chunkEl);
        }

        if (!isLastSegment) {
            fragment.append(document.createElement('wbr'));
        }
    });

    el.replaceChildren(fragment);
}

function updateScrambleUI(scrambleStr) {
    resetMobileScrambleLayoutFreeze({ clearSnapshot: true });
    currentScramble = scrambleStr;
    renderScrambleText(currentScramble, getCurrentScrambleType());
    const el = document.getElementById('scramble-text');
    el.classList.remove('loading');
    el.classList.toggle('is-previous-selected', isViewingPreviousScramble());
    renderScramblePreviewDisplays(currentScramble);
    syncScrambleTypeMenus(getCurrentScrambleType());

    // Update nav button states
    syncScrambleNavigationButtons();
    scheduleViewportLayoutSync();
}

async function loadNextScramble({ preserveManualTimeFocus = false } = {}) {
    const refocusManualInput = () => {
        if (preserveManualTimeFocus && isManualTimeEntryActive() && isPersistentTypingEntryModeEnabled()) {
            focusManualTimeInput();
        }
    };
    const textEl = getEl('scramble-text');

    if (!textEl || textEl.classList.contains('loading') || battleManager.isJoined() || isBattleEnvironmentActive) {
        refocusManualInput();
        return false;
    }

    closeScrambleTypeMenus();
    const requestId = ++scrambleUiRequestId;

    const loadingTimer = window.setTimeout(() => {
        if (requestId !== scrambleUiRequestId) return;
        clearStructuredScrambleLayout(textEl);
        textEl.textContent = 'Generating...';
        textEl.classList.add('loading');
    }, 120);

    try {
        const nextScramble = await getNextScramble();
        if (requestId !== scrambleUiRequestId || nextScramble == null) return false;
        updateScrambleUI(nextScramble);
        return true;
    } catch (error) {
        if (requestId !== scrambleUiRequestId) return false;
        console.error('Failed to load next scramble:', error);
        clearStructuredScrambleLayout(textEl);
        textEl.textContent = 'Scrambler unavailable';
        textEl.classList.remove('loading');
        return false;
    } finally {
        window.clearTimeout(loadingTimer);
        refocusManualInput();
    }
}

function copyCurrentScrambleToClipboard() {
    const textEl = getEl('scramble-text');
    if (!textEl || textEl.classList.contains('loading')) return;

    navigator.clipboard.writeText(currentScramble);
    textEl.style.color = '#3fb950';
    if (scrambleCopyTimeout) clearTimeout(scrambleCopyTimeout);
    scrambleCopyTimeout = setTimeout(() => {
        textEl.style.color = '';
        scrambleCopyTimeout = null;
    }, 500);
}

function initScrambleControls() {
    const textEl = document.getElementById('scramble-text');
    const inputEl = document.getElementById('scramble-input');
    const copyBtn = document.getElementById('btn-copy-scramble');
    const editBtn = document.getElementById('btn-edit-scramble');
    const prevBtn = document.getElementById('btn-prev-scramble');
    const nextBtn = document.getElementById('btn-next-scramble');
    const containerEl = document.getElementById('scramble-container');
    const textWrapperEl = document.getElementById('scramble-text-wrapper');
    const scrambleTypeMenus = Array.from(document.querySelectorAll('.scramble-type-menu'));
    const repositionOpenScrambleTypeMenus = () => {
        scrambleTypeMenus
            .filter((menuEl) => menuEl.classList.contains('open'))
            .forEach((menuEl) => positionScrambleTypeMenu(menuEl));
    };

    function setScrambleActionsVisible(visible) {
        if (!mobileViewportQuery.matches) return;
        containerEl.classList.toggle('scramble-actions-visible', visible);
    }

    textWrapperEl?.addEventListener('transitionstart', (event) => {
        if (mobileViewportQuery.matches) return;
        if (event.target !== textWrapperEl) return;
        startDesktopScrambleTransitionSync(event.propertyName);
    });

    textWrapperEl?.addEventListener('transitionend', (event) => {
        if (mobileViewportQuery.matches) return;
        if (event.target !== textWrapperEl) return;
        stopDesktopScrambleTransitionSync(event.propertyName);
    });

    textWrapperEl?.addEventListener('transitioncancel', (event) => {
        if (mobileViewportQuery.matches) return;
        if (event.target !== textWrapperEl) return;
        stopDesktopScrambleTransitionSync(event.propertyName);
    });

    async function handleScrambleTypeSelection(nextType, {
        closeAfterSelect = true,
        keepSubsetOpen = false,
        menuEl = null,
    } = {}) {
        const changed = await applyActiveSessionScrambleType(nextType, { loadScramble: false });
        if (closeAfterSelect) {
            closeScrambleTypeMenus();
        }

        if (!closeAfterSelect && menuEl instanceof HTMLElement) {
            menuEl.classList.add('open');
            menuEl.querySelector('.scramble-type-btn')?.setAttribute('aria-expanded', 'true');

            const puzzleId = getScramblePuzzleId(nextType);
            if (keepSubsetOpen && puzzleHasScrambleSubsets(puzzleId)) {
                showScrambleSubsetDropdown(menuEl, puzzleId, { ensureActiveVisible: true });
            } else {
                hideScrambleSubsetDropdown(menuEl);
            }

            positionScrambleTypeMenu(menuEl, { ensureActiveVisible: true });
        }

        if (!changed) return;

        setScrambleActionsVisible(false);
        await reloadScrambleForSelectedType();

        if (!closeAfterSelect && menuEl instanceof HTMLElement) {
            positionScrambleTypeMenu(menuEl, { ensureActiveVisible: true });
        }
    }

    // 1. Copy
    textEl.addEventListener('click', () => {
        if (textEl.classList.contains('loading')) return;
        closeScrambleTypeMenus();
        if (mobileViewportQuery.matches) {
            clearNewBestAlert();
            if (battleManager.isJoined() || isBattleEnvironmentActive) {
                setScrambleActionsVisible(false);
                copyCurrentScrambleToClipboard();
            } else {
                containerEl.classList.toggle('scramble-actions-visible');
            }
        } else {
            copyCurrentScrambleToClipboard();
        }
    });

    copyBtn?.addEventListener('click', () => {
        closeScrambleTypeMenus();
        copyCurrentScrambleToClipboard();
        setScrambleActionsVisible(false);
    });

    scrambleTypeMenus.forEach((menuEl) => {
        const buttonEl = menuEl.querySelector('.scramble-type-btn');
        const dropdownEl = menuEl.querySelector('.scramble-type-dropdown');

        buttonEl?.addEventListener('click', (event) => {
            event.stopPropagation();
            if (battleManager.isJoined() || isBattleEnvironmentActive || menuEl.classList.contains('battle-control-locked')) {
                closeScrambleTypeMenus();
                return;
            }
            if (buttonEl.disabled) return;
            if (textEl.classList.contains('loading')) return;
            const shouldOpen = !menuEl.classList.contains('open');
            closeCustomSelectMenus();
            closeScrambleTypeMenus();
            if (!shouldOpen) return;
            menuEl.classList.add('open');
            buttonEl.setAttribute('aria-expanded', 'true');
            const activePuzzleId = getScramblePuzzleId();
            if (puzzleHasScrambleSubsets(activePuzzleId)) {
                showScrambleSubsetDropdown(menuEl, activePuzzleId);
            }
            positionScrambleTypeMenu(menuEl, { ensureActiveVisible: true });
        });

        dropdownEl?.addEventListener('pointerover', (event) => {
            if (coarsePointerQuery.matches || (event instanceof PointerEvent && event.pointerType !== 'mouse')) return;
            if (!menuEl.classList.contains('open')) return;

            const optionEl = event.target instanceof Element
                ? event.target.closest('.scramble-type-puzzle-option')
                : null;
            if (!(optionEl instanceof HTMLButtonElement) || !dropdownEl.contains(optionEl)) return;

            const puzzleId = optionEl.dataset.scramblePuzzle || optionEl.dataset.scrambleType || '333';
            if (puzzleHasScrambleSubsets(puzzleId)) {
                showScrambleSubsetDropdown(menuEl, puzzleId);
                positionScrambleTypeMenu(menuEl);
                return;
            }

            hideScrambleSubsetDropdown(menuEl);
            positionScrambleTypeMenu(menuEl);
        });

        dropdownEl?.addEventListener('focusin', (event) => {
            if (coarsePointerQuery.matches) return;
            if (!menuEl.classList.contains('open')) return;

            const optionEl = event.target instanceof Element
                ? event.target.closest('.scramble-type-puzzle-option')
                : null;
            if (!(optionEl instanceof HTMLButtonElement) || !dropdownEl.contains(optionEl)) return;

            const puzzleId = optionEl.dataset.scramblePuzzle || optionEl.dataset.scrambleType || '333';
            if (!puzzleHasScrambleSubsets(puzzleId)) return;

            showScrambleSubsetDropdown(menuEl, puzzleId, { ensureActiveVisible: true });
            // Focus fires between pointerdown and click. Keep the option being
            // focused in place instead of scrolling back to the old selection.
            positionScrambleTypeMenu(menuEl);
        });

        dropdownEl?.addEventListener('click', async (event) => {
            const configureCasesEl = event.target instanceof Element
                ? event.target.closest('.scramble-case-configure-option')
                : null;
            if (configureCasesEl instanceof HTMLButtonElement && dropdownEl.contains(configureCasesEl)) {
                const returnFocusEl = menuEl.querySelector('.scramble-type-btn');
                closeScrambleTypeMenus();
                openTrainerCasesModal(configureCasesEl.dataset.configureCases || 'oll', returnFocusEl);
                return;
            }

            const puzzleOptionEl = event.target instanceof Element
                ? event.target.closest('.scramble-type-puzzle-option')
                : null;
            if (puzzleOptionEl instanceof HTMLButtonElement && dropdownEl.contains(puzzleOptionEl)) {
                const puzzleId = puzzleOptionEl.dataset.scramblePuzzle || puzzleOptionEl.dataset.scrambleType || '333';
                if (puzzleHasScrambleSubsets(puzzleId)) {
                    const shouldCloseAfterSelect = !coarsePointerQuery.matches;
                    await handleScrambleTypeSelection(puzzleOptionEl.dataset.scrambleType || '333', {
                        closeAfterSelect: shouldCloseAfterSelect,
                        keepSubsetOpen: coarsePointerQuery.matches,
                        menuEl,
                    });
                    return;
                }

                await handleScrambleTypeSelection(puzzleOptionEl.dataset.scrambleType || '333');
                return;
            }

            const subsetOptionEl = event.target instanceof Element
                ? event.target.closest('.scramble-type-subset-option')
                : null;
            if (!(subsetOptionEl instanceof HTMLButtonElement) || !dropdownEl.contains(subsetOptionEl)) return;

            await handleScrambleTypeSelection(subsetOptionEl.dataset.scrambleType || '333');
        });
    });

    // 2. Edit
    function startEdit() {
        if (battleManager.isJoined()) return;
        if (textEl.classList.contains('loading')) return;
        setScrambleActionsVisible(false);
        closeScrambleTypeMenus();

        if (mobileViewportQuery.matches) {
            const previewContainer = getEl('prompt-scramble-preview-container');
            if (previewContainer) previewContainer.style.display = 'flex';

            const promptInput = getEl('prompt-input');
            if (promptInput) promptInput.classList.add('scramble-font');

            // Render initially so it's populated when modal opens
            renderScramblePreviewDisplays(currentScramble);

            customPrompt('', currentScramble, 1000, 'Edit scramble', 'Enter scramble...', (val) => {
                renderScramblePreviewDisplays(val);
            }).then((val) => {
                setTimeout(() => {
                    if (previewContainer) previewContainer.style.display = 'none';
                    if (promptInput) promptInput.classList.remove('scramble-font');
                }, 300);

                if (val === null) {
                    renderScramblePreviewDisplays(currentScramble);
                    return;
                }
                const trimmed = val.trim();
                if (trimmed !== currentScramble) {
                    setCurrentScramble(trimmed);
                    updateScrambleUI(trimmed);
                } else {
                    renderScramblePreviewDisplays(currentScramble);
                }
            });
            return;
        }

        textEl.style.display = 'none';
        inputEl.style.display = 'block';
        inputEl.value = currentScramble;
        inputEl.style.height = 'auto';
        inputEl.style.height = inputEl.scrollHeight + 'px';
        syncDesktopLargeScrambleTextFit();
        syncScrambleSurfaceFrame(textWrapperEl, textEl, inputEl);
        inputEl.focus();
        // Pause timer keys optionally, but timer.js ignores input tags.
    }

    function commitEdit() {
        if (inputEl.style.display === 'none') return;

        const val = inputEl.value.trim();
        textEl.style.display = 'block';
        inputEl.style.display = 'none';

        if (val !== currentScramble) {
            setCurrentScramble(val);
            updateScrambleUI(val);
        } else {
            // Restore visualizer if it was changed during input
            renderScramblePreviewDisplays(currentScramble);
        }

        scheduleViewportLayoutSync();
    }

    editBtn.addEventListener('click', startEdit);
    inputEl.addEventListener('blur', commitEdit);
    inputEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            commitEdit();
        }
        if (e.key === 'Escape') {
            e.preventDefault();
            textEl.style.display = 'block';
            inputEl.style.display = 'none';
            renderScramblePreviewDisplays(currentScramble);
            inputEl.blur();
            scheduleViewportLayoutSync();
        }
    });
    inputEl.addEventListener('input', (e) => {
        inputEl.style.height = 'auto';
        inputEl.style.height = inputEl.scrollHeight + 'px';
        syncScrambleSurfaceFrame(textWrapperEl, textEl, inputEl);
        renderScramblePreviewDisplays(e.target.value);
    });

    // 3. Navigation
    prevBtn.addEventListener('click', () => {
        if (textEl.classList.contains('loading')) return;
        closeScrambleTypeMenus();
        const s = getPrevScramble();
        if (s !== null) updateScrambleUI(s);
    });

    nextBtn.addEventListener('click', () => {
        void loadNextScramble();
    });

    document.addEventListener('pointerdown', (event) => {
        if (event.target instanceof Element && event.target.closest('.scramble-type-menu')) return;
        closeScrambleTypeMenus();
        if (!mobileViewportQuery.matches) return;
        if (containerEl.contains(event.target)) return;
        setScrambleActionsVisible(false);
    }, true);

    window.addEventListener('resize', repositionOpenScrambleTypeMenus);
    window.visualViewport?.addEventListener('resize', repositionOpenScrambleTypeMenus);
    window.visualViewport?.addEventListener('scroll', repositionOpenScrambleTypeMenus);

    syncScrambleTypeMenus(getSelectedScrambleType());
}

// ──── Table Sorting ────
function initTableSorting() {
    const table = document.getElementById('solves-table');
    if (!table) return;

    table.addEventListener('click', (event) => {
        const th = event.target instanceof Element ? event.target.closest('th[data-sort]') : null;
        if (!th || !table.contains(th)) return;

        const col = th.dataset.sort;
        if (!col) return;

        if (col === 'search') {
            toggleSearchMenu();
            return;
        } else if (currentSortCol === col) {
            if (currentSortDir === 'asc') {
                currentSortDir = 'desc';
            } else {
                currentSortCol = null;
                currentSortDir = null;
            }
        } else {
            currentSortCol = col;
            currentSortDir = 'asc';
        }

        refreshUI();
    });
}

function hasBlockingOverlayOpen() {
    return blockingOverlayIds.some((id) => {
        if (id === 'theme-customization-overlay' && isThemeCustomizationDocked()) {
            return false;
        }
        return document.getElementById(id)?.classList.contains('active');
    });
}

function isSlashShortcut(event) {
    return event.code === 'Slash' || event.key === '/' || event.key === '?';
}

function formatShortcutTooltipKey(token) {
    const tokenMap = {
        Shift: '⇧',
        Backspace: '⌫',
        Delete: '⌫',
        Enter: '⏎',
        ArrowLeft: '←',
        ArrowRight: '→',
        ArrowUp: '↑',
        ArrowDown: '↓',
        Control: 'Ctrl',
        Ctrl: 'Ctrl',
        Meta: 'Ctrl',
        Alt: 'Alt',
        Option: 'Alt',
        Equal: '+',
        NumpadAdd: '+',
        Minus: '-',
        NumpadSubtract: '-',
    };

    return tokenMap[token] || String(token ?? '');
}

function normalizeShortcutTooltipBinding(binding) {
    if (!Array.isArray(binding)) return [];
    return binding.map(formatShortcutTooltipKey).filter(Boolean);
}

function isNarrowFinePointerLayout() {
    return mobileViewportQuery.matches && !coarsePointerQuery.matches;
}

function getShortcutTooltipPlacement(target) {
    if (isNarrowFinePointerLayout()) {
        if (target?.id === 'btn-settings') return 'top';
        if (target instanceof Element && target.matches('#modal-stat-nav button[data-stat-type]')) return 'top';
    }

    return target?.dataset.shortcutTooltipPlacement || 'bottom';
}

function positionShortcutTooltip(target) {
    if (!shortcutTooltipEl) return;

    const rect = target.getBoundingClientRect();
    const gap = 10;
    const margin = 8;
    const arrowInset = 11;
    const placement = getShortcutTooltipPlacement(target);
    const setArrowX = (targetCenterX, tooltipCenterX, tooltipWidth) => {
        const tooltipLeft = tooltipCenterX - (tooltipWidth / 2);
        const arrowX = Math.min(
            Math.max(targetCenterX - tooltipLeft, arrowInset),
            Math.max(arrowInset, tooltipWidth - arrowInset),
        );
        shortcutTooltipEl.style.setProperty('--shortcut-tooltip-arrow-x', `${arrowX}px`);
    };
    const setArrowY = (targetCenterY, tooltipCenterY, tooltipHeight) => {
        const tooltipTop = tooltipCenterY - (tooltipHeight / 2);
        const arrowY = Math.min(
            Math.max(targetCenterY - tooltipTop, arrowInset),
            Math.max(arrowInset, tooltipHeight - arrowInset),
        );
        shortcutTooltipEl.style.setProperty('--shortcut-tooltip-arrow-y', `${arrowY}px`);
    };

    if (placement === 'right') {
        shortcutTooltipEl.style.left = `${rect.right + gap}px`;
        shortcutTooltipEl.style.top = `${rect.top + rect.height / 2}px`;

        const tooltipRect = shortcutTooltipEl.getBoundingClientRect();
        const minLeft = margin;
        const maxLeft = window.innerWidth - margin - tooltipRect.width;
        const preferredLeft = rect.right + gap;
        const centeredTop = rect.top + rect.height / 2;
        const minTop = margin + tooltipRect.height / 2;
        const maxTop = window.innerHeight - margin - tooltipRect.height / 2;
        const clampedLeft = Math.min(Math.max(preferredLeft, minLeft), maxLeft);
        const clampedTop = Math.min(Math.max(centeredTop, minTop), maxTop);

        shortcutTooltipEl.style.left = `${clampedLeft}px`;
        shortcutTooltipEl.style.top = `${clampedTop}px`;
        shortcutTooltipEl.style.setProperty('--shortcut-tooltip-arrow-x', '50%');
        setArrowY(centeredTop, clampedTop, tooltipRect.height);
        return;
    }

    if (placement === 'top') {
        shortcutTooltipEl.style.left = `${rect.left + rect.width / 2}px`;
        shortcutTooltipEl.style.top = `${rect.top - gap}px`;

        const tooltipRect = shortcutTooltipEl.getBoundingClientRect();
        const minLeft = margin + tooltipRect.width / 2;
        const maxLeft = window.innerWidth - margin - tooltipRect.width / 2;
        const centeredLeft = rect.left + rect.width / 2;
        const clampedLeft = Math.min(Math.max(centeredLeft, minLeft), maxLeft);
        const minTop = margin;
        const preferredTop = rect.top - gap - tooltipRect.height;

        shortcutTooltipEl.style.left = `${clampedLeft}px`;
        shortcutTooltipEl.style.top = `${Math.max(preferredTop, minTop)}px`;
        setArrowX(centeredLeft, clampedLeft, tooltipRect.width);
        shortcutTooltipEl.style.setProperty('--shortcut-tooltip-arrow-y', '50%');
        return;
    }

    shortcutTooltipEl.style.left = `${rect.left + rect.width / 2}px`;
    shortcutTooltipEl.style.top = `${rect.bottom + gap}px`;

    const tooltipRect = shortcutTooltipEl.getBoundingClientRect();
    const minLeft = margin + tooltipRect.width / 2;
    const maxLeft = window.innerWidth - margin - tooltipRect.width / 2;
    const centeredLeft = rect.left + rect.width / 2;
    const clampedLeft = Math.min(Math.max(centeredLeft, minLeft), maxLeft);
    const maxTop = window.innerHeight - margin - tooltipRect.height;
    const preferredTop = rect.bottom + gap;

    shortcutTooltipEl.style.left = `${clampedLeft}px`;
    shortcutTooltipEl.style.top = `${Math.min(preferredTop, maxTop)}px`;
    setArrowX(centeredLeft, clampedLeft, tooltipRect.width);
    shortcutTooltipEl.style.setProperty('--shortcut-tooltip-arrow-y', '50%');
}

function renderShortcutTooltipContent(target) {
    if (!shortcutTooltipEl || !target) return false;

    const action = String(target.dataset.shortcutTooltipAction || '').trim();
    let shortcutKeys = [];
    try {
        shortcutKeys = JSON.parse(target.dataset.shortcutTooltipKeys || '[]');
    } catch {
        shortcutKeys = [];
    }
    if (!Array.isArray(shortcutKeys)) shortcutKeys = [];

    shortcutTooltipEl.replaceChildren();

    if (action) {
        const actionEl = document.createElement('div');
        actionEl.className = 'shortcut-tooltip-action';
        actionEl.textContent = action;
        shortcutTooltipEl.appendChild(actionEl);
    }

    if (shortcutKeys.length) {
        const shortcutEl = document.createElement('div');
        shortcutEl.className = 'shortcut-tooltip-shortcut';
        shortcutKeys.forEach((key) => {
            const keyEl = document.createElement('kbd');
            keyEl.textContent = key;
            shortcutEl.appendChild(keyEl);
        });
        shortcutTooltipEl.appendChild(shortcutEl);
    }

    return Boolean(action || shortcutKeys.length);
}

function shouldShowShortcutTooltip(target) {
    if (!(target instanceof HTMLElement)) return false;
    if (target.hidden || target.disabled || target.getClientRects().length === 0) return false;
    if (target.id === 'scramble-text') {
        return !mobileViewportQuery.matches || battleManager.isJoined() || isBattleEnvironmentActive;
    }

    return true;
}

function showShortcutTooltip(target) {
    if (!areShortcutTooltipsAvailable()) return;
    if (!shortcutTooltipEl || !target?.dataset.shortcutTooltipAction) return;
    if (!shouldShowShortcutTooltip(target)) {
        if (activeShortcutTooltipTarget === target) hideShortcutTooltip();
        return;
    }

    const wasActive = shortcutTooltipEl.classList.contains('active');
    activeShortcutTooltipTarget = target;
    shortcutTooltipEl.classList.toggle('shortcut-tooltip-below-pills', target?.id === 'scramble-text');
    shortcutTooltipEl.dataset.placement = getShortcutTooltipPlacement(target);
    if (!renderShortcutTooltipContent(target)) return;

    if (!wasActive) {
        shortcutTooltipEl.classList.add('no-transition');
        positionShortcutTooltip(target);
        shortcutTooltipEl.getBoundingClientRect();
        shortcutTooltipEl.classList.remove('no-transition');
    }

    shortcutTooltipEl.classList.add('active');
    positionShortcutTooltip(target);
}

function hideShortcutTooltip() {
    if (!shortcutTooltipEl) return;
    activeShortcutTooltipTarget = null;
    shortcutTooltipEl.classList.remove('active');
}

function shouldHideShortcutTooltipForOpenedMenu(element) {
    if (!(element instanceof HTMLElement)) return false;
    if (!element.matches('[aria-haspopup="menu"], [aria-haspopup="listbox"]')) return false;

    return element.getAttribute('aria-expanded') === 'true'
        || Boolean(element.closest('.custom-select-menu.open, .scramble-type-menu.open'));
}

function getShortcutTooltipAction(element, explicitAction = '') {
    if (!element) return '';

    const rawAction = explicitAction
        || element.getAttribute('title')
        || element.dataset.shortcutTooltipAction
        || element.getAttribute('aria-label')
        || element.textContent;
    return String(rawAction || '').trim();
}

function bindShortcutTooltipEvents(element) {
    if (!element || element.dataset.shortcutTooltipBound === 'true') return;

    element.dataset.shortcutTooltipBound = 'true';
    element.addEventListener('mouseenter', () => showShortcutTooltip(element));
    element.addEventListener('mouseleave', hideShortcutTooltip);
    element.addEventListener('focus', () => showShortcutTooltip(element));
    element.addEventListener('blur', () => {
        queueMicrotask(() => {
            if (!document.contains(element)) return;
            if (element.matches(':hover')) return;
            hideShortcutTooltip();
        });
    });
    element.addEventListener('click', () => {
        queueMicrotask(() => {
            if (!document.contains(element)) return;
            if (activeShortcutTooltipTarget !== element) return;
            if (shouldHideShortcutTooltipForOpenedMenu(element)) {
                hideShortcutTooltip();
            }
        });
    });
}

function registerShortcutTooltip(element, binding = null, placement = 'bottom', action = '') {
    if (!element) return;

    const tooltipAction = getShortcutTooltipAction(element, action);
    const shortcutKeys = normalizeShortcutTooltipBinding(binding);
    if (!tooltipAction && !shortcutKeys.length) return;

    if (element.title && !element.getAttribute('aria-label')) {
        element.setAttribute('aria-label', element.title);
    }

    element.dataset.shortcutTooltipAction = tooltipAction;
    element.dataset.shortcutTooltipKeys = JSON.stringify(shortcutKeys);
    element.dataset.shortcutTooltipPlacement = placement;
    element.removeAttribute('title');
    bindShortcutTooltipEvents(element);

    if (activeShortcutTooltipTarget === element && shortcutTooltipEl?.classList.contains('active')) {
        if (element.matches(':hover, :focus-visible, :focus')) {
            showShortcutTooltip(element);
        } else {
            hideShortcutTooltip();
        }
    }
}

function isDropdownTitleTooltipButton(element) {
    return element instanceof Element
        && Boolean(element.closest([
            '.custom-select-menu',
            '.custom-select-dropdown',
            '.scramble-type-menu',
            '.scramble-type-dropdown',
            '[aria-haspopup="menu"]',
            '[aria-haspopup="listbox"]',
        ].join(', ')));
}

function registerTitleTooltipIfNeeded(element) {
    if (!(element instanceof HTMLElement)) return;
    if (!element.matches('button[title]')) return;
    if (isDropdownTitleTooltipButton(element)) return;

    registerShortcutTooltip(element, null, element.dataset.shortcutTooltipPlacement || 'bottom');
}

function initTitleButtonTooltips() {
    document.querySelectorAll('button[title]').forEach(registerTitleTooltipIfNeeded);

    if (shortcutTitleTooltipObserver || typeof MutationObserver !== 'function') return;

    shortcutTitleTooltipObserver = new MutationObserver((mutationList) => {
        mutationList.forEach((mutation) => {
            if (mutation.type === 'attributes') {
                registerTitleTooltipIfNeeded(mutation.target);
                return;
            }

            mutation.addedNodes.forEach((node) => {
                if (!(node instanceof Element)) return;
                if (node.matches('button[title]')) registerTitleTooltipIfNeeded(node);
                node.querySelectorAll?.('button[title]').forEach(registerTitleTooltipIfNeeded);
            });
        });
    });
    shortcutTitleTooltipObserver.observe(document.body, {
        attributes: true,
        attributeFilter: ['title'],
        childList: true,
        subtree: true,
    });
}

function initShortcutTooltips() {
    shortcutTooltipEl = document.getElementById('shortcut-tooltip');
    if (!shortcutTooltipEl) {
        shortcutTooltipEl = document.createElement('div');
        shortcutTooltipEl.id = 'shortcut-tooltip';
        shortcutTooltipEl.setAttribute('aria-hidden', 'true');
        document.body.appendChild(shortcutTooltipEl);
    }

    buttonShortcutTooltipBindings.forEach(({ selector, action, binding, placement }) => {
        document.querySelectorAll(selector).forEach(element => {
            registerShortcutTooltip(element, binding, placement, action);
        });
    });
    initTitleButtonTooltips();

    window.addEventListener('resize', hideShortcutTooltip);
    document.addEventListener('scroll', hideShortcutTooltip, true);
}

function normalizeSummaryStatToken(token) {
    return String(token ?? '').trim().toLowerCase();
}

function parseGraphLineStatInput(rawInput) {
    const token = normalizeSummaryStatToken(rawInput);
    const parsed = parseGraphStatType(token);
    if (!parsed) {
        return {
            ok: false,
            token,
            message: token
                ? `Invalid stat: ${token}`
                : `Enter a stat like mean, mo3, or ao12`,
        };
    }

    return {
        ok: true,
        token: parsed.type,
        message: '',
    };
}

function getDeltaReferenceLabel(token) {
    if (token === 'mean') return 'session mean';
    return token;
}

function parseDeltaReferenceInput(rawInput) {
    const token = normalizeSummaryStatToken(rawInput);
    if (!token) {
        return {
            ok: true,
            token: '',
            resolvedToken: 'single',
            label: getDeltaReferenceLabel('single'),
            empty: true,
            message: '',
        };
    }

    if (DELTA_REFERENCE_SINGLE_TOKENS.has(token)) {
        return {
            ok: true,
            token: 'single',
            resolvedToken: 'single',
            label: getDeltaReferenceLabel('single'),
            empty: false,
            message: '',
        };
    }

    const normalizedToken = DELTA_REFERENCE_MEAN_TOKENS.has(token) ? 'mean' : token;
    const parsed = parseGraphStatType(normalizedToken);
    if (!parsed) {
        return {
            ok: false,
            token,
            resolvedToken: null,
            label: '',
            empty: false,
            message: `Invalid target: ${token}`,
        };
    }

    return {
        ok: true,
        token: parsed.type,
        resolvedToken: parsed.type,
        label: getDeltaReferenceLabel(parsed.type),
        empty: false,
        message: '',
    };
}

function getConfiguredDeltaReferenceToken() {
    const parsed = parseDeltaReferenceInput(settings.get('deltaReference'));
    return parsed.ok ? parsed.resolvedToken : 'single';
}

function parseSummaryStatInput(rawInput, { truncate = true } = {}) {
    const source = String(rawInput ?? '');
    const parts = source.split(/[\s,]+/).map(normalizeSummaryStatToken).filter(Boolean);
    const tokens = [];
    const seen = new Set();

    for (const part of parts) {
        const config = parseRollingStatType(part);
        if (!config) {
            return {
                ok: false,
                message: `Invalid token: ${part}`,
                tokens,
                truncated: false,
            };
        }

        if (seen.has(config.type)) continue;
        seen.add(config.type);
        tokens.push(config.type);
    }

    // if (tokens.length === 0) {
    //     return {
    //         ok: false,
    //         message: 'Enter at least one stat token (e.g. mo3 ao12)',
    //         tokens: [],
    //         truncated: false,
    //     };
    // }

    if (tokens.length > MAX_CUSTOM_SUMMARY_STATS && !truncate) {
        return {
            ok: false,
            message: `Maximum ${MAX_CUSTOM_SUMMARY_STATS} summary rows.`,
            tokens: tokens.slice(0, MAX_CUSTOM_SUMMARY_STATS),
            truncated: true,
        };
    }

    return {
        ok: true,
        message: '',
        tokens: truncate ? tokens.slice(0, MAX_CUSTOM_SUMMARY_STATS) : tokens,
        truncated: tokens.length > MAX_CUSTOM_SUMMARY_STATS,
    };
}

function parseSolvesTableStatInput(rawInput) {
    const token = normalizeSummaryStatToken(rawInput);
    if (!token) {
        return {
            ok: true,
            token: '',
            empty: true,
            message: '',
        };
    }

    const config = parseRollingStatType(token);
    if (!config) {
        return {
            ok: false,
            token,
            empty: false,
            message: `Invalid stat: ${token}`,
        };
    }

    return {
        ok: true,
        token: config.type,
        empty: false,
        message: '',
    };
}

function getPresetSummaryTokens(preset) {
    const key = String(preset ?? '').toLowerCase();
    const list = SUMMARY_STAT_PRESETS[key] || SUMMARY_STAT_PRESETS.basic;
    return list.slice(0, MAX_CUSTOM_SUMMARY_STATS);
}

function getConfiguredSummaryStatTokens() {
    const preset = settings.get('summaryStatsPreset');
    if (preset && preset !== 'custom') {
        return getPresetSummaryTokens(preset);
    }

    const custom = parseSummaryStatInput(settings.get('summaryStatsCustom'));
    if (custom.ok) return custom.tokens;

    const stored = settings.get('summaryStatsList');
    if (Array.isArray(stored) && stored.length) {
        const parsed = parseSummaryStatInput(stored.join(' '));
        if (parsed.ok) return parsed.tokens;
    }

    return [...SUMMARY_STAT_PRESETS.basic];
}

function getConfiguredSolvesTableStatTokens() {
    const tokens = [];
    const seen = new Set();

    SOLVES_TABLE_STAT_SETTING_KEYS.forEach((key, index) => {
        const fallback = DEFAULTS[key] || '';
        const rawValue = settings.get(key);
        const parsed = parseSolvesTableStatInput(rawValue == null ? fallback : rawValue);
        if (!parsed.ok || parsed.empty || seen.has(parsed.token)) return;
        seen.add(parsed.token);
        tokens.push({
            type: parsed.token,
            label: parsed.token,
            settingKey: key,
            slot: index,
        });
    });

    return tokens;
}

function getShiftStatShortcutSlots() {
    return getConfiguredSummaryStatTokens()
        .slice(0, SHIFT_STAT_SHORTCUT_CODES.length)
        .map((statType, index) => {
            const code = SHIFT_STAT_SHORTCUT_CODES[index];
            return {
                statType,
                code,
                shortcutDisplay: SHIFT_STAT_SHORTCUT_DISPLAY[code] || '?',
            };
        });
}

function getStatWindowLabel(statType) {
    const parsed = parseRollingStatType(statType);
    return parsed ? String(parsed.windowSize) : statType;
}

function syncModalStatNavigation() {
    const slots = getShiftStatShortcutSlots();
    const timeButton = {
        statType: 'time',
        minIndex: 0,
        label: '1',
        title: 'Single (Shift+`)'
    };

    const statButtons = slots.map(({ statType, shortcutDisplay }) => {
        const parsed = parseRollingStatType(statType);
        return {
            statType,
            minIndex: parsed ? parsed.windowSize - 1 : 0,
            label: getStatWindowLabel(statType),
            title: `${statType} (Shift+${shortcutDisplay})`,
        };
    });

    setModalStatButtons([timeButton, ...statButtons]);

    document.querySelectorAll('#modal-stat-nav button[data-stat-type]').forEach((button) => {
        const type = button.dataset.statType;
        if (type === 'time') {
            registerShortcutTooltip(button, ['Shift', '`'], 'bottom', 'Single');
            return;
        }

        const slot = slots.find((entry) => entry.statType === type);
        if (!slot) return;
        registerShortcutTooltip(button, ['Shift', slot.shortcutDisplay], 'bottom', slot.statType);
    });
}

function getShiftStatShortcutType(event) {
    if (!event.shiftKey) return null;
    if (event.code === 'Backquote') return 'time';

    const slotIndex = SHIFT_STAT_SHORTCUT_CODES.indexOf(event.code);
    if (slotIndex < 0) return null;
    const slots = getShiftStatShortcutSlots();
    return slots[slotIndex]?.statType || null;
}

function canOpenSettingsPanel() {
    const state = timer.getState();
    return state === 'idle' || state === 'stopped';
}

function toggleDeltaDisplayShortcut() {
    const nextShowDelta = !settings.get('showDelta');
    settings.set('showDelta', nextShowDelta);

    const deltaToggle = document.getElementById('setting-show-delta');
    if (deltaToggle) deltaToggle.checked = nextShowDelta;
}

function isShortcutsOverlayOpen() {
    return shortcutsOverlayEl?.classList.contains('active');
}

function isMobilePanelShortcutAllowed(panel) {
    return !mobileViewportQuery.matches || document.body.dataset.mobilePanel === panel;
}

function isMobileAnyPanelShortcutAllowed(panels) {
    return !mobileViewportQuery.matches || panels.includes(document.body.dataset.mobilePanel);
}

function switchToMobileStatsPanelForShortcut() {
    if (mobileViewportQuery.matches && document.body.dataset.mobilePanel !== 'stats') {
        setActiveMobilePanel('stats');
    }
}

function isThemeCustomizationOpen() {
    return themeCustomizationOverlayEl?.classList.contains('active');
}

function getThemeCustomizationDockPosition() {
    if (!themeCustomizationOverlayEl?.classList.contains('theme-customization-overlay-docked')) {
        return '';
    }

    return themeCustomizationOverlayEl.classList.contains('theme-customization-overlay-docked-bottom-left')
        ? 'bottom-left'
        : 'top-right';
}

function isThemeCustomizationDocked() {
    return Boolean(getThemeCustomizationDockPosition());
}

function isSettingsPanelBlocking() {
    return Boolean(
        settingsOverlayEl?.classList.contains('active')
        && (!isThemeCustomizationDocked() || !settingsOverlayEl.classList.contains('theme-customization-host-docked'))
    );
}

function closeThemeCustomizationModal() {
    if (!themeCustomizationOverlayEl) return;
    const wasDocked = isThemeCustomizationDocked();
    if (themeCustomizationCloseCleanupTimer) {
        window.clearTimeout(themeCustomizationCloseCleanupTimer);
        themeCustomizationCloseCleanupTimer = 0;
    }
    themeCustomizationOverlayEl.classList.remove('active');
    if (wasDocked) {
        themeCustomizationCloseCleanupTimer = window.setTimeout(() => {
            themeCustomizationOverlayEl?.classList.remove('theme-customization-overlay-docked');
            themeCustomizationOverlayEl?.classList.remove('theme-customization-overlay-docked-bottom-left');
            settingsOverlayEl?.classList.remove('theme-customization-host-docked');
            document.body.classList.remove('theme-customization-docked');
            themeCustomizationCloseCleanupTimer = 0;
        }, 220);
    } else {
        themeCustomizationOverlayEl.classList.remove('theme-customization-overlay-docked');
        themeCustomizationOverlayEl.classList.remove('theme-customization-overlay-docked-bottom-left');
        settingsOverlayEl?.classList.remove('theme-customization-host-docked');
        document.body.classList.remove('theme-customization-docked');
    }
    if (document.activeElement) document.activeElement.blur();
}

function showSettingsPanelAlongsideThemeCustomization() {
    if (!settingsOverlayEl) return false;
    settingsOverlayEl.classList.add('active');
    settingsOverlayEl.classList.remove('theme-customization-host-docked');
    window.requestAnimationFrame(() => syncSettingsRowSeparators());
    blurManualTimeInput();
    return true;
}

let _settingsPanelInitialized = false;

function ensureSettingsPanelInitialized() {
    if (_settingsPanelInitialized) return;
    _settingsPanelInitialized = true;
    initSettingsPanel();
}

function scheduleLazySettingsPanelInit() {
    const hasOAuthReturn = Boolean(
        window.location.search.includes('auth_success')
        || window.location.search.includes('auth_error')
        || window.location.hash.includes('auth_session')
    );

    if (hasOAuthReturn) {
        ensureSettingsPanelInitialized();
        return;
    }

    const settingsBtn = document.getElementById('btn-settings');
    if (settingsBtn) {
        settingsBtn.onclick = () => {
            ensureSettingsPanelInitialized();
            openSettingsPanel();
            settingsBtn.blur();
        };
    }

    scheduleIdleTaskWhenNotSolving(() => ensureSettingsPanelInitialized(), {
        idleTimeout: 2500,
        fallbackDelay: 1200,
    });
}

function openSettingsPanel({ isSwitching = false } = {}) {
    ensureSettingsPanelInitialized();
    if (!settingsOverlayEl) return false;
    if (!settingsOverlayEl.classList.contains('active') && !canOpenSettingsPanel()) return false;

    if (!isSwitching) pushHistoryState();
    settingsOverlayEl.classList.add('active');
    window.requestAnimationFrame(() => syncSettingsRowSeparators());
    blurManualTimeInput();
    return true;
}

function closeSettingsPanel({ isPopState = false, isSwitching = false } = {}) {
    if (!settingsOverlayEl) return;
    if (!isPopState && !isSwitching) backToDismiss();

    const shouldKeepDockedThemeOpen = Boolean(
        isThemeCustomizationOpen()
        && isThemeCustomizationDocked()
        && !settingsOverlayEl.classList.contains('theme-customization-host-docked')
    );

    if (shouldKeepDockedThemeOpen) {
        settingsOverlayEl.classList.remove('active');
    } else {
        closeThemeCustomizationModal();
        settingsOverlayEl.classList.remove('active');
    }
    if (document.activeElement) document.activeElement.blur();
}

function openKeyboardShortcutsOverlay({ closeSettings = false, isSwitching = false } = {}) {
    if (!shortcutsOverlayEl) return false;
    if (!shortcutsOverlayEl.classList.contains('active') && !canOpenSettingsPanel()) return false;

    if (closeSettings) closeSettingsPanel({ isSwitching: true });
    if (!isSwitching) pushHistoryState();
    shortcutsOverlayEl.classList.add('active');
    blurManualTimeInput();
    return true;
}

function closeKeyboardShortcutsOverlay({ isPopState = false, isSwitching = false } = {}) {
    if (!shortcutsOverlayEl) return;
    if (!isPopState && !isSwitching) backToDismiss();

    shortcutsOverlayEl.classList.remove('active');
    if (document.activeElement) document.activeElement.blur();
}

function renderShortcutBinding(binding) {
    return `<span class="shortcut-binding">${binding.map(key => `<kbd>${key}</kbd>`).join('<span class="shortcut-plus">+</span>')}</span>`;
}

function getKeyboardShortcutGroups() {
    const dynamicStatItems = getShiftStatShortcutSlots().map(({ statType, shortcutDisplay }) => ({
        action: `Open ${statType} details`,
        bindings: [['Shift', shortcutDisplay]],
    }));

    return keyboardShortcutGroups.map((group) => {
        if (group.title !== 'Solves') return group;

        const preservedItems = group.items.filter((item) => item.action !== 'Open configured summary stats');
        return {
            ...group,
            items: [...preservedItems, ...dynamicStatItems],
        };
    });
}

function renderKeyboardShortcuts() {
    const container = document.getElementById('shortcut-groups');
    if (!container) return;

    const groups = getKeyboardShortcutGroups();

    container.innerHTML = groups.map(group => `
        <section class="shortcut-group">
            <div class="shortcut-group-title">${group.title}</div>
            ${group.items.map(item => `
                <div class="shortcut-row">
                    <div class="shortcut-label">
                        ${item.action}
                        ${item.detail ? `<small>${item.detail}</small>` : ''}
                    </div>
                    <div class="shortcut-bindings">
                        ${item.bindings.map(renderShortcutBinding).join('<span class="shortcut-binding-separator">or</span>')}
                    </div>
                </div>
            `).join('')}
        </section>
    `).join('');
}

function getAltSessionShortcutOffset(event) {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return 0;
    return ALT_SESSION_SHORTCUT_OFFSETS.get(event.code) || 0;
}

function getAltScrambleTypeShortcut(event) {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
    return ALT_SCRAMBLE_TYPE_SHORTCUTS.get(event.code) || null;
}

async function switchActiveSessionByOffset(offset) {
    if (!Number.isFinite(offset) || offset === 0) return false;

    const sessions = sessionManager.getSessions();
    if (sessions.length <= 1) return false;

    const activeSessionId = sessionManager.getActiveSessionId();
    const currentIndex = sessions.findIndex((session) => session.id === activeSessionId);
    if (currentIndex === -1) return false;

    const nextIndex = (currentIndex + offset + sessions.length) % sessions.length;
    if (nextIndex === currentIndex) return false;

    await sessionManager.setActiveSession(sessions[nextIndex].id);
    return true;
}

// ──── Keyboard Shortcuts ────
function initKeyboardShortcuts() {
    document.addEventListener('keydown', (e) => {
        if (e.defaultPrevented) return;
        if (e.key !== 'Escape') return;
        if (!isPersistentTypingEntryModeEnabled() || isManualTimeInputFocused()) return;
        if (hasBlockingOverlayOpen() || isSettingsPanelBlocking()) return;
        if (timer.getState() !== 'idle' && timer.getState() !== 'stopped') return;
        if (!isMobilePanelShortcutAllowed('timer')) return;
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;

        e.preventDefault();
        if (!isManualTimeEntryActive()) {
            openManualTimeEntry({ focusStrategy: 'immediate' });
            return;
        }

        focusManualTimeInput();
    }, true);

    document.addEventListener('keydown', (e) => {
        if (e.defaultPrevented) return;
        if (isDailyStreakModalOpen()) return;

        const slashShortcutPressed = isSlashShortcut(e);
        const isShortcutHelpKey = slashShortcutPressed && (e.ctrlKey || e.metaKey);
        const normalizedKey = String(e.key).toLowerCase();
        const isSelectAllShortcut = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && normalizedKey === 'a';
        const isSearchShortcut = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && normalizedKey === 'f';
        if (isShortcutHelpKey) {
            e.preventDefault();

            if (isShortcutsOverlayOpen()) {
                closeKeyboardShortcutsOverlay();
                return;
            }

            if (document.getElementById('modal-overlay').classList.contains('active') ||
                document.getElementById('scramble-preview-overlay').classList.contains('active') ||
                document.getElementById('confirm-overlay').classList.contains('active') ||
                document.getElementById('prompt-overlay').classList.contains('active')) return;

            openKeyboardShortcutsOverlay({ closeSettings: isSettingsPanelBlocking(), isSwitching: isSettingsPanelBlocking() });

            e.stopPropagation();
            return;
        }

        if (isSearchShortcut) {
            if (hasBlockingOverlayOpen() || isSettingsPanelBlocking()) return;
            if (timer.getState() !== 'idle' && timer.getState() !== 'stopped') return;

            e.preventDefault();
            switchToMobileStatsPanelForShortcut();
            closeCustomSelectMenus();
            closeScrambleTypeMenus();
            toggleSearchMenu(true);
            e.stopPropagation();
            return;
        }

        // Ignore input fields, unless they are one of the explicit shortcut passthrough cases.
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') {
            const isManualTimeInput = e.target.id === 'manual-time-hidden-input';
            const isModalTextarea = e.target.id === 'modal-textarea';
            const isShortcutKey = ['Equal', 'NumpadAdd', 'Minus', 'NumpadSubtract', 'Backspace', 'Delete'].includes(e.code);
            const isShiftStatShortcut = Boolean(getShiftStatShortcutType(e));
            const isSlashInSettings = slashShortcutPressed && isSettingsPanelBlocking();
            const isGraphShortcut = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter'].includes(e.code);
            const isManualInputEditingKey = isManualTimeInput && (
                /^\d$/.test(e.key)
                || e.key === 'Backspace'
                || e.key === 'Delete'
                || e.key === 'Enter'
                || e.key === 'Escape'
                || e.key === '.'
                || e.key === ','
            );
            const isManualInputPassthrough = isManualTimeInput && (
                (isPersistentTypingEntryModeEnabled() && !isManualInputEditingKey)
                || e.ctrlKey
                || e.metaKey
                || e.altKey
                || isGraphShortcut
            );

            if (!(isModalTextarea && (isShortcutKey || isShiftStatShortcut))
                && !isSlashInSettings
                && !isManualInputPassthrough) {
                return;
            }
        }

        if (slashShortcutPressed) {
            if (isShortcutsOverlayOpen()) {
                e.preventDefault();
                closeKeyboardShortcutsOverlay({ isSwitching: true });
                openSettingsPanel({ isSwitching: true });
                return;
            }

            if (hasBlockingOverlayOpen()) return;

            e.preventDefault();
            if (isSettingsPanelBlocking()) {
                closeSettingsPanel();
                return;
            }
            if (isThemeCustomizationOpen() && isThemeCustomizationDocked()) {
                showSettingsPanelAlongsideThemeCustomization();
                return;
            }

            openSettingsPanel();
            return;
        }

        if (isSelectAllShortcut) {
            if (hasBlockingOverlayOpen() || isSettingsPanelBlocking()) return;
            if (timer.getState() !== 'idle' && timer.getState() !== 'stopped') return;

            e.preventDefault();
            switchToMobileStatsPanelForShortcut();
            selectAllCurrentTableSolves();
            return;
        }

        // Ignore if confirm or settings modal is active
        if (document.getElementById('confirm-overlay').classList.contains('active') ||
            isSettingsPanelBlocking() ||
            isShortcutsOverlayOpen()) return;

        // Ignore if Ctrl or Cmd is pressed (e.g. browser zoom Ctrl+/-)
        if (e.ctrlKey || e.metaKey) return;

        const isSolveModalActive = document.getElementById('modal-overlay').classList.contains('active')
            || document.getElementById('distribution-overlay').classList.contains('active')
            || document.getElementById('scramble-preview-overlay').classList.contains('active');
        const altSessionShortcutOffset = getAltSessionShortcutOffset(e);
        const altScrambleTypeShortcut = getAltScrambleTypeShortcut(e);

        if (isManualTimeInputFocused() && (e.code === 'Period' || e.code === 'Comma')) return;

        // Ignore if timer is running or holding
        if (timer.getState() !== 'idle' && timer.getState() !== 'stopped') return;

        if (altSessionShortcutOffset || altScrambleTypeShortcut) {
            if (isSolveModalActive) return;
            if (altSessionShortcutOffset && !isMobileAnyPanelShortcutAllowed(['timer', 'stats'])) return;
            if (altScrambleTypeShortcut && !isMobilePanelShortcutAllowed('timer')) return;

            e.preventDefault();
            closeCustomSelectMenus();
            closeScrambleTypeMenus();

            if (altSessionShortcutOffset) {
                void switchActiveSessionByOffset(altSessionShortcutOffset);
                return;
            }

            if (altScrambleTypeShortcut) {
                void applyActiveSessionScrambleType(altScrambleTypeShortcut);
                return;
            }
        }

        if (isPersistentTypingEntryModeEnabled()
            && !isSolveModalActive
            && !isManualTimeInputFocused()
            && isMobilePanelShortcutAllowed('timer')) {
            if (e.key === 'Escape') {
                e.preventDefault();
                if (!isManualTimeEntryActive()) {
                    openManualTimeEntry({ focusStrategy: 'immediate' });
                    return;
                }

                focusManualTimeInput();
                return;
            }

            if (/^\d$/.test(e.key)) {
                e.preventDefault();
                if (!isManualTimeEntryActive()) {
                    openManualTimeEntry({ initialDigits: e.key, focusStrategy: 'immediate' });
                    return;
                }

                focusManualTimeInput();
                quickActionsState.manualDigits = sanitizeManualDigits(`${quickActionsState.manualDigits}${e.key}`);
                updateManualTimeEntryUI();
                return;
            }
        }

        const shortcutStatType = getShiftStatShortcutType(e);
        if (shortcutStatType) {
            if (!isMobileAnyPanelShortcutAllowed(['timer', 'stats'])) return;
            e.preventDefault();
            openShortcutStatDetail(shortcutStatType);
            return;
        }

        const timerPanelShortcutAllowed = isMobilePanelShortcutAllowed('timer');
        const trendPanelShortcutAllowed = isMobilePanelShortcutAllowed('trend');

        switch (e.code) {
            case 'Tab':
                if (!timerPanelShortcutAllowed) return;
                e.preventDefault();
                if (isSolveModalActive || isSettingsPanelBlocking()) return;

                const lastSolve = getMostRecentSummarySolve();
                if (!lastSolve) break;

                promptForSolveComment(lastSolve);
                break;
            case 'KeyC':
                if (!timerPanelShortcutAllowed) return;
                e.preventDefault();
                closeScrambleTypeMenus();
                copyCurrentScrambleToClipboard();
                break;
            case 'Backspace':
            case 'Delete':
                if (isSolveModalActive) {
                    const btn = document.getElementById('modal-btn-delete');
                    if (btn && btn.offsetParent !== null) btn.click();
                } else if (selectedSolveIds.size > 0 && isMobilePanelShortcutAllowed('stats')) {
                    e.preventDefault();
                    void deleteSelectedSolves();
                } else {
                    if (!timerPanelShortcutAllowed) return;
                    const session = sessionManager.getActiveSession();
                    if (session && session.solves.length > 0) {
                        const targetId = session.solves[session.solves.length - 1].id;
                        customConfirm('Are you sure you want to delete the last solve?').then(confirmed => {
                            if (confirmed) sessionManager.deleteSolve(targetId);
                        });
                    }
                }
                break;
            case 'KeyD':
                if (!timerPanelShortcutAllowed) return;
                if (isSolveModalActive) return;
                e.preventDefault();
                toggleDeltaDisplayShortcut();
                break;
            case 'Equal':
            case 'NumpadAdd':
                if (!isSolveModalActive && !timerPanelShortcutAllowed) return;
                if (isSolveModalActive) {
                    const btn = document.getElementById('modal-btn-plus2');
                    if (btn && btn.offsetParent !== null) btn.click();
                } else {
                    toggleLastSolvePenaltyFromMainTimerShortcut('+2');
                }
                break;
            case 'Minus':
            case 'NumpadSubtract':
                if (!isSolveModalActive && !timerPanelShortcutAllowed) return;
                if (isSolveModalActive) {
                    const btn = document.getElementById('modal-btn-dnf');
                    if (btn && btn.offsetParent !== null) btn.click();
                } else {
                    toggleLastSolvePenaltyFromMainTimerShortcut('DNF');
                }
                break;
            case 'KeyZ':
                if (isSolveModalActive) return;
                if (!timerPanelShortcutAllowed) return;
                toggleZenMode();
                break;
            case 'KeyT':
                e.preventDefault();
                if (isTimeDistributionModalOpen()) {
                    closeTimeDistributionModal();
                    break;
                }
                if (isSolveModalActive) return;
                showScopedTimeDistribution();
                break;
            case 'KeyS':
                if (!timerPanelShortcutAllowed) return;
                e.preventDefault();
                if (isScramblePreviewModalOpen()) {
                    closeScramblePreviewModal();
                    break;
                }
                if (isSolveModalActive) return;
                openScramblePreviewModal();
                break;
            case 'Period':
                if (!timerPanelShortcutAllowed) return;
                if (isSolveModalActive) return;
                document.getElementById('btn-next-scramble').click();
                break;
            case 'Comma':
                if (!timerPanelShortcutAllowed) return;
                if (isSolveModalActive) return;
                if (!document.getElementById('btn-prev-scramble').disabled) {
                    document.getElementById('btn-prev-scramble').click();
                }
                break;
            case 'ArrowLeft':
                if (!trendPanelShortcutAllowed) return;
                if (isSolveModalActive) return;
                e.preventDefault();
                if (e.shiftKey) applyAction('zoom-x-in');
                else applyAction('pan-left');
                break;
            case 'ArrowRight':
                if (!trendPanelShortcutAllowed) return;
                if (isSolveModalActive) return;
                e.preventDefault();
                if (e.shiftKey) applyAction('zoom-x-out');
                else applyAction('pan-right');
                break;
            case 'ArrowUp':
                if (!trendPanelShortcutAllowed) return;
                if (isSolveModalActive) return;
                e.preventDefault();
                if (e.shiftKey) applyAction('zoom-y-in');
                else applyAction('pan-up');
                break;
            case 'ArrowDown':
                if (!trendPanelShortcutAllowed) return;
                if (isSolveModalActive) return;
                e.preventDefault();
                if (e.shiftKey) applyAction('zoom-y-out');
                else applyAction('pan-down');
                break;
            case 'Enter':
                if (!trendPanelShortcutAllowed) return;
                if (isSolveModalActive) return;
                e.preventDefault();
                if (e.shiftKey) applyAction('last25');
                else applyAction('reset');
                break;
        }
    });
}

function resetStackmatSession({ preserveStreamConnected = stackmatSessionState.streamConnected } = {}) {
    stackmatSessionState.streamConnected = preserveStreamConnected;
    stackmatSessionState.sawSignal = false;
    stackmatSessionState.lastPacket = null;
}

function resetBluetoothSession() {
    bluetoothSessionState.lastStopSignature = '';
}

function getDefaultHardwareStatusMessage(mode = getSelectedTimeEntryMode()) {
    if (mode === TIME_ENTRY_MODE_STACKMAT) {
        return stackmatSessionState.streamConnected
            ? (stackmatSessionState.sawSignal
                ? 'Stackmat microphone connected.'
                : 'Stackmat microphone connected. Waiting for timer signal.')
            : 'Connect the microphone input from your Stackmat cable.';
    }

    if (mode === TIME_ENTRY_MODE_BLUETOOTH) {
        const info = _bluetoothTimerInput?.getConnectionInfo?.();
        return info?.name
            ? `${info.name} connected.`
            : 'Connect a supported GAN/QiYi Bluetooth timer.';
    }

    return '';
}

function refreshHardwareInputStatus() {
    const mode = getSelectedTimeEntryMode();
    if (!isHardwareTimeEntryMode(mode)) {
        setHardwareInputStatus('', { mode, connected: false, error: false, busy: false });
        return;
    }

    const input = getActiveHardwareInput(mode);
    const info = typeof input?.getConnectionInfo === 'function' ? input.getConnectionInfo() : null;
    setHardwareInputStatus(getDefaultHardwareStatusMessage(mode), {
        mode,
        connected: Boolean(input?.isConnected?.()),
        error: false,
        busy: false,
        deviceName: info?.name || '',
    });
}

async function disconnectHardwareInput(mode, { emitDisconnected = false } = {}) {
    if (mode === TIME_ENTRY_MODE_STACKMAT) {
        if (_stackmatInput?.isConnected?.()) {
            _stackmatInput.disconnect();
        } else {
            resetStackmatSession({ preserveStreamConnected: false });
        }
        return;
    }

    if (mode === TIME_ENTRY_MODE_BLUETOOTH) {
        if (_bluetoothTimerInput?.isConnected?.()) {
            await _bluetoothTimerInput.disconnect({ emitDisconnected });
        }
        resetBluetoothSession();
    }
}

async function connectHardwareInput(mode, { selectionTaskId = currentHardwareSelectionTask } = {}) {
    if (!isHardwareTimeEntryMode(mode)) return false;

    const modeLabel = getHardwareModeLabel(mode);
    setHardwareInputStatus(
        mode === TIME_ENTRY_MODE_STACKMAT ? 'Requesting microphone access...' : 'Choose a Bluetooth timer to connect.',
        { mode, connected: false, error: false, busy: true },
    );

    try {
        if (mode === TIME_ENTRY_MODE_STACKMAT) {
            const stackmat = await ensureStackmatInput();
            if (selectionTaskId !== currentHardwareSelectionTask || getSelectedTimeEntryMode() !== mode) return false;
            const selectedDeviceId = String(settings.get('stackmatInputDeviceId') || '').trim();
            await stackmat.connect(selectedDeviceId ? { deviceId: selectedDeviceId } : {});
        } else {
            const btTimer = await ensureBluetoothTimerInput();
            if (selectionTaskId !== currentHardwareSelectionTask || getSelectedTimeEntryMode() !== mode) return false;
            await btTimer.connect();
            resetBluetoothSession();
        }
    } catch (error) {
        if (selectionTaskId !== currentHardwareSelectionTask || getSelectedTimeEntryMode() !== mode) {
            return false;
        }

        const message = error instanceof Error && error.message ? error.message : `Could not connect ${modeLabel}.`;
        setHardwareInputStatus(message, {
            mode,
            connected: false,
            error: true,
            busy: false,
        });
        showHardwareTimerAlert(message, { isError: true, duration: 3200 });
        return false;
    }

    if (selectionTaskId !== currentHardwareSelectionTask || getSelectedTimeEntryMode() !== mode) {
        await disconnectHardwareInput(mode, { emitDisconnected: false });
        return false;
    }

    refreshHardwareInputStatus();
    if (mode === TIME_ENTRY_MODE_STACKMAT) {
        void syncStackmatDeviceControls();
    }
    showHardwareTimerAlert(`${modeLabel} connected`, { isSuccess: true });
    return true;
}

async function reconcileHardwareTimeEntryMode({ attemptConnect = false } = {}) {
    const selectionTaskId = ++currentHardwareSelectionTask;
    const mode = getSelectedTimeEntryMode();

    if (mode !== TIME_ENTRY_MODE_STACKMAT) {
        await disconnectHardwareInput(TIME_ENTRY_MODE_STACKMAT, { emitDisconnected: false });
    }

    if (selectionTaskId !== currentHardwareSelectionTask) return;

    if (!isHardwareTimeEntryMode(mode)) {
        if (isInspectionState(timer.getState())) {
            timer.cancelInspection();
        } else if (timer.getState() !== TimerState.RUNNING && timer.getState() !== TimerState.STOPPED) {
            timer.resetDisplay();
        }
        refreshHardwareInputStatus();
        void syncStackmatDeviceControls();
        return;
    }

    if (attemptConnect) {
        await connectHardwareInput(mode, { selectionTaskId });
        return;
    }

    if (!getActiveHardwareInput(mode)?.isConnected?.() && timer.getState() !== TimerState.RUNNING && !isInspectionState(timer.getState())) {
        timer.setExternalState(TimerState.IDLE, { displayText: '0.00' });
    }
    refreshHardwareInputStatus();
    if (mode === TIME_ENTRY_MODE_STACKMAT) {
        void syncStackmatDeviceControls();
    }
}

async function onHardwareInputActionButtonClick() {
    if (hardwareInputUiState.busy) return;

    const mode = getSelectedTimeEntryMode();
    if (!isHardwareTimeEntryMode(mode)) return;

    const input = getActiveHardwareInput(mode);
    if (input?.isConnected?.()) {
        await disconnectHardwareInput(mode, { emitDisconnected: false });
        refreshHardwareInputStatus();
        showHardwareTimerAlert(`${getHardwareModeLabel(mode)} disconnected`, { isSuccess: true });
        return;
    }

    currentHardwareSelectionTask += 1;
    await connectHardwareInput(mode, { selectionTaskId: currentHardwareSelectionTask });
}

function handleStackmatPacket(packet) {
    const previousPacket = stackmatSessionState.lastPacket;
    stackmatSessionState.lastPacket = packet;

    if (getSelectedTimeEntryMode() !== TIME_ENTRY_MODE_STACKMAT) return;

    if (!packet.on) {
        setHardwareInputStatus(
            stackmatSessionState.sawSignal
                ? 'Stackmat signal lost. Check the cable or timer output.'
                : getDefaultHardwareStatusMessage(TIME_ENTRY_MODE_STACKMAT),
            {
                mode: TIME_ENTRY_MODE_STACKMAT,
                connected: stackmatSessionState.streamConnected,
                error: stackmatSessionState.sawSignal,
                busy: false,
            },
        );

        if (timer.getState() !== TimerState.RUNNING && timer.getState() !== TimerState.STOPPED) {
            timer.setExternalState(TimerState.IDLE, { displayText: '0.00' });
        }
        return;
    }

    stackmatSessionState.sawSignal = true;
    setHardwareInputStatus('Stackmat signal detected.', {
        mode: TIME_ENTRY_MODE_STACKMAT,
        connected: true,
        error: false,
        busy: false,
    });

    const wasRunning = Boolean(previousPacket?.running);

    if (wasRunning && !packet.running && packet.timeMs > 0) {
        timer.stopExternalTimer(packet.timeMs);
        return;
    }

    if (packet.running) {
        if (timer.getState() !== TimerState.RUNNING) {
            timer.startExternalTimer({ elapsedMs: packet.timeMs });
        } else {
            timer.syncExternalRunningTime(packet.timeMs);
        }
        return;
    }

    const inspectionEnabled = isInspectionTimeEnabled(settings.get('inspectionTime'));
    const timerState = timer.getState();
    const displayText = formatHardwareTimeDisplay(packet.timeMs);

    if (inspectionEnabled) {
        if ((timerState === TimerState.IDLE || timerState === TimerState.STOPPED)
            && packet.timeMs === 0
            && (packet.signalHeader === 'L' || packet.signalHeader === 'R')) {
            timer.startExternalInspection();
            return;
        }

        if (isInspectionState(timerState)) {
            const inspectionState = packet.greenLight
                ? TimerState.INSPECTION_READY
                : (packet.leftHand && packet.rightHand)
                    ? TimerState.INSPECTION_HOLDING
                    : TimerState.INSPECTING;
            timer.syncExternalInspection({ state: inspectionState });
            return;
        }
    }

    if (packet.timeMs > 0) {
        timer.setExternalState(TimerState.STOPPED, { displayText });
        return;
    }

    if (packet.greenLight) {
        timer.setExternalState(TimerState.READY, { displayText });
        return;
    }

    if (packet.leftHand && packet.rightHand) {
        timer.setExternalState(TimerState.HOLDING, { displayText });
        return;
    }

    timer.setExternalState(TimerState.IDLE, { displayText });
}

function handleBluetoothTimerEvent(event) {
    if (getSelectedTimeEntryMode() !== TIME_ENTRY_MODE_BLUETOOTH) return;

    const eventState = event?.state;
    const solveTime = Math.max(0, Number(event?.solveTime) || 0);

    switch (eventState) {
        case BluetoothTimerState.HANDS_ON:
            if (isInspectionState(timer.getState())) {
                timer.syncExternalInspection({ state: TimerState.INSPECTION_HOLDING });
            } else {
                timer.setExternalState(TimerState.HOLDING, { displayText: '0.00' });
            }
            break;
        case BluetoothTimerState.HANDS_OFF:
            if (isInspectionState(timer.getState())) {
                timer.syncExternalInspection({ state: TimerState.INSPECTING });
            } else if (timer.getState() !== TimerState.RUNNING) {
                timer.setExternalState(TimerState.IDLE, { displayText: '0.00' });
            }
            break;
        case BluetoothTimerState.GET_SET:
            if (isInspectionState(timer.getState())) {
                timer.syncExternalInspection({ state: TimerState.INSPECTION_READY });
            } else {
                timer.setExternalState(TimerState.READY, { displayText: formatHardwareTimeDisplay(solveTime) });
            }
            break;
        case BluetoothTimerState.INSPECTION:
            timer.startExternalInspection({ elapsedMs: solveTime });
            break;
        case BluetoothTimerState.GAN_RESET:
            if (isInspectionTimeEnabled(settings.get('inspectionTime')) && (timer.getState() === TimerState.IDLE || timer.getState() === TimerState.STOPPED)) {
                timer.startExternalInspection();
            } else if (timer.getState() !== TimerState.RUNNING) {
                timer.setExternalState(TimerState.IDLE, { displayText: '0.00' });
            }
            break;
        case BluetoothTimerState.IDLE:
            if (timer.getState() !== TimerState.RUNNING) {
                timer.setExternalState(TimerState.IDLE, { displayText: '0.00' });
            }
            break;
        case BluetoothTimerState.RUNNING:
            resetBluetoothSession();
            if (timer.getState() !== TimerState.RUNNING) {
                timer.startExternalTimer({ elapsedMs: solveTime });
            } else if (Number.isFinite(event?.solveTime)) {
                timer.syncExternalRunningTime(solveTime);
            }
            break;
        case BluetoothTimerState.STOPPED: {
            const stopSignature = `${solveTime}:${event?.inspectTime ?? ''}`;
            if (bluetoothSessionState.lastStopSignature === stopSignature) break;
            bluetoothSessionState.lastStopSignature = stopSignature;

            if (timer.getState() === TimerState.RUNNING) {
                timer.stopExternalTimer(solveTime);
            } else {
                timer.setExternalState(TimerState.STOPPED, { displayText: formatHardwareTimeDisplay(solveTime) });
            }
            break;
        }
        case BluetoothTimerState.FINISHED:
            break;
        case BluetoothTimerState.DISCONNECT:
            resetBluetoothSession();
            if (timer.getState() !== TimerState.RUNNING) {
                timer.setExternalState(TimerState.IDLE, { displayText: '0.00' });
            }
            break;
    }
}

// ──── Timer Events ────
async function onSolveComplete(elapsed, penalty = null, phaseInfo = {}) {
    const finalPhaseSplits = Array.isArray(phaseInfo?.phaseSplits) ? phaseInfo.phaseSplits : [];
    if (finalPhaseSplits.length > 1) {
        renderPhaseSplitDisplay(finalPhaseSplits);
    }

    try {
        await commitSolve(elapsed, penalty, {
            isManual: isCurrentScrambleManual(),
            phaseSplits: finalPhaseSplits,
            phaseCount: phaseInfo?.phaseCount || 1,
        });
    } finally {
        backToDismiss();
    }
}

function onTimerStarted() {
    pushHistoryState();
    renderPhaseSplitDisplay([], { phaseCount: getConfiguredPhaseCount() });
    // Info hidden via onTimerStateChange
}

function onTimerPhaseSplit({ phaseCount = 1, splits = [] } = {}) {
    if (phaseCount < 2) return;
    renderPhaseSplitDisplay(splits, { phaseCount });
    playPhaseSplitSound();
}

function isInspectionState(state) {
    return state === 'inspection-primed'
        || state === 'inspecting'
        || state === 'inspection-holding'
        || state === 'inspection-ready';
}

function clearInspectionAlert() {
    clearPopup('inspection');
}

function clearNewBestAlert() {
    clearPopup('newBest');
}

function clearPenaltyShortcutAlert() {
    clearPopup('penaltyShortcut');
}

function clearPopup(kind) {
    const popup = popupState[kind];
    if (!popup) return;

    const alertEl = document.getElementById(popup.elementId);
    if (!alertEl) return;

    if (popup.hideTimeout) {
        clearTimeout(popup.hideTimeout);
        popup.hideTimeout = null;
    }

    if (popup.clearTimeout) {
        clearTimeout(popup.clearTimeout);
        popup.clearTimeout = null;
    }

    alertEl.classList.remove('visible');
    syncTimerPopupStacking();
    popup.clearTimeout = setTimeout(() => {
        if (!alertEl.classList.contains('visible')) {
            alertEl.textContent = '';
        }
        popup.clearTimeout = null;
    }, 220);
}

function showInspectionAlert(text) {
    showPopup('inspection', text);
}

function showHardwareTimerAlert(text, { isSuccess = false, isError = false, duration = 2400 } = {}) {
    const alertEl = document.getElementById(popupState.hardwareTimer.elementId);
    if (!alertEl) return;

    alertEl.classList.toggle('timer-popup-success', isSuccess);
    alertEl.classList.toggle('timer-popup-danger', isError);
    showPopup('hardwareTimer', text, duration);
}

function showNewBestAlert(text) {
    if (!settings.get('newBestPopupEnabled')) return;
    showPopup('newBest', text, 4500);
}

function showPenaltyShortcutAlert(state, penalty = null, solveNumber = null) {
    const alertEl = document.getElementById(popupState.penaltyShortcut.elementId);
    if (!alertEl) return;

    const isApplied = state === 'applied' && (penalty === '+2' || penalty === 'DNF');
    const isCleared = state === 'cleared';
    if (!isApplied && !isCleared) return;

    alertEl.classList.toggle('timer-popup-danger', isApplied);
    alertEl.classList.toggle('timer-popup-success', isCleared);
    clearNewBestAlert();

    showPopup(
        'penaltyShortcut',
        isCleared ? `#${solveNumber}: OK` : `#${solveNumber}: ${penalty} applied`,
        1700,
    );
}

function showPopup(kind, text, duration = 1500) {
    const popup = popupState[kind];
    if (!popup) return;

    const alertEl = document.getElementById(popup.elementId);
    if (!alertEl) return;

    if (popup.hideTimeout) {
        clearTimeout(popup.hideTimeout);
        popup.hideTimeout = null;
    }

    if (popup.clearTimeout) {
        clearTimeout(popup.clearTimeout);
        popup.clearTimeout = null;
    }

    alertEl.textContent = text;
    alertEl.classList.add('visible');
    syncTimerPopupStacking();
    popup.hideTimeout = setTimeout(() => {
        alertEl.classList.remove('visible');
        syncTimerPopupStacking();
        popup.clearTimeout = setTimeout(() => {
            if (!alertEl.classList.contains('visible')) {
                alertEl.textContent = '';
            }
            popup.clearTimeout = null;
        }, 220);
        popup.hideTimeout = null;
    }, duration);
}

function speakInspectionAlert(seconds) {
    if (!('speechSynthesis' in window)) return;
    if (inspectionSpeechUnlockState.required && !inspectionSpeechUnlockState.unlocked) return;

    window.speechSynthesis.cancel();
    const utterance = createInspectionSpeechUtterance(`${seconds} seconds`);
    utterance.rate = isSafariBrowser() ? 1.2 : 1.5;
    window.speechSynthesis.speak(utterance);
}

function onInspectionAlert(seconds) {
    const alertMode = settings.get('inspectionAlerts');
    if (alertMode === 'screen' || alertMode === 'both') {
        showInspectionAlert(`${seconds}s`);
    }
    if (alertMode === 'voice' || alertMode === 'both') {
        speakInspectionAlert(seconds);
    }
}

function onTimerStateChange(state) {
    syncInspectionSpeechUnlockPromptVisibility();
    syncInspectionCancelControl(state);
    syncServiceWorkerUpdateToastState();
    void battleManager.handleTimerStateChange(state);

    const infoEl = document.getElementById('timer-info');
    const deltaEl = document.getElementById('timer-delta');
    const timerDisplayWrapper = document.getElementById('timer-display-wrapper');
    const shouldFocusTimer = state === 'running' || state === 'ready' || isInspectionState(state);
    const shouldLockMobileScramble = state !== 'idle' && state !== 'stopped';

    if (mobileViewportQuery.matches && shouldLockMobileScramble) {
        lockMobileScrambleLayoutFreeze();
    }

    if (mobileViewportQuery.matches && shouldFocusTimer) {
        setActiveMobilePanel('timer');
    }

    const isPreSolveState = state === 'holding' || state === 'ready' || isInspectionState(state);

    if (state !== 'idle' && state !== 'stopped') {
        if (quickActionsState.manualEntryActive) {
            closeManualTimeEntry({ restoreQuickActions: false });
        } else if (quickActionsState.visible) {
            const shouldKeepQuickActionsVisible = quickActionsState.swipeVisibilityOverride && isPreSolveState;
            if (!shouldKeepQuickActionsVisible) {
                setQuickActionsVisible(false);
            }
        }
    } else {
        quickActionsState.swipeVisibilityOverride = false;
    }

    // Toggle solving class for focus mode
    const hideUIWhileSolving = settings.get('hideUIWhileSolving');
    const actualShouldHideUI = mobileViewportQuery.matches ? shouldFocusTimer : (shouldFocusTimer && hideUIWhileSolving);
    document.body.classList.toggle('solving', actualShouldHideUI);

    if (timerDisplayWrapper) scheduleViewportLayoutSync();

    if (infoEl) {
        infoEl.style.visibility = '';
        infoEl.style.opacity = '';
    }

    if (state === 'inspection-primed' || !isInspectionState(state)) {
        clearInspectionAlert();
    }

    if (state !== 'idle' && state !== 'stopped') {
        clearNewBestAlert();
        clearPenaltyShortcutAlert();
    }

    // Hide delta when timer is ready, running, or in inspection
    if (deltaEl) {
        if (state === 'running' || state === 'ready' || isInspectionState(state)) {
            const shouldReserveDeltaSpace = Boolean(settings.get('showDelta')) || deltaEl.classList.contains('visible');
            deltaEl.classList.remove('visible');
            timerDisplayWrapper?.classList.remove('delta-visible');
            timerDisplayWrapper?.classList.toggle('delta-reserved', shouldReserveDeltaSpace);
        } else if (state === 'idle' || state === 'stopped') {
            updateDelta(sessionManager.getFilteredSolves());
        }
    }


}

function didSetNewBest(previousBest, currentBest) {
    if (currentBest == null || currentBest === Infinity) return false;
    if (previousBest == null || previousBest === Infinity) return true;
    return currentBest < previousBest;
}

function maybeShowNewBestAlert(previousStats, currentStats) {
    const labels = [];

    if (didSetNewBest(previousStats.best.time, currentStats.best.time)) {
        labels.push('single');
    }

    const times = statsCache.getTimes();
    const lastIndex = times.length - 1;
    const configuredRows = getConfiguredSummaryStatTokens();

    configuredRows.forEach((statType) => {
        const config = getRollingStatConfig(statType);
        if (!config || lastIndex < config.windowSize - 1) return;

        const summary = getRollingStatSummary(times, statType);
        if (summary.value == null || summary.value === Infinity) return;
        if (summary.current == null || summary.current === Infinity) return;

        if (summary.index === lastIndex && summary.current === summary.value) {
            labels.push(statType);
        }
    });

    if (labels.length === 0) return;
    showNewBestAlert(`Best ${labels.join(', ')}`);
}

// ──── UI Refresh ────
function statsCacheMatches(solves) {
    return statsCache.matchesSolves(solves, sessionManager.getStatsMutationGeneration());
}

function syncStatsCacheWithFilteredSolves(solves = sessionManager.getFilteredSolves(), { force = false } = {}) {
    const generation = sessionManager.getStatsMutationGeneration();
    if (force || !statsCache.matchesSolves(solves, generation)) {
        statsCache.rebuild(solves, generation);
        summaryRowsCache = { signature: '', rows: [] };
        rollingStatSummaryCache.clear();
    }

    return solves;
}

function parseSearchTimeBoundary(value) {
    const normalized = String(value ?? '').trim();
    if (!normalized) return null;
    return parseTimeInputToMs(normalized);
}

function compileSearchFilters(filters = searchFilters) {
    const rawMinIndex = filters.indexMin !== '' ? Number(filters.indexMin) : null;
    const rawMaxIndex = filters.indexMax !== '' ? Number(filters.indexMax) : null;
    const minTimeMs = parseSearchTimeBoundary(filters.timeMin);
    const maxTimeMs = parseSearchTimeBoundary(filters.timeMax);
    const textLower = String(filters.text ?? '').toLowerCase();

    return {
        hasIndexMin: filters.indexMin !== '',
        hasIndexMax: filters.indexMax !== '',
        minIndex: rawMinIndex,
        maxIndex: rawMaxIndex,
        minTimeMs,
        maxTimeMs,
        hasTimeFilter: minTimeMs != null || maxTimeMs != null,
        textLower,
        hasTextFilter: Boolean(textLower),
    };
}

function solveMatchesCompiledSearchFilters(solve, index, compiled, cachedTimes = null) {
    const displayIndex = index + 1;
    if (compiled.hasIndexMin && displayIndex < compiled.minIndex) return false;
    if (compiled.hasIndexMax && displayIndex > compiled.maxIndex) return false;

    if (compiled.hasTimeFilter) {
        const effectiveTime = cachedTimes ? cachedTimes[index] : getEffectiveTime(solve);
        if (!Number.isFinite(effectiveTime)) return false;
        if (compiled.minTimeMs != null && effectiveTime < compiled.minTimeMs) return false;
        if (compiled.maxTimeMs != null && effectiveTime > compiled.maxTimeMs) return false;
    }

    if (!compiled.hasTextFilter) return true;

    const query = compiled.textLower;
    if (solve.comment && solve.comment.toLowerCase().includes(query)) return true;
    if (solve.scramble && solve.scramble.toLowerCase().includes(query)) return true;
    return formatSolveTimeWithSplits(solve).toLowerCase().includes(query);
}

function getSearchMatchedSolveIndices(solves, filters = searchFilters) {
    const len = solves.length;
    if (!isSearchActive) {
        const all = new Array(len);
        for (let i = 0; i < len; i += 1) all[i] = i;
        return all;
    }

    const compiled = compileSearchFilters(filters);
    const startIdx = compiled.hasIndexMin
        ? (Number.isFinite(compiled.minIndex) ? Math.max(0, Math.ceil(compiled.minIndex) - 1) : 0)
        : 0;
    const endIdx = compiled.hasIndexMax
        ? (Number.isFinite(compiled.maxIndex) ? Math.min(len - 1, Math.floor(compiled.maxIndex) - 1) : len - 1)
        : len - 1;

    if (
        (compiled.hasIndexMin && !Number.isFinite(compiled.minIndex))
        || (compiled.hasIndexMax && !Number.isFinite(compiled.maxIndex))
        || startIdx > endIdx
    ) {
        return [];
    }

    if (!compiled.hasTextFilter && !compiled.hasTimeFilter) {
        const count = endIdx - startIdx + 1;
        const matched = new Array(count);
        for (let i = 0; i < count; i += 1) {
            matched[i] = startIdx + i;
        }
        return matched;
    }

    const cachedTimes = compiled.hasTimeFilter && statsCacheMatches(solves)
        ? statsCache.getTimes()
        : null;
    const matched = [];
    for (let index = startIdx; index <= endIdx; index += 1) {
        if (solveMatchesCompiledSearchFilters(solves[index], index, compiled, cachedTimes)) {
            matched.push(index);
        }
    }
    return matched;
}

function getSearchScopedSolves(solves = sessionManager.getFilteredSolves()) {
    if (!isSearchActive) return solves;
    const matchedIndices = getSearchMatchedSolveIndices(solves);
    return matchedIndices.map((index) => ({
        ...solves[index],
        graphDisplayIndex: index + 1,
    }));
}

function buildStatsCacheForSolves(solves) {
    const cache = new StatsCache();
    cache.rebuild(solves);
    return cache;
}

function buildStatsCacheForTimes(solves, times) {
    const sourceSolves = solves.map((solve, index) => {
        const time = times[index];
        return {
            id: solve?.id,
            time: Number.isFinite(time) ? time : 0,
            penalty: time === Infinity ? 'DNF' : null,
        };
    });
    return buildStatsCacheForSolves(sourceSolves);
}

function getMainStatsSourceContextForSolves(solves, requestedSource = selectedMainStatsSource) {
    const source = normalizeMainStatsSource(requestedSource, getVisiblePhaseColumnCount(solves));
    return getMainStatsSourceContext(solves, source);
}

function getGraphDistributionSourceData(solves) {
    const activeSolves = sessionManager.getFilteredSolves();
    const requestedSource = getSelectedMainStatsSource(activeSolves);
    const sourceContext = getMainStatsSourceContextForSolves(solves, requestedSource);
    const cache = sourceContext.source === MAIN_STATS_SOURCE_TIME && statsCacheMatches(solves)
        ? statsCache
        : buildStatsCacheForTimes(solves, sourceContext.times);

    return { sourceContext, cache };
}

function getDistributionOptionsForContext(sourceContext) {
    return {
        sessionName: sessionManager.getActiveSession()?.name || 'Session',
        times: sourceContext.times,
        sourceLabel: sourceContext.label,
    };
}

async function showScopedTimeDistribution() {
    try {
        const mod = await ensureDistributionModule();
        if (!canOpenSettingsPanel()) return;
        // Session, search, and phase source may have changed during the first import.
        const scopedSolves = getSearchScopedSolves();
        const { sourceContext } = getGraphDistributionSourceData(scopedSolves);
        mod.showTimeDistributionModal(scopedSolves, getDistributionOptionsForContext(sourceContext));
    } catch (error) {
        console.warn('Unable to load time distribution modal:', error);
    }
}

function reconcileSelectedSolveState(solves = sessionManager.getFilteredSolves()) {
    if (
        selectedSolveIds.size === 0
        && activeRangeSelectedSolveIds.size === 0
        && lastSelectedSolveIndex === -1
        && lastSelectedSolveId == null
        && selectionAnchorSolveIndex === -1
        && selectionAnchorSolveId == null
    ) {
        return false;
    }

    const validSolveIds = new Set();
    for (let i = 0; i < solves.length; i += 1) {
        validSolveIds.add(solves[i].id);
    }
    let changed = false;

    selectedSolveIds.forEach((solveId) => {
        if (validSolveIds.has(solveId)) return;
        selectedSolveIds.delete(solveId);
        changed = true;
    });

    activeRangeSelectedSolveIds.forEach((solveId) => {
        if (validSolveIds.has(solveId) && selectedSolveIds.has(solveId)) return;
        activeRangeSelectedSolveIds.delete(solveId);
        changed = true;
    });

    if (selectedSolveIds.size === 0) {
        if (lastSelectedSolveIndex !== -1) changed = true;
        if (lastSelectedSolveId != null) changed = true;
        if (selectionAnchorSolveIndex !== -1) changed = true;
        if (selectionAnchorSolveId != null) changed = true;
        if (activeRangeSelectedSolveIds.size > 0) changed = true;

        lastSelectedSolveIndex = -1;
        lastSelectedSolveId = null;
        selectionAnchorSolveIndex = -1;
        selectionAnchorSolveId = null;
        activeRangeSelectedSolveIds.clear();
        return changed;
    }

    if (!selectionAnchorSolveId || !selectedSolveIds.has(selectionAnchorSolveId) || !validSolveIds.has(selectionAnchorSolveId)) {
        if (selectionAnchorSolveIndex !== -1 || selectionAnchorSolveId != null || activeRangeSelectedSolveIds.size > 0) {
            changed = true;
        }
        selectionAnchorSolveIndex = -1;
        selectionAnchorSolveId = null;
        activeRangeSelectedSolveIds.clear();
    } else {
        const nextAnchorIndex = solves.findIndex((solve) => solve.id === selectionAnchorSolveId);
        if (selectionAnchorSolveIndex !== nextAnchorIndex) {
            selectionAnchorSolveIndex = nextAnchorIndex;
            changed = true;
        }
    }

    if (!lastSelectedSolveId || !selectedSolveIds.has(lastSelectedSolveId) || !validSolveIds.has(lastSelectedSolveId)) {
        if (lastSelectedSolveIndex !== -1 || lastSelectedSolveId != null) {
            changed = true;
        }
        lastSelectedSolveIndex = -1;
        lastSelectedSolveId = null;
    } else {
        const nextLastSelectedIndex = solves.findIndex((solve) => solve.id === lastSelectedSolveId);
        if (lastSelectedSolveIndex !== nextLastSelectedIndex) {
            lastSelectedSolveIndex = nextLastSelectedIndex;
            changed = true;
        }
    }

    return changed;
}

/**
 * Rebuild the stats cache from scratch for the current filtered solves.
 * Called on session switch, filter change, import, delete, penalty toggle.
 */
function rebuildStatsCache() {
    invalidatePhaseSourceTimeColumnWidthCache();
    syncStatsCacheWithFilteredSolves(undefined, { force: true });
}

function updateSolveInStatsCache(solve, updateInfo = {}) {
    invalidatePhaseSourceTimeColumnWidthCache();
    const solves = sessionManager.getFilteredSolves();
    const nextGeneration = sessionManager.getStatsMutationGeneration();
    if (!statsCache.matchesSolves(solves, nextGeneration - 1)) {
        syncStatsCacheWithFilteredSolves(solves, { force: true });
        return;
    }

    let filteredIndex = -1;
    const len = solves.length;
    if (len > 0 && solves[len - 1]?.id === solve?.id) {
        filteredIndex = len - 1;
    } else if (
        Number.isInteger(updateInfo.solveIndex)
        && updateInfo.solveIndex >= 0
        && updateInfo.solveIndex < len
        && solves[updateInfo.solveIndex]?.id === solve?.id
    ) {
        filteredIndex = updateInfo.solveIndex;
    } else {
        for (let i = len - 1; i >= 0; i -= 1) {
            if (solves[i]?.id === solve?.id) {
                filteredIndex = i;
                break;
            }
        }
    }

    if (filteredIndex === -1) return;

    if (statsCache.updateAt(filteredIndex, solve, nextGeneration)) {
        summaryRowsCache = { signature: '', rows: [] };
        rollingStatSummaryCache.clear();
        return;
    }

    syncStatsCacheWithFilteredSolves(solves, { force: true });
}

function refreshUI() {
    const solves = syncStatsCacheWithFilteredSolves();
    reconcileSelectedSolveState(solves);
    const stats = statsCache.getStats();
    const graphAndDistributionSolves = getSearchScopedSolves(solves);
    const graphDistributionData = getGraphDistributionSourceData(graphAndDistributionSolves);

    renderSummaryStats(stats, solves);
    renderSolvesTable(solves, stats);
    syncGraphLineLabels(graphDistributionData.sourceContext.label);
    updateGraphData(graphAndDistributionSolves, graphDistributionData.cache, {
        timeLabel: graphDistributionData.sourceContext.label,
    });
    refreshSessionStatsModalIfOpen();
    if (isTimeDistributionModalOpen()) {
        refreshTimeDistributionData(graphAndDistributionSolves, {
            ...getDistributionOptionsForContext(graphDistributionData.sourceContext),
        });
    }
    updateTimerInfo(stats, solves);
    refreshSessionList();

    // Sync timer display with last solve if not running
    const state = timer.getState();
    if (state === 'idle' || state === 'stopped') {
        const lastSolve = solves[solves.length - 1];
        if (lastSolve) {
            timer.setDisplay(formatTimerDisplayTime(lastSolve));
        } else {
            timer.resetDisplay();
        }
    }
    syncPhaseSplitDisplayFromSolves(solves);

    // Update delta display
    updateDailyStreakUI();
    updateDelta(solves);
    updateQuickActionButtons();
    scheduleViewportLayoutSync();
}

function formatDailyStreakMobileProgressText(streakState) {
    if (!streakState || streakState.disabled) return '';

    return `${streakState.todayCount} / ${streakState.goal}`;
}

function closeDailyStreakMobilePopup() {
    const buttonEl = getEl('btn-daily-streak-mobile');

    if (buttonEl) buttonEl.removeAttribute('aria-expanded');
}

function initDailyStreakMobileControl() {
    const controlEl = getEl('daily-streak-mobile-control');
    const buttonEl = getEl('btn-daily-streak-mobile');
    const settingsButtonEl = getEl('btn-open-daily-streak');
    const openButtons = document.querySelectorAll('[data-daily-streak-open]');
    if (!openButtons.length) return;

    openButtons.forEach((openButton) => {
        openButton.addEventListener('click', (event) => {
            event.preventDefault();
            closeDailyStreakMobilePopup();
            showDailyStreakModal();
        });
    });

    settingsButtonEl?.addEventListener('click', () => {
        closeSettingsPanel({ isSwitching: true });
        closeDailyStreakMobilePopup();
        showDailyStreakModal();
        settingsButtonEl.blur();
    });

    if (!controlEl || !buttonEl) return;

    document.addEventListener('keydown', (event) => {
        if (event.code !== 'Escape') return;
        closeDailyStreakMobilePopup();
    });

    window.addEventListener('resize', closeDailyStreakMobilePopup);
    window.addEventListener('orientationchange', closeDailyStreakMobilePopup);
}

let lastSummaryValues = { ao5: null, ao12: null, ao100: null, meanStr: '-' };

function syncMobileSummaryDisplays() {
    const width = window.innerWidth || document.documentElement.clientWidth;
    const height = window.innerHeight || document.documentElement.clientHeight;
    let maxSummaryChars = null;
    if (height > width && width < 630) {
        maxSummaryChars = 6;
    }

    const fmt = (val) => maxSummaryChars ? truncateTimeDisplay(formatTime(val), maxSummaryChars) : formatTime(val);

    const ao5El = document.getElementById('mobile-summary-ao5');
    const ao12El = document.getElementById('mobile-summary-ao12');
    const ao100El = document.getElementById('mobile-summary-ao100');
    const meanEl = document.getElementById('mobile-summary-mean');

    if (ao5El) ao5El.textContent = lastSummaryValues.ao5 != null ? fmt(lastSummaryValues.ao5) : '-';
    if (ao12El) ao12El.textContent = lastSummaryValues.ao12 != null ? fmt(lastSummaryValues.ao12) : '-';
    if (ao100El) ao100El.textContent = lastSummaryValues.ao100 != null ? fmt(lastSummaryValues.ao100) : '-';
    if (meanEl) meanEl.textContent = maxSummaryChars ? truncateTimeDisplay(lastSummaryValues.meanStr, maxSummaryChars) : lastSummaryValues.meanStr;
}

function syncDesktopTimerInfoPills() {
    const width = window.innerWidth || document.documentElement.clientWidth;
    const isMobile = width <= 1100 || mobileViewportQuery.matches;
    const desktopTruncated = !isMobile && width < 1200;
    const isMediumPill = settings.get('pillSize') === 'medium';
    const mediumTruncated = !isMobile && isMediumPill && width < 1150;

    let maxPillChars = 0;
    if (mediumTruncated) {
        maxPillChars = 6;
    } else if (desktopTruncated) {
        maxPillChars = 7;
    } else if (!isMobile && width < 1250) {
        maxPillChars = 8;
    }

    const infoAo5El = document.getElementById('info-ao5');
    const infoAo12El = document.getElementById('info-ao12');

    if (infoAo5El) {
        let ao5Str = lastSummaryValues.ao5 != null ? formatTime(lastSummaryValues.ao5) : '-';
        if (maxPillChars) ao5Str = truncateTimeDisplay(ao5Str, maxPillChars);
        infoAo5El.textContent = ao5Str;
    }
    if (infoAo12El) {
        let ao12Str = lastSummaryValues.ao12 != null ? formatTime(lastSummaryValues.ao12) : '-';
        if (maxPillChars) ao12Str = truncateTimeDisplay(ao12Str, maxPillChars);
        infoAo12El.textContent = ao12Str;
    }
}

function getConfiguredPhaseCount() {
    return normalizePhaseCount(settings.get('multiPhaseCount'), DEFAULTS.multiPhaseCount);
}

function syncMultiPhaseBodyClass(phaseCount = getConfiguredPhaseCount()) {
    document.body.classList.toggle(MULTI_PHASE_ACTIVE_BODY_CLASS, phaseCount > 1);
}

function getMaxSolvePhaseCount(solves = sessionManager.getFilteredSolves()) {
    if (!Array.isArray(solves) || solves.length === 0) return 0;
    if (statsCacheMatches(solves)) {
        return statsCache.getMaxPhaseCount();
    }

    let max = 0;
    for (let i = 0; i < solves.length; i += 1) {
        const solve = solves[i];
        if (!solve?.phaseSplits) continue;
        const splitCount = getSolvePhaseSplits(solve).length;
        if (splitCount > 1 && splitCount > max) max = splitCount;
    }
    return max;
}

function getVisiblePhaseColumnCount(solves = sessionManager.getFilteredSolves()) {
    const configuredPhaseCount = getConfiguredPhaseCount();
    const configuredColumns = configuredPhaseCount > 1 ? configuredPhaseCount : 0;
    return Math.max(configuredColumns, getMaxSolvePhaseCount(solves));
}

function shouldShowPhaseColumns(solves = sessionManager.getFilteredSolves()) {
    return getVisiblePhaseColumnCount(solves) > 0;
}

function getSolvePhaseValue(solve, phaseIndex) {
    const splits = getSolvePhaseSplits(solve);
    if (splits.length > 0) {
        return Number.isFinite(splits[phaseIndex]) ? splits[phaseIndex] : null;
    }

    if (phaseIndex === 0 && Number.isFinite(solve?.time)) {
        return Math.max(0, Math.round(solve.time));
    }

    return null;
}

function getMainStatsSourcePhaseIndex(source) {
    const match = String(source ?? '').match(/^phase-([1-9]\d*)$/);
    if (!match) return null;

    const phaseNumber = Number(match[1]);
    return Number.isInteger(phaseNumber) ? phaseNumber - 1 : null;
}

function getMainStatsSourceLabel(source) {
    const phaseIndex = getMainStatsSourcePhaseIndex(source);
    return phaseIndex == null ? 'time' : `P.${phaseIndex + 1}`;
}

function formatStatLabelWithSource(label, source) {
    if (source === MAIN_STATS_SOURCE_TIME) return label;
    const sourceLabel = getMainStatsSourceLabel(source);
    const rawLabel = String(label ?? '').trim();
    if (!rawLabel || rawLabel.startsWith(`${sourceLabel} `)) return rawLabel || sourceLabel;
    if (rawLabel.startsWith(`Best ${sourceLabel} `)) return rawLabel;
    if (rawLabel.startsWith('Best ')) {
        return `Best ${sourceLabel} ${rawLabel.slice(5).trim()}`;
    }
    return `${sourceLabel} ${rawLabel}`;
}

function normalizeMainStatsSource(source, phaseColumnCount = getVisiblePhaseColumnCount()) {
    if (source === MAIN_STATS_SOURCE_TIME) return MAIN_STATS_SOURCE_TIME;

    const phaseIndex = getMainStatsSourcePhaseIndex(source);
    if (phaseIndex == null || phaseIndex < 0 || phaseIndex >= phaseColumnCount) {
        return MAIN_STATS_SOURCE_TIME;
    }

    return `phase-${phaseIndex + 1}`;
}

function getSelectedMainStatsSource(solves = sessionManager.getFilteredSolves()) {
    const storedSource = settings.get('mainStatsSource') || MAIN_STATS_SOURCE_TIME;
    const normalizedSource = normalizeMainStatsSource(storedSource, getVisiblePhaseColumnCount(solves));
    if (normalizedSource !== selectedMainStatsSource) {
        selectedMainStatsSource = normalizedSource;
        summaryRowsCache = { signature: '', rows: [] };
        rollingStatSummaryCache.clear();
    }

    return selectedMainStatsSource;
}

function setSelectedMainStatsSource(source, solves = sessionManager.getFilteredSolves()) {
    const nextSource = normalizeMainStatsSource(source, getVisiblePhaseColumnCount(solves));
    if (nextSource === getSelectedMainStatsSource(solves)) return;

    selectedMainStatsSource = nextSource;
    summaryRowsCache = { signature: '', rows: [] };
    rollingStatSummaryCache.clear();
    settings.set('mainStatsSource', nextSource);
}

function getMainStatsSourceOptions(phaseColumnCount) {
    const options = [{ value: MAIN_STATS_SOURCE_TIME, label: 'time' }];
    for (let index = 0; index < phaseColumnCount; index += 1) {
        options.push({ value: `phase-${index + 1}`, label: `P.${index + 1}` });
    }
    return options;
}

function getSolveMainStatsValue(solve, source = selectedMainStatsSource) {
    const phaseIndex = getMainStatsSourcePhaseIndex(source);
    if (phaseIndex == null) return getEffectiveTime(solve);
    if (solve?.penalty === 'DNF') return Infinity;

    const phaseValue = getSolvePhaseValue(solve, phaseIndex);
    return Number.isFinite(phaseValue) ? phaseValue : Infinity;
}

function getSolveMainStatsDisplayValue(solve, source = selectedMainStatsSource) {
    const phaseIndex = getMainStatsSourcePhaseIndex(source);
    if (phaseIndex == null) return getEffectiveTime(solve);
    if (solve?.penalty === 'DNF') return Infinity;

    const phaseValue = getSolvePhaseValue(solve, phaseIndex);
    return Number.isFinite(phaseValue) ? phaseValue : null;
}

function formatSolveForMainStatsSource(solve, source = selectedMainStatsSource) {
    const phaseIndex = getMainStatsSourcePhaseIndex(source);
    if (phaseIndex == null) return formatSolveTime(solve);
    if (solve?.penalty === 'DNF') return formatTime(Infinity);
    return formatTime(getSolvePhaseValue(solve, phaseIndex));
}

function getSingleDetailLabelForMainStatsSource(source, isBest = false) {
    const sourceLabel = getMainStatsSourceLabel(source);
    if (source === MAIN_STATS_SOURCE_TIME) return isBest ? 'Best single' : 'Single';
    return isBest ? `Best ${sourceLabel}` : sourceLabel;
}

function getMainStatsSourceTimes(solves, source = selectedMainStatsSource) {
    if (source === MAIN_STATS_SOURCE_TIME && statsCacheMatches(solves)) {
        return statsCache.getTimes();
    }

    return solves.map((solve) => getSolveMainStatsValue(solve, source));
}

function getBestFiniteValue(values) {
    let best = Infinity;
    for (const value of values) {
        if (value != null && value !== Infinity && value < best) {
            best = value;
        }
    }

    return best === Infinity ? null : best;
}

function getMeanFiniteValue(values) {
    let total = 0;
    let count = 0;
    for (const value of values) {
        if (value == null || value === Infinity) continue;
        total += value;
        count += 1;
    }

    return count > 0 ? total / count : null;
}

function getMainStatsSourceContext(solves, source = getSelectedMainStatsSource(solves)) {
    if (source === MAIN_STATS_SOURCE_TIME && statsCacheMatches(solves)) {
        const times = statsCache.getTimes();
        const validCount = statsCache.getValidCount();
        return {
            source,
            label: getMainStatsSourceLabel(source),
            times,
            current: times.length > 0 ? times[times.length - 1] : null,
            best: statsCache.getBestTime(),
            sessionMean: validCount > 0 ? statsCache.getValidSum() / validCount : null,
            newBestFlags: statsCache.getNewBestFlags(),
            validCount,
        };
    }

    const times = getMainStatsSourceTimes(solves, source);
    const current = times.length > 0 ? times[times.length - 1] : null;
    let best = Infinity;
    let total = 0;
    let validCount = 0;
    const newBestFlags = new Array(times.length);

    for (let i = 0; i < times.length; i += 1) {
        const value = times[i];
        if (value != null && value !== Infinity) {
            total += value;
            validCount += 1;
            if (value < best) {
                best = value;
                newBestFlags[i] = true;
            } else {
                newBestFlags[i] = false;
            }
        } else {
            newBestFlags[i] = false;
        }
    }

    return {
        source,
        label: getMainStatsSourceLabel(source),
        times,
        current,
        best: best === Infinity ? null : best,
        sessionMean: validCount > 0 ? total / validCount : null,
        newBestFlags,
        validCount,
    };
}

function formatMainStatsSourceDisplayValue(value) {
    if (value === Infinity) return 'DNF';
    if (value == null) return '-';
    return formatTime(value);
}

function formatSolvesTableTimeValue(solve, source, sourceDisplayValue, isMobile = false) {
    if (source === MAIN_STATS_SOURCE_TIME) {
        const totalTime = isMobile
            ? formatSolveTime(solve)
            : truncateTimeDisplay(formatSolveTime(solve), 7);
        return escapeHtml(totalTime);
    }

    const totalTime = formatSolveTime(solve);
    const sourceTime = formatMainStatsSourceDisplayValue(sourceDisplayValue);
    const label = `(${totalTime}) ${sourceTime}`;
    return `<span class="solve-time-composite" aria-label="${escapeHtml(label)}">`
        + `<span class="solve-time-total">(${escapeHtml(totalTime)})</span>`
        + `<span class="solve-time-source">${escapeHtml(sourceTime)}</span>`
        + `</span>`;
}

function getPhaseMeanValues(solves, phaseCount = getVisiblePhaseColumnCount(solves)) {
    return Array.from({ length: phaseCount }, (_, phaseIndex) => {
        let total = 0;
        let count = 0;

        solves.forEach((solve) => {
            const value = getSolvePhaseValue(solve, phaseIndex);
            if (!Number.isFinite(value)) return;
            total += value;
            count += 1;
        });

        return count > 0 ? total / count : null;
    });
}

function syncSessionInfoPlacement() {
    const sessionInfoEl = document.getElementById('session-info');
    const statsSidebarEl = document.getElementById('stats-sidebar');
    const solvesContainerEl = document.getElementById('solves-container');
    const panelShellEl = document.querySelector('#stats-panel > .panel-shell');
    if (!sessionInfoEl || !statsSidebarEl || !solvesContainerEl || !panelShellEl) return;

    const shouldUseLandscapePhasePlacement = sessionInfoEl.classList.contains('has-phase-means')
        && !isSearchActive
        && mobileLandscapeQuery.matches
        && document.body.dataset.mobilePanel === 'stats';

    panelShellEl.classList.toggle('has-landscape-phase-session-info', shouldUseLandscapePhasePlacement);
    sessionInfoEl.classList.toggle('landscape-phase-session-info', shouldUseLandscapePhasePlacement);

    if (shouldUseLandscapePhasePlacement) {
        if (sessionInfoEl.parentElement !== panelShellEl || sessionInfoEl.nextElementSibling !== solvesContainerEl) {
            panelShellEl.insertBefore(sessionInfoEl, solvesContainerEl);
        }
    } else if (sessionInfoEl.parentElement !== statsSidebarEl) {
        statsSidebarEl.appendChild(sessionInfoEl);
    }
}

function renderPhaseMeanChips(solves) {
    const sessionInfoEl = document.getElementById('session-info');
    if (!sessionInfoEl) return;

    const phaseColumnCount = getVisiblePhaseColumnCount(solves);
    const configuredColumns = getConfiguredSolvesTableStatTokens();
    const statCount = configuredColumns.length;
    const solveCountEl = document.getElementById('solve-count');
    const trainerStatsButton = document.getElementById('btn-trainer-stats');
    const sessionMeanEl = document.getElementById('session-mean');

    sessionInfoEl.querySelectorAll('[data-phase-mean-chip]').forEach((chip) => chip.remove());
    sessionInfoEl.classList.toggle('has-phase-means', phaseColumnCount > 0);

    if (phaseColumnCount === 0) {
        solveCountEl?.style.removeProperty('grid-column');
        trainerStatsButton?.style.removeProperty('grid-column');
        sessionMeanEl?.style.removeProperty('grid-column');
        syncSessionInfoPlacement();
        return;
    }

    const solveInfoSpan = statCount > 0 ? 2 : 1;
    const meanInfoSpan = Math.max(1, statCount);
    const meanInfoStart = solveInfoSpan + 1;
    const phaseStartColumn = 3 + statCount;
    solveCountEl?.style.setProperty('grid-column', `1 / span ${solveInfoSpan}`);
    trainerStatsButton?.style.setProperty('grid-column', `1 / span ${solveInfoSpan}`);
    sessionMeanEl?.style.setProperty('grid-column', `${meanInfoStart} / span ${meanInfoSpan}`);

    const means = getPhaseMeanValues(solves, phaseColumnCount);
    const fragment = document.createDocumentFragment();

    means.forEach((mean, index) => {
        const chip = document.createElement('span');
        chip.className = 'phase-mean-chip';
        chip.dataset.phaseMeanChip = String(index + 1);
        const isLastPhaseChip = index === phaseColumnCount - 1;
        chip.style.gridColumn = `${phaseStartColumn + index} / span ${isLastPhaseChip ? 2 : 1}`;
        if (isLastPhaseChip) {
            chip.dataset.lastPhaseMeanChip = 'true';
        }
        chip.textContent = mean != null ? formatTime(mean) : '-';
        fragment.appendChild(chip);
    });

    sessionInfoEl.appendChild(fragment);
    syncSessionInfoPlacement();
}

function isDesktopPhaseSplitSurfaceForcedVisible(displayEl) {
    return Boolean(displayEl)
        && displayEl.classList.contains('phase-splits-display-desktop')
        && getConfiguredPhaseCount() > 1
        && document.body.classList.contains('camera-background-live')
        && !mobileViewportQuery.matches;
}

function getVisiblePhaseSplitDisplays() {
    return Array.from(document.querySelectorAll('[data-phase-splits-display]'))
        .filter((displayEl) => (
            (!displayEl.hidden || isDesktopPhaseSplitSurfaceForcedVisible(displayEl))
            && displayEl.getClientRects().length > 0
        ));
}

function syncPhaseSplitDisplayPosition() {
    const timerSlot = document.getElementById('center-panel-timer-slot');
    const timerDisplayWrapper = document.getElementById('timer-display-wrapper');
    if (!timerSlot || !timerDisplayWrapper) return;

    const visibleDisplays = getVisiblePhaseSplitDisplays();
    if (visibleDisplays.length === 0) {
        timerDisplayWrapper.style.setProperty('--phase-splits-height', '0px');
        timerSlot.style.removeProperty('--phase-splits-desktop-center-y');
        return;
    }

    const slotRect = getLayoutRect(timerSlot) || timerSlot.getBoundingClientRect();
    const timerRect = getLayoutRect(timerDisplayWrapper) || timerDisplayWrapper.getBoundingClientRect();
    const isMobile = mobileViewportQuery.matches;

    const maxHeight = Math.max(...visibleDisplays.map((displayEl) => (
        Math.ceil(displayEl.getBoundingClientRect().height || 0)
    )));
    timerDisplayWrapper.style.setProperty('--phase-splits-height', `${maxHeight}px`);

    if (isMobile) {
        timerSlot.style.removeProperty('--phase-splits-desktop-center-y');
        return;
    }

    const pillBottoms = ['info-ao5-box', 'info-ao12-box']
        .map((id) => getLayoutRect(document.getElementById(id)))
        .filter((rect) => rect && rect.width > 0 && rect.height > 0)
        .map((rect) => rect.bottom);
    const anchorBottom = pillBottoms.length > 0
        ? Math.max(...pillBottoms)
        : timerRect.bottom;
    const bottomLimit = Math.max(anchorBottom + 32, window.innerHeight);
    const centerY = anchorBottom + ((bottomLimit - anchorBottom) / 2);
    timerSlot.style.setProperty('--phase-splits-desktop-center-y', `${Math.round((centerY - slotRect.top) * 10) / 10}px`);
}

function syncPhaseSplitDisplayFromSolves(solves = sessionManager.getFilteredSolves()) {
    const state = timer.getState();
    if (state !== 'idle' && state !== 'stopped') return;
    if (getConfiguredPhaseCount() <= 1) {
        renderPhaseSplitDisplay([]);
        return;
    }

    const lastSolve = Array.isArray(solves) ? solves[solves.length - 1] : null;
    const lastSplits = getSolvePhaseSplits(lastSolve);
    renderPhaseSplitDisplay(lastSplits.length > 1 ? lastSplits : []);
}

function renderPhaseSplitDisplay(splits = [], { phaseCount = null } = {}) {
    const normalizedSplits = Array.isArray(splits)
        ? splits.filter((value) => Number.isFinite(value) && value >= 0)
        : [];
    const hasSplits = normalizedSplits.length > 0;
    const state = timer.getState();
    const isRunning = state === 'running';
    const requestedPhaseCount = Number(phaseCount);
    const progressPhaseCount = Math.max(
        normalizedSplits.length,
        Number.isFinite(requestedPhaseCount) ? Math.floor(requestedPhaseCount) : 0,
    );
    const shouldRenderProgressDots = isRunning
        && settings.get('multiPhaseHideSplitsWhileSolving') === true
        && progressPhaseCount > 1;
    const hasDisplayContent = hasSplits || shouldRenderProgressDots;
    const isLiveSplit = isRunning && hasDisplayContent;

    if (phaseSplitDisplayHideTimeout) {
        clearTimeout(phaseSplitDisplayHideTimeout);
        phaseSplitDisplayHideTimeout = null;
    }

    document.querySelectorAll('[data-phase-splits-display]').forEach((displayEl) => {
        displayEl.classList.toggle('phase-splits-live', isLiveSplit);
        displayEl.classList.toggle('phase-splits-obscured', shouldRenderProgressDots);

        if (shouldRenderProgressDots) {
            displayEl.replaceChildren(...Array.from({ length: progressPhaseCount }, (_, index) => {
                const dotEl = document.createElement('span');
                dotEl.className = 'phase-split-progress-dot';
                dotEl.dataset.phaseIndex = String(index + 1);
                dotEl.setAttribute('aria-hidden', 'true');
                dotEl.classList.toggle('is-active', index < normalizedSplits.length);
                return dotEl;
            }));
            displayEl.setAttribute('aria-label', `Phase ${normalizedSplits.length} of ${progressPhaseCount}`);
            displayEl.hidden = false;
            displayEl.classList.add('is-visible');
            return;
        }

        if (hasSplits) {
            displayEl.replaceChildren(...normalizedSplits.map((split, index) => {
                const splitEl = document.createElement('span');
                splitEl.className = 'phase-split-display-item';
                splitEl.textContent = `${index === 0 ? '=' : '+'}${formatTime(split)}`;
                splitEl.dataset.phaseIndex = String(index + 1);
                return splitEl;
            }));
            displayEl.removeAttribute('aria-label');
            displayEl.hidden = false;
            displayEl.classList.add('is-visible');
            return;
        }

        displayEl.removeAttribute('aria-label');
        displayEl.classList.remove('is-visible');
    });

    const timerDisplayWrapper = document.getElementById('timer-display-wrapper');
    const desktopDisplayEl = document.getElementById('phase-splits-display-desktop');
    const hasForcedDesktopSurface = isDesktopPhaseSplitSurfaceForcedVisible(desktopDisplayEl);
    if (hasDisplayContent) {
        timerDisplayWrapper?.classList.add('phase-splits-visible');
    }

    if (hasDisplayContent || hasForcedDesktopSurface) {
        syncPhaseSplitDisplayPosition();
        requestAnimationFrame(syncPhaseSplitDisplayPosition);
        if (hasDisplayContent) return;
    }

    phaseSplitDisplayHideTimeout = setTimeout(() => {
        document.querySelectorAll('[data-phase-splits-display]').forEach((displayEl) => {
            if (displayEl.classList.contains('is-visible')) return;
            displayEl.replaceChildren();
            displayEl.hidden = true;
            displayEl.classList.remove('phase-splits-live');
            displayEl.classList.remove('phase-splits-obscured');
            displayEl.removeAttribute('aria-label');
        });
        timerDisplayWrapper?.classList.remove('phase-splits-visible');
        if (isDesktopPhaseSplitSurfaceForcedVisible(desktopDisplayEl)) {
            syncPhaseSplitDisplayPosition();
            requestAnimationFrame(syncPhaseSplitDisplayPosition);
        } else {
            timerDisplayWrapper?.style.setProperty('--phase-splits-height', '0px');
            document.getElementById('center-panel-timer-slot')?.style.removeProperty('--phase-splits-desktop-center-y');
        }
        phaseSplitDisplayHideTimeout = null;
    }, PHASE_SPLIT_DISPLAY_FADE_OUT_MS);
}

function playPhaseSplitSound() {
    if (settings.get('multiPhaseSoundEnabled') === false) return;

    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextCtor) return;

    try {
        if (!phaseSplitAudioContext) {
            phaseSplitAudioContext = new AudioContextCtor();
        }

        const ctx = phaseSplitAudioContext;
        if (ctx.state === 'suspended') {
            void ctx.resume();
        }

        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(640, now);
        osc.frequency.exponentialRampToValueAtTime(360, now + 0.075);

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.09, now + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.105);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.11);
    } catch (error) {
        console.warn('Could not play phase split sound:', error);
    }
}

function updateTimerInfo(stats, solves) {
    const infoEl = document.getElementById('timer-info');

    infoEl.style.visibility = '';
    infoEl.style.opacity = '';

    const meanStr = stats.sessionMean != null
        ? formatTime(stats.sessionMean)
        : '-';

    lastSummaryValues = {
        ao5: stats.current.ao5,
        ao12: stats.current.ao12,
        ao100: stats.current.ao100,
        meanStr: meanStr
    };
    syncMobileSummaryDisplays();
    syncDesktopTimerInfoPills();

    document.querySelectorAll('#mobile-summary-card [data-mobile-summary-action]').forEach((cell) => {
        const action = cell.dataset.mobileSummaryAction;
        cell.disabled = action !== 'stats' && stats.current[action] == null;
    });
}

function updateDailyStreakUI() {
    const cardEls = document.querySelectorAll('[data-daily-streak-card]');
    const mobileControlEl = getEl('daily-streak-mobile-control');
    const mobileButtonEl = getEl('btn-daily-streak-mobile');
    const mobileCountEl = document.querySelector('[data-daily-streak-mobile-count]');
    if (!cardEls.length && !mobileControlEl) {
        refreshDailyStreakModal();
        return;
    }

    const streakState = dailyStreakStore.getState(settings.get('dailyStreakGoal'));
    if (streakState.disabled) {
        cardEls.forEach((cardEl) => {
            cardEl.hidden = true;
        });
        if (mobileControlEl) mobileControlEl.hidden = true;
        closeDailyStreakMobilePopup();
        refreshDailyStreakModal();
        return;
    }

    const loading = streakState.loading === true;
    cardEls.forEach((cardEl) => {
        cardEl.hidden = false;
        cardEl.setAttribute('aria-busy', String(loading));

        const countEl = cardEl.querySelector('[data-daily-streak-count]');
        const countLabelEl = cardEl.querySelector('[data-daily-streak-count-label]');
        const progressCountEl = cardEl.querySelector('[data-daily-streak-progress-count]');
        const fireEl = cardEl.querySelector('[data-daily-streak-fire]');

        if (countEl) countEl.textContent = loading ? 'Loading…' : String(streakState.currentStreak);
        if (countLabelEl) {
            countLabelEl.hidden = loading;
            countLabelEl.textContent = streakState.currentStreak === 1 ? 'day' : 'days';
        }
        if (progressCountEl) progressCountEl.textContent = loading ? '' : `${streakState.todayCount} / ${streakState.goal}`;
        fireEl?.classList.toggle('is-active', !loading && streakState.goalMetToday);
    });

    if (mobileControlEl) {
        mobileControlEl.hidden = false;
    }
    if (mobileCountEl) {
        mobileCountEl.textContent = loading ? '' : String(streakState.currentStreak);
    }
    if (mobileButtonEl) {
        mobileButtonEl.classList.toggle('is-active', !loading && streakState.goalMetToday);
        mobileButtonEl.setAttribute('aria-busy', String(loading));
        mobileButtonEl.setAttribute(
            'aria-label',
            loading ? 'Loading daily activity' : `Daily streak: ${streakState.currentStreak} ${streakState.currentStreak === 1 ? 'active day' : 'active days'}. ${formatDailyStreakMobileProgressText(streakState)}.`,
        );
    }

    if (!isMobileTimerPanelActive()) {
        closeDailyStreakMobilePopup();
    }

    refreshDailyStreakModal();
}

function updateDelta(solves) {
    const deltaEl = document.getElementById('timer-delta');
    const timerDisplayWrapper = document.getElementById('timer-display-wrapper');
    if (!deltaEl) return;

    const syncDeltaLayoutState = (isVisible, reserveSpace = settings.get('showDelta')) => {
        timerDisplayWrapper?.classList.toggle('delta-visible', Boolean(isVisible));
        timerDisplayWrapper?.classList.toggle('delta-reserved', Boolean(reserveSpace));
    };

    const state = timer.getState();
    const showDelta = settings.get('showDelta');
    const isTimerActive = state === 'running' || state === 'ready' || isInspectionState(state);

    // Clear if disabled, there are no solves, or the timer is active.
    if (!showDelta || solves.length === 0 || isTimerActive) {
        // However, if the current solve is a DNF, we still want to show (DNF) regardless of showDelta
        if (solves.length > 0 && solves[solves.length - 1].penalty === 'DNF' && !isTimerActive) {
            deltaEl.textContent = '(DNF)';
            deltaEl.classList.remove('delta-negative', 'delta-zero');
            deltaEl.classList.add('delta-positive', 'visible');
            syncDeltaLayoutState(true, true);
            return;
        }

        deltaEl.classList.remove('visible');
        syncDeltaLayoutState(false, showDelta);
        return;
    }

    const currentIndex = solves.length - 1;
    const current = solves[currentIndex];
    const usesStatsCache = statsCacheMatches(solves);
    const times = usesStatsCache ? statsCache.getTimes() : solves.map((solve) => getEffectiveTime(solve));
    const curTime = times[currentIndex];

    // If delta is enabled, we still first check if current is DNF.
    if (current.penalty === 'DNF') {
        deltaEl.textContent = '(DNF)';
        deltaEl.classList.remove('delta-negative', 'delta-zero');
        deltaEl.classList.add('delta-positive', 'visible');
        syncDeltaLayoutState(true, true);
        return;
    }

    const deltaReferenceToken = getConfiguredDeltaReferenceToken();
    let referenceTime = null;
    const referenceIndex = currentIndex - 1;

    if (deltaReferenceToken === 'single') {
        referenceTime = referenceIndex >= 0 ? times[referenceIndex] : null;
    } else if (deltaReferenceToken === 'mean') {
        if (usesStatsCache) {
            const prevValidCount = statsCache.getValidCount() - (curTime !== Infinity ? 1 : 0);
            const prevValidSum = statsCache.getValidSum() - (curTime !== Infinity ? curTime : 0);
            referenceTime = prevValidCount > 0 ? prevValidSum / prevValidCount : null;
        } else {
            let sum = 0;
            let count = 0;
            for (let i = 0; i < currentIndex; i += 1) {
                const t = times[i];
                if (t !== Infinity) {
                    sum += t;
                    count += 1;
                }
            }
            referenceTime = count > 0 ? sum / count : null;
        }
    } else {
        referenceTime = referenceIndex >= 0
            ? (usesStatsCache
                ? statsCache.getRollingStatValueAt(deltaReferenceToken, referenceIndex)
                : rollingStatAt(times, referenceIndex, deltaReferenceToken))
            : null;
    }

    // Hide if either side is unavailable or DNF.
    if (curTime === Infinity || referenceTime == null || referenceTime === Infinity) {
        deltaEl.classList.remove('visible');
        syncDeltaLayoutState(false, true);
        return;
    }

    const diff = curTime - referenceTime;
    const sign = diff > 0 ? '+' : diff < 0 ? '-' : '';
    const formatted = formatTime(Math.abs(diff));
    deltaEl.textContent = `(${sign}${formatted})`;

    deltaEl.classList.remove('delta-negative', 'delta-positive', 'delta-zero');
    if (diff < 0) deltaEl.classList.add('delta-negative');
    else if (diff > 0) deltaEl.classList.add('delta-positive');
    else deltaEl.classList.add('delta-zero');

    deltaEl.classList.add('visible');
    syncDeltaLayoutState(true, true);
}

function getRollingStatConfig(type) {
    const parsed = parseRollingStatType(type);
    if (!parsed) return null;
    return {
        type: parsed.type,
        kind: parsed.kind,
        windowSize: parsed.windowSize,
        trim: parsed.trim,
        getValue: (times, index) => rollingStatAt(times, index, parsed.type),
    };
}

function getSelectedStatSolveIndex(solves) {
    const selection = getModalSelectionContext();
    if (!selection) return solves.length - 1;

    if (selection.endSolveId) {
        const solveIndex = solves.findIndex(solve => solve.id === selection.endSolveId);
        if (solveIndex >= 0) return solveIndex;
    }

    if (Number.isInteger(selection.endIndex) && selection.endIndex >= 0 && selection.endIndex < solves.length) {
        return selection.endIndex;
    }

    return solves.length - 1;
}

function openStatDetailAtIndex(type, solves, stats, index, options = {}) {
    if (index < 0 || index >= solves.length) return false;
    const targetLayer = options.targetLayer || 'primary';
    const statSource = options.statSource || MAIN_STATS_SOURCE_TIME;

    if (type === 'time') {
        const isBest = options.isBest ?? (
            statSource === MAIN_STATS_SOURCE_TIME
                ? stats.best.time != null && getEffectiveTime(solves[index]) === stats.best.time
                : false
        );
        showSolveDetail(solves[index], index, isBest, {
            targetLayer,
            detailLabel: getSingleDetailLabelForMainStatsSource(statSource, isBest),
            formatSolve: (solve) => formatSolveForMainStatsSource(solve, statSource),
            statSource,
        });
        return true;
    }

    const config = getRollingStatConfig(type);
    if (!config || index < config.windowSize - 1) return false;

    const times = Array.isArray(options.times) ? options.times : statsCache.getTimes();
    const value = config.getValue(times, index);
    if (value == null) return false;

    const windowStart = index - config.windowSize + 1;
    const window = solves.slice(index - config.windowSize + 1, index + 1);
    const detailOptions = { targetLayer };
    if (statSource !== MAIN_STATS_SOURCE_TIME) {
        detailOptions.times = times.slice(windowStart, index + 1);
        detailOptions.formatMobileSolve = (_solve, _index, time) => formatTime(time);
        detailOptions.showMobilePhaseSplits = true;
    }

    showAverageDetail(formatStatLabelWithSource(options.label || type, statSource), value, window, config.trim, {
        statType: type,
        sessionId: solves[index].sessionId,
        endIndex: index,
        endSolveId: solves[index].id,
        statSource,
    }, detailOptions);
    return true;
}

function openShortcutStatDetail(type) {
    const selection = getModalSelectionContext();
    const sessionId = selection?.sessionId ?? sessionManager.getActiveSessionId();
    const solves = sessionManager.getFilteredSolvesForSessionId(sessionId);
    if (solves.length === 0) return false;

    const source = selection?.statSource
        ? normalizeMainStatsSource(selection.statSource, getVisiblePhaseColumnCount(solves))
        : getSelectedMainStatsSource(solves);
    const sourceContext = getMainStatsSourceContext(solves, source);
    const times = sourceContext.times;
    const stats = {
        best: {
            time: sourceContext.best,
        },
    };
    const index = getSelectedStatSolveIndex(solves);
    return openStatDetailAtIndex(type, solves, stats, index, {
        times,
        isBest: sourceContext.best != null && times[index] === sourceContext.best && times[index] !== Infinity,
        statSource: source,
        targetLayer: selection?.layer === 'secondary' ? 'secondary' : 'primary',
    });
}

function getMostRecentSummarySolve() {
    const solves = sessionManager.getFilteredSolves();
    if (solves.length === 0) return null;
    return solves[solves.length - 1];
}

// ──── Summary Stats ────
function getRollingStatSummary(times, statType) {
    if (times === statsCache.getTimes()) {
        return statsCache.getRollingStatSummary(statType);
    }

    const config = getRollingStatConfig(statType);
    if (!config) return { current: null, value: null, index: -1 };
    if (times.length < config.windowSize) return { current: null, value: null, index: -1 };

    const current = config.getValue(times, times.length - 1);
    const cached = rollingStatSummaryCache.get(statType);

    if (cached && cached.timesRef === times && cached.lengthComputed === times.length) {
        return { current, value: cached.best, index: cached.bestIndex };
    }

    if (cached && cached.timesRef === times && cached.lengthComputed === (times.length - 1)) {
        const nextBest = (current != null && current !== Infinity && (cached.best == null || current < cached.best))
            ? current
            : cached.best;
        const nextBestIndex = (current != null && current !== Infinity && (cached.best == null || current < cached.best))
            ? (times.length - 1)
            : cached.bestIndex;

        rollingStatSummaryCache.set(statType, {
            timesRef: times,
            lengthComputed: times.length,
            best: nextBest,
            bestIndex: nextBestIndex,
        });
        return { current, value: nextBest, index: nextBestIndex };
    }

    const series = buildRollingStatSeries(times, config);

    rollingStatSummaryCache.set(statType, {
        timesRef: times,
        lengthComputed: times.length,
        best: series.best,
        bestIndex: series.bestIndex,
    });

    return { current, value: series.best, index: series.bestIndex };
}

function findBestRollingStat(times, statType) {
    const summary = getRollingStatSummary(times, statType);
    return { value: summary.value, index: summary.index };
}

function isSessionStatsModalOpen() {
    return Boolean(sessionStatsOverlayEl?.classList.contains('active'));
}

function normalizeSessionStatsMetricMode(value) {
    const metric = String(value ?? '').trim().toLowerCase();
    return SESSION_STATS_METRIC_MODES.has(metric) ? metric : SESSION_STATS_METRIC_SIGMA;
}

function getFiniteSessionStatValues(values) {
    return values.filter((value) => Number.isFinite(value));
}

function getSessionStatsTotalTime(solves) {
    if (!Array.isArray(solves) || solves.length === 0) return null;

    return solves.reduce((total, solve) => {
        const rawTime = Number(solve?.time);
        return Number.isFinite(rawTime) && rawTime >= 0
            ? total + Math.round(rawTime)
            : total;
    }, 0);
}

function formatSessionStatsDuration(ms) {
    if (!ms || !Number.isFinite(ms) || ms <= 0) return '-';

    const totalSeconds = ms / 1000;
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = Math.floor(totalSeconds % 60);
    const parts = [];

    if (hours > 0) parts.push(`${hours}h`);
    if (minutes > 0) parts.push(`${minutes}m`);
    parts.push(`${seconds}s`);
    return parts.join(' ');
}

function formatSessionStatsTimestampTime(timestamp) {
    const date = new Date(timestamp);
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    const seconds = String(date.getSeconds()).padStart(2, '0');
    return `${hours}:${minutes}:${seconds}`;
}

function formatSessionStatsTextTimestamp(timestamp, options = {}) {
    if (!timestamp) return '';

    switch (options.scrambleTimestampDisplay) {
        case SESSION_STATS_TEXT_TIMESTAMP_DATE_TIME:
            return formatDateTime(timestamp);
        case SESSION_STATS_TEXT_TIMESTAMP_TIME:
            return formatSessionStatsTimestampTime(timestamp);
        default:
            return '';
    }
}

function getSessionStatsTextCommentSuffix(solve, options = {}) {
    const comment = String(solve?.comment ?? '').trim();
    return options.includeComments && comment ? ` [${comment}]` : '';
}

function getSessionStatsTextDateSuffix(solve, options = {}) {
    const timestampText = formatSessionStatsTextTimestamp(solve?.timestamp, options);
    return timestampText ? `  |  ${timestampText}` : '';
}

function getSessionStatsCustomFilterLabel() {
    const rawValue = String(settings.get('customFilterDuration') ?? '').trim();
    const parsed = parseCustomStatsFilter(rawValue);
    if (parsed?.mode === 'count') {
        return `Last ${parsed.solveCount} ${parsed.solveCount === 1 ? 'solve' : 'solves'}`;
    }
    if (parsed?.mode === 'duration') {
        const durationText = rawValue.toLowerCase().replace(/\s+/g, ' ');
        return durationText ? `Last ${durationText}` : '';
    }

    return '';
}

function getSessionStatsFilterLabel() {
    switch (settings.get('statsFilter')) {
        case 'today':
            return 'Today';
        case 'week':
            return 'This week';
        case 'month':
            return 'This month';
        case 'custom':
            return getSessionStatsCustomFilterLabel();
        default:
            return '';
    }
}

function getSessionStatsTitle() {
    const filterLabel = getSessionStatsFilterLabel();
    return filterLabel ? `Session Stats - ${filterLabel}` : 'Session Stats';
}

function findExtremeFiniteTimeIndex(values, direction = 'best') {
    let targetValue = direction === 'worst' ? -Infinity : Infinity;
    let targetIndex = -1;

    values.forEach((value, index) => {
        if (!Number.isFinite(value)) return;
        if (direction === 'worst') {
            if (value > targetValue) {
                targetValue = value;
                targetIndex = index;
            }
            return;
        }

        if (value < targetValue) {
            targetValue = value;
            targetIndex = index;
        }
    });

    return targetIndex;
}

function getSampleStandardDeviation(values) {
    if (!Array.isArray(values) || values.length === 0) return null;
    if (values.length === 1) return 0;

    const meanValue = values.reduce((total, value) => total + value, 0) / values.length;
    const variance = values.reduce((total, value) => total + ((value - meanValue) ** 2), 0) / (values.length - 1);
    return Math.sqrt(variance);
}

function getSessionStatsAverageTrimCounts(length) {
    const trim = getAverageTrimCount(length);
    if (trim * 2 === length) {
        return {
            low: Math.max(trim - 1, 0),
            high: Math.max(trim - 1, 0),
        };
    }

    return { low: trim, high: trim };
}

function getTrimmedAverageContributingTimes(values, trimCounts) {
    const lowTrim = trimCounts.low;
    const highTrim = trimCounts.high;
    const dnfCount = values.filter((value) => !Number.isFinite(value)).length;
    if (dnfCount > highTrim) return null;

    const sortedFinite = values
        .filter((value) => Number.isFinite(value))
        .sort((a, b) => a - b);
    const finiteHighTrim = highTrim - dnfCount;
    const endIndex = sortedFinite.length - finiteHighTrim;
    if (endIndex <= lowTrim) return [];

    return sortedFinite.slice(lowTrim, endIndex);
}

function getSessionStatsTrimmedAverageSummary(values) {
    if (!Array.isArray(values) || values.length === 0) {
        return { value: null, metrics: { sigma: null, cv: null } };
    }

    const trimCounts = getSessionStatsAverageTrimCounts(values.length);
    if (values.length - trimCounts.low - trimCounts.high <= 0) {
        return { value: Infinity, metrics: { sigma: 0, cv: null } };
    }

    const contributingTimes = getTrimmedAverageContributingTimes(values, trimCounts);
    if (!contributingTimes) {
        return { value: Infinity, metrics: { sigma: null, cv: null } };
    }

    const value = contributingTimes.reduce((total, time) => total + time, 0) / contributingTimes.length;
    const sigma = getSampleStandardDeviation(contributingTimes);
    const cv = sigma != null && value > 0 ? (sigma / value) * 100 : null;

    return { value, metrics: { sigma, cv } };
}

function getRollingStatContributingTimes(times, index, config) {
    if (!config || index < config.windowSize - 1) return [];

    const window = times.slice(index - config.windowSize + 1, index + 1);
    if (config.kind === 'mo') {
        return window.every((value) => Number.isFinite(value)) ? window : [];
    }

    const dnfCount = window.filter((value) => value === Infinity).length;
    if (dnfCount > config.trim) return [];

    const sortedFinite = window
        .filter((value) => Number.isFinite(value))
        .sort((a, b) => a - b);
    const highTrim = config.trim - dnfCount;
    const endIndex = sortedFinite.length - highTrim;
    if (endIndex <= config.trim) return [];

    return sortedFinite.slice(config.trim, endIndex);
}

function getRollingStatVariation(times, index, config, value) {
    if (!Number.isFinite(value)) {
        return { sigma: null, cv: null };
    }

    const contributingTimes = getRollingStatContributingTimes(times, index, config);
    const sigma = getSampleStandardDeviation(contributingTimes);
    const cv = sigma != null && value > 0 ? (sigma / value) * 100 : null;
    return { sigma, cv };
}

function formatSessionStatsCv(value) {
    return Number.isFinite(value) ? `${value.toFixed(2)}%` : '-';
}

function formatSessionStatsSigma(value) {
    return Number.isFinite(value) ? (value / 1000).toFixed(2) : '-';
}

function formatSessionStatsSecondaryMetric(metrics, metricMode = sessionStatsMetricMode) {
    if (metricMode === SESSION_STATS_METRIC_CV) {
        return Number.isFinite(metrics?.cv) ? `(CV=${formatSessionStatsCv(metrics.cv)})` : '';
    }

    return Number.isFinite(metrics?.sigma) ? `(σ=${formatSessionStatsSigma(metrics.sigma)})` : '';
}

function formatSessionStatsTextMetrics(metrics) {
    if (!Number.isFinite(metrics?.sigma) && !Number.isFinite(metrics?.cv)) return '';

    const parts = [];
    if (Number.isFinite(metrics?.sigma)) parts.push(`σ = ${formatSessionStatsSigma(metrics.sigma)}`);
    if (Number.isFinite(metrics?.cv)) parts.push(`CV = ${formatSessionStatsCv(metrics.cv)}`);
    return ` (${parts.join(', ')})`;
}

function formatSessionStatsValue(value, metrics = null, metricMode = sessionStatsMetricMode) {
    if (value == null) return '-';

    const valueText = formatTime(value);
    const secondaryText = formatSessionStatsSecondaryMetric(metrics, metricMode);
    return secondaryText ? `${valueText} ${secondaryText}` : valueText;
}

function getReadableRollingStatLabel(statType) {
    const config = parseRollingStatType(statType);
    if (!config) return statType;

    return `${config.kind === 'mo' ? 'Mean' : 'Average'} of ${config.windowSize}`;
}

function getSessionStatsRollingRows(times) {
    return getConfiguredSummaryStatTokens()
        .map((statType) => {
            const config = getRollingStatConfig(statType);
            if (!config || times.length < config.windowSize) return null;

            const summary = getRollingStatSummary(times, statType);
            const currentIndex = times.length - 1;
            const current = summary.current;
            const best = summary.value;
            return {
                type: statType,
                label: getReadableRollingStatLabel(statType),
                current,
                best,
                currentIndex,
                bestIndex: summary.index,
                currentMetrics: getRollingStatVariation(times, currentIndex, config, current),
                bestMetrics: summary.index >= 0
                    ? getRollingStatVariation(times, summary.index, config, best)
                    : { sigma: null, cv: null },
            };
        })
        .filter(Boolean);
}

function buildSessionStatsModel() {
    const solves = syncStatsCacheWithFilteredSolves();
    const stats = statsCache.getStats();
    const source = getSelectedMainStatsSource(solves);
    const sourceContext = getMainStatsSourceContext(solves, source);
    const times = sourceContext.times;
    const finiteTimes = getFiniteSessionStatValues(times);
    const bestIndex = findExtremeFiniteTimeIndex(times, 'best');
    const worstIndex = findExtremeFiniteTimeIndex(times, 'worst');

    return {
        solves,
        stats,
        source,
        sourceContext,
        times,
        finiteTimes,
        validCount: finiteTimes.length,
        solveCount: solves.length,
        sessionMean: sourceContext.sessionMean,
        sessionAverage: getSessionStatsTrimmedAverageSummary(times),
        totalTime: getSessionStatsTotalTime(solves),
        bestIndex,
        best: bestIndex >= 0 ? times[bestIndex] : null,
        worstIndex,
        worst: worstIndex >= 0 ? times[worstIndex] : null,
        rows: getSessionStatsRollingRows(times),
    };
}

function setSessionStatsButtonDisabled(button, disabled) {
    if (!button) return;
    button.disabled = disabled;
    button.classList.toggle('is-clickable', !disabled);
}

function renderSessionStatsMetricToggle() {
    document.querySelectorAll('[data-session-stats-metric]').forEach((button) => {
        const isActive = button.dataset.sessionStatsMetric === sessionStatsMetricMode;
        button.classList.toggle('active-toggle', isActive);
        button.setAttribute('aria-pressed', String(isActive));
    });
}

function getSessionStatsTableFitTargets(table) {
    if (!table) return [];
    return Array.from(table.querySelectorAll('thead th, tbody td:first-child, .session-stats-value'))
        .filter((el) => el instanceof HTMLElement && el.clientWidth > 0);
}

function getSessionStatsTableMaxOverflowRatio(targets) {
    return targets.reduce((maxRatio, el) => {
        const availableWidth = Math.max(0, el.clientWidth);
        if (availableWidth <= 0) return maxRatio;

        const requiredWidth = Math.max(0, el.scrollWidth);
        if (requiredWidth <= availableWidth + 0.5) return maxRatio;
        return Math.max(maxRatio, requiredWidth / availableWidth);
    }, 1);
}

function fitSessionStatsTableText() {
    const table = sessionStatsOverlayEl?.querySelector('.session-stats-table');
    if (!table) return;

    table.style.removeProperty(SESSION_STATS_TABLE_FONT_SIZE_PROPERTY);
    if (!isSessionStatsModalOpen() || !mobileViewportQuery.matches) return;

    const targets = getSessionStatsTableFitTargets(table);
    if (!targets.length) return;

    const baseFontSizePx = parseFloat(getComputedStyle(table).fontSize) || 12;
    const maxOverflowRatio = getSessionStatsTableMaxOverflowRatio(targets);
    if (maxOverflowRatio <= 1) return;

    let nextFontSizePx = Math.max(
        SESSION_STATS_TABLE_MIN_FONT_SIZE_PX,
        Math.floor((baseFontSizePx / maxOverflowRatio) * 10) / 10,
    );

    table.style.setProperty(SESSION_STATS_TABLE_FONT_SIZE_PROPERTY, `${nextFontSizePx}px`);

    for (let i = 0; i < 16 && nextFontSizePx > SESSION_STATS_TABLE_MIN_FONT_SIZE_PX; i += 1) {
        if (getSessionStatsTableMaxOverflowRatio(targets) <= 1) break;
        nextFontSizePx = Math.max(SESSION_STATS_TABLE_MIN_FONT_SIZE_PX, nextFontSizePx - 0.5);
        table.style.setProperty(SESSION_STATS_TABLE_FONT_SIZE_PROPERTY, `${nextFontSizePx}px`);
    }
}

function scheduleSessionStatsTableFit() {
    if (sessionStatsTableFitFrame) {
        window.cancelAnimationFrame(sessionStatsTableFitFrame);
    }

    sessionStatsTableFitFrame = window.requestAnimationFrame(() => {
        sessionStatsTableFitFrame = 0;
        fitSessionStatsTableText();
    });
}

function cancelSessionStatsTableFit() {
    if (!sessionStatsTableFitFrame) return;
    window.cancelAnimationFrame(sessionStatsTableFitFrame);
    sessionStatsTableFitFrame = 0;
}

function renderSessionStatsModal() {
    if (!sessionStatsOverlayEl) return;

    const model = buildSessionStatsModel();
    const titleEl = document.getElementById('session-stats-title');
    const sourceEl = document.getElementById('session-stats-source');
    const solvesTotalEl = document.getElementById('session-stats-solves-total');
    const sessionMeanEl = document.getElementById('session-stats-session-mean');
    const totalTimeEl = document.getElementById('session-stats-total-time');
    const bestSingleButton = document.getElementById('session-stats-best-single');
    const worstSingleButton = document.getElementById('session-stats-worst-single');
    const tableShell = sessionStatsOverlayEl.querySelector('.session-stats-table-shell');
    const tableBody = document.getElementById('session-stats-table-body');
    const emptyEl = document.getElementById('session-stats-empty');

    if (titleEl) titleEl.textContent = getSessionStatsTitle();
    if (sourceEl) {
        sourceEl.textContent = model.source === MAIN_STATS_SOURCE_TIME ? '' : getMainStatsSourceLabel(model.source);
        sourceEl.hidden = model.source === MAIN_STATS_SOURCE_TIME;
    }
    if (solvesTotalEl) solvesTotalEl.textContent = `solves/total: ${model.validCount}/${model.solveCount}`;
    if (sessionMeanEl) sessionMeanEl.textContent = `Mean: ${model.sessionMean != null ? formatTime(model.sessionMean) : '-'}`;
    if (totalTimeEl) totalTimeEl.textContent = `Total time spent: ${formatSessionStatsDuration(model.totalTime)}`;

    if (bestSingleButton) {
        bestSingleButton.textContent = `best: ${model.best != null ? formatTime(model.best) : '-'}`;
        bestSingleButton.dataset.sessionStatsSingle = 'best';
        setSessionStatsButtonDisabled(bestSingleButton, model.bestIndex < 0);
    }
    if (worstSingleButton) {
        worstSingleButton.textContent = `worst: ${model.worst != null ? formatTime(model.worst) : '-'}`;
        worstSingleButton.dataset.sessionStatsSingle = 'worst';
        setSessionStatsButtonDisabled(worstSingleButton, model.worstIndex < 0);
    }

    renderSessionStatsMetricToggle();

    if (tableShell) tableShell.hidden = model.rows.length === 0;
    if (emptyEl) emptyEl.hidden = model.rows.length > 0;
    if (!tableBody) return;

    tableBody.innerHTML = model.rows.map((row) => {
        const currentClickable = row.current != null;
        const bestClickable = row.best != null && row.bestIndex >= 0;

        return `<tr>
            <td>${escapeHtml(row.label)}</td>
            <td>
                <button class="session-stats-value" type="button"
                    data-session-stats-type="${escapeHtml(row.type)}" data-session-stats-which="current"
                    ${currentClickable ? '' : 'disabled'}>
                    ${escapeHtml(formatSessionStatsValue(row.current, row.currentMetrics))}
                </button>
            </td>
            <td>
                <button class="session-stats-value" type="button"
                    data-session-stats-type="${escapeHtml(row.type)}" data-session-stats-which="best"
                    ${bestClickable ? '' : 'disabled'}>
                    ${escapeHtml(formatSessionStatsValue(row.best, row.bestMetrics))}
                </button>
            </td>
        </tr>`;
    }).join('');
    scheduleSessionStatsTableFit();
}

function formatSessionStatsTextLine(label, value, metrics) {
    return `    ${label}: ${value != null ? formatTime(value) : '-'}${formatSessionStatsTextMetrics(metrics)}`;
}

function formatSessionStatsTimeListLine(solve, index, source, sourceLabel, options = {}) {
    const commentSuffix = getSessionStatsTextCommentSuffix(solve, options);
    const scramble = String(solve?.scramble ?? '').trim();
    const scrambleSuffix = scramble ? `   ${scramble}` : '';
    const dateSuffix = getSessionStatsTextDateSuffix(solve, options);

    if (source === MAIN_STATS_SOURCE_TIME) {
        return `${index + 1}. ${formatSolveTimeWithSplits(solve)}${commentSuffix}${scrambleSuffix}${dateSuffix}`;
    }

    return `${index + 1}. ${sourceLabel}: ${formatSolveForMainStatsSource(solve, source)} (time: ${formatSolveTimeWithSplits(solve)})${commentSuffix}${scrambleSuffix}${dateSuffix}`;
}

function formatSessionStatsCompactTimeListEntry(solve, source, options = {}) {
    const timeText = source === MAIN_STATS_SOURCE_TIME
        ? formatSolveTimeWithSplits(solve)
        : formatSolveForMainStatsSource(solve, source);
    return `${timeText}${getSessionStatsTextCommentSuffix(solve, options)}`;
}

function buildSessionStatsText(model = buildSessionStatsModel(), options = {}) {
    const sourceLabel = getMainStatsSourceLabel(model.source);
    const includeTimeList = options.includeTimeList !== false;
    const isCompactSummary = options.compactSummary === true;
    const lines = [
        `Generated by UkraTimer on ${formatReadableDate(Date.now())}`,
        `solves/total: ${model.validCount}/${model.solveCount}`,
        `Total time spent: ${formatSessionStatsDuration(model.totalTime)}`,
        '',
        'single',
        `    best: ${model.best != null ? formatTime(model.best) : '-'}`,
        `    worst: ${model.worst != null ? formatTime(model.worst) : '-'}`,
    ];

    model.rows.forEach((row) => {
        lines.push(
            '',
            row.type,
            formatSessionStatsTextLine('current', row.current, row.currentMetrics),
            formatSessionStatsTextLine('best', row.best, row.bestMetrics),
        );
    });

    lines.push(
        '',
        `Average: ${model.sessionAverage.value != null ? formatTime(model.sessionAverage.value) : '-'}${formatSessionStatsTextMetrics(model.sessionAverage.metrics)}`,
        `Mean: ${model.sessionMean != null ? formatTime(model.sessionMean) : '-'}`,
    );

    if (includeTimeList) {
        if (isCompactSummary) {
            lines.push(
                '',
                `Time List: ${model.solves.map((solve) => formatSessionStatsCompactTimeListEntry(solve, model.source, options)).join(', ')}`,
            );
        } else {
            lines.push(
                '',
                'Time List:',
                ...model.solves.map((solve, index) => formatSessionStatsTimeListLine(solve, index, model.source, sourceLabel, options)),
            );
        }
    }

    return lines.join('\n');
}

function blurFocusedSessionStatsElement() {
    const activeElement = document.activeElement;
    if (!(activeElement instanceof HTMLElement) || !sessionStatsOverlayEl?.contains(activeElement)) return;
    activeElement.blur();
}

function closeSessionStatsModal({ isPopState = false, preserveHistoryState = false } = {}) {
    if (!isSessionStatsModalOpen()) return;

    if (!isPopState && !preserveHistoryState) backToDismiss();
    blurFocusedSessionStatsElement();
    cancelSessionStatsTableFit();
    sessionStatsOverlayEl.classList.remove('active');
    sessionStatsOverlayEl.setAttribute('aria-hidden', 'true');
}

function showSessionStatsModal({ preserveHistoryState = false } = {}) {
    if (!sessionStatsOverlayEl) return;

    if (!isSessionStatsModalOpen() && !preserveHistoryState) pushHistoryState();
    renderSessionStatsModal();
    sessionStatsOverlayEl.classList.add('active');
    sessionStatsOverlayEl.setAttribute('aria-hidden', 'false');
    document.getElementById('session-stats-close')?.focus({ preventScroll: true });
}

function refreshSessionStatsModalIfOpen() {
    if (isSessionStatsModalOpen()) renderSessionStatsModal();
}

function restoreSessionStatsModalAfterDetailClose({ isPopState = false } = {}) {
    showSessionStatsModal({ preserveHistoryState: !isPopState });
}

function prepareSessionStatsDetailOpen() {
    closeSessionStatsModal({ preserveHistoryState: true });
    setModalCloseHandler(restoreSessionStatsModalAfterDetailClose);
}

function openSessionStatsTextDetail() {
    const model = buildSessionStatsModel();
    const title = getSessionStatsTitle();
    prepareSessionStatsDetailOpen();
    showTextDetail(title, (options) => buildSessionStatsText(model, options), {
        supportsCompactSummary: true,
        mobileCopyActions: [
            {
                key: 'summary',
                label: 'Copy Summary',
                buildText: (options) => buildSessionStatsText(model, { ...options, includeTimeList: false }),
            },
            {
                key: 'summary-time-list',
                label: 'Copy Summary & Time List',
                buildText: (options) => buildSessionStatsText(model, { ...options, includeTimeList: true }),
            },
        ],
    });
}

function openSessionStatsSingleDetail(which) {
    const model = buildSessionStatsModel();
    const index = which === 'worst' ? model.worstIndex : model.bestIndex;
    if (index < 0) return;

    prepareSessionStatsDetailOpen();
    const opened = openStatDetailAtIndex('time', model.solves, model.stats, index, {
        isBest: which === 'best',
        times: model.times,
        statSource: model.source,
    });
    if (!opened) {
        setModalCloseHandler(null);
        showSessionStatsModal({ preserveHistoryState: true });
    }
}

function openSessionStatsRollingDetail(type, which) {
    const model = buildSessionStatsModel();
    const row = model.rows.find((entry) => entry.type === type);
    if (!row) return;

    const index = which === 'best' ? row.bestIndex : row.currentIndex;
    if (index < 0) return;

    prepareSessionStatsDetailOpen();
    const opened = openStatDetailAtIndex(type, model.solves, model.stats, index, {
        label: which === 'best' ? `Best ${type}` : type,
        times: model.times,
        statSource: model.source,
    });
    if (!opened) {
        setModalCloseHandler(null);
        showSessionStatsModal({ preserveHistoryState: true });
    }
}

function setSessionInfoSharedHover(isActive) {
    document.getElementById('session-info')?.classList.toggle('session-info-shared-hover', isActive);
}

function initSessionInfoTrigger() {
    const sessionInfoEl = document.getElementById('session-info');
    const triggerEls = [
        document.getElementById('solve-count'),
        document.getElementById('session-mean'),
    ].filter(Boolean);
    if (!sessionInfoEl || triggerEls.length === 0) return;

    sessionInfoEl.classList.add('session-info-action');
    triggerEls.forEach((triggerEl) => {
        triggerEl.tabIndex = 0;
        triggerEl.setAttribute('role', 'button');
        triggerEl.setAttribute('aria-haspopup', 'dialog');
        triggerEl.setAttribute('aria-controls', 'session-stats-overlay');
        triggerEl.setAttribute('aria-label', 'Open session stats');
        triggerEl.dataset.noTimerStart = 'true';

        triggerEl.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            showSessionStatsModal();
        });
        triggerEl.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            showSessionStatsModal();
        });
        triggerEl.addEventListener('pointerenter', () => setSessionInfoSharedHover(true));
        triggerEl.addEventListener('pointerleave', () => setSessionInfoSharedHover(false));
        triggerEl.addEventListener('focus', () => setSessionInfoSharedHover(true));
        triggerEl.addEventListener('blur', () => setSessionInfoSharedHover(false));
    });
}

function initSessionStatsModal() {
    sessionStatsOverlayEl = document.getElementById('session-stats-overlay');
    if (!sessionStatsOverlayEl) return;

    initSessionInfoTrigger();

    sessionStatsOverlayEl.addEventListener('mousedown', (event) => {
        sessionStatsMouseDownTarget = event.target;
    });
    sessionStatsOverlayEl.addEventListener('mouseup', (event) => {
        sessionStatsMouseUpTarget = event.target;
    });
    sessionStatsOverlayEl.addEventListener('click', (event) => {
        if (sessionStatsMouseDownTarget === sessionStatsOverlayEl && sessionStatsMouseUpTarget === sessionStatsOverlayEl) {
            closeSessionStatsModal();
        }
        sessionStatsMouseDownTarget = null;
        sessionStatsMouseUpTarget = null;
    });

    document.getElementById('session-stats-close')?.addEventListener('click', () => {
        closeSessionStatsModal();
    });
    document.getElementById('session-stats-summary-row')?.addEventListener('click', () => {
        openSessionStatsTextDetail();
    });
    document.getElementById('session-stats-best-single')?.addEventListener('click', () => {
        openSessionStatsSingleDetail('best');
    });
    document.getElementById('session-stats-worst-single')?.addEventListener('click', () => {
        openSessionStatsSingleDetail('worst');
    });

    document.getElementById('session-stats-metric-toggle')?.addEventListener('click', (event) => {
        const button = event.target.closest('[data-session-stats-metric]');
        if (!button) return;

        const metric = normalizeSessionStatsMetricMode(button.dataset.sessionStatsMetric);
        sessionStatsMetricMode = metric;
        settings.set('sessionStatsMetricMode', metric);
        renderSessionStatsModal();
    });

    document.getElementById('session-stats-table-body')?.addEventListener('click', (event) => {
        const button = event.target.closest('[data-session-stats-type]');
        if (!button || button.disabled) return;
        openSessionStatsRollingDetail(button.dataset.sessionStatsType, button.dataset.sessionStatsWhich);
    });

    window.addEventListener('resize', () => {
        if (isSessionStatsModalOpen()) scheduleSessionStatsTableFit();
    });
    window.addEventListener('orientationchange', () => {
        if (isSessionStatsModalOpen()) scheduleSessionStatsTableFit();
    });

    document.addEventListener('keydown', (event) => {
        if (event.code !== 'Escape') return;
        if (!isSessionStatsModalOpen()) return;
        if (document.getElementById('confirm-overlay')?.classList.contains('active')) return;

        event.preventDefault();
        event.stopImmediatePropagation();
        closeSessionStatsModal();
    });
}

function renderMainStatsSourceLabelCell(source, phaseColumnCount) {
    if (phaseColumnCount <= 0) {
        return `<td>${escapeHtml(getMainStatsSourceLabel(source))}</td>`;
    }

    const optionsHtml = getMainStatsSourceOptions(phaseColumnCount).map(({ value, label }) => (
        `<option value="${escapeHtml(value)}"${value === source ? ' selected' : ''}>${escapeHtml(label)}</option>`
    )).join('');

    return `<td class="stats-source-cell">
        <select class="stats-source-select" data-main-stats-source-select data-no-timer-start aria-label="Main stats source">
            ${optionsHtml}
        </select>
    </td>`;
}

function renderSummaryStats(stats, solves) {
    const summaryEl = document.getElementById('stats-summary');
    const tbody = document.getElementById('stats-summary-body');
    const phaseColumnCount = getVisiblePhaseColumnCount(solves);
    const source = getSelectedMainStatsSource(solves);
    const sourceContext = getMainStatsSourceContext(solves, source);
    const times = sourceContext.times;
    const configuredRows = getConfiguredSummaryStatTokens();
    const cacheSignature = [
        solves.length,
        solves[solves.length - 1]?.id || '',
        source,
        phaseColumnCount,
        sourceContext.current ?? 'none',
        sourceContext.best ?? 'none',
        configuredRows.join(','),
    ].join('|');

    let rows;
    if (summaryRowsCache.signature === cacheSignature) {
        rows = summaryRowsCache.rows;
    } else {
        rows = [
            { label: sourceContext.label, current: sourceContext.current, best: sourceContext.best, type: 'time' },
        ];

        configuredRows.forEach((statType) => {
            const config = getRollingStatConfig(statType);
            if (!config) return;
            if (times.length < config.windowSize) return;

            const summary = getRollingStatSummary(times, statType);
            const current = summary.current;
            const best = summary.value;
            rows.push({ label: statType, current, best, type: statType });
        });

        summaryRowsCache = { signature: cacheSignature, rows };
    }

    summaryEl?.classList.toggle('compact-summary-rows', rows.length > 5);

    tbody.innerHTML = rows.map((r, index) => {
        const currentStr = r.current != null ? formatTime(r.current) : '-';
        const bestStr = r.best != null ? formatTime(r.best) : '-';
        const isBest = r.current != null && r.best != null && r.current === r.best && r.current !== Infinity;
        const labelCell = index === 0
            ? renderMainStatsSourceLabelCell(source, phaseColumnCount)
            : `<td>${escapeHtml(r.label)}</td>`;
        return `<tr>
	      ${labelCell}
	      <td class="${isBest ? 'best-value' : ''}" data-stat-type="${r.type}" data-stat-which="current">${currentStr}</td>
	      <td data-stat-type="${r.type}" data-stat-which="best">${bestStr}</td>
	    </tr>`;
    }).join('');

    const sourceSelect = tbody.querySelector('[data-main-stats-source-select]');
    if (sourceSelect) {
        sourceSelect.value = source;
        sourceSelect.onchange = () => {
            setSelectedMainStatsSource(sourceSelect.value, solves);
            sourceSelect.blur();
        };
    }

    // Session info
    const solveCount = stats.count;
    let validCount;
    if (Number.isFinite(sourceContext.validCount)) {
        validCount = sourceContext.validCount;
    } else {
        validCount = 0;
        for (let i = 0; i < times.length; i += 1) {
            if (Number.isFinite(times[i])) validCount += 1;
        }
    }
    const meanStr = sourceContext.sessionMean != null ? formatTime(sourceContext.sessionMean) : '-';
    const shouldUseCompactSolveCount = phaseColumnCount > 0 && solveCount >= 100000;
    document.getElementById('solve-count').textContent = shouldUseCompactSolveCount
        ? `${validCount}/${solveCount}`
        : `solve: ${validCount}/${solveCount}`;
    document.getElementById('session-mean').textContent = `mean: ${meanStr}`;
    renderPhaseMeanChips(solves);

    // Click handlers for summary stats
    tbody.querySelectorAll('td[data-stat-type]').forEach(td => {
        td.onclick = () => {
            const type = td.dataset.statType;
            const which = td.dataset.statWhich;
            handleStatClick(type, which, solves, stats);
        };
    });
}

function handleStatClick(type, which, solves, stats) {
    const source = getSelectedMainStatsSource(solves);
    const sourceContext = getMainStatsSourceContext(solves, source);
    const sourceTimes = sourceContext.times;

    if (type === 'time') {
        // Show the single solve
        if (which === 'current' && solves.length > 0) {
            openStatDetailAtIndex(type, solves, stats, solves.length - 1, {
                isBest: sourceContext.best != null
                    && sourceContext.current === sourceContext.best
                    && sourceContext.current !== Infinity,
                statSource: source,
            });
        } else if (which === 'best') {
            const idx = sourceContext.best == null ? -1 : sourceTimes.indexOf(sourceContext.best);
            if (idx >= 0) {
                openStatDetailAtIndex(type, solves, stats, idx, {
                    isBest: true,
                    statSource: source,
                });
            }
        }
        return;
    }

    const config = getRollingStatConfig(type);
    if (!config) return;

    if (which === 'current' && solves.length >= config.windowSize) {
        openStatDetailAtIndex(type, solves, stats, solves.length - 1, {
            times: sourceTimes,
            statSource: source,
        });
    } else if (which === 'best') {
        const bestMatch = findBestRollingStat(sourceTimes, type);
        if (bestMatch.index >= 0) {
            openStatDetailAtIndex(type, solves, stats, bestMatch.index, {
                label: `Best ${type}`,
                times: sourceTimes,
                statSource: source,
            });
        }
    }
}

let _lastTableParams = null;
let _lastTableIndexFilterKey = '';

function getSolvesTableHeaderState(columnKey) {
    let label = columnKey;
    if (columnKey === 'search') {
        label = '<span class="icon-mask icon-mask-search" style="width: 14px; height: 14px; display: inline-block; vertical-align: middle;"></span>';
    } else if (columnKey.startsWith('phase-')) {
        const phaseNumber = Number(columnKey.slice(6));
        label = Number.isInteger(phaseNumber) && phaseNumber > 0 ? `P.${phaseNumber}` : columnKey;
    }

    let sortIndicator = '';
    if (columnKey === currentSortCol) {
        sortIndicator = currentSortDir === 'asc' ? '▴' : '▾';
    }

    return { label, sortIndicator };
}

function ensureValidSolvesTableSort(configuredColumns, solves = sessionManager.getFilteredSolves()) {
    if (!currentSortCol) return;
    if (currentSortCol === 'time') return;
    if (/^phase-[1-9]\d*$/.test(currentSortCol)) {
        const phaseIndex = Number(currentSortCol.slice(6));
        if (phaseIndex >= 1 && phaseIndex <= getVisiblePhaseColumnCount(solves)) return;
    }

    const allowed = new Set(configuredColumns.map((column) => column.type));
    if (allowed.has(currentSortCol)) return;

    currentSortCol = null;
    currentSortDir = null;
}

function getSolvesTableColumnWeights(statCount, isMobile, longestStatLabelLength) {
    const statWeight = longestStatLabelLength >= 7
        ? (isMobile ? 3.45 : 3.25)
        : longestStatLabelLength >= 6
            ? (isMobile ? 3.2 : 3.1)
            : 3;
    const timeWeight = longestStatLabelLength >= 7
        ? (isMobile ? 2.55 : 2.75)
        : longestStatLabelLength >= 6
            ? (isMobile ? 2.8 : 2.9)
            : 3;
    let indexWeight = isMobile ? 1 : 2;

    if (!isMobile && statCount === SOLVES_TABLE_STAT_SETTING_KEYS.length) {
        const nonIndexWeight = timeWeight + (statCount * statWeight);
        indexWeight = nonIndexWeight
            * (DESKTOP_SOLVES_TABLE_STANDARD_INDEX_RATIO / (1 - DESKTOP_SOLVES_TABLE_STANDARD_INDEX_RATIO));
    }

    return { indexWeight, timeWeight, statWeight };
}

function getBaseSolvesTablePixelWidths(configuredColumns, isMobile, availableWidth) {
    const statCount = configuredColumns.length;
    const safeWidth = Math.max(220, Number(availableWidth) || (isMobile ? 360 : 300));
    const longestStatLabelLength = configuredColumns.reduce((max, column) => Math.max(max, column.label.length), 0);

    if (statCount === 0) {
        const index = safeWidth * (isMobile ? 0.14 : 0.18);
        return {
            index,
            time: safeWidth - index,
            stat: 0,
        };
    }

    if (isMobile && statCount === 2) {
        return {
            index: safeWidth * 0.18,
            time: safeWidth * 0.22,
            stat: safeWidth * 0.30,
        };
    }

    const { indexWeight, timeWeight, statWeight } = getSolvesTableColumnWeights(
        statCount,
        isMobile,
        longestStatLabelLength,
    );
    const totalWeight = indexWeight + timeWeight + (statCount * statWeight);

    return {
        index: (indexWeight / totalWeight) * safeWidth,
        time: (timeWeight / totalWeight) * safeWidth,
        stat: (statWeight / totalWeight) * safeWidth,
    };
}

function getHorizontalScrollMax(el) {
    if (!el) return 0;
    return Math.max(0, el.scrollWidth - el.clientWidth);
}

function clampHorizontalScrollLeft(el) {
    if (!el) return 0;

    const maxScrollLeft = getHorizontalScrollMax(el);
    const nextScrollLeft = Math.min(maxScrollLeft, Math.max(0, el.scrollLeft));
    if (Math.abs(el.scrollLeft - nextScrollLeft) > 0.5) {
        el.scrollLeft = nextScrollLeft;
    }
    return nextScrollLeft;
}

function syncPhaseInfoHorizontalScroll(sourceEl = null) {
    const sessionInfoEl = document.getElementById('session-info');
    const solvesContainerEl = document.getElementById('solves-container');
    if (!sessionInfoEl || !solvesContainerEl || _phaseInfoScrollSyncing) return;

    const source = sourceEl === sessionInfoEl ? sessionInfoEl : solvesContainerEl;
    const target = source === sessionInfoEl ? solvesContainerEl : sessionInfoEl;
    const sourceMax = Math.max(0, source.scrollWidth - source.clientWidth);
    const targetMax = Math.max(0, target.scrollWidth - target.clientWidth);
    const sourceScrollLeft = clampHorizontalScrollLeft(source);
    const nextScrollLeft = sourceMax > 0
        ? Math.min(targetMax, Math.max(0, (sourceScrollLeft / sourceMax) * targetMax))
        : 0;

    _phaseInfoScrollSyncing = true;
    target.scrollLeft = nextScrollLeft;
    window.requestAnimationFrame(() => {
        _phaseInfoScrollSyncing = false;
    });
}

function initPhaseInfoScrollSync() {
    const sessionInfoEl = document.getElementById('session-info');
    const solvesContainerEl = document.getElementById('solves-container');
    if (!sessionInfoEl || !solvesContainerEl) return;

    sessionInfoEl.addEventListener('scroll', () => syncPhaseInfoHorizontalScroll(sessionInfoEl), { passive: true });
    solvesContainerEl.addEventListener('scroll', () => syncPhaseInfoHorizontalScroll(solvesContainerEl), { passive: true });
}

function normalizeWheelScrollDelta(delta, event, pageSize) {
    if (event.deltaMode === 1) return delta * 16;
    if (event.deltaMode === 2) return delta * Math.max(1, pageSize);
    return delta;
}

function getBoundedHorizontalWheelDelta(event, scrollerEl) {
    const deltaX = normalizeWheelScrollDelta(event.deltaX, event, scrollerEl.clientWidth);
    const deltaY = normalizeWheelScrollDelta(event.deltaY, event, scrollerEl.clientWidth);

    if (Math.abs(deltaX) > Math.abs(deltaY)) return deltaX;
    if (event.shiftKey && Math.abs(deltaY) > 0) return deltaY;
    return 0;
}

function bindBoundedHorizontalScroll(scrollerEl, { suppressSolvesTableClick = false } = {}) {
    if (!scrollerEl) return;
    let touchState = null;

    scrollerEl.addEventListener('touchstart', (event) => {
        if (event.touches.length !== 1 || getHorizontalScrollMax(scrollerEl) <= 0) {
            touchState = null;
            return;
        }

        const touch = event.touches[0];
        touchState = {
            x: touch.clientX,
            y: touch.clientY,
            scrollLeft: clampHorizontalScrollLeft(scrollerEl),
            active: false,
        };
    }, { passive: true });

    scrollerEl.addEventListener('touchmove', (event) => {
        if (!touchState || event.touches.length !== 1) return;

        const maxScrollLeft = getHorizontalScrollMax(scrollerEl);
        if (maxScrollLeft <= 0) return;

        const touch = event.touches[0];
        const deltaX = touchState.x - touch.clientX;
        const deltaY = touchState.y - touch.clientY;

        if (!touchState.active) {
            const horizontalIntent = Math.abs(deltaX) > 6 && Math.abs(deltaX) > Math.abs(deltaY) * 1.1;
            if (!horizontalIntent) return;
            touchState.active = true;
            if (suppressSolvesTableClick) {
                _suppressNextSolvesTableClick = true;
            }
        }

        scrollerEl.scrollLeft = Math.min(maxScrollLeft, Math.max(0, touchState.scrollLeft + deltaX));
        syncPhaseInfoHorizontalScroll(scrollerEl);
        event.preventDefault();
    }, { passive: false });

    const clearTouchState = () => {
        const wasActive = Boolean(touchState?.active);
        touchState = null;
        if (wasActive) {
            window.setTimeout(() => {
                _suppressNextSolvesTableClick = false;
            }, 0);
        }
    };

    scrollerEl.addEventListener('touchend', clearTouchState, { passive: true });
    scrollerEl.addEventListener('touchcancel', clearTouchState, { passive: true });

    scrollerEl.addEventListener('wheel', (event) => {
        const deltaX = getBoundedHorizontalWheelDelta(event, scrollerEl);
        if (deltaX === 0) return;

        const maxScrollLeft = getHorizontalScrollMax(scrollerEl);
        if (maxScrollLeft <= 0) return;

        const scrollLeft = clampHorizontalScrollLeft(scrollerEl);
        scrollerEl.scrollLeft = Math.min(maxScrollLeft, Math.max(0, scrollLeft + deltaX));
        syncPhaseInfoHorizontalScroll(scrollerEl);
        event.preventDefault();
    }, { passive: false });
}

function initPhaseInfoBoundedHorizontalScroll() {
    bindBoundedHorizontalScroll(document.getElementById('solves-container'), {
        suppressSolvesTableClick: true,
    });
    bindBoundedHorizontalScroll(document.getElementById('session-info'));
}

function getElementHorizontalPaddingPx(el) {
    if (!el) return 0;

    const styles = getComputedStyle(el);
    return (parseFloat(styles.paddingLeft) || 0) + (parseFloat(styles.paddingRight) || 0);
}

function getElementContentWidthPx(el) {
    if (!el) return 0;
    return Math.max(0, el.clientWidth - getElementHorizontalPaddingPx(el));
}

function getRootCssLengthPx(propertyName, fallback = 0) {
    const value = getComputedStyle(document.documentElement).getPropertyValue(propertyName);
    const parsed = parseFloat(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function getSolvesTableTextMeasureContext() {
    if (solvesTableTextMeasureContext) return solvesTableTextMeasureContext;

    const canvas = document.createElement('canvas');
    solvesTableTextMeasureContext = canvas.getContext('2d');
    return solvesTableTextMeasureContext;
}

function getSolvesTableTextFont(table) {
    const styles = getComputedStyle(table || document.documentElement);
    if (styles.font) return styles.font;

    const fontSize = styles.fontSize || '14px';
    const fontFamily = styles.fontFamily || "'JetBrains Mono', monospace";
    const fontWeight = styles.fontWeight || '400';
    return `${fontWeight} ${fontSize} ${fontFamily}`;
}

function measureSolvesTableTextWidthPx(table, text, cache = null) {
    const value = String(text ?? '');
    const cached = cache?.get(value);
    if (cached != null) return cached;

    const context = getSolvesTableTextMeasureContext();
    let width = 0;
    if (context) {
        context.font = getSolvesTableTextFont(table);
        width = context.measureText(value).width;
    }
    if (!Number.isFinite(width) || width <= 0) {
        const fontSize = parseFloat(getComputedStyle(table || document.documentElement).fontSize) || 14;
        width = value.length * fontSize * 0.62;
    }

    cache?.set(value, width);
    return width;
}

function invalidatePhaseSourceTimeColumnWidthCache() {
    phaseSourceTimeColumnWidthRevision += 1;
    phaseSourceTimeColumnWidthCache.clear();
}

function getPhaseSourceTimeColumnSolveSignature(solve) {
    if (!solve) return '';

    const phaseSplits = Array.isArray(solve.phaseSplits)
        ? solve.phaseSplits.join(',')
        : '';
    return [
        solve.id ?? '',
        solve.timestamp ?? '',
        solve.time ?? '',
        solve.penalty ?? '',
        solve.phaseCount ?? '',
        phaseSplits,
    ].join(':');
}

function getPhaseSourceTimeColumnWidthCacheKey(source, { font, fontSize, cellPaddingWidth, gapWidth }) {
    return [
        phaseSourceTimeColumnWidthRevision,
        sessionManager.getActiveSessionId() || '',
        source,
        font,
        Number(fontSize).toFixed(3),
        Number(cellPaddingWidth).toFixed(3),
        Number(gapWidth).toFixed(3),
    ].join('|');
}

function getPhaseSourceTimeColumnMinWidthForContent(maxContentWidth, cellPaddingWidth) {
    return maxContentWidth > 0
        ? Math.ceil(maxContentWidth + cellPaddingWidth + SOLVES_TABLE_TIME_COLUMN_WIDTH_BUFFER_PX)
        : 0;
}

function measurePhaseSourceTimeColumnContentWidthPx(solve, source, table, widthCache, gapWidth) {
    const totalTime = `(${formatSolveTime(solve)})`;
    const sourceValue = getSolveMainStatsDisplayValue(solve, source);
    const sourceTime = formatMainStatsSourceDisplayValue(sourceValue);
    return measureSolvesTableTextWidthPx(table, totalTime, widthCache)
        + gapWidth
        + measureSolvesTableTextWidthPx(table, sourceTime, widthCache);
}

function createPhaseSourceTimeColumnWidthCacheRecord(solves, maxContentWidth, cellPaddingWidth) {
    return {
        length: solves.length,
        firstSignature: getPhaseSourceTimeColumnSolveSignature(solves[0]),
        lastSignature: getPhaseSourceTimeColumnSolveSignature(solves[solves.length - 1]),
        maxContentWidth,
        minWidth: getPhaseSourceTimeColumnMinWidthForContent(maxContentWidth, cellPaddingWidth),
    };
}

function getPhaseSourceTimeColumnMinWidthPx(solves, source, table) {
    if (getMainStatsSourcePhaseIndex(source) == null || !Array.isArray(solves) || solves.length === 0) {
        return 0;
    }

    const widthCache = new Map();
    const tableStyles = getComputedStyle(table || document.documentElement);
    const fontSize = parseFloat(tableStyles.fontSize) || 14;
    const cellPaddingWidth = getRootCssLengthPx('--space-sm', 8) * 2;
    const gapWidth = SOLVES_TABLE_COMPOSITE_TIME_GAP_EM * fontSize;
    const cacheKey = getPhaseSourceTimeColumnWidthCacheKey(source, {
        font: getSolvesTableTextFont(table),
        fontSize,
        cellPaddingWidth,
        gapWidth,
    });
    const cachedRecord = phaseSourceTimeColumnWidthCache.get(cacheKey);
    const firstSignature = getPhaseSourceTimeColumnSolveSignature(solves[0]);
    const lastSignature = getPhaseSourceTimeColumnSolveSignature(solves[solves.length - 1]);

    if (
        cachedRecord?.length === solves.length
        && cachedRecord.firstSignature === firstSignature
        && cachedRecord.lastSignature === lastSignature
    ) {
        return cachedRecord.minWidth;
    }

    if (
        cachedRecord?.length + 1 === solves.length
        && cachedRecord.firstSignature === firstSignature
        && cachedRecord.lastSignature === getPhaseSourceTimeColumnSolveSignature(solves[solves.length - 2])
    ) {
        const maxContentWidth = Math.max(
            cachedRecord.maxContentWidth,
            measurePhaseSourceTimeColumnContentWidthPx(solves[solves.length - 1], source, table, widthCache, gapWidth),
        );
        const nextRecord = createPhaseSourceTimeColumnWidthCacheRecord(solves, maxContentWidth, cellPaddingWidth);
        phaseSourceTimeColumnWidthCache.set(cacheKey, nextRecord);
        return nextRecord.minWidth;
    }

    let maxContentWidth = 0;

    solves.forEach((solve) => {
        const contentWidth = measurePhaseSourceTimeColumnContentWidthPx(solve, source, table, widthCache, gapWidth);
        maxContentWidth = Math.max(maxContentWidth, contentWidth);
    });

    const nextRecord = createPhaseSourceTimeColumnWidthCacheRecord(solves, maxContentWidth, cellPaddingWidth);
    phaseSourceTimeColumnWidthCache.set(cacheKey, nextRecord);
    return nextRecord.minWidth;
}

function createSolvesTableGridTemplate(widths, { useFixedTracks = false } = {}) {
    return widths
        .filter(({ value }) => Number.isFinite(value) && value > 0)
        .map(({ value, unit }) => {
            const trackSize = `${Number(value).toFixed(3)}${unit}`;
            return useFixedTracks ? trackSize : `minmax(0, ${trackSize})`;
        })
        .join(' ');
}

function createPhaseSessionGridTemplate(widths) {
    const contentTemplate = createSolvesTableGridTemplate(widths, { useFixedTracks: true });
    return `${contentTemplate} var(--solves-table-scrollbar-gutter-width, 0px)`;
}

function createPhaseSessionInfoGridTemplate(widths, edgeAdjustmentPx = PHASE_SESSION_INFO_EDGE_ADJUSTMENT_PX) {
    const adjustedWidths = widths.map((width) => ({ ...width }));
    const edgeAdjustment = Math.max(0, Number(edgeAdjustmentPx) || 0);

    if (edgeAdjustment > 0 && adjustedWidths.length > 0) {
        adjustedWidths[0].value = Math.max(0, adjustedWidths[0].value - edgeAdjustment);
        adjustedWidths[adjustedWidths.length - 1].value = Math.max(
            0,
            adjustedWidths[adjustedWidths.length - 1].value - edgeAdjustment,
        );
    }

    return createPhaseSessionGridTemplate(adjustedWidths);
}

function getSolvesTableWidthTotal(widths) {
    return widths.reduce((total, width) => total + (Number(width) || 0), 0);
}

function scaleSolvesTableWidths(widths, targetTotal) {
    const currentTotal = getSolvesTableWidthTotal(widths);
    if (currentTotal <= 0 || !Number.isFinite(targetTotal) || targetTotal <= 0) return widths;

    const scale = targetTotal / currentTotal;
    return widths.map((width) => Math.max(0, width * scale));
}

function scaleSolvesTableWidthsAboveMinimum(widths, targetTotal, minWidths = []) {
    const currentTotal = getSolvesTableWidthTotal(widths);
    const safeTargetTotal = Math.max(0, Number(targetTotal) || 0);
    if (currentTotal <= 0 || safeTargetTotal <= 0 || safeTargetTotal >= currentTotal - 0.5) return widths;

    const normalizedMinWidths = widths.map((width, index) => (
        Math.min(Math.max(0, Number(minWidths[index]) || 0), Math.max(0, width))
    ));
    const minTotal = getSolvesTableWidthTotal(normalizedMinWidths);
    if (safeTargetTotal <= minTotal + 0.5) return normalizedMinWidths;

    const shrinkableTotal = currentTotal - minTotal;
    if (shrinkableTotal <= 0) return normalizedMinWidths;

    const scale = (safeTargetTotal - minTotal) / shrinkableTotal;
    return widths.map((width, index) => (
        normalizedMinWidths[index] + ((Math.max(0, width) - normalizedMinWidths[index]) * scale)
    ));
}

function fitMobilePhaseLeadingWidths(widths, phaseColumnsWidth, availableWidth, { minWidths = [] } = {}) {
    const currentTotal = getSolvesTableWidthTotal(widths);
    const safeAvailableWidth = Math.max(0, Number(availableWidth) || 0);
    const safePhaseColumnsWidth = Math.max(0, Number(phaseColumnsWidth) || 0);

    if (
        currentTotal <= MOBILE_PHASE_LEADING_COLUMNS_MAX_WIDTH_PX
        || safeAvailableWidth <= 0
        || safePhaseColumnsWidth <= 0
    ) {
        return widths;
    }

    // Keep phase columns visible first, then allow the leading columns to grow again.
    const targetTotal = Math.min(
        currentTotal,
        Math.max(
            MOBILE_PHASE_LEADING_COLUMNS_MAX_WIDTH_PX,
            safeAvailableWidth - safePhaseColumnsWidth,
        ),
    );

    if (targetTotal >= currentTotal - 0.5) return widths;
    return minWidths.length > 0
        ? scaleSolvesTableWidthsAboveMinimum(widths, targetTotal, minWidths)
        : scaleSolvesTableWidths(widths, targetTotal);
}

function getSolvesTableScrollbarGutterWidth(table) {
    const tableBodyEl = table?.tBodies?.[0];
    return Math.max(
        0,
        (tableBodyEl?.offsetWidth || 0) - (tableBodyEl?.clientWidth || 0),
    );
}

function syncSolvesPanelWidthPreferenceFromSettings() {
    isSolvesPanelWidthConstrained = settings.get(SOLVES_PANEL_WIDTH_CONSTRAINED_SETTING) === true;
}

function shouldShowSolvesTableVerticalGridLines(phaseColumnCount = getVisiblePhaseColumnCount()) {
    const mode = settings.get(TIME_TABLE_VERTICAL_GRID_LINES_SETTING);
    return mode === TIME_TABLE_VERTICAL_GRID_LINES_ON
        || (mode === TIME_TABLE_VERTICAL_GRID_LINES_MULTI_PHASE_ONLY && phaseColumnCount > 0);
}

function syncSolvesPanelWidthToggle(canToggle = false) {
    const btn = document.getElementById('btn-phase-panel-width-toggle');
    if (!btn) return;

    btn.hidden = !canToggle;
    btn.classList.toggle('is-visible', canToggle);
    btn.classList.toggle('is-constrained', isSolvesPanelWidthConstrained);
    btn.setAttribute('aria-pressed', isSolvesPanelWidthConstrained ? 'true' : 'false');

    const title = isSolvesPanelWidthConstrained
        ? 'Allow phase table to grow'
        : 'Constrain phase table width';
    btn.title = title;
    btn.setAttribute('aria-label', title);

    const icon = btn.querySelector('.icon-mask');
    icon?.classList.toggle('icon-mask-compress', !isSolvesPanelWidthConstrained);
    icon?.classList.toggle('icon-mask-expand', isSolvesPanelWidthConstrained);
}

function initSolvesPanelWidthToggle() {
    const btn = document.getElementById('btn-phase-panel-width-toggle');
    if (!btn) return;

    syncSolvesPanelWidthPreferenceFromSettings();
    btn.onclick = () => {
        settings.set(SOLVES_PANEL_WIDTH_CONSTRAINED_SETTING, !isSolvesPanelWidthConstrained);
        btn.blur();
    };
    syncSolvesPanelWidthToggle(false);
}

function syncSolvesTableHeader(configuredColumns, solves = sessionManager.getFilteredSolves()) {
    const table = document.getElementById('solves-table');
    const headerRow = table?.querySelector('thead tr');
    if (!table || !headerRow) return;

    table.style.minWidth = '';
    const statCount = configuredColumns.length;
    const phaseColumnCount = getVisiblePhaseColumnCount(solves);
    const isMobile = window.innerWidth <= 1100 || mobileViewportQuery.matches;
    const selectedSource = getSelectedMainStatsSource(solves);
    const isPhaseSourceSelected = selectedSource !== MAIN_STATS_SOURCE_TIME;
    const longestStatLabelLength = configuredColumns.reduce((max, column) => Math.max(max, column.label.length), 0);
    const solvesContainerEl = table.closest('#solves-container');
    let indexWidth;
    let timeWidth;
    let statWidth = 0;
    let phaseWidth = 0;
    let tableTotalWidth = null;
    let tableOuterWidth = null;
    let panelTotalWidth = null;
    let gridTemplate = '';
    let sessionGridTemplate = '';
    let normalDesktopPanelWidth = null;
    let phasePanelCanConstrain = false;
    let headerFontSize = isMobile ? '0.62rem' : 'var(--text-xs)';

    if (phaseColumnCount > 0) {
        const rootStyles = getComputedStyle(document.documentElement);
        const desktopSidebarWidth = parseFloat(rootStyles.getPropertyValue('--sidebar-width')) || 300;
        normalDesktopPanelWidth = desktopSidebarWidth;
        const tableContainerContentWidth = getElementContentWidthPx(solvesContainerEl) || table.clientWidth;
        const scrollbarGutterWidth = getSolvesTableScrollbarGutterWidth(table);
        const normalDesktopContentWidth = Math.max(
            220,
            normalDesktopPanelWidth - getElementHorizontalPaddingPx(solvesContainerEl),
        );
        const baseAvailableWidth = isMobile
            ? tableContainerContentWidth
            : normalDesktopContentWidth;
        const widths = getBaseSolvesTablePixelWidths(
            configuredColumns,
            isMobile,
            baseAvailableWidth,
        );
        const phaseWidths = isMobile ? MOBILE_SOLVES_TABLE_WIDTHS : DESKTOP_SOLVES_TABLE_WIDTHS;
        const initialIndexWidth = Math.max(0, widths.index - PHASE_LEADING_COLUMN_ADJUSTMENT_PX);
        const initialTimeWidth = Math.max(0, widths.time - PHASE_LEADING_COLUMN_ADJUSTMENT_PX);
        const baseStatWidth = Math.max(MIN_SOLVES_TABLE_COLUMN_WIDTH_PX, widths.stat);
        const phaseSourceTimeColumnMinWidth = isPhaseSourceSelected
            ? Math.max(
                isMobile ? MOBILE_PHASE_SOURCE_TIME_COLUMN_MIN_WIDTH_PX : PHASE_SOURCE_TIME_COLUMN_MIN_WIDTH_PX,
                getPhaseSourceTimeColumnMinWidthPx(solves, selectedSource, table),
            )
            : 0;
        let leadingColumnWidths = [
            initialIndexWidth,
            initialTimeWidth,
            ...Array.from({ length: statCount }, () => (
                Math.max(0, baseStatWidth - PHASE_LEADING_COLUMN_ADJUSTMENT_PX)
            )),
        ];
        if (isPhaseSourceSelected) {
            leadingColumnWidths[1] = Math.max(
                leadingColumnWidths[1],
                phaseSourceTimeColumnMinWidth,
            );
        }
        phaseWidth = Math.max(MIN_SOLVES_TABLE_COLUMN_WIDTH_PX, phaseWidths.phase);
        if (isMobile) {
            leadingColumnWidths = fitMobilePhaseLeadingWidths(
                leadingColumnWidths,
                (phaseColumnCount * phaseWidth) + scrollbarGutterWidth,
                tableContainerContentWidth,
                {
                    minWidths: isPhaseSourceSelected
                        ? [0, phaseSourceTimeColumnMinWidth]
                        : [],
                },
            );
        }
        if (isPhaseSourceSelected) {
            leadingColumnWidths[1] = Math.max(
                leadingColumnWidths[1],
                phaseSourceTimeColumnMinWidth,
            );
        }
        [indexWidth, timeWidth] = leadingColumnWidths;
        const statColumnWidths = leadingColumnWidths.slice(2);
        statWidth = statColumnWidths[0] ?? 0;
        phaseWidth = Math.max(MIN_SOLVES_TABLE_COLUMN_WIDTH_PX, phaseWidths.phase);
        headerFontSize = isMobile && phaseColumnCount >= 6 ? '0.56rem' : headerFontSize;
        tableTotalWidth = getSolvesTableWidthTotal(leadingColumnWidths)
            + (phaseColumnCount * phaseWidth);
        tableOuterWidth = tableTotalWidth + scrollbarGutterWidth;
        panelTotalWidth = tableOuterWidth + getElementHorizontalPaddingPx(solvesContainerEl) + 2;
        phasePanelCanConstrain = !isMobile && panelTotalWidth > normalDesktopPanelWidth + 0.5;
        const gridWidths = [
            { value: indexWidth, unit: 'px' },
            { value: timeWidth, unit: 'px' },
            ...statColumnWidths.map((width) => ({ value: width, unit: 'px' })),
            ...Array.from({ length: phaseColumnCount }, () => ({ value: phaseWidth, unit: 'px' })),
        ];
        gridTemplate = createPhaseSessionGridTemplate(gridWidths);
        sessionGridTemplate = createPhaseSessionInfoGridTemplate(gridWidths);
    } else if (statCount === 0) {
        indexWidth = isMobile ? 14 : 18;
        timeWidth = 100 - indexWidth;
        const gridWidths = [
            { value: indexWidth, unit: '%' },
            { value: timeWidth, unit: '%' },
        ];
        gridTemplate = createSolvesTableGridTemplate(gridWidths);
        sessionGridTemplate = gridTemplate;
    } else if (isMobile && statCount === 2) {
        indexWidth = 18;
        timeWidth = 22;
        statWidth = 30;
        const gridWidths = [
            { value: indexWidth, unit: '%' },
            { value: timeWidth, unit: '%' },
            ...Array.from({ length: statCount }, () => ({ value: statWidth, unit: '%' })),
        ];
        gridTemplate = createSolvesTableGridTemplate(gridWidths);
        sessionGridTemplate = gridTemplate;
        if (longestStatLabelLength >= 7) {
            headerFontSize = '0.54rem';
        } else if (longestStatLabelLength >= 6) {
            headerFontSize = '0.58rem';
        }
    } else {
        const { indexWeight, timeWeight, statWeight } = getSolvesTableColumnWeights(
            statCount,
            isMobile,
            longestStatLabelLength,
        );
        const totalWeight = indexWeight + timeWeight + (statCount * statWeight);
        indexWidth = (indexWeight / totalWeight) * 100;
        timeWidth = (timeWeight / totalWeight) * 100;
        statWidth = (statWeight / totalWeight) * 100;
        const gridWidths = [
            { value: indexWidth, unit: '%' },
            { value: timeWidth, unit: '%' },
            ...Array.from({ length: statCount }, () => ({ value: statWidth, unit: '%' })),
        ];
        gridTemplate = createSolvesTableGridTemplate(gridWidths);
        sessionGridTemplate = gridTemplate;
        if (longestStatLabelLength >= 7) {
            headerFontSize = isMobile ? '0.54rem' : '0.68rem';
        } else if (longestStatLabelLength >= 6) {
            headerFontSize = isMobile ? '0.58rem' : '0.72rem';
        }
    }

    const widthUnit = phaseColumnCount > 0 ? 'px' : '%';
    table.classList.toggle('has-phase-columns', phaseColumnCount > 0);
    table.classList.toggle('show-vertical-grid-lines', shouldShowSolvesTableVerticalGridLines(phaseColumnCount));
    table.style.setProperty('--solves-table-index-width', `${Number(indexWidth).toFixed(3)}${widthUnit}`);
    table.style.setProperty('--solves-table-time-width', `${Number(timeWidth).toFixed(3)}${widthUnit}`);
    table.style.setProperty('--solves-table-stat-width', `${Number(statWidth).toFixed(3)}${widthUnit}`);
    table.style.setProperty('--solves-table-phase-width', `${Number(phaseWidth).toFixed(3)}px`);
    table.style.setProperty('--solves-table-header-font-size', headerFontSize);
    table.style.setProperty('--solves-table-grid-columns', gridTemplate);

    const sessionInfoEl = document.getElementById('session-info');
    const leftPanelEl = document.getElementById('left-panel');
    const isPanelConstrained = phasePanelCanConstrain && isSolvesPanelWidthConstrained;
    leftPanelEl?.classList.toggle('solves-panel-constrained', isPanelConstrained);
    syncSolvesPanelWidthToggle(phasePanelCanConstrain);
    sessionInfoEl?.style.setProperty('--solves-table-grid-columns', gridTemplate);
    sessionInfoEl?.style.setProperty('--solves-table-session-grid-columns', sessionGridTemplate || gridTemplate);
    if (phaseColumnCount > 0 && tableTotalWidth != null) {
        table.style.setProperty('--solves-table-total-width', `${Number(tableTotalWidth).toFixed(3)}px`);
        table.style.setProperty('--solves-table-outer-width', `${Number(tableOuterWidth || tableTotalWidth).toFixed(3)}px`);
        sessionInfoEl?.style.setProperty('--solves-table-total-width', `${Number(tableTotalWidth).toFixed(3)}px`);
        sessionInfoEl?.style.setProperty('--solves-table-outer-width', `${Number(tableOuterWidth || tableTotalWidth).toFixed(3)}px`);
        const scrollbarGutterWidth = getSolvesTableScrollbarGutterWidth(table);
        sessionInfoEl?.style.setProperty('--solves-table-scrollbar-gutter-width', `${Number(scrollbarGutterWidth).toFixed(3)}px`);
        table.style.setProperty('--solves-table-scrollbar-gutter-width', `${Number(scrollbarGutterWidth).toFixed(3)}px`);
        if (isPanelConstrained) {
            leftPanelEl?.style.removeProperty('--solves-panel-width');
        } else {
            leftPanelEl?.style.setProperty('--solves-panel-width', `${Number(panelTotalWidth || tableOuterWidth || tableTotalWidth).toFixed(3)}px`);
        }

        window.requestAnimationFrame(() => {
            const nextScrollbarGutterWidth = getSolvesTableScrollbarGutterWidth(table);
            const nextOuterWidth = tableTotalWidth + nextScrollbarGutterWidth;
            const nextIsMobile = window.innerWidth <= 1100 || mobileViewportQuery.matches;
            const nextPanelTotalWidth = nextOuterWidth + getElementHorizontalPaddingPx(solvesContainerEl) + 2;
            const nextCanConstrain = phaseColumnCount > 0
                && !nextIsMobile
                && nextPanelTotalWidth > (normalDesktopPanelWidth || nextPanelTotalWidth) + 0.5;
            const nextIsPanelConstrained = nextCanConstrain && isSolvesPanelWidthConstrained;
            table.style.setProperty('--solves-table-outer-width', `${Number(nextOuterWidth).toFixed(3)}px`);
            table.style.setProperty('--solves-table-scrollbar-gutter-width', `${Number(nextScrollbarGutterWidth).toFixed(3)}px`);
            sessionInfoEl?.style.setProperty('--solves-table-outer-width', `${Number(nextOuterWidth).toFixed(3)}px`);
            sessionInfoEl?.style.setProperty('--solves-table-scrollbar-gutter-width', `${Number(nextScrollbarGutterWidth).toFixed(3)}px`);
            leftPanelEl?.classList.toggle('solves-panel-constrained', nextIsPanelConstrained);
            syncSolvesPanelWidthToggle(nextCanConstrain);
            if (nextIsPanelConstrained) {
                leftPanelEl?.style.removeProperty('--solves-panel-width');
            } else {
                leftPanelEl?.style.setProperty(
                    '--solves-panel-width',
                    `${Number(nextOuterWidth + getElementHorizontalPaddingPx(solvesContainerEl) + 2).toFixed(3)}px`,
                );
            }
            syncPhaseInfoHorizontalScroll(document.getElementById('solves-container'));
            scheduleViewportLayoutSync();
        });
    } else {
        table.style.removeProperty('--solves-table-total-width');
        table.style.removeProperty('--solves-table-outer-width');
        table.style.setProperty(
            '--solves-table-scrollbar-gutter-width',
            `${Number(getSolvesTableScrollbarGutterWidth(table)).toFixed(3)}px`,
        );
        sessionInfoEl?.style.removeProperty('--solves-table-total-width');
        sessionInfoEl?.style.removeProperty('--solves-table-outer-width');
        sessionInfoEl?.style.removeProperty('--solves-table-session-grid-columns');
        sessionInfoEl?.style.removeProperty('--solves-table-scrollbar-gutter-width');
        leftPanelEl?.style.removeProperty('--solves-panel-width');
    }

    const renderHeaderCell = (columnKey, extraAttributes = '') => {
        const { label, sortIndicator } = getSolvesTableHeaderState(columnKey);
        const activeClass = columnKey === 'search' && isSearchActive ? 'search-mode-active' : '';
        return `<th data-sort="${columnKey}" class="${activeClass}" ${extraAttributes} style="cursor: pointer;">
            <span class="solves-table-header-content">
                <span class="solves-table-header-label">${label}</span>
                <span class="solves-table-header-sort" aria-hidden="true">${sortIndicator}</span>
            </span>
        </th>`;
    };

    headerRow.innerHTML = [
        renderHeaderCell('search'),
        renderHeaderCell('time'),
        ...configuredColumns.map((column) => renderHeaderCell(column.type, 'data-stat-column="true"')),
        ...Array.from({ length: phaseColumnCount }, (_, index) => {
            const isLastPhaseColumn = index === phaseColumnCount - 1;
            return renderHeaderCell(
                `phase-${index + 1}`,
                `data-phase-column="true"${isLastPhaseColumn ? ' data-last-phase-column="true"' : ''}`,
            );
        }),
    ].join('');

    window.requestAnimationFrame(() => {
        if (phaseColumnCount === 0) {
            table.style.setProperty(
                '--solves-table-scrollbar-gutter-width',
                `${Number(getSolvesTableScrollbarGutterWidth(table)).toFixed(3)}px`,
            );
        }
        syncSessionInfoPlacement();
        syncPhaseInfoHorizontalScroll(document.getElementById('solves-container'));
    });
}

function getVisibleSolveViewportInfo(indices, tbody) {
    if (!Array.isArray(indices) || indices.length === 0 || !tbody) return null;

    const scrollTop = tbody.scrollTop;
    const viewportHeight = tbody.clientHeight;
    const topVisibleRow = Math.max(0, Math.floor(scrollTop / TABLE_ROW_HEIGHT));
    const rowOffset = scrollTop - (topVisibleRow * TABLE_ROW_HEIGHT);
    const visibleRows = Math.ceil(viewportHeight / TABLE_ROW_HEIGHT) + 1;
    const endRow = Math.min(indices.length, topVisibleRow + visibleRows);

    if (endRow <= topVisibleRow) return null;

    let minDisplayIndex = Number.POSITIVE_INFINITY;
    let maxDisplayIndex = Number.NEGATIVE_INFINITY;
    const visibleDisplayIndices = [];

    for (let row = topVisibleRow; row < endRow; row += 1) {
        const displayIndex = indices[row] + 1;
        visibleDisplayIndices.push(displayIndex);
        if (displayIndex < minDisplayIndex) minDisplayIndex = displayIndex;
        if (displayIndex > maxDisplayIndex) maxDisplayIndex = displayIndex;
    }

    if (!Number.isFinite(minDisplayIndex) || !Number.isFinite(maxDisplayIndex)) return null;

    return {
        min: minDisplayIndex,
        max: maxDisplayIndex,
        anchorRowOffset: rowOffset,
        visibleDisplayIndices,
    };
}

function getSolveDisplayRange(indices) {
    if (!Array.isArray(indices) || indices.length === 0) return null;

    let minDisplayIndex = Number.POSITIVE_INFINITY;
    let maxDisplayIndex = Number.NEGATIVE_INFINITY;

    for (const index of indices) {
        const displayIndex = index + 1;
        if (displayIndex < minDisplayIndex) minDisplayIndex = displayIndex;
        if (displayIndex > maxDisplayIndex) maxDisplayIndex = displayIndex;
    }

    if (!Number.isFinite(minDisplayIndex) || !Number.isFinite(maxDisplayIndex)) return null;

    return {
        min: minDisplayIndex,
        max: maxDisplayIndex,
    };
}

function getIndexFilterViewportKey() {
    return JSON.stringify({
        sessionId: sessionManager.getActiveSessionId(),
        searchActive: isSearchActive,
        indexMin: searchFilters.indexMin,
        indexMax: searchFilters.indexMax,
    });
}

function resolveIndexFilterViewportAdjustment(previousViewportInfo, previousIndexFilterKey, nextIndexFilterKey, nextIndices) {
    if (previousIndexFilterKey === nextIndexFilterKey) {
        return { jump: null, scrollTop: null };
    }

    const nextDisplayRange = getSolveDisplayRange(nextIndices);
    if (!previousViewportInfo || !nextDisplayRange) {
        return { jump: null, scrollTop: null };
    }

    if (nextDisplayRange.min > previousViewportInfo.max) {
        return { jump: 'bottom', scrollTop: null };
    }

    if (nextDisplayRange.max < previousViewportInfo.min) {
        return { jump: 'top', scrollTop: null };
    }

    const nextDisplayIndexSet = new Set(nextIndices.map((index) => index + 1));
    const retainedViewportIndex = previousViewportInfo.visibleDisplayIndices.findIndex((displayIndex) =>
        nextDisplayIndexSet.has(displayIndex),
    );

    if (retainedViewportIndex === -1) {
        return { jump: null, scrollTop: null };
    }

    const retainedDisplayIndex = previousViewportInfo.visibleDisplayIndices[retainedViewportIndex];
    const anchorRowIndex = nextIndices.findIndex((index) => (index + 1) === retainedDisplayIndex);
    if (anchorRowIndex === -1) {
        return { jump: null, scrollTop: null };
    }

    const retainedOffset = previousViewportInfo.anchorRowOffset + (retainedViewportIndex * TABLE_ROW_HEIGHT);
    return {
        jump: null,
        scrollTop: Math.max(0, (anchorRowIndex * TABLE_ROW_HEIGHT) - retainedOffset),
    };
}

// ──── Solves Table ────
function renderSolvesTable(solves, stats) {
    if (solves && stats) {
        _lastTableParams = { solves, stats };
    } else if (_lastTableParams) {
        solves = _lastTableParams.solves;
        stats = _lastTableParams.stats;
    } else {
        return;
    }

    const tbody = document.getElementById('solves-tbody');
    const shouldResetViewportToTop = _pendingSolvesTableViewportReset;
    _pendingSolvesTableViewportReset = false;
    const previousViewportInfo = shouldResetViewportToTop
        ? null
        : getVisibleSolveViewportInfo(_tableSortedIndices, tbody);
    const previousIndexFilterKey = shouldResetViewportToTop ? '' : _lastTableIndexFilterKey;
    const configuredColumns = getConfiguredSolvesTableStatTokens();
    const phaseColumnCount = getVisiblePhaseColumnCount(solves);
    const source = getSelectedMainStatsSource(solves);
    const sourceContext = getMainStatsSourceContext(solves, source);
    const sourceTimes = sourceContext.times;
    const visibleColumnCount = 2 + configuredColumns.length + phaseColumnCount;
    ensureValidSolvesTableSort(configuredColumns, solves);
    syncSolvesTableHeader(configuredColumns, solves);

    const rollingStatValues = new Map();
    const rollingStatBestFlags = new Map();
    configuredColumns.forEach(({ type }) => {
        if (source === MAIN_STATS_SOURCE_TIME && statsCacheMatches(solves)) {
            rollingStatValues.set(type, statsCache.getRollingStatValues(type));
            rollingStatBestFlags.set(type, statsCache.getRollingStatNewBestFlags(type));
            return;
        }

        const config = getRollingStatConfig(type);
        if (!config) {
            rollingStatValues.set(type, []);
            rollingStatBestFlags.set(type, []);
            return;
        }

        const values = buildRollingStatValues(sourceTimes, config);
        rollingStatValues.set(type, values);
        rollingStatBestFlags.set(type, buildRollingBestFlags(values).flags);
    });

    // Build sorted index order
    let indices;
    if (isSearchActive) {
        indices = getSearchMatchedSolveIndices(solves);
        if (!currentSortCol) indices.reverse();
    } else if (currentSortCol) {
        const n = solves.length;
        indices = new Array(n);
        for (let i = 0; i < n; i += 1) indices[i] = i;
    } else {
        // Default: newest first in a single preallocated pass (no map + reverse)
        const n = solves.length;
        indices = new Array(n);
        for (let i = 0; i < n; i += 1) indices[i] = n - 1 - i;
    }

    if (currentSortCol) {
        indices.sort((a, b) => {
            let valA, valB;
            if (currentSortCol === 'time') {
                valA = sourceTimes[a] ?? Infinity;
                valB = sourceTimes[b] ?? Infinity;
            } else if (currentSortCol?.startsWith('phase-')) {
                const phaseIndex = Number(currentSortCol.slice(6)) - 1;
                valA = getSolvePhaseValue(solves[a], phaseIndex);
                valB = getSolvePhaseValue(solves[b], phaseIndex);
                valA = valA != null ? valA : Infinity;
                valB = valB != null ? valB : Infinity;
            } else {
                const sortValues = rollingStatValues.get(currentSortCol) || statsCache.getRollingStatValues(currentSortCol);
                valA = sortValues[a];
                valB = sortValues[b];
                valA = valA != null ? valA : Infinity;
                valB = valB != null ? valB : Infinity;
            }

            if (valA === valB) {
                return currentSortDir === 'asc' ? b - a : a - b;
            }
            if (valA === Infinity && valB !== Infinity) return 1;
            if (valB === Infinity && valA !== Infinity) return -1;
            if (currentSortDir === 'asc') return valA - valB;
            return valB - valA;
        });
    }

    // Cache for virtualized rendering
    _tableSortedIndices = indices;
    _tableSolves = solves;

    updateSearchBulkActionUI();

    // ── Virtual scroll: only render visible rows ──
    const totalRows = indices.length;
    const totalHeight = totalRows * TABLE_ROW_HEIGHT;
    const indexFilterKey = getIndexFilterViewportKey();
    const { jump: pendingViewportJump, scrollTop: pendingScrollTop } = shouldResetViewportToTop
        ? { jump: 'top', scrollTop: null }
        : resolveIndexFilterViewportAdjustment(
            previousViewportInfo,
            previousIndexFilterKey,
            indexFilterKey,
            indices,
        );
    _lastTableIndexFilterKey = indexFilterKey;

    // Remove old scroll listener
    if (_tableScrollHandler) {
        tbody.removeEventListener('scroll', _tableScrollHandler);
    }

    function renderVisibleRows() {
        const scrollTop = tbody.scrollTop;
        const viewportHeight = tbody.clientHeight;
        const visibleRows = Math.ceil(viewportHeight / TABLE_ROW_HEIGHT) + 15;
        const maxStartRow = Math.max(0, totalRows - visibleRows);
        const startRow = Math.min(
            maxStartRow,
            Math.max(0, Math.floor(scrollTop / TABLE_ROW_HEIGHT) - 5),
        );
        const endRow = Math.min(totalRows, startRow + visibleRows);

        const topPad = startRow * TABLE_ROW_HEIGHT;
        const bottomPad = Math.max(0, (totalRows - endRow) * TABLE_ROW_HEIGHT);

        let html = '';
        if (topPad > 0) {
            html += `<tr class="solves-table-spacer" style="height:${topPad}px"><td colspan="${visibleColumnCount}"></td></tr>`;
        }

        const isMobile = window.innerWidth <= 1100 || mobileViewportQuery.matches;
        for (let row = startRow; row < endRow; row++) {
            const i = _tableSortedIndices[row];
            const solve = solves[i];
            const sourceDisplayValue = getSolveMainStatsDisplayValue(solve, source);
            const timeStr = formatSolvesTableTimeValue(solve, source, sourceDisplayValue, isMobile);

            const isBestTime = !!sourceContext.newBestFlags[i];
            const isSourceDnf = sourceDisplayValue === Infinity;
            const statCells = configuredColumns.map(({ type }) => {
                const value = rollingStatValues.get(type)?.[i] ?? null;
                const isBestStat = !!rollingStatBestFlags.get(type)?.[i];
                const display = value != null
                    ? (isMobile ? formatTime(value) : truncateTimeDisplay(formatTime(value), 7))
                    : '';
                return `<td class="rolling-stat-cell ${isBestStat ? 'new-best-cell' : ''}" data-stat-type="${type}">${display}</td>`;
            }).join('');
            const phaseCells = Array.from({ length: phaseColumnCount }, (_, phaseIndex) => {
                const value = getSolvePhaseValue(solve, phaseIndex);
                const display = value != null
                    ? (isMobile ? formatTime(value) : truncateTimeDisplay(formatTime(value), 7))
                    : '-';
                const lastPhaseAttr = phaseIndex === phaseColumnCount - 1 ? ' data-last-phase-column="true"' : '';
                return `<td class="phase-split-cell" data-phase-index="${phaseIndex + 1}"${lastPhaseAttr}>${display}</td>`;
            }).join('');

            let indicator = '';
            if (solve.comment) indicator += '*';

            const selectedClass = selectedSolveIds.has(solve.id) ? 'selected-solve' : '';

            html += `<tr data-solve-id="${solve.id}" data-solve-index="${i}" class="${selectedClass}">
      <td class="solve-index-td"><span class="solve-index-content">
          <input type="checkbox" class="solve-index-checkbox" ${selectedClass ? 'checked' : ''} aria-hidden="true" tabindex="-1">
          <span class="solve-index-number">${i + 1}${indicator ? `<span class="solve-index-indicator">${indicator}</span>` : ''}</span>
      </span></td>
	      <td class="solve-time-cell ${isSourceDnf ? 'dnf-time' : ''} ${isBestTime ? 'new-best-cell' : ''}">
        ${timeStr}
      </td>
      ${statCells}
      ${phaseCells}
    </tr>`;
        }

        if (bottomPad > 0) {
            html += `<tr class="solves-table-spacer" style="height:${bottomPad}px"><td colspan="${visibleColumnCount}"></td></tr>`;
        }

        tbody.innerHTML = html;
    }

    renderVisibleRows();

    if (pendingScrollTop != null) {
        tbody.scrollTop = pendingScrollTop;
        renderVisibleRows();
    } else if (pendingViewportJump === 'top') {
        tbody.scrollTop = 0;
        renderVisibleRows();
    } else if (pendingViewportJump === 'bottom') {
        tbody.scrollTop = totalHeight;
        renderVisibleRows();
    }

    // Scroll handler with rAF debounce
    let rafPending = false;
    _tableScrollHandler = () => {
        if (!rafPending) {
            rafPending = true;
            requestAnimationFrame(() => {
                renderVisibleRows();
                rafPending = false;
            });
        }
    };
    tbody.addEventListener('scroll', _tableScrollHandler, { passive: true });

    // Click delegation on tbody for all cell types
    tbody.onclick = (e) => {
        if (_suppressNextSolvesTableClick) {
            _suppressNextSolvesTableClick = false;
            return;
        }

        const td = e.target.closest('td');
        if (!td) return;
        const tr = td.closest('tr');
        if (!tr || !tr.dataset.solveIndex) return;
        const idx = parseInt(tr.dataset.solveIndex);
        const solveId = tr.dataset.solveId;
        const isIndexSelectionClick = td.classList.contains('solve-index-td') || Boolean(e.target.closest('.solve-index-content'));
        const shouldSelectSolve = isIndexSelectionClick || e.shiftKey;

        if (shouldSelectSolve) {
            if (!isSearchActive) openSearchMenuForSelection();

            if (e.shiftKey && selectionAnchorSolveIndex !== -1) {
                const anchorVisualIndex = _tableSortedIndices.indexOf(selectionAnchorSolveIndex);
                const currVisualIndex = _tableSortedIndices.indexOf(idx);
                if (anchorVisualIndex !== -1 && currVisualIndex !== -1) {
                    activeRangeSelectedSolveIds.forEach((id) => selectedSolveIds.delete(id));
                    activeRangeSelectedSolveIds.clear();

                    const start = Math.min(anchorVisualIndex, currVisualIndex);
                    const end = Math.max(anchorVisualIndex, currVisualIndex);
                    for (let i = start; i <= end; i++) {
                        const rowIdx = _tableSortedIndices[i];
                        const rangeSolveId = solves[rowIdx].id;
                        selectedSolveIds.add(rangeSolveId);
                        activeRangeSelectedSolveIds.add(rangeSolveId);
                    }
                    lastSelectedSolveIndex = idx;
                    lastSelectedSolveId = solveId;
                }
            } else {
                activeRangeSelectedSolveIds.clear();
                if (selectedSolveIds.has(solveId)) {
                    selectedSolveIds.delete(solveId);
                } else {
                    selectedSolveIds.add(solveId);
                }
                lastSelectedSolveIndex = idx;
                lastSelectedSolveId = selectedSolveIds.has(solveId) ? solveId : null;
                selectionAnchorSolveIndex = selectedSolveIds.has(solveId) ? idx : -1;
                selectionAnchorSolveId = selectedSolveIds.has(solveId) ? solveId : null;
            }
            updateSearchBulkActionUI();

            // Re-render
            const tbodyInstance = document.getElementById('solves-tbody');
            const scrollBefore = tbodyInstance.scrollTop;
            renderVisibleRows();
            tbodyInstance.scrollTop = scrollBefore;
            return;
        }

        if (td.classList.contains('solve-time-cell')) {
            openStatDetailAtIndex('time', solves, stats, idx, {
                isBest: !!sourceContext.newBestFlags[idx],
                statSource: source,
            });
        } else if (td.dataset.statType) {
            openStatDetailAtIndex(td.dataset.statType, solves, stats, idx, {
                times: sourceTimes,
                statSource: source,
            });
        } else if (td.classList.contains('phase-split-cell')) {
            const phaseIndex = Number(td.dataset.phaseIndex) - 1;
            if (!Number.isInteger(phaseIndex) || phaseIndex < 0) return;
            const statSource = `phase-${phaseIndex + 1}`;
            showSolveDetail(solves[idx], idx, false, {
                detailLabel: getMainStatsSourceLabel(statSource),
                formatSolve: (solve) => formatTime(getSolvePhaseValue(solve, phaseIndex)),
                statSource,
            });
        }
    };
}

// ──── Session Controls ────
function syncSessionActionButtons() {
    const searchLocked = Boolean(isSearchActive);
    const deleteButton = document.getElementById('btn-delete-session');
    if (deleteButton) deleteButton.disabled = searchLocked;
}

function initSessionControls() {
    getSessionSelects().forEach((select) => {
        select.onchange = async (e) => {
            await sessionManager.setActiveSession(e.target.value);
        };
    });

    document.getElementById('btn-new-session').onclick = async () => {
        await sessionManager.createSession();
        refreshSessionList();
    };

    document.getElementById('btn-rename-session').onclick = async () => {
        const session = sessionManager.getActiveSession();
        const name = await customPrompt('', session.name, 50, 'Session name', 'Enter session name...');
        if (name && name.trim()) {
            await sessionManager.renameSession(session.id, name.trim());
            refreshSessionList();
        }
    };

    document.getElementById('btn-delete-session').onclick = async () => {
        if (isSearchActive) return;
        if (await customConfirm('Delete this session and all its solves?')) {
            await sessionManager.deleteSession(sessionManager.getActiveSessionId());
            refreshSessionList();
        }
    };

    syncSessionActionButtons();
}

function initBattleControls() {
    const overlay = getEl('battle-overlay');
    const createOverlay = getEl('battle-create-overlay');
    const createOverlayCloseButton = getEl('battle-create-close');
    const createOverlayConfirmButton = getEl('battle-create-confirm');
    const graphOverlay = getEl('graph-overlay');
    const closeButton = getEl('battle-close');
    const roomButton = getEl('battle-room-action');
    const settingsOpenButton = getEl('btn-open-online-battle');
    const previewPanel = getEl('battle-preview-panel');
    const roomLaunchButton = getEl('btn-battle-room-launch');
    const graphButton = getEl('btn-battle-graph');
    const graphFullscreenButton = getEl('btn-graph-fullscreen');
    const nicknameInput = getEl('battle-nickname-input');
    const roomInput = getEl('battle-room-input');
    const copyLinkButton = getEl('battle-copy-link');
    const createScrambleTypeSelect = getEl('battle-create-scramble-type');

    initBattleTableColumnVisibility();

    SCRAMBLE_TYPE_OPTIONS.forEach((option) => {
        const optionEl = document.createElement('option');
        optionEl.value = option.id;
        optionEl.textContent = option.menuLabel;
        createScrambleTypeSelect?.append(optionEl);
    });

    const executeBattleJoin = async ({ roomProbe = null, scrambleTypeOverride = null } = {}) => {
        const nickname = nicknameInput?.value || '';
        const roomId = roomInput?.value || '';
        const scrambleType = scrambleTypeOverride || roomProbe?.roomInfo?.scrambleType || getBattleSelectedType();
        beginBattleMode(scrambleType);
        const initialScramble = roomProbe?.exists
            ? roomProbe.roomInfo?.currentScramble
            : await generateScrambleForType(scrambleType, { ignoreCaseSelection: true });
        await battleManager.joinRoom({
            nickname,
            roomId,
            scrambleType,
            initialScramble,
        });
        battlePendingCreateRoomId = '';
        closeBattleCreateOverlay();
        syncBattleScrambleType(battleManager.getScrambleType());
        void loadNewScramble();
    };

    settingsOpenButton?.addEventListener('click', () => {
        closeSettingsPanel({ isSwitching: true });
        openBattleOverlay();
    });

    closeButton?.addEventListener('click', () => {
        closeBattleOverlay();
    });

    overlay?.addEventListener('click', (event) => {
        if (event.target !== overlay) return;
        closeBattleOverlay();
    });

    createOverlayCloseButton?.addEventListener('click', () => {
        closeBattleCreateOverlay();
    });

    createOverlay?.addEventListener('click', (event) => {
        if (event.target !== createOverlay) return;
        closeBattleCreateOverlay();
    });

    graphOverlay?.addEventListener('click', (event) => {
        if (event.target !== graphOverlay) return;
        closeGraphOverlay();
    });

    previewPanel?.addEventListener('click', () => {
        if (!battleManager.isJoined()) return;
        previewPanel.blur();
        openBattleOverlay();
    });

    roomLaunchButton?.addEventListener('click', () => {
        if (!battleManager.isJoined()) return;
        hideShortcutTooltip();
        roomLaunchButton.blur();
        openBattleOverlay();
    });

    graphButton?.addEventListener('click', () => {
        if (battleGraphModalOpen) {
            closeGraphOverlay();
            graphButton.blur();
            return;
        }

        if (shouldUseBattleGraphOverlayAction()) {
            openGraphOverlay();
            graphButton.blur();
            return;
        }

        if (selectRightPanelSecondary(RIGHT_PANEL_SECONDARY_GRAPH)) {
            graphButton.blur();
        }
    });

    graphFullscreenButton?.addEventListener('click', () => {
        if (battleGraphModalOpen) {
            closeGraphOverlay();
        } else {
            openGraphOverlay({ persistWithoutBattleAction: true });
        }
        graphFullscreenButton.blur();
    });

    copyLinkButton?.addEventListener('click', () => {
        void copyBattleRoomLink(copyLinkButton);
    });

    roomInput?.addEventListener('input', () => {
        battlePendingCreateRoomId = '';
        closeBattleCreateOverlay();
        renderBattleUi();
    });

    roomButton?.addEventListener('click', async () => {
        if (battleManager.isJoined()) {
            battlePendingCreateRoomId = '';
            await battleManager.leaveRoom();
            return;
        }

        const nickname = getEl('battle-nickname-input')?.value || '';
        const roomId = roomInput?.value || '';
        const normalizedRoomId = normalizeBattleRoomId(roomId);

        if (!nickname.trim()) {
            renderBattleUi({
                ...battleManager.getState(),
                connectionState: 'error',
                connectionMessage: 'Nickname is required.',
            });
            return;
        }
        if (!BATTLE_ROOM_ID_PATTERN.test(roomId.trim())) {
            renderBattleUi({
                ...battleManager.getState(),
                connectionState: 'error',
                connectionMessage: 'Room name must be 3-32 characters using letters, numbers, "_" or "-".',
            });
            return;
        }

        try {
            const roomProbe = await battleManager.inspectRoom(roomId);
            if (!roomProbe.exists && battlePendingCreateRoomId !== normalizedRoomId) {
                battlePendingCreateRoomId = normalizedRoomId;
                createScrambleTypeSelect && (createScrambleTypeSelect.value = getSelectedScrambleType());
                openBattleCreateOverlay();
                return;
            }

            await executeBattleJoin({ roomProbe });
        } catch (error) {
            if (!battleManager.isJoined()) {
                await restoreAfterBattle();
            }
            battlePendingCreateRoomId = '';
            renderBattleUi({
                ...battleManager.getState(),
                connectionState: 'error',
                connectionMessage: error instanceof Error ? error.message : 'Unable to join the battle room.',
            });
        }
    });

    createOverlayConfirmButton?.addEventListener('click', async () => {
        const roomId = roomInput?.value || '';
        const nickname = nicknameInput?.value || '';
        const normalizedRoomId = normalizeBattleRoomId(roomId);

        if (!nickname.trim() || !BATTLE_ROOM_ID_PATTERN.test(roomId.trim()) || battlePendingCreateRoomId !== normalizedRoomId) {
            closeBattleCreateOverlay();
            renderBattleUi({
                ...battleManager.getState(),
                connectionState: 'error',
                connectionMessage: 'Room details changed. Check the nickname and room, then try again.',
            });
            return;
        }

        createOverlayConfirmButton.disabled = true;
        createScrambleTypeSelect && (createScrambleTypeSelect.disabled = true);
        try {
            await executeBattleJoin({
                roomProbe: { exists: false, roomInfo: null },
                scrambleTypeOverride: getBattleSelectedType(),
            });
        } catch (error) {
            if (!battleManager.isJoined()) {
                await restoreAfterBattle();
            }
            renderBattleUi({
                ...battleManager.getState(),
                connectionState: 'error',
                connectionMessage: error instanceof Error ? error.message : 'Unable to create the battle room.',
            });
        } finally {
            createOverlayConfirmButton.disabled = false;
            createScrambleTypeSelect && (createScrambleTypeSelect.disabled = false);
        }
    });

    battleManager.on('stateChange', (state) => {
        renderBattleUi(state);
        updateManualTimeEntryUI();
        const wasBattleActive = document.body.classList.contains('battle-active');
        document.body.classList.toggle('battle-active', state.joined);
        if (state.joined) {
            battlePendingCreateRoomId = '';
            closeBattleCreateOverlay();
            if (state.connectionState === 'connected') {
                void battleManager.handleTimerStateChange(timer.getState());
                if (state.pendingSolveUpload) {
                    void flushPendingBattleSolveUpload();
                }
            }
            syncBattleScrambleType(state.scrambleType || getSelectedScrambleType());
            syncBattleScrambleDisplay(state);
            if (!state.pendingSolveUpload) {
                void finalizeDeferredBattleSolveUiRefresh();
            }
        } else if (wasBattleActive) {
            void restoreAfterBattle();
            void finalizeDeferredBattleSolveUiRefresh();
        }
        syncCameraBackgroundTimerPlacement();
    });

    battleManager.on('scrambleChange', ({ scramble, scrambleType }) => {
        syncBattleScrambleType(scrambleType || battleManager.getScrambleType());
        applyBattleScramble(scramble);
    });

    battleManager.on('scrambleTypeChange', ({ scrambleType }) => {
        syncBattleScrambleType(scrambleType || battleManager.getScrambleType());
    });

    timer.on('startBlocked', (reason) => {
        if (!battleManager.isJoined()) return;
        const state = battleManager.getState();
        renderBattleUi({
            ...state,
            connectionState: 'error',
            connectionMessage: String(reason || 'Battle start blocked.'),
        });
    });

    document.addEventListener('keydown', (event) => {
        if (event.code !== 'Escape') return;
        if (createOverlay?.classList.contains('active')) {
            event.preventDefault();
            event.stopImmediatePropagation();
            closeBattleCreateOverlay();
            return;
        }
        if (battleGraphModalOpen) {
            event.preventDefault();
            event.stopImmediatePropagation();
            closeGraphOverlay();
            return;
        }
        if (overlay?.classList.contains('active')) {
            event.preventDefault();
            event.stopImmediatePropagation();
            closeBattleOverlay();
        }
    });

    syncBattleAuxButtons();
    renderBattleUi();
    applyBattleRoomLinkFromUrl();
    window.addEventListener('hashchange', () => {
        applyBattleRoomLinkFromUrl();
    });
}

function initScrambleGeneratorControls() {
    scrambleGeneratorOverlayEl = getEl('scramble-generator-overlay');
    const settingsOpenButton = getEl('btn-open-scramble-generator');
    const closeButton = getEl('scramble-generator-close');
    const typeSelect = getEl('scramble-generator-type');
    const amountInput = getEl('scramble-generator-amount');
    const prefixSelect = getEl('scramble-generator-prefix');
    const caseOptionEl = getEl('scramble-generator-case-option');
    const caseOptionCountEl = getEl('scramble-generator-case-option-count');
    const useSelectedCasesInput = getEl('scramble-generator-use-selected-cases');
    const statusEl = getEl('scramble-generator-status');
    const outputEl = getEl('scramble-generator-output');
    const generateButton = getEl('scramble-generator-generate');
    const copyButton = getEl('scramble-generator-copy');
    const downloadButton = getEl('scramble-generator-download');

    if (!scrambleGeneratorOverlayEl || !settingsOpenButton || !closeButton || !typeSelect || !amountInput || !prefixSelect
        || !caseOptionEl || !caseOptionCountEl || !useSelectedCasesInput
        || !statusEl || !outputEl || !generateButton || !copyButton || !downloadButton) {
        return;
    }

    SCRAMBLE_TYPE_OPTIONS.forEach((option) => {
        const optionEl = document.createElement('option');
        optionEl.value = option.id;
        optionEl.textContent = option.menuLabel;
        typeSelect.append(optionEl);
    });

    const setStatus = (message, { isError = false } = {}) => {
        statusEl.textContent = message;
        statusEl.classList.toggle('is-error', isError);
    };

    const getCaseSelectionDetails = (type = typeSelect.value) => {
        const trainerId = SCRAMBLE_TYPE_TRAINERS[type];
        const config = CASE_TRAINER_CONFIGS[trainerId];
        return config ? { selectedCount: config.getSelection().length, totalCount: config.caseIds.length } : null;
    };

    const syncCaseOption = () => {
        const details = getCaseSelectionDetails();
        const hasCaseSubset = details && details.selectedCount < details.totalCount;
        caseOptionEl.hidden = !hasCaseSubset;
        if (!hasCaseSubset) {
            useSelectedCasesInput.checked = false;
            return;
        }
        caseOptionCountEl.textContent = `${details.selectedCount} of ${details.totalCount} cases selected`;
    };

    const syncStatusFromOutput = () => {
        if (!scrambleGeneratorScrambles.length) {
            setStatus(getScrambleGeneratorIdleStatusText());
            return;
        }

        const typeLabel = getScrambleGeneratorTypeLabel(scrambleGeneratorGeneratedType || typeSelect.value);
        const count = scrambleGeneratorScrambles.length;
        const caseSelectionText = Number.isInteger(scrambleGeneratorGeneratedCaseSelectionCount)
            ? ` from ${scrambleGeneratorGeneratedCaseSelectionCount} selected case${scrambleGeneratorGeneratedCaseSelectionCount === 1 ? '' : 's'}`
            : '';
        setStatus(`Generated ${count} ${typeLabel} scramble${count === 1 ? '' : 's'}${caseSelectionText}.`);
    };

    const setActionFeedback = (button, label) => {
        if (!button) return;

        const originalLabel = button.dataset.originalLabel || button.textContent;
        if (!button.dataset.originalLabel) {
            button.dataset.originalLabel = originalLabel;
        }

        button.textContent = label;
        window.clearTimeout(button._feedbackTimeout);
        button._feedbackTimeout = window.setTimeout(() => {
            button.textContent = button.dataset.originalLabel || originalLabel;
        }, 1200);
    };

    const syncOutputText = () => {
        scrambleGeneratorOutputText = buildScrambleGeneratorOutput(scrambleGeneratorScrambles, prefixSelect.value);
        outputEl.value = scrambleGeneratorOutputText;
        outputEl.scrollTop = 0;
    };

    const syncActionState = () => {
        const isGenerating = Boolean(scrambleGeneratorAbortController);
        const hasValidAmount = parseScrambleGeneratorAmount(amountInput.value) > 0;
        const hasOutput = Boolean(scrambleGeneratorOutputText);

        typeSelect.disabled = isGenerating;
        amountInput.disabled = isGenerating;
        prefixSelect.disabled = isGenerating;
        useSelectedCasesInput.disabled = isGenerating;

        generateButton.disabled = isGenerating || !hasValidAmount || !typeSelect.value;
        generateButton.textContent = isGenerating ? 'Generating...' : 'Generate';
        copyButton.disabled = isGenerating || !hasOutput;
        downloadButton.disabled = isGenerating || !hasOutput;
    };

    const syncOpenState = () => {
        if (!typeSelect.value) {
            typeSelect.value = getSelectedScrambleType();
        }
        if (!amountInput.value) {
            amountInput.value = String(SCRAMBLE_GENERATOR_DEFAULT_AMOUNT);
        }
        amountInput.value = sanitizeScrambleGeneratorAmountValue(amountInput.value);
        if (!prefixSelect.value) {
            prefixSelect.value = 'number-dot';
        }
        useSelectedCasesInput.checked = false;
        syncCaseOption();

        if (scrambleGeneratorScrambles.length) {
            syncOutputText();
            syncStatusFromOutput();
        } else {
            outputEl.value = '';
            setStatus(getScrambleGeneratorIdleStatusText());
        }

        syncActionState();
    };

    settingsOpenButton.addEventListener('click', () => {
        closeSettingsPanel({ isSwitching: true });
        if (!openScrambleGeneratorOverlay({ isSwitching: true })) return;
        syncOpenState();
        window.requestAnimationFrame(() => {
            amountInput.focus();
            amountInput.select();
        });
        settingsOpenButton.blur();
    });

    closeButton.addEventListener('click', () => {
        closeScrambleGeneratorOverlay();
    });

    scrambleGeneratorOverlayEl.addEventListener('click', (event) => {
        if (event.target !== scrambleGeneratorOverlayEl) return;
        closeScrambleGeneratorOverlay();
    });

    amountInput.addEventListener('input', () => {
        const sanitized = sanitizeScrambleGeneratorAmountValue(amountInput.value);
        if (amountInput.value !== sanitized) {
            amountInput.value = sanitized;
        }
        syncActionState();
    });

    amountInput.addEventListener('blur', () => {
        const amount = parseScrambleGeneratorAmount(amountInput.value);
        amountInput.value = amount > 0 ? String(amount) : '';
        syncActionState();
    });

    amountInput.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        generateButton.click();
    });

    typeSelect.addEventListener('change', () => {
        syncCaseOption();
        syncActionState();
    });

    prefixSelect.addEventListener('change', () => {
        if (scrambleGeneratorScrambles.length) {
            syncOutputText();
        }
        syncActionState();
    });

    generateButton.addEventListener('click', async () => {
        const amount = parseScrambleGeneratorAmount(amountInput.value);
        if (amount < 1 || amount > SCRAMBLE_GENERATOR_MAX_AMOUNT) {
            setStatus(`Enter an amount from 1 to ${SCRAMBLE_GENERATOR_MAX_AMOUNT}.`, { isError: true });
            amountInput.focus();
            amountInput.select();
            syncActionState();
            return;
        }

        const type = typeSelect.value || getSelectedScrambleType();
        const caseSelectionDetails = getCaseSelectionDetails(type);
        const useCaseSelection = Boolean(caseSelectionDetails
            && caseSelectionDetails.selectedCount < caseSelectionDetails.totalCount
            && useSelectedCasesInput.checked);
        const selectedCaseCount = useCaseSelection ? caseSelectionDetails.selectedCount : null;
        cancelScrambleGeneratorRequest();
        scrambleGeneratorAbortController = new AbortController();
        const abortController = scrambleGeneratorAbortController;
        const requestId = scrambleGeneratorRequestId;

        syncActionState();
        setStatus(`Generating 0 / ${amount} scramble${amount === 1 ? '' : 's'}...`);
        await waitForNextPaint();

        try {
            const scrambles = await generateScrambleBatchForType(type, amount, {
                signal: abortController.signal,
                useCaseSelection,
                onProgress: ({ completed, total }) => {
                    if (requestId !== scrambleGeneratorRequestId) return;
                    setStatus(`Generating ${completed} / ${total} scramble${total === 1 ? '' : 's'}...`);
                },
            });

            if (requestId !== scrambleGeneratorRequestId) return;

            scrambleGeneratorScrambles = scrambles;
            scrambleGeneratorGeneratedType = type;
            scrambleGeneratorGeneratedCaseSelectionCount = selectedCaseCount;
            syncOutputText();
            syncStatusFromOutput();
        } catch (error) {
            if (requestId !== scrambleGeneratorRequestId) return;
            if (error?.name === 'AbortError') {
                syncStatusFromOutput();
                return;
            }

            console.error('Could not generate scramble list:', error);
            setStatus('Could not generate scrambles. Please try again.', { isError: true });
        } finally {
            if (requestId !== scrambleGeneratorRequestId) return;
            scrambleGeneratorAbortController = null;
            syncActionState();
        }
    });

    copyButton.addEventListener('click', async () => {
        if (!scrambleGeneratorOutputText) return;

        try {
            if (!navigator.clipboard?.writeText) throw new Error('Clipboard copy unavailable.');
            await navigator.clipboard.writeText(scrambleGeneratorOutputText);
            setActionFeedback(copyButton, 'Copied');
        } catch {
            await customPrompt(
                'Clipboard copy was blocked. Copy the generated scramble list below.',
                scrambleGeneratorOutputText,
                Math.max(scrambleGeneratorOutputText.length, 1000),
                'Copy Scramble List',
            );
        }
    });

    downloadButton.addEventListener('click', () => {
        if (!scrambleGeneratorOutputText) return;

        const count = scrambleGeneratorScrambles.length;
        const blob = new Blob([scrambleGeneratorOutputText], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = buildScrambleGeneratorDownloadFilename(scrambleGeneratorGeneratedType || typeSelect.value, count);
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        URL.revokeObjectURL(url);
        setActionFeedback(downloadButton, 'Downloaded');
    });

    document.addEventListener('keydown', (event) => {
        if (event.code !== 'Escape' || !isScrambleGeneratorOpen()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        closeScrambleGeneratorOverlay();
    });
}

function initChangelogControls() {
    changelogOverlayEl = getEl('changelog-overlay');
    const openButtons = Array.from(document.querySelectorAll('[data-open-changelog]'));
    const closeButton = getEl('changelog-close');

    if (!changelogOverlayEl || !openButtons.length || !closeButton) {
        return;
    }

    openButtons.forEach((button) => {
        button.addEventListener('click', () => {
            closeSettingsPanel({ isSwitching: true });
            openChangelogOverlay({ isSwitching: true });
            button.blur();
        });
    });

    closeButton.addEventListener('click', () => {
        closeChangelogOverlay();
    });

    changelogOverlayEl.addEventListener('click', (event) => {
        if (event.target !== changelogOverlayEl) return;
        closeChangelogOverlay();
    });

    document.addEventListener('keydown', (event) => {
        if (event.code !== 'Escape' || !isChangelogOpen()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        closeChangelogOverlay();
    });

    renderChangelogEntries();
    syncChangelogUnreadUI();
}

function refreshSessionList() {
    const sessions = sessionManager.getSessions();
    const activeId = sessionManager.getActiveSessionId();
    const optionsMarkup = sessions.map(s =>
        `<option value="${s.id}" ${s.id === activeId ? 'selected' : ''}>${s.name} (${s.solveCount})</option>`
    ).join('');

    getSessionSelects().forEach((select) => {
        select.innerHTML = optionsMarkup;
        select.value = activeId;
    });

    syncCustomSelectMenu('session-select');
    syncCustomSelectMenu('mobile-session-select');
    syncSearchBulkMoveOptions();
}

function onSessionChanged() {
    _pendingSolvesTableViewportReset = true;
    refreshSessionList();
    rebuildStatsCache();
    refreshUI();
    if (battleManager.isJoined()) {
        const scramble = battleManager.isWaitingForOthers()
            ? ''
            : battleManager.getCurrentScramble();
        if (scramble) {
            updateScrambleUI(scramble);
        } else {
            void loadNewScramble();
        }
        return;
    }
    void syncScrambleTypeWithActiveSession({ loadScramble: true }).then((didChange) => {
        if (didChange) return;

        const scramble = getCurrentScramble();
        if (scramble) {
            renderScramblePreviewDisplays(scramble);
        }
    });
}

// ──── Filter Controls ────
function initFilterControls() {
    const filterSelect = document.getElementById('stats-filter-select');
    const customInput = document.getElementById('custom-filter-input');
    if (!filterSelect || !customInput) return;

    const syncCustomInputVisibility = ({ focus = false } = {}) => {
        const isCustom = filterSelect.value === 'custom';

        if (!isCustom && document.activeElement === customInput) {
            customInput.blur();
        }

        customInput.style.display = isCustom ? 'block' : 'none';
        customInput.hidden = !isCustom;
        customInput.disabled = !isCustom;
        customInput.setAttribute('aria-hidden', String(!isCustom));

        if (!isCustom || !focus) return;

        window.requestAnimationFrame(() => {
            if (filterSelect.value !== 'custom') return;
            customInput.focus({ preventScroll: true });
            if (typeof customInput.setSelectionRange === 'function') {
                const len = customInput.value.length;
                customInput.setSelectionRange(len, len);
            }
        });
    };

    const syncFilterControlsFromSettings = () => {
        const isEditingCustomInput = document.activeElement === customInput;
        const nextCustomFilterDuration = settings.get('customFilterDuration');
        filterSelect.value = settings.get('statsFilter');
        if (!isEditingCustomInput || customInput.value !== nextCustomFilterDuration) {
            customInput.value = nextCustomFilterDuration;
        }
        syncCustomInputVisibility();
        syncCustomSelectMenu('stats-filter-select');
    };

    const commitCustomFilterDuration = () => {
        const nextValue = customInput.value.trim();
        if (filterSelect.value !== 'custom') {
            filterSelect.value = 'custom';
            settings.set('statsFilter', 'custom');
        }
        settings.set('customFilterDuration', nextValue);
    };

    syncFilterControlsFromSettings();

    filterSelect.onchange = () => {
        settings.set('statsFilter', filterSelect.value);
        syncCustomInputVisibility({ focus: filterSelect.value === 'custom' });
    };

    customInput.addEventListener('input', commitCustomFilterDuration);
    customInput.addEventListener('blur', commitCustomFilterDuration);
    customInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            commitCustomFilterDuration();
            customInput.blur();
            return;
        }

        if (event.key === 'Escape') {
            event.preventDefault();
            customInput.value = settings.get('customFilterDuration');
            customInput.blur();
        }
    });

    settings.on('change', (key) => {
        if (key !== 'statsFilter' && key !== 'customFilterDuration') return;
        syncFilterControlsFromSettings();
    });
}

function syncSearchMenuVisibility({ focusInput = false } = {}) {
    const summaryEl = document.getElementById('stats-summary');
    const searchMenuEl = document.getElementById('stats-search-menu');
    const sessionInfoEl = document.getElementById('session-info');
    if (!summaryEl || !searchMenuEl || !sessionInfoEl) return;

    syncSessionActionButtons();

    if (isSearchActive) {
        summaryEl.hidden = true;
        summaryEl.style.display = 'none';
        sessionInfoEl.hidden = true;
        sessionInfoEl.style.display = 'none';
        searchMenuEl.hidden = false;
        searchMenuEl.style.display = 'flex';
        syncSearchBulkMoveOptions();
        updateBulkActionProgressUI();
        updateSearchBulkActionUI();
        if (focusInput) {
            window.requestAnimationFrame(() => {
                document.getElementById('stats-search-input')?.focus();
            });
        }
    } else {
        summaryEl.hidden = false;
        summaryEl.style.display = '';
        sessionInfoEl.hidden = false;
        sessionInfoEl.style.display = '';
        searchMenuEl.hidden = true;
        searchMenuEl.style.display = 'none';
    }

    syncSessionInfoPlacement();
    syncSolvesTableHeader(getConfiguredSolvesTableStatTokens());
}

function clearSearchFilters({ clearSelection = false } = {}) {
    const searchInput = document.getElementById('stats-search-input');
    const indexMin = document.getElementById('search-filter-index-min');
    const indexMax = document.getElementById('search-filter-index-max');
    const timeMin = document.getElementById('search-filter-time-min');
    const timeMax = document.getElementById('search-filter-time-max');

    if (searchInput) searchInput.value = '';
    if (indexMin) indexMin.value = '';
    if (indexMax) indexMax.value = '';
    if (timeMin) timeMin.value = '';
    if (timeMax) timeMax.value = '';

    searchFilters = {
        text: '',
        indexMin: '',
        indexMax: '',
        timeMin: '',
        timeMax: '',
    };

    if (!clearSelection) return;

    clearSelectedSolveState();
}

function clearSelectedSolveState() {
    selectedSolveIds.clear();
    lastSelectedSolveIndex = -1;
    lastSelectedSolveId = null;
    selectionAnchorSolveIndex = -1;
    selectionAnchorSolveId = null;
    activeRangeSelectedSolveIds.clear();
}

function openSearchMenuForSelection() {
    if (isSearchActive) return;
    clearSearchFilters();
    toggleSearchMenu(true);
}

function selectSolveIndices(indices, solves = _tableSolves || sessionManager.getFilteredSolves()) {
    clearSelectedSolveState();

    indices.forEach((index) => {
        const solveId = solves[index]?.id;
        if (solveId) selectedSolveIds.add(solveId);
    });

    if (indices.length === 0) return;

    const newestSelectedIndex = indices[0];
    const newestSelectedSolveId = solves[newestSelectedIndex]?.id || null;
    lastSelectedSolveIndex = newestSelectedIndex;
    lastSelectedSolveId = newestSelectedSolveId;
    selectionAnchorSolveIndex = newestSelectedIndex;
    selectionAnchorSolveId = newestSelectedSolveId;
}

function selectAllCurrentTableSolves() {
    if (bulkActionProgressState.active) return;

    if (!isSearchActive) {
        openSearchMenuForSelection();
    }

    const solves = Array.isArray(_tableSolves) ? _tableSolves : sessionManager.getFilteredSolves();
    const indices = Array.isArray(_tableSortedIndices) ? _tableSortedIndices : [];
    selectSolveIndices(indices, solves);
    updateSearchBulkActionUI();
    refreshUI();
}

function toggleSearchMenu(forceActive) {
    const nextActive = typeof forceActive === 'boolean' ? forceActive : !isSearchActive;
    if (bulkActionProgressState.active && !nextActive) {
        syncSearchMenuVisibility({ focusInput: isSearchActive });
        return;
    }
    if (isSearchActive === nextActive) {
        syncSearchMenuVisibility({ focusInput: nextActive });
        return;
    }

    isSearchActive = nextActive;

    if (!isSearchActive) {
        clearSelectedSolveState();
        currentSortCol = null;
        currentSortDir = null;
    }

    syncSearchMenuVisibility({ focusInput: isSearchActive });
    refreshUI();
}

function updateSearchBulkActionUI() {
    const countEl = document.getElementById('search-selected-count');
    const moveSelect = document.getElementById('search-bulk-move-select');
    const moveBtn = document.getElementById('btn-search-bulk-move');
    const deleteBtn = document.getElementById('btn-search-bulk-delete');
    const selectAllBtn = document.getElementById('btn-search-select-all');
    const clearFiltersBtn = document.getElementById('btn-search-clear-filters');
    const matchCount = Array.isArray(_tableSortedIndices) ? _tableSortedIndices.length : 0;
    const activeSessionId = sessionManager.getActiveSessionId();
    const hasMoveTargets = sessionManager.getSessions().some((session) => session.id !== activeSessionId);
    const bulkActionActive = bulkActionProgressState.active;

    if (countEl) {
        if (isSearchActive) {
            countEl.textContent = `${selectedSolveIds.size} selected, ${matchCount} matches`;
        } else {
            countEl.textContent = `${selectedSolveIds.size} selected`;
        }
    }

    const hasSelection = selectedSolveIds.size > 0;
    if (moveSelect instanceof HTMLSelectElement) {
        moveSelect.disabled = bulkActionActive || !hasSelection || !hasMoveTargets;
        syncCustomSelectMenu('search-bulk-move-select');
    }
    if (moveBtn) moveBtn.disabled = bulkActionActive || !hasSelection || !hasMoveTargets;
    if (deleteBtn) deleteBtn.disabled = bulkActionActive || !hasSelection;
    if (selectAllBtn) selectAllBtn.disabled = bulkActionActive;
    if (clearFiltersBtn) clearFiltersBtn.disabled = bulkActionActive;
}

function syncSearchBulkMoveOptions() {
    const moveSelect = document.getElementById('search-bulk-move-select');
    if (!(moveSelect instanceof HTMLSelectElement)) return;

    const activeId = sessionManager.getActiveSessionId();
    const sessions = sessionManager.getSessions().filter((session) => session.id !== activeId);
    const previousValue = moveSelect.value;

    moveSelect.innerHTML = '<option value="" hidden disabled>Move to...</option>';
    sessions.forEach((session) => {
        const opt = document.createElement('option');
        opt.value = session.id;
        opt.textContent = `${session.name} (${session.solveCount})`;
        moveSelect.appendChild(opt);
    });

    moveSelect.value = sessions.some((session) => session.id === previousValue) ? previousValue : '';
    syncCustomSelectMenu('search-bulk-move-select');
}

async function deleteSelectedSolves() {
    if (selectedSolveIds.size === 0) return false;
    if (bulkActionProgressState.active) return true;

    if (!(await customConfirm(`Delete ${selectedSolveIds.size} selected solves?`))) return true;
    if (bulkActionProgressState.active || selectedSolveIds.size === 0) return true;

    const solveIds = Array.from(selectedSolveIds);
    let progressShown = false;
    let latestSnapshot = {
        visible: true,
        active: true,
        status: 'running',
        action: 'delete',
        phase: 'writing',
        percent: 10,
        selectedCount: solveIds.length,
        completed: 0,
        total: solveIds.length,
        targetSessionName: '',
    };
    setBulkActionProgressState({ ...latestSnapshot, visible: false });
    const showProgressTimer = window.setTimeout(() => {
        progressShown = true;
        setBulkActionProgressState(latestSnapshot);
    }, 140);
    window._isBulkAction = true;

    try {
        const deletedCount = await sessionManager.bulkDeleteSolves(solveIds, {
            onProgress: (snapshot) => {
                latestSnapshot = {
                    visible: true,
                    active: snapshot.phase !== 'complete',
                    status: snapshot.phase === 'complete' ? 'complete' : 'running',
                    action: snapshot.action,
                    phase: snapshot.phase,
                    percent: snapshot.percent,
                    selectedCount: snapshot.selectedCount,
                    completed: snapshot.completed,
                    total: snapshot.total,
                    targetSessionName: snapshot.targetSessionName || '',
                };
                if (progressShown) {
                    setBulkActionProgressState(latestSnapshot);
                }
            },
        });

        window.clearTimeout(showProgressTimer);
        setBulkActionProgressState({
            visible: progressShown,
            active: false,
            status: 'complete',
            action: 'delete',
            phase: 'complete',
            percent: 100,
            selectedCount: deletedCount,
            completed: deletedCount,
            total: deletedCount,
            targetSessionName: '',
        });
    } catch (error) {
        window.clearTimeout(showProgressTimer);
        setBulkActionProgressState({
            visible: true,
            active: false,
            status: 'error',
            action: 'delete',
            phase: 'complete',
            percent: 100,
            selectedCount: solveIds.length,
            completed: 0,
            total: solveIds.length,
            targetSessionName: '',
        });
        hideBulkActionProgress({ delayMs: 2200 });
        console.error('Bulk delete failed:', error);
        return true;
    } finally {
        window.clearTimeout(showProgressTimer);
        window._isBulkAction = false;
    }

    clearSelectedSolveState();
    updateSearchBulkActionUI();
    rebuildStatsCache();
    refreshUI();
    if (progressShown) {
        hideBulkActionProgress({ delayMs: 900 });
    }
    return true;
}

function initSearchMenu() {
    const searchInput = document.getElementById('stats-search-input');
    const indexMin = document.getElementById('search-filter-index-min');
    const indexMax = document.getElementById('search-filter-index-max');
    const timeMin = document.getElementById('search-filter-time-min');
    const timeMax = document.getElementById('search-filter-time-max');

    let debounceTimer;
    const triggerSearchUpdate = () => {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
            searchFilters = {
                text: searchInput?.value || '',
                indexMin: indexMin?.value || '',
                indexMax: indexMax?.value || '',
                timeMin: timeMin?.value || '',
                timeMax: timeMax?.value || ''
            };
            refreshUI();
        }, 150);
    };

    [searchInput, indexMin, indexMax, timeMin, timeMax].forEach(input => {
        if (!input) return;
        input.addEventListener('input', triggerSearchUpdate);
    });

    const selectAllBtn = document.getElementById('btn-search-select-all');
    if (selectAllBtn) {
        selectAllBtn.onclick = () => {
            if (bulkActionProgressState.active) return;
            const solves = sessionManager.getFilteredSolves();
            const allMatchesSelected = _tableSortedIndices.length > 0
                && _tableSortedIndices.every((idx) => selectedSolveIds.has(solves[idx].id));
            if (allMatchesSelected) {
                _tableSortedIndices.forEach((idx) => {
                    selectedSolveIds.delete(solves[idx].id);
                });
                activeRangeSelectedSolveIds.clear();
                if (selectedSolveIds.size === 0) {
                    lastSelectedSolveIndex = -1;
                    lastSelectedSolveId = null;
                    selectionAnchorSolveIndex = -1;
                    selectionAnchorSolveId = null;
                }
            } else {
                _tableSortedIndices.forEach(idx => {
                    selectedSolveIds.add(solves[idx].id);
                });
                activeRangeSelectedSolveIds.clear();
                if (_tableSortedIndices.length > 0) {
                    const newestSelectedIndex = _tableSortedIndices[0];
                    lastSelectedSolveIndex = newestSelectedIndex;
                    lastSelectedSolveId = solves[newestSelectedIndex]?.id || null;
                    if (selectionAnchorSolveIndex === -1) {
                        selectionAnchorSolveIndex = newestSelectedIndex;
                        selectionAnchorSolveId = solves[newestSelectedIndex]?.id || null;
                    }
                }
            }
            updateSearchBulkActionUI();
            _lastTableParams = null; // force re-render
            refreshUI();
        };
    }

    const clearFiltersBtn = document.getElementById('btn-search-clear-filters');
    if (clearFiltersBtn) {
        clearFiltersBtn.onclick = () => {
            if (bulkActionProgressState.active) return;
            clearSearchFilters({ clearSelection: true });
            refreshUI();
        };
    }

    const deleteBtn = document.getElementById('btn-search-bulk-delete');
    if (deleteBtn) {
        deleteBtn.onclick = async () => {
            await deleteSelectedSolves();
        };
    }

    // Bulk move setup
    const moveSelect = document.getElementById('search-bulk-move-select');

    if (moveSelect) {
        syncSearchBulkMoveOptions();

        moveSelect.onchange = async () => {
            const targetSessionId = moveSelect.value;
            if (bulkActionProgressState.active || !targetSessionId || selectedSolveIds.size === 0) return;
            moveSelect.value = ''; // Reset
            syncCustomSelectMenu('search-bulk-move-select');

            const solveIds = Array.from(selectedSolveIds);
            const targetSessionName = sessionManager.getSessions().find((session) => session.id === targetSessionId)?.name || '';
            let progressShown = false;
            let latestSnapshot = {
                visible: true,
                active: true,
                status: 'running',
                action: 'move',
                phase: 'writing',
                percent: 10,
                selectedCount: solveIds.length,
                completed: 0,
                total: solveIds.length,
                targetSessionName,
            };
            setBulkActionProgressState({ ...latestSnapshot, visible: false });
            const showProgressTimer = window.setTimeout(() => {
                progressShown = true;
                setBulkActionProgressState(latestSnapshot);
            }, 140);
            window._isBulkAction = true;

            try {
                const movedCount = await sessionManager.bulkMoveSolves(solveIds, targetSessionId, {
                    onProgress: (snapshot) => {
                        latestSnapshot = {
                            visible: true,
                            active: snapshot.phase !== 'complete',
                            status: snapshot.phase === 'complete' ? 'complete' : 'running',
                            action: snapshot.action,
                            phase: snapshot.phase,
                            percent: snapshot.percent,
                            selectedCount: snapshot.selectedCount,
                            completed: snapshot.completed,
                            total: snapshot.total,
                            targetSessionName: snapshot.targetSessionName || targetSessionName,
                        };
                        if (progressShown) {
                            setBulkActionProgressState(latestSnapshot);
                        }
                    },
                });

                window.clearTimeout(showProgressTimer);
                setBulkActionProgressState({
                    visible: progressShown,
                    active: false,
                    status: 'complete',
                    action: 'move',
                    phase: 'complete',
                    percent: 100,
                    selectedCount: movedCount,
                    completed: movedCount,
                    total: movedCount,
                    targetSessionName,
                });
            } catch (error) {
                window.clearTimeout(showProgressTimer);
                setBulkActionProgressState({
                    visible: true,
                    active: false,
                    status: 'error',
                    action: 'move',
                    phase: 'complete',
                    percent: 100,
                    selectedCount: solveIds.length,
                    completed: 0,
                    total: solveIds.length,
                    targetSessionName,
                });
                hideBulkActionProgress({ delayMs: 2200 });
                console.error('Bulk move failed:', error);
                return;
            } finally {
                window.clearTimeout(showProgressTimer);
                window._isBulkAction = false;
            }

            selectedSolveIds.clear();
            lastSelectedSolveIndex = -1;
            lastSelectedSolveId = null;
            selectionAnchorSolveIndex = -1;
            selectionAnchorSolveId = null;
            activeRangeSelectedSolveIds.clear();
            syncSearchBulkMoveOptions();
            updateSearchBulkActionUI();
            rebuildStatsCache();
            refreshUI();
            if (progressShown) {
                hideBulkActionProgress({ delayMs: 900 });
            }
        };
    }

    document.addEventListener('keydown', (event) => {
        if (event.code !== 'Escape' || !isSearchActive) return;
        if (hasBlockingOverlayOpen() || isSettingsPanelBlocking()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        toggleSearchMenu(false);
    });
}

// ──── Custom Theme Background Image ────
const USER_ASSET_CACHE_NAME = 'ukratimer-user-assets-v1';
const THEME_BACKGROUND_UPLOAD_PATH_PREFIX = '/cached-assets/theme-background-upload-';
let hasCachedBackgroundUpload = false;
let liveBackgroundUploadPreviewUrl = '';
let liveBackgroundUploadPreviewThemeId = '';
let syncThemeBackgroundImageUICallback = null;
let _themeBackgroundImageInitialized = false;

const normalizeBackgroundImageSource = (value) => (
    value === 'upload' || value === 'link' || value === 'none' ? value : 'none'
);

const normalizeThemeBackgroundSettings = (value) => {
    const url = typeof value?.url === 'string' ? value.url.trim() : '';
    const source = normalizeBackgroundImageSource(value?.source || (url ? 'link' : 'none'));
    return {
        source: source === 'link' && !url ? 'none' : source,
        url,
        overlayColor: decomposeThemeColor(value?.overlayColor, DEFAULTS.backgroundImageOverlayColor).css,
    };
};

const createDefaultThemeBackgroundSettings = () => ({
    source: 'none',
    url: '',
    overlayColor: DEFAULTS.backgroundImageOverlayColor,
});

// Upload settings are shared across regular and beta, so their image key must be shared too.
const getThemeUploadCacheUrl = (themeId) => new URL(`${THEME_BACKGROUND_UPLOAD_PATH_PREFIX}${themeId}`, window.location.href).toString();
const getLegacyThemeUploadCacheUrl = (themeId) => new URL(`/timer-beta${THEME_BACKGROUND_UPLOAD_PATH_PREFIX}${themeId}`, window.location.href).toString();

const BACKGROUND_UPLOAD_REVISION_HEADER = 'X-UkraTimer-Background-Revision';

const cacheSharedBackgroundUpload = async (cache, themeId, response) => {
    const headers = new Headers(response.headers);
    headers.set(BACKGROUND_UPLOAD_REVISION_HEADER, `${Date.now()}-${Math.random()}`);
    const shared = new Response(response.body, { headers });
    await cache.put(getThemeUploadCacheUrl(themeId), shared.clone());
    // Cached beta code still reads this key until that page receives the update.
    await cache.put(getLegacyThemeUploadCacheUrl(themeId), shared.clone());
    return shared;
};

const getCachedBackgroundUpload = async (cache, themeId) => {
    const shared = await cache.match(getThemeUploadCacheUrl(themeId));
    const legacy = await cache.match(getLegacyThemeUploadCacheUrl(themeId));
    const sharedRevision = shared?.headers.get(BACKGROUND_UPLOAD_REVISION_HEADER);
    const legacyRevision = legacy?.headers.get(BACKGROUND_UPLOAD_REVISION_HEADER);
    if (sharedRevision && sharedRevision === legacyRevision) return shared;

    // Older pages write untagged responses. Preserve a new upload made by either
    // older app, then synchronize both keys for the next navigation.
    const response = legacy && sharedRevision && !legacyRevision ? legacy : shared || legacy;
    if (!response) return undefined;
    return cacheSharedBackgroundUpload(cache, themeId, response);
};

const getThemeBackgroundSettings = (themeId = settings.get('theme')) => {
    if (!isCustomThemeId(themeId)) return createDefaultThemeBackgroundSettings();
    const customThemeBackgrounds = settings.get('customThemeBackgrounds');
    return normalizeThemeBackgroundSettings(customThemeBackgrounds[themeId]);
};

const getBackgroundImageSource = (themeId = settings.get('theme')) => getThemeBackgroundSettings(themeId).source;

const getSavedBackgroundImageUrl = (themeId = settings.get('theme')) => getThemeBackgroundSettings(themeId).url;

const getBackgroundImageOverlayColor = (themeId = settings.get('theme')) => getThemeBackgroundSettings(themeId).overlayColor;

const hasAvailableBackgroundUpload = (themeId = settings.get('theme')) => (
    (liveBackgroundUploadPreviewThemeId === themeId && Boolean(liveBackgroundUploadPreviewUrl))
    || hasCachedBackgroundUpload
);

const openUserAssetCache = async () => {
    if (!('caches' in window)) return null;
    try {
        return await caches.open(USER_ASSET_CACHE_NAME);
    } catch (error) {
        console.warn('Could not open user asset cache:', error);
        return null;
    }
};

const refreshCachedBackgroundUploadState = async (themeId = settings.get('theme')) => {
    if (!isCustomThemeId(themeId)) {
        hasCachedBackgroundUpload = false;
        return false;
    }
    const cache = await openUserAssetCache();
    // Unavailable storage is not evidence that a saved upload was removed.
    if (!cache) return null;
    try {
        const available = Boolean(await getCachedBackgroundUpload(cache, themeId));
        if (settings.get('theme') === themeId) hasCachedBackgroundUpload = available;
        return available;
    } catch (error) {
        console.warn('Could not read uploaded background:', error);
        return null;
    }
};

const cacheUploadedBackgroundImage = async (themeId, file) => {
    const cache = await openUserAssetCache();
    if (!cache || !isCustomThemeId(themeId)) return false;

    const headers = new Headers();
    if (file.type) {
        headers.set('Content-Type', file.type);
    }
    await cacheSharedBackgroundUpload(cache, themeId, new Response(file, { headers }));
    hasCachedBackgroundUpload = true;
    return true;
};

const clearLiveBackgroundUploadPreview = () => {
    if (!liveBackgroundUploadPreviewUrl) return;
    URL.revokeObjectURL(liveBackgroundUploadPreviewUrl);
    liveBackgroundUploadPreviewUrl = '';
    liveBackgroundUploadPreviewThemeId = '';
};

const clearCachedBackgroundUpload = async (themeId) => {
    if (liveBackgroundUploadPreviewThemeId === themeId) {
        clearLiveBackgroundUploadPreview();
    }
    const cache = await openUserAssetCache();
    if (!cache || !isCustomThemeId(themeId)) {
        hasCachedBackgroundUpload = false;
        return false;
    }

    await cache.delete(getThemeUploadCacheUrl(themeId));
    await cache.delete(getLegacyThemeUploadCacheUrl(themeId));
    hasCachedBackgroundUpload = false;
    return true;
};

const restoreCachedBackgroundUploadPreview = async (themeId) => {
    const cache = await openUserAssetCache();
    if (!cache || !isCustomThemeId(themeId)) return false;

    const response = await getCachedBackgroundUpload(cache, themeId);
    if (!response) return false;

    const blob = await response.blob();
    if (!blob || !blob.size) return false;

    if (liveBackgroundUploadPreviewThemeId === themeId && liveBackgroundUploadPreviewUrl) {
        return true;
    }

    clearLiveBackgroundUploadPreview();
    liveBackgroundUploadPreviewUrl = URL.createObjectURL(blob);
    liveBackgroundUploadPreviewThemeId = themeId;
    return true;
};

const cacheLinkedBackgroundImage = async (url) => {
    const cache = await openUserAssetCache();
    if (!cache) return false;

    const request = new Request(url, { mode: 'no-cors' });
    const response = await fetch(request);
    if (!response || (!response.ok && response.type !== 'opaque')) {
        throw new Error('background-image-fetch-failed');
    }

    await cache.put(request, response.clone());
    return true;
};

const getEffectiveBackgroundImageUrl = (themeId = settings.get('theme')) => {
    const source = getBackgroundImageSource(themeId);
    if (source === 'upload') {
        if (liveBackgroundUploadPreviewThemeId === themeId && liveBackgroundUploadPreviewUrl) {
            return liveBackgroundUploadPreviewUrl;
        }
        return getThemeUploadCacheUrl(themeId);
    }
    if (source === 'link') return getSavedBackgroundImageUrl(themeId);
    return '';
};

const applyBackgroundImage = () => {
    const effectiveUrl = getEffectiveBackgroundImageUrl();
    const overlayColor = getBackgroundImageOverlayColor();
    document.documentElement.style.setProperty(
        '--app-background-image',
        effectiveUrl ? `url(${JSON.stringify(effectiveUrl)})` : 'none',
    );
    document.documentElement.style.setProperty(
        '--app-background-overlay-layer',
        effectiveUrl ? `linear-gradient(${overlayColor}, ${overlayColor})` : 'none',
    );
};

const reconcileBackgroundImageState = async () => {
    const currentTheme = settings.get('theme');
    if (!isCustomThemeId(currentTheme) || getBackgroundImageSource(currentTheme) !== 'upload') {
        applyBackgroundImage();
    }
    const cachedUploadAvailable = await refreshCachedBackgroundUploadState(currentTheme);
    if (settings.get('theme') !== currentTheme) return;

    const backgroundSettings = getThemeBackgroundSettings(currentTheme);
    if (backgroundSettings.source !== 'upload' || liveBackgroundUploadPreviewThemeId !== currentTheme) {
        clearLiveBackgroundUploadPreview();
    }
    if (!isCustomThemeId(currentTheme)) {
        applyBackgroundImage();
        syncThemeBackgroundImageUICallback?.();
        return;
    }

    if (backgroundSettings.source === 'upload' && cachedUploadAvailable === false) {
        const nextCustomThemeBackgrounds = settings.get('customThemeBackgrounds');
        nextCustomThemeBackgrounds[currentTheme] = {
            ...backgroundSettings,
            source: 'none',
        };
        settings.set('customThemeBackgrounds', nextCustomThemeBackgrounds);
        return;
    }

    if (backgroundSettings.source === 'upload' && cachedUploadAvailable === true) {
        await restoreCachedBackgroundUploadPreview(currentTheme);
        if (settings.get('theme') !== currentTheme) return;
    }

    if (backgroundSettings.source === 'link' && !backgroundSettings.url) {
        const nextCustomThemeBackgrounds = settings.get('customThemeBackgrounds');
        nextCustomThemeBackgrounds[currentTheme] = {
            ...backgroundSettings,
            source: 'none',
        };
        settings.set('customThemeBackgrounds', nextCustomThemeBackgrounds);
        return;
    }

    applyBackgroundImage();
    syncThemeBackgroundImageUICallback?.();
};

function initThemeBackgroundImage() {
    if (_themeBackgroundImageInitialized) return;
    _themeBackgroundImageInitialized = true;

    settings.on('change', (key) => {
        if (key === 'theme' || key === 'customThemeBackgrounds') {
            void reconcileBackgroundImageState();
        }
    });
    settings.on('reset', () => {
        clearLiveBackgroundUploadPreview();
        void reconcileBackgroundImageState();
    });
    void reconcileBackgroundImageState();
}

// ──── Settings Panel ────
function initSettingsPanel() {
    settingsOverlayEl = document.getElementById('settings-overlay');
    themeCustomizationOverlayEl = document.getElementById('theme-customization-overlay');
    const btn = document.getElementById('btn-settings');
    const settingsBoxEl = settingsOverlayEl?.querySelector('.settings-box');
    const settingsScopeModeBtn = document.getElementById('settings-scope-mode');
    const themeCustomizationTitleEl = document.getElementById('theme-customization-title');
    const themeCustomizationSimpleSectionEl = document.getElementById('theme-customization-simple-section');
    const themeCustomizationSectionsEl = document.getElementById('theme-customization-sections');
    const themeCustomizationUndoBtn = document.getElementById('theme-customization-undo');
    const themeCustomizationRedoBtn = document.getElementById('theme-customization-redo');
    const themeCustomizationCloseBtn = document.getElementById('theme-customization-close');
    const themeCustomizationDockTopRightBtn = document.getElementById('theme-customization-dock-top-right');
    const themeCustomizationDockBottomLeftBtn = document.getElementById('theme-customization-dock-bottom-left');
    const themeModeSimpleBtn = document.getElementById('btn-theme-mode-simple');
    const themeModeFullBtn = document.getElementById('btn-theme-mode-full');
    const themeCopyDefaultBtn = document.getElementById('btn-theme-copy-default');
    const themeCopyOledBtn = document.getElementById('btn-theme-copy-oled');
    const themeExportFileBtn = document.getElementById('btn-theme-export-file');
    const themeExportTextBtn = document.getElementById('btn-theme-export-text');
    const themeImportFileBtn = document.getElementById('btn-theme-import-file');
    const themeImportTextBtn = document.getElementById('btn-theme-import-text');
    const themeBackgroundImageToggleBtn = document.getElementById('theme-background-image-toggle');
    const themeBackgroundImageModeSelect = document.getElementById('theme-background-image-mode');
    const themeBackgroundImageLinkRow = document.getElementById('theme-background-image-link-row');
    const themeBackgroundImageUploadRow = document.getElementById('theme-background-image-upload-row');
    const themeBackgroundImageUrlInput = document.getElementById('theme-background-image-url');
    const themeBackgroundImageStatusEl = document.getElementById('theme-background-image-status');
    const themeBackgroundImageUploadBtn = document.getElementById('btn-theme-background-upload');
    const themeBackgroundImageClearUploadBtn = document.getElementById('btn-theme-background-clear-upload');
    const themeBackgroundImageOverlayRow = document.getElementById('theme-background-image-overlay-row');
    const themeBackgroundOverlayColorInput = document.getElementById('theme-background-overlay-color');
    const themeBackgroundOverlayAlphaInput = document.getElementById('theme-background-overlay-alpha');
    const themeBackgroundOverlayAlphaValue = document.getElementById('theme-background-overlay-alpha-value');
    const themeBackgroundOverlayValue = document.getElementById('theme-background-overlay-value');
    const themeBackgroundOverlayResetBtn = document.getElementById('btn-theme-background-overlay-reset');
    const themeColorControls = new Map();
    const simpleThemeColorControls = new Map();
    const themeColorKeys = THEME_COLOR_SECTIONS.flatMap((section) => section.items.map(({ key }) => key));
    const THEME_UNDO_LIMIT = 50;
    const THEME_EDIT_COMMIT_DELAY_MS = 220;
    const THEME_LIVE_EDIT_DEBOUNCE_MS = 42;
    let themeUndoThemeId = null;
    let themeUndoStack = [];
    let themeRedoStack = [];
    let themeEditTransaction = null;
    let themeEditCommitTimer = 0;
    let isApplyingThemeUndo = false;
    let themeBackgroundImageModeOverride = '';
    const themeColorDebounceTimers = new Map();
    const simpleThemeColorDebounceTimers = new Map();
    let themeBackgroundOverlayDebounceTimer = 0;
    let themeCustomizationColorMode = settings.get('themeCustomizationMode') === THEME_EDITOR_MODE_FULL
        ? THEME_EDITOR_MODE_FULL
        : THEME_EDITOR_MODE_SIMPLE;
    const THEME_DOCK_TOP_RIGHT = 'top-right';
    const THEME_DOCK_BOTTOM_LEFT = 'bottom-left';
    const getThemeCustomizationHistoryState = (themeId = settings.get('theme')) => {
        if (!isCustomThemeId(themeId)) {
            return { canUndo: false, canRedo: false };
        }

        const canUndoCurrentEdit = Boolean(
            themeEditTransaction
            && themeEditTransaction.themeId === themeId
            && !themeSnapshotsMatch(themeEditTransaction.beforeSnapshot, cloneThemeSnapshot(themeId))
        );

        return {
            canUndo: canUndoCurrentEdit || (themeUndoThemeId === themeId && themeUndoStack.length > 0),
            canRedo: themeUndoThemeId === themeId && themeRedoStack.length > 0,
        };
    };
    const syncThemeCustomizationHistoryButtons = (themeId = settings.get('theme')) => {
        const { canUndo, canRedo } = getThemeCustomizationHistoryState(themeId);

        if (themeCustomizationUndoBtn) {
            themeCustomizationUndoBtn.disabled = !canUndo;
        }
        if (themeCustomizationRedoBtn) {
            themeCustomizationRedoBtn.disabled = !canRedo;
        }
    };
    const canDockThemeCustomization = () => true;
    const canShowThemeDockButtons = () => true;
    const syncThemeCustomizationDockButtons = () => {
        const currentPosition = getThemeCustomizationDockPosition();
        const shouldShow = canShowThemeDockButtons();
        [
            [themeCustomizationDockTopRightBtn, THEME_DOCK_TOP_RIGHT],
            [themeCustomizationDockBottomLeftBtn, THEME_DOCK_BOTTOM_LEFT],
        ].forEach(([button, position]) => {
            if (!button) return;
            button.hidden = !shouldShow;
            const isActive = currentPosition === position;
            button.classList.toggle('active-toggle', isActive);
            button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
        });
    };
    const setThemeCustomizationDockPosition = (position = '') => {
        const nextPosition = (position === THEME_DOCK_TOP_RIGHT || position === THEME_DOCK_BOTTOM_LEFT)
            && canDockThemeCustomization()
            && isThemeCustomizationOpen()
            ? position
            : '';
        const nextDocked = Boolean(nextPosition);
        themeCustomizationOverlayEl?.classList.toggle('theme-customization-overlay-docked', nextDocked);
        themeCustomizationOverlayEl?.classList.toggle(
            'theme-customization-overlay-docked-bottom-left',
            nextPosition === THEME_DOCK_BOTTOM_LEFT,
        );
        settingsOverlayEl?.classList.toggle('theme-customization-host-docked', nextDocked);
        document.body.classList.toggle('theme-customization-docked', nextDocked);
        syncThemeCustomizationDockButtons();
    };
    btn.onclick = () => {
        if (isThemeCustomizationOpen() && isThemeCustomizationDocked()) {
            showSettingsPanelAlongsideThemeCustomization();
            btn.blur();
            return;
        }
        openSettingsPanel();
        btn.blur();
    };
    document.getElementById('btn-show-shortcuts').onclick = () => {
        openKeyboardShortcutsOverlay({ closeSettings: true, isSwitching: true });
    };
    document.getElementById('settings-close').onclick = closeSettingsPanel;
    const syncScopeModeHardwareButtons = () => {
        syncHardwareInputControls();
    };
    const syncSettingScopeModeVisibility = () => {
        settingsBoxEl?.classList.toggle('setting-scope-editing', isSettingScopeModeVisible);
        settingsScopeModeBtn?.classList.toggle('active-toggle', isSettingScopeModeVisible);
        settingsScopeModeBtn?.setAttribute('aria-pressed', isSettingScopeModeVisible ? 'true' : 'false');
        settingsScopeModeBtn?.removeAttribute('title');
        syncScopeModeHardwareButtons();
    };
    settingsScopeModeBtn?.addEventListener('click', () => {
        isSettingScopeModeVisible = !isSettingScopeModeVisible;
        syncSettingScopeModeVisibility();
        settingsScopeModeBtn.blur();
    });
    syncSettingScopeModeVisibility();
    let _settingsMouseDownTarget = null;
    let _settingsMouseUpTarget = null;
    settingsOverlayEl.addEventListener('mousedown', (e) => {
        _settingsMouseDownTarget = e.target;
    });
    settingsOverlayEl.addEventListener('mouseup', (e) => {
        _settingsMouseUpTarget = e.target;
    });
    settingsOverlayEl.addEventListener('click', (e) => {
        if (_settingsMouseDownTarget === settingsOverlayEl && _settingsMouseUpTarget === settingsOverlayEl) closeSettingsPanel();
        _settingsMouseDownTarget = null;
        _settingsMouseUpTarget = null;
    });
    themeCustomizationCloseBtn?.addEventListener('click', () => {
        if (isThemeCustomizationDocked()) {
            const settingsVisibleAlongsideTheme = Boolean(
                settingsOverlayEl?.classList.contains('active')
                && !settingsOverlayEl.classList.contains('theme-customization-host-docked')
            );
            if (settingsVisibleAlongsideTheme) {
                closeThemeCustomizationModal();
                return;
            }
            closeThemeCustomizationModal();
            if (window.history.state?.isBackIntercepted) {
                backToDismiss();
            }
            return;
        }
        closeThemeCustomizationModal();
    });
    themeCustomizationDockTopRightBtn?.addEventListener('click', async () => {
        const nextPosition = getThemeCustomizationDockPosition() === THEME_DOCK_TOP_RIGHT ? '' : THEME_DOCK_TOP_RIGHT;
        setThemeCustomizationDockPosition(nextPosition);
        themeCustomizationDockTopRightBtn.blur();
    });
    themeCustomizationDockBottomLeftBtn?.addEventListener('click', async () => {
        const nextPosition = getThemeCustomizationDockPosition() === THEME_DOCK_BOTTOM_LEFT ? '' : THEME_DOCK_BOTTOM_LEFT;
        setThemeCustomizationDockPosition(nextPosition);
        themeCustomizationDockBottomLeftBtn.blur();
    });
    let _themeMouseDownTarget = null;
    let _themeMouseUpTarget = null;
    themeCustomizationOverlayEl?.addEventListener('mousedown', (e) => {
        _themeMouseDownTarget = e.target;
    });
    themeCustomizationOverlayEl?.addEventListener('mouseup', (e) => {
        _themeMouseUpTarget = e.target;
    });
    themeCustomizationOverlayEl?.addEventListener('click', (e) => {
        if (_themeMouseDownTarget === themeCustomizationOverlayEl && _themeMouseUpTarget === themeCustomizationOverlayEl && !isThemeCustomizationDocked()) {
            closeThemeCustomizationModal();
        }
        _themeMouseDownTarget = null;
        _themeMouseUpTarget = null;
    });
    window.addEventListener('resize', () => {
        if (isThemeCustomizationDocked() && !canDockThemeCustomization()) {
            setThemeCustomizationDockPosition('');
            return;
        }
        syncThemeCustomizationDockButtons();
    });

    // Close on Escape
    document.addEventListener('keydown', (e) => {
        if (document.getElementById('prompt-overlay')?.classList.contains('active')) {
            return;
        }

        const normalizedKey = String(e.key).toLowerCase();
        const isUndoShortcut = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && normalizedKey === 'z';
        const isRedoShortcut = (e.ctrlKey || e.metaKey) && !e.altKey && e.shiftKey && normalizedKey === 'z';
        const activeElement = document.activeElement;
        const activeTag = activeElement?.tagName?.toLowerCase();
        const activeInputType = activeElement instanceof HTMLInputElement ? activeElement.type : '';
        const themeCustomizationHasFocus = Boolean(
            themeCustomizationOverlayEl
            && (
                (e.target instanceof Node && themeCustomizationOverlayEl.contains(e.target))
                || (activeElement instanceof Node && themeCustomizationOverlayEl.contains(activeElement))
            )
        );
        const allowNativeTextUndo = activeTag === 'textarea'
            || (activeTag === 'input' && !['color', 'range', 'button', 'submit', 'checkbox'].includes(activeInputType));

        if (isUndoShortcut && isThemeCustomizationOpen() && !allowNativeTextUndo) {
            if (undoThemeCustomizationChange()) {
                e.preventDefault();
                e.stopImmediatePropagation();
                return;
            }
        }

        if (isRedoShortcut && isThemeCustomizationOpen() && !allowNativeTextUndo) {
            if (redoThemeCustomizationChange()) {
                e.preventDefault();
                e.stopImmediatePropagation();
                return;
            }
        }

        if (e.code === 'Escape' && (settingsOverlayEl.classList.contains('active') || isThemeCustomizationOpen())) {
            if (isSettingsPanelBlocking()) {
                e.preventDefault();
                e.stopImmediatePropagation();
                closeSettingsPanel();
                return;
            }
            if (isThemeCustomizationOpen() && isThemeCustomizationDocked()) {
                if (themeCustomizationHasFocus) {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                }
                return;
            }
            e.preventDefault();
            e.stopImmediatePropagation();
            if (isThemeCustomizationOpen()) {
                closeThemeCustomizationModal();
                return;
            }
            closeSettingsPanel();
        }
    });

    const inspectionTimeSelect = document.getElementById('setting-inspection-time');
    inspectionTimeSelect.value = settings.get('inspectionTime');
    inspectionTimeSelect.onchange = () => {
        settings.set('inspectionTime', inspectionTimeSelect.value);
        inspectionTimeSelect.blur();
    };

    const inspectionAlertsSelect = document.getElementById('setting-inspection-alerts');
    inspectionAlertsSelect.value = settings.get('inspectionAlerts');
    inspectionAlertsSelect.onchange = () => {
        settings.set('inspectionAlerts', inspectionAlertsSelect.value);
        inspectionAlertsSelect.blur();
    };

    const timerUpdateSelect = document.getElementById('setting-timer-update');
    timerUpdateSelect.value = settings.get('timerUpdate');
    timerUpdateSelect.onchange = () => {
        settings.set('timerUpdate', timerUpdateSelect.value);
        timerUpdateSelect.blur();
    };

    const timeEntryModeSelect = document.getElementById('setting-time-entry-mode');
    if (timeEntryModeSelect) {
        timeEntryModeSelect.value = normalizeTimeEntryMode(settings.get('timeEntryMode'));
        timeEntryModeSelect.onchange = () => {
            pendingHardwareModeReconnect = isHardwareTimeEntryMode(timeEntryModeSelect.value);
            settings.set('timeEntryMode', timeEntryModeSelect.value);
            pendingHardwareModeReconnect = false;
            updateTimeEntryVisibility();
            timeEntryModeSelect.blur();
        };
    }

    const multiPhaseCountSelect = document.getElementById('setting-multi-phase-count');
    if (multiPhaseCountSelect) {
        multiPhaseCountSelect.value = String(getConfiguredPhaseCount());
        multiPhaseCountSelect.onchange = () => {
            settings.set('multiPhaseCount', multiPhaseCountSelect.value);
            multiPhaseCountSelect.blur();
        };
    }

    const multiPhaseSoundToggle = document.getElementById('setting-multi-phase-sound');
    if (multiPhaseSoundToggle) {
        multiPhaseSoundToggle.checked = settings.get('multiPhaseSoundEnabled') !== false;
        multiPhaseSoundToggle.onchange = () => {
            settings.set('multiPhaseSoundEnabled', multiPhaseSoundToggle.checked);
            multiPhaseSoundToggle.blur();
        };
    }

    const multiPhaseHideSplitsToggle = document.getElementById('setting-multi-phase-hide-splits');
    if (multiPhaseHideSplitsToggle) {
        multiPhaseHideSplitsToggle.checked = settings.get('multiPhaseHideSplitsWhileSolving') === true;
        multiPhaseHideSplitsToggle.onchange = () => {
            settings.set('multiPhaseHideSplitsWhileSolving', multiPhaseHideSplitsToggle.checked);
            multiPhaseHideSplitsToggle.blur();
        };
    }

    // Animations mode
    const animSelect = document.getElementById('setting-animations');
    if (animSelect) {
        animSelect.value = settings.get('animationMode');
        if (!animSelect.value) {
            animSelect.value = DEFAULTS.animationMode;
        }
        animSelect.onchange = () => {
            settings.set('animationMode', animSelect.value);
            animSelect.blur();
        };
    }

    const themeSelect = document.getElementById('setting-theme');
    const themeCustomizeRow = document.getElementById('setting-theme-customize-row');
    const customizeThemeBtn = document.getElementById('btn-customize-theme');
    const simpleModeSections = [
        ...SIMPLE_THEME_COLOR_SECTIONS,
        ...THEME_COLOR_SECTIONS.filter((section) => SIMPLE_THEME_SHARED_SECTION_IDS.has(section.id)),
    ];

    const renderThemeColorSections = (container, sections, controlMap, { includeAlpha = true } = {}) => {
        if (!container) return;

        const collapsedSections = settings.get('themeCustomizationCollapsedSections') || {};
        container.innerHTML = sections.map((section) => `
            <section
              class="theme-customization-section${collapsedSections[section.id] ? ' collapsed' : ''}"
              data-theme-section-id="${section.id}"
            >
              <button
                class="theme-customization-section-toggle"
                type="button"
                aria-expanded="${collapsedSections[section.id] ? 'false' : 'true'}"
                data-theme-section-toggle="${section.id}"
              >
                <span class="theme-customization-section-chevron" aria-hidden="true"></span>
                <span class="theme-customization-section-title">${section.title}</span>
              </button>
              <div class="theme-customization-section-content" data-theme-section-content="${section.id}">
                <div class="theme-customization-grid">
                ${section.items.filter((item) => !item.hidden).map((item) => `
                  <div class="theme-color-card" data-theme-color-key="${item.key}">
                    <div class="theme-color-header">
                      <span class="theme-color-label">${item.label}</span>
                      <span class="theme-color-preview" data-theme-color-preview="${item.key}"></span>
                    </div>
                    <div class="theme-color-controls">
                      <input type="color" data-theme-color-input="${item.key}">
                      <button class="btn-action theme-color-reset" type="button" data-theme-color-reset="${item.key}">Reset</button>
                    </div>
                    ${includeAlpha ? `
                      <div class="theme-color-alpha">
                        <input type="range" min="0" max="100" step="1" value="100" data-theme-color-alpha="${item.key}">
                        <span class="theme-color-alpha-value" data-theme-color-alpha-value="${item.key}">100%</span>
                      </div>
                    ` : ''}
                    <div class="theme-color-value" data-theme-color-value="${item.key}"></div>
                  </div>
                `).join('')}
                </div>
              </div>
            </section>
        `).join('');

        attachThemeSectionToggleHandlers(container);

        container.querySelectorAll('[data-theme-color-key]').forEach((card) => {
            const key = card.getAttribute('data-theme-color-key');
            const colorInput = card.querySelector(`[data-theme-color-input="${key}"]`);
            const alphaInput = card.querySelector(`[data-theme-color-alpha="${key}"]`);
            const alphaValue = card.querySelector(`[data-theme-color-alpha-value="${key}"]`);
            const preview = card.querySelector(`[data-theme-color-preview="${key}"]`);
            const valueLabel = card.querySelector(`[data-theme-color-value="${key}"]`);
            const resetBtn = card.querySelector(`[data-theme-color-reset="${key}"]`);
            if (!key || !colorInput || !preview || !valueLabel) return;

            controlMap.set(key, { colorInput, alphaInput, alphaValue, preview, valueLabel, resetBtn });
        });
    };

    const attachThemeSectionToggleHandlers = (root) => {
        if (!root) return;

        root.querySelectorAll('[data-theme-section-toggle], #theme-background-image-toggle').forEach((toggleBtn) => {
            if (toggleBtn.dataset.toggleBound === 'true') return;
            toggleBtn.dataset.toggleBound = 'true';
            toggleBtn.addEventListener('click', () => {
                const sectionEl = toggleBtn.closest('.theme-customization-section');
                if (!sectionEl) return;
                const sectionId = sectionEl.dataset.themeSectionId || THEME_BACKGROUND_IMAGE_SECTION_ID;

                const isExpanded = toggleBtn.getAttribute('aria-expanded') !== 'false';
                const nextExpanded = !isExpanded;
                toggleBtn.setAttribute('aria-expanded', nextExpanded ? 'true' : 'false');
                sectionEl.classList.toggle('collapsed', !nextExpanded);
                settings.set('themeCustomizationCollapsedSections', {
                    ...settings.get('themeCustomizationCollapsedSections'),
                    [sectionId]: !nextExpanded,
                });
            });
        });
    };

    renderThemeColorSections(themeCustomizationSimpleSectionEl, simpleModeSections, simpleThemeColorControls);
    renderThemeColorSections(themeCustomizationSectionsEl, THEME_COLOR_SECTIONS, themeColorControls);
    attachThemeSectionToggleHandlers(themeBackgroundImageToggleBtn?.parentElement);
    const backgroundImageSectionCollapsed = Boolean(
        settings.get('themeCustomizationCollapsedSections')?.[THEME_BACKGROUND_IMAGE_SECTION_ID],
    );
    if (themeBackgroundImageToggleBtn) {
        themeBackgroundImageToggleBtn.setAttribute('aria-expanded', backgroundImageSectionCollapsed ? 'false' : 'true');
        themeBackgroundImageToggleBtn.closest('.theme-customization-section')?.classList.toggle('collapsed', backgroundImageSectionCollapsed);
    }

    const syncThemeCustomizationModeButtons = () => {
        [
            [themeModeSimpleBtn, THEME_EDITOR_MODE_SIMPLE],
            [themeModeFullBtn, THEME_EDITOR_MODE_FULL],
        ].forEach(([button, mode]) => {
            if (!button) return;
            const isActive = themeCustomizationColorMode === mode;
            button.classList.toggle('active-toggle', isActive);
            button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
        });
    };

    const syncThemeCustomizationModeUI = () => {
        if (themeCustomizationSimpleSectionEl) {
            themeCustomizationSimpleSectionEl.hidden = themeCustomizationColorMode !== THEME_EDITOR_MODE_SIMPLE;
            themeCustomizationSimpleSectionEl.style.display = themeCustomizationColorMode === THEME_EDITOR_MODE_SIMPLE ? '' : 'none';
        }
        if (themeCustomizationSectionsEl) {
            themeCustomizationSectionsEl.hidden = themeCustomizationColorMode !== THEME_EDITOR_MODE_FULL;
            themeCustomizationSectionsEl.style.display = themeCustomizationColorMode === THEME_EDITOR_MODE_FULL ? '' : 'none';
        }
        syncThemeCustomizationModeButtons();
    };

    const setThemeCustomizationColorMode = (mode) => {
        themeCustomizationColorMode = mode === THEME_EDITOR_MODE_FULL ? THEME_EDITOR_MODE_FULL : THEME_EDITOR_MODE_SIMPLE;
        settings.set('themeCustomizationMode', themeCustomizationColorMode);
        syncThemeCustomizationModeUI();
    };

    const getCustomThemeBaseId = (themeId = settings.get('theme')) => {
        if (!isCustomThemeId(themeId)) return THEME_DEFAULT_ID;
        const customThemeBases = settings.get('customThemeBases');
        return customThemeBases[themeId] === THEME_OLED_ID ? THEME_OLED_ID : THEME_DEFAULT_ID;
    };

    const syncBackgroundImageOverlayUI = () => {
        const currentTheme = settings.get('theme');
        const shouldShow = Boolean(getEffectiveBackgroundImageUrl(currentTheme));
        const { hex, alpha, css } = decomposeThemeColor(
            getBackgroundImageOverlayColor(currentTheme),
            DEFAULTS.backgroundImageOverlayColor,
        );

        if (themeBackgroundImageOverlayRow) {
            themeBackgroundImageOverlayRow.style.display = shouldShow ? '' : 'none';
        }
        if (themeBackgroundOverlayColorInput) {
            themeBackgroundOverlayColorInput.value = hex;
        }
        if (themeBackgroundOverlayAlphaInput) {
            themeBackgroundOverlayAlphaInput.value = String(alpha);
        }
        if (themeBackgroundOverlayAlphaValue) {
            themeBackgroundOverlayAlphaValue.textContent = `${alpha}%`;
        }
        if (themeBackgroundOverlayValue) {
            themeBackgroundOverlayValue.textContent = css;
        }
        if (themeBackgroundOverlayResetBtn) {
            themeBackgroundOverlayResetBtn.disabled = css === DEFAULTS.backgroundImageOverlayColor;
        }
    };

    const syncThemeBackgroundImageUI = () => {
        if (!themeBackgroundImageModeSelect) return;

        const currentTheme = settings.get('theme');
        const savedUrl = getSavedBackgroundImageUrl(currentTheme);
        const source = getBackgroundImageSource(currentTheme);
        const hasUpload = hasAvailableBackgroundUpload(currentTheme);
        const mode = themeBackgroundImageModeOverride
            || (source === 'upload'
                ? 'upload'
                : source === 'link' && savedUrl
                    ? 'link'
                    : 'none');

        themeBackgroundImageModeSelect.value = mode;
        if (themeBackgroundImageLinkRow) {
            themeBackgroundImageLinkRow.style.display = mode === 'link' ? '' : 'none';
        }
        if (themeBackgroundImageUploadRow) {
            themeBackgroundImageUploadRow.style.display = mode === 'upload' ? '' : 'none';
        }
        if (themeBackgroundImageUrlInput) {
            themeBackgroundImageUrlInput.value = savedUrl;
        }
        syncBackgroundImageOverlayUI();
        if (themeBackgroundImageStatusEl) {
            themeBackgroundImageStatusEl.textContent = source === 'upload' && hasCachedBackgroundUpload
                ? 'Uploaded image is active.'
                : mode === 'upload' && hasUpload
                    ? 'Uploaded image is saved on this device.'
                    : mode === 'upload'
                        ? 'Choose an image.'
                        : source === 'link' && savedUrl
                            ? 'Linked image is active.'
                            : mode === 'link' && savedUrl
                                ? 'Image link is saved.'
                                : 'No custom background image is active.';
        }
    };
    syncThemeBackgroundImageUICallback = syncThemeBackgroundImageUI;

    const pickThemeImageFile = async () => {
        if (window.showOpenFilePicker) {
            const [handle] = await window.showOpenFilePicker({
                types: [{
                    description: 'Image files',
                    accept: {
                        'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif'],
                    },
                }],
                multiple: false,
            });
            return handle.getFile();
        }

        return new Promise((resolve, reject) => {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = 'image/*';
            input.style.position = 'fixed';
            input.style.left = '-9999px';
            document.body.appendChild(input);

            input.addEventListener('change', () => {
                const file = input.files?.[0];
                document.body.removeChild(input);
                if (!file) {
                    reject(new Error('no-file'));
                    return;
                }
                resolve(file);
            }, { once: true });

            input.addEventListener('cancel', () => {
                document.body.removeChild(input);
                reject(new Error('cancelled'));
            }, { once: true });

            input.click();
        });
    };

    const getSimpleThemeSeedColors = (themeColors = settings.getActiveThemeColors()) => (
        Object.fromEntries(SIMPLE_THEME_SEED_KEYS.map((key) => [key, themeColors[key]]))
    );

    const getMatchingSimpleThemePresetId = (seedColors) => {
        const normalizedSeedColors = JSON.stringify(seedColors);
        return [THEME_DEFAULT_ID, THEME_OLED_ID].find((presetThemeId) => {
            const presetSeedColors = getSimpleThemeSeedColors(getThemePresetColors(presetThemeId));
            return JSON.stringify(presetSeedColors) === normalizedSeedColors;
        }) || null;
    };

    const applySimpleThemeSeedChange = (seedChanges) => {
        const currentTheme = settings.get('theme');
        if (!isCustomThemeId(currentTheme)) return;

        const currentThemeColors = settings.getActiveThemeColors();
        const nextSeedColors = {
            ...getSimpleThemeSeedColors(currentThemeColors),
            ...Object.fromEntries(Object.entries(seedChanges || {}).filter(([, value]) => Boolean(value))),
        };
        const matchingPresetThemeId = getMatchingSimpleThemePresetId(nextSeedColors);
        if (matchingPresetThemeId) {
            applyPresetToCurrentCustomTheme(matchingPresetThemeId);
            return;
        }
        const derivedColors = deriveSimpleThemeColors(nextSeedColors);
        const nextCustomThemes = settings.get('customThemes');
        const nextThemeColors = {
            ...nextCustomThemes[currentTheme],
            ...derivedColors,
        };

        if (JSON.stringify(nextCustomThemes[currentTheme]) === JSON.stringify(nextThemeColors)) {
            return;
        }

        beginThemeEditTransaction(currentTheme);
        nextCustomThemes[currentTheme] = nextThemeColors;
        settings.set('customThemes', nextCustomThemes);
    };

    const flushSimpleThemeColorSave = (key) => {
        const controls = simpleThemeColorControls.get(key);
        if (!controls) return;

        const pendingTimer = simpleThemeColorDebounceTimers.get(key);
        if (pendingTimer) {
            window.clearTimeout(pendingTimer);
            simpleThemeColorDebounceTimers.delete(key);
        }

        applySimpleThemeSeedChange({
            [key]: composeThemeColor(
                controls.colorInput.value,
                controls.alphaInput ? controls.alphaInput.value : 100,
            ),
        });
    };

    const scheduleSimpleThemeColorSave = (key) => {
        const existingTimer = simpleThemeColorDebounceTimers.get(key);
        if (existingTimer) {
            window.clearTimeout(existingTimer);
        }

        simpleThemeColorDebounceTimers.set(key, window.setTimeout(() => {
            simpleThemeColorDebounceTimers.delete(key);
            flushSimpleThemeColorSave(key);
        }, THEME_LIVE_EDIT_DEBOUNCE_MS));
    };

    const resetSimpleThemeColor = (key) => {
        const currentTheme = settings.get('theme');
        if (!isCustomThemeId(currentTheme)) return;

        const baseThemeColors = getThemePresetColors(getCustomThemeBaseId(currentTheme));
        applySimpleThemeSeedChange({ [key]: baseThemeColors[key] });
    };

    const syncColorControl = (controlMap, key, value) => {
        const controls = controlMap.get(key);
        if (!controls) return;

        const { hex, alpha, css } = decomposeThemeColor(value);
        controls.colorInput.value = hex;
        if (controls.alphaInput) {
            controls.alphaInput.value = String(alpha);
        }
        if (controls.alphaValue) {
            controls.alphaValue.textContent = `${alpha}%`;
        }
        controls.preview.style.background = css;
        controls.valueLabel.textContent = css;
        if (controls.resetBtn) {
            const baseThemeId = getCustomThemeBaseId();
            controls.resetBtn.title = `Reset to ${THEME_OPTION_LABELS.get(baseThemeId) || 'base theme'}`;
        }
    };

    const syncThemeColorControl = (key, value) => {
        syncColorControl(themeColorControls, key, value);
    };

    const syncThemeCustomizationModal = () => {
        const currentTheme = settings.get('theme');
        const currentThemeColors = settings.getActiveThemeColors();

        themeCustomizationTitleEl.textContent = `${THEME_OPTION_LABELS.get(currentTheme) || 'Theme'}`;
        simpleThemeColorControls.forEach((_, key) => {
            syncColorControl(simpleThemeColorControls, key, currentThemeColors[key]);
        });
        THEME_COLOR_SECTIONS.forEach((section) => {
            section.items.forEach(({ key }) => {
                syncThemeColorControl(key, currentThemeColors[key]);
            });
        });
        syncThemeBackgroundImageUI();
        syncThemeCustomizationModeUI();
        syncThemeCustomizationHistoryButtons(currentTheme);
    };

    const setThemeActionFeedback = (button, label) => {
        if (!button) return;

        const originalLabel = button.dataset.originalLabel || button.textContent;
        if (!button.dataset.originalLabel) {
            button.dataset.originalLabel = originalLabel;
        }

        button.textContent = label;
        window.clearTimeout(button._feedbackTimeout);
        button._feedbackTimeout = window.setTimeout(() => {
            button.textContent = button.dataset.originalLabel || originalLabel;
        }, 1200);
    };

    const cloneThemeSnapshot = (themeId = settings.get('theme')) => {
        if (!isCustomThemeId(themeId)) return null;
        const customThemes = settings.get('customThemes');
        const customThemeBackgrounds = settings.get('customThemeBackgrounds');
        return {
            baseThemeId: getCustomThemeBaseId(themeId),
            colors: JSON.parse(JSON.stringify(customThemes[themeId] || {})),
            background: normalizeThemeBackgroundSettings(customThemeBackgrounds[themeId]),
        };
    };

    const themeSnapshotsMatch = (a, b) => JSON.stringify(a || {}) === JSON.stringify(b || {});

    const clearThemeEditCommitTimer = () => {
        if (!themeEditCommitTimer) return;
        window.clearTimeout(themeEditCommitTimer);
        themeEditCommitTimer = 0;
    };

    const ensureThemeUndoContext = (themeId) => {
        if (!isCustomThemeId(themeId)) {
            themeUndoThemeId = null;
            themeUndoStack = [];
            themeRedoStack = [];
            themeEditTransaction = null;
            clearThemeEditCommitTimer();
            syncThemeCustomizationHistoryButtons(themeId);
            return;
        }

        if (themeUndoThemeId === themeId) {
            syncThemeCustomizationHistoryButtons(themeId);
            return;
        }

        themeUndoThemeId = themeId;
        themeUndoStack = [];
        themeRedoStack = [];
        themeEditTransaction = null;
        clearThemeEditCommitTimer();
        syncThemeCustomizationHistoryButtons(themeId);
    };

    const pushThemeHistorySnapshot = (historyStack, themeId, snapshot) => {
        if (!isCustomThemeId(themeId) || !snapshot) return;

        ensureThemeUndoContext(themeId);
        if (historyStack.length > 0 && themeSnapshotsMatch(historyStack[historyStack.length - 1], snapshot)) {
            return;
        }

        historyStack.push(JSON.parse(JSON.stringify(snapshot)));
        if (historyStack.length > THEME_UNDO_LIMIT) {
            historyStack.shift();
        }
    };

    const pushThemeUndoSnapshot = (themeId, snapshot) => {
        pushThemeHistorySnapshot(themeUndoStack, themeId, snapshot);
    };

    const pushThemeRedoSnapshot = (themeId, snapshot) => {
        pushThemeHistorySnapshot(themeRedoStack, themeId, snapshot);
    };

    const clearThemeRedoStack = (themeId) => {
        if (!isCustomThemeId(themeId)) return;
        ensureThemeUndoContext(themeId);
        themeRedoStack = [];
        syncThemeCustomizationHistoryButtons(themeId);
    };

    const flushThemeEditTransaction = () => {
        if (!themeEditTransaction) {
            syncThemeCustomizationHistoryButtons();
            return;
        }

        clearThemeEditCommitTimer();
        const { themeId, beforeSnapshot } = themeEditTransaction;
        themeEditTransaction = null;

        const currentSnapshot = cloneThemeSnapshot(themeId);
        if (!themeSnapshotsMatch(beforeSnapshot, currentSnapshot)) {
            pushThemeUndoSnapshot(themeId, beforeSnapshot);
        }
        syncThemeCustomizationHistoryButtons(themeId);
    };

    const beginThemeEditTransaction = (themeId) => {
        if (isApplyingThemeUndo || !isCustomThemeId(themeId)) return;

        ensureThemeUndoContext(themeId);
        if (!themeEditTransaction) {
            themeEditTransaction = {
                themeId,
                beforeSnapshot: cloneThemeSnapshot(themeId),
            };
            clearThemeRedoStack(themeId);
        }

        clearThemeEditCommitTimer();
        themeEditCommitTimer = window.setTimeout(() => {
            flushThemeEditTransaction();
        }, THEME_EDIT_COMMIT_DELAY_MS);
        syncThemeCustomizationHistoryButtons(themeId);
    };

    const applyThemeSnapshot = (themeId, snapshot) => {
        if (!isCustomThemeId(themeId) || !snapshot) return false;

        clearThemeEditCommitTimer();
        themeEditTransaction = null;
        ensureThemeUndoContext(themeId);

        const nextCustomThemes = settings.get('customThemes');
        const nextCustomThemeBases = settings.get('customThemeBases');
        const nextCustomThemeBackgrounds = settings.get('customThemeBackgrounds');
        nextCustomThemes[themeId] = JSON.parse(JSON.stringify(snapshot.colors || {}));
        nextCustomThemeBases[themeId] = snapshot.baseThemeId === THEME_OLED_ID ? THEME_OLED_ID : THEME_DEFAULT_ID;
        nextCustomThemeBackgrounds[themeId] = normalizeThemeBackgroundSettings(snapshot.background);

        isApplyingThemeUndo = true;
        settings.set('customThemes', nextCustomThemes);
        settings.set('customThemeBases', nextCustomThemeBases);
        settings.set('customThemeBackgrounds', nextCustomThemeBackgrounds);
        isApplyingThemeUndo = false;
        syncThemeCustomizationHistoryButtons(themeId);
        return true;
    };

    const undoThemeCustomizationChange = () => {
        const currentTheme = settings.get('theme');
        if (!isCustomThemeId(currentTheme)) return false;

        ensureThemeUndoContext(currentTheme);

        if (themeEditTransaction && themeEditTransaction.themeId === currentTheme) {
            const { beforeSnapshot } = themeEditTransaction;
            const currentSnapshot = cloneThemeSnapshot(currentTheme);
            if (themeSnapshotsMatch(beforeSnapshot, cloneThemeSnapshot(currentTheme))) {
                themeEditTransaction = null;
                clearThemeEditCommitTimer();
                syncThemeCustomizationHistoryButtons(currentTheme);
                return false;
            }
            pushThemeRedoSnapshot(currentTheme, currentSnapshot);
            return applyThemeSnapshot(currentTheme, beforeSnapshot);
        }

        const previousSnapshot = themeUndoStack.pop();
        if (!previousSnapshot) return false;
        pushThemeRedoSnapshot(currentTheme, cloneThemeSnapshot(currentTheme));
        return applyThemeSnapshot(currentTheme, previousSnapshot);
    };

    const redoThemeCustomizationChange = () => {
        const currentTheme = settings.get('theme');
        if (!isCustomThemeId(currentTheme)) return false;

        ensureThemeUndoContext(currentTheme);
        const nextSnapshot = themeRedoStack.pop();
        if (!nextSnapshot) return false;

        pushThemeUndoSnapshot(currentTheme, cloneThemeSnapshot(currentTheme));
        return applyThemeSnapshot(currentTheme, nextSnapshot);
    };

    const updateThemeSettingsUI = () => {
        if (!themeSelect || !themeCustomizeRow || !customizeThemeBtn) return;

        const currentTheme = settings.get('theme');
        const isCustomTheme = isCustomThemeId(currentTheme);

        themeSelect.value = currentTheme;
        themeCustomizeRow.style.display = isCustomTheme ? '' : 'none';
        customizeThemeBtn.textContent = isCustomTheme
            ? `Edit ${THEME_OPTION_LABELS.get(currentTheme) || 'Theme'} Colors`
            : 'Customize Theme';

        if (!isCustomTheme && isThemeCustomizationOpen()) {
            closeThemeCustomizationModal();
        } else if (isThemeCustomizationOpen()) {
            syncThemeCustomizationModal();
        }

        syncSettingsRowSeparators();
    };

    const normalizeThemeColorCss = (value, fallback = '#000000') => decomposeThemeColor(value, fallback).css;

    const encodeCompactThemeColor = (value) => {
        const { hex, alpha } = decomposeThemeColor(value);
        const rgbHex = hex.replace('#', '').toLowerCase();
        const alphaByte = Math.max(0, Math.min(255, Math.round((alpha / 100) * 255)));
        return alphaByte >= 255
            ? rgbHex
            : `${rgbHex}${alphaByte.toString(16).padStart(2, '0')}`;
    };

    const decodeCompactThemeColor = (value, fallback) => {
        const compact = String(value ?? '').trim().toLowerCase();
        if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/.test(compact)) {
            return normalizeThemeColorCss(fallback, fallback);
        }

        if (compact.length === 6) {
            return `#${compact}`;
        }

        const r = parseInt(compact.slice(0, 2), 16);
        const g = parseInt(compact.slice(2, 4), 16);
        const b = parseInt(compact.slice(4, 6), 16);
        const alpha = Number((parseInt(compact.slice(6, 8), 16) / 255).toFixed(3));
        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    };

    const buildCompactThemeSlot = (themeColors, baseThemeId) => {
        const normalizedBaseThemeId = baseThemeId === THEME_OLED_ID ? THEME_OLED_ID : THEME_DEFAULT_ID;
        const presetColors = getThemePresetColors(normalizedBaseThemeId);
        const diffEntries = [];

        themeColorKeys.forEach((key, index) => {
            const currentColor = normalizeThemeColorCss(themeColors[key], presetColors[key]);
            const presetColor = normalizeThemeColorCss(presetColors[key], presetColors[key]);
            if (currentColor === presetColor) return;

            diffEntries.push(`${index.toString(36).padStart(2, '0')}${encodeCompactThemeColor(currentColor)}`);
        });

        return diffEntries.length > 0
            ? `${normalizedBaseThemeId === THEME_OLED_ID ? 'o' : 'd'},${diffEntries.join('.')}`
            : (normalizedBaseThemeId === THEME_OLED_ID ? 'o' : 'd');
    };

    const decodeCompactThemeSlot = (slotText) => {
        const slot = String(slotText ?? '').trim();
        const separatorIndex = slot.indexOf(',');
        const presetCode = separatorIndex === -1 ? slot : slot.slice(0, separatorIndex);
        const diffString = separatorIndex === -1 ? '' : slot.slice(separatorIndex + 1);
        const presetThemeId = presetCode === 'o' ? THEME_OLED_ID : THEME_DEFAULT_ID;
        const nextThemeColors = getThemePresetColors(presetThemeId);

        if (!diffString) {
            return {
                baseThemeId: presetThemeId,
                colors: nextThemeColors,
            };
        }

        diffString.split('.').forEach((entry) => {
            if (entry.length < 8) return;

            const index = parseInt(entry.slice(0, 2), 36);
            if (!Number.isInteger(index) || index < 0 || index >= themeColorKeys.length) return;

            const key = themeColorKeys[index];
            if (!key) return;

            nextThemeColors[key] = decodeCompactThemeColor(entry.slice(2), nextThemeColors[key]);
        });

        return {
            baseThemeId: presetThemeId,
            colors: nextThemeColors,
        };
    };

    const getSingleThemeTransferPayload = (themeId = settings.get('theme')) => {
        if (!isCustomThemeId(themeId)) return '';

        const customThemes = settings.get('customThemes');
        const customThemeBackgrounds = settings.get('customThemeBackgrounds');
        const payloadParts = [
            buildCompactThemeSlot(
                customThemes[themeId] || getThemePresetColors(THEME_DEFAULT_ID),
                getCustomThemeBaseId(themeId),
            ),
        ];
        const background = normalizeThemeBackgroundSettings(customThemeBackgrounds[themeId]);
        if (background.source === 'link' && background.url) {
            payloadParts.push(`bg:${encodeURIComponent(background.url)}`);
        }
        if (background.overlayColor !== DEFAULTS.backgroundImageOverlayColor) {
            payloadParts.push(`bgo:${encodeCompactThemeColor(background.overlayColor)}`);
        }
        return `ut3:${payloadParts.join('|')}`;
    };

    const applyImportedThemeToSelectedSlot = async (slotText, extraParts = []) => {
        const currentTheme = settings.get('theme');
        if (!isCustomThemeId(currentTheme)) {
            alert('Select a custom theme slot before importing theme text.');
            return false;
        }

        const decodedSlot = decodeCompactThemeSlot(slotText);
        const nextBackground = createDefaultThemeBackgroundSettings();
        extraParts.forEach((extraPart) => {
            if (String(extraPart).startsWith('bg:')) {
                try {
                    nextBackground.source = 'link';
                    nextBackground.url = decodeURIComponent(String(extraPart).slice(3));
                } catch (_) {
                }
                return;
            }
            if (String(extraPart).startsWith('bgo:')) {
                nextBackground.overlayColor = decodeCompactThemeColor(
                    String(extraPart).slice(4),
                    DEFAULTS.backgroundImageOverlayColor,
                );
            }
        });

        flushThemeEditTransaction();
        const previousSnapshot = cloneThemeSnapshot(currentTheme);
        const nextCustomThemes = settings.get('customThemes');
        const nextCustomThemeBases = settings.get('customThemeBases');
        const nextCustomThemeBackgrounds = settings.get('customThemeBackgrounds');
        const normalizedBackground = normalizeThemeBackgroundSettings(nextBackground);
        nextCustomThemes[currentTheme] = decodedSlot.colors;
        nextCustomThemeBases[currentTheme] = decodedSlot.baseThemeId;
        nextCustomThemeBackgrounds[currentTheme] = normalizedBackground;

        const nextSnapshot = {
            baseThemeId: decodedSlot.baseThemeId,
            colors: decodedSlot.colors,
            background: normalizedBackground,
        };
        if (!themeSnapshotsMatch(previousSnapshot, nextSnapshot)) {
            pushThemeUndoSnapshot(currentTheme, previousSnapshot);
            clearThemeRedoStack(currentTheme);
        }

        settings.set('customThemes', nextCustomThemes);
        settings.set('customThemeBases', nextCustomThemeBases);
        settings.set('customThemeBackgrounds', nextCustomThemeBackgrounds);

        if (normalizedBackground.source === 'link' && normalizedBackground.url) {
            try {
                await cacheLinkedBackgroundImage(normalizedBackground.url);
            } catch (error) {
                console.warn('Could not pre-cache imported background image link:', error);
            }
        }
        return true;
    };

    const applyImportedThemes = async (text) => {
        const compactText = String(text ?? '').trim();
        if (compactText.startsWith('ut3:')) {
            const payloadParts = compactText.slice(4).split('|').filter(Boolean);
            const [slotText = '', ...extraParts] = payloadParts;
            if (!slotText) {
                alert('Theme import is missing theme data.');
                return false;
            }
            return applyImportedThemeToSelectedSlot(slotText, extraParts);
        }

        if (compactText.startsWith('ut2:')) {
            flushThemeEditTransaction();

            const slotTexts = compactText.slice(4).split('|');
            const nextCustomThemes = settings.get('customThemes');
            const nextCustomThemeBases = settings.get('customThemeBases');
            const nextCustomThemeBackgrounds = Object.fromEntries(
                THEME_CUSTOM_IDS.map((themeId) => [themeId, createDefaultThemeBackgroundSettings()]),
            );
            const legacyBackgroundThemeId = isCustomThemeId(settings.get('theme')) ? settings.get('theme') : THEME_CUSTOM_IDS[0];
            THEME_CUSTOM_IDS.forEach((themeId, index) => {
                const slotText = slotTexts[index];
                if (!slotText) return;
                const decodedSlot = decodeCompactThemeSlot(slotText);
                nextCustomThemes[themeId] = decodedSlot.colors;
                nextCustomThemeBases[themeId] = decodedSlot.baseThemeId;
            });
            slotTexts.slice(THEME_CUSTOM_IDS.length).forEach((extraPart) => {
                const bgMatch = /^bg([1-3]):(.*)$/i.exec(String(extraPart));
                if (!bgMatch) return;
                const themeId = THEME_CUSTOM_IDS[Number(bgMatch[1]) - 1];
                if (!themeId) return;
                try {
                    nextCustomThemeBackgrounds[themeId] = normalizeThemeBackgroundSettings({
                        ...nextCustomThemeBackgrounds[themeId],
                        source: 'link',
                        url: decodeURIComponent(bgMatch[2]),
                    });
                } catch (_) {
                }
            });
            slotTexts.slice(THEME_CUSTOM_IDS.length).forEach((extraPart) => {
                if (!String(extraPart).startsWith('bg:')) return;
                try {
                    nextCustomThemeBackgrounds[legacyBackgroundThemeId] = normalizeThemeBackgroundSettings({
                        ...nextCustomThemeBackgrounds[legacyBackgroundThemeId],
                        source: 'link',
                        url: decodeURIComponent(String(extraPart).slice(3)),
                    });
                } catch (_) {
                }
            });
            slotTexts.slice(THEME_CUSTOM_IDS.length).forEach((extraPart) => {
                const overlayMatch = /^bgo([1-3]):(.*)$/i.exec(String(extraPart));
                if (!overlayMatch) return;
                const themeId = THEME_CUSTOM_IDS[Number(overlayMatch[1]) - 1];
                if (!themeId) return;
                nextCustomThemeBackgrounds[themeId] = normalizeThemeBackgroundSettings({
                    ...nextCustomThemeBackgrounds[themeId],
                    overlayColor: decodeCompactThemeColor(
                        overlayMatch[2],
                        DEFAULTS.backgroundImageOverlayColor,
                    ),
                });
            });
            slotTexts.slice(THEME_CUSTOM_IDS.length).forEach((extraPart) => {
                if (!String(extraPart).startsWith('bgo:')) return;
                nextCustomThemeBackgrounds[legacyBackgroundThemeId] = normalizeThemeBackgroundSettings({
                    ...nextCustomThemeBackgrounds[legacyBackgroundThemeId],
                    overlayColor: decodeCompactThemeColor(
                        String(extraPart).slice(4),
                        DEFAULTS.backgroundImageOverlayColor,
                    ),
                });
            });

            const currentTheme = settings.get('theme');
            const previousSnapshot = cloneThemeSnapshot(currentTheme);
            const nextSnapshot = isCustomThemeId(currentTheme)
                ? {
                    baseThemeId: nextCustomThemeBases[currentTheme],
                    colors: nextCustomThemes[currentTheme],
                    background: normalizeThemeBackgroundSettings(nextCustomThemeBackgrounds[currentTheme]),
                }
                : null;
            if (previousSnapshot && nextSnapshot && !themeSnapshotsMatch(previousSnapshot, nextSnapshot)) {
                pushThemeUndoSnapshot(currentTheme, previousSnapshot);
                clearThemeRedoStack(currentTheme);
            }

            settings.set('customThemes', nextCustomThemes);
            settings.set('customThemeBases', nextCustomThemeBases);
            settings.set('customThemeBackgrounds', nextCustomThemeBackgrounds);
            await Promise.allSettled(THEME_CUSTOM_IDS.map(async (themeId) => {
                const background = nextCustomThemeBackgrounds[themeId];
                if (background.source !== 'link' || !background.url) return;
                await cacheLinkedBackgroundImage(background.url);
            }));
            return true;
        }

        let parsed = null;
        try {
            parsed = JSON.parse(text);
        } catch (_) {
            alert('Theme import is not valid theme text or JSON.');
            return false;
        }

        if (!parsed || typeof parsed !== 'object') {
            alert('Theme import is missing theme data.');
            return false;
        }

        const currentThemes = settings.get('customThemes');
        if (parsed.type === 'ukratimer-themes' && parsed.customThemes && typeof parsed.customThemes === 'object') {
            flushThemeEditTransaction();
            const currentTheme = settings.get('theme');
            const previousSnapshot = cloneThemeSnapshot(currentTheme);
            const importedCurrentTheme = isCustomThemeId(currentTheme) ? parsed.customThemes[currentTheme] : null;
            const currentThemeBases = settings.get('customThemeBases');
            const currentThemeBackgrounds = settings.get('customThemeBackgrounds');
            const nextCustomThemeBases = parsed.customThemeBases && typeof parsed.customThemeBases === 'object'
                ? { ...currentThemeBases, ...parsed.customThemeBases }
                : currentThemeBases;
            const nextCustomThemeBackgrounds = parsed.customThemeBackgrounds && typeof parsed.customThemeBackgrounds === 'object'
                ? { ...currentThemeBackgrounds, ...parsed.customThemeBackgrounds }
                : currentThemeBackgrounds;
            const importedCurrentSnapshot = isCustomThemeId(currentTheme) && importedCurrentTheme
                ? {
                    baseThemeId: nextCustomThemeBases[currentTheme],
                    colors: importedCurrentTheme,
                    background: normalizeThemeBackgroundSettings(nextCustomThemeBackgrounds[currentTheme]),
                }
                : null;
            if (previousSnapshot && importedCurrentSnapshot && !themeSnapshotsMatch(previousSnapshot, importedCurrentSnapshot)) {
                pushThemeUndoSnapshot(currentTheme, previousSnapshot);
                clearThemeRedoStack(currentTheme);
            }
            settings.set('customThemes', { ...currentThemes, ...parsed.customThemes });
            settings.set('customThemeBases', nextCustomThemeBases);
            if (parsed.customThemeBackgrounds && typeof parsed.customThemeBackgrounds === 'object') {
                settings.set('customThemeBackgrounds', nextCustomThemeBackgrounds);
                await Promise.allSettled(THEME_CUSTOM_IDS.map(async (themeId) => {
                    const background = normalizeThemeBackgroundSettings(nextCustomThemeBackgrounds[themeId]);
                    if (background.source !== 'link' || !background.url) return;
                    await cacheLinkedBackgroundImage(background.url);
                }));
            } else if (typeof parsed.backgroundImageUrl === 'string') {
                const targetThemeId = isCustomThemeId(currentTheme) ? currentTheme : THEME_CUSTOM_IDS[0];
                const nextBackgrounds = settings.get('customThemeBackgrounds');
                nextBackgrounds[targetThemeId] = normalizeThemeBackgroundSettings({
                    source: parsed.backgroundImageUrl.trim() ? 'link' : 'none',
                    url: parsed.backgroundImageUrl.trim(),
                    overlayColor: typeof parsed.backgroundImageOverlayColor === 'string'
                        ? parsed.backgroundImageOverlayColor
                        : DEFAULTS.backgroundImageOverlayColor,
                });
                settings.set('customThemeBackgrounds', nextBackgrounds);
                if (parsed.backgroundImageUrl.trim()) {
                    try {
                        await cacheLinkedBackgroundImage(parsed.backgroundImageUrl.trim());
                    } catch (error) {
                        console.warn('Could not pre-cache imported background image link:', error);
                    }
                }
            }
            return true;
        }

        const importedColors = parsed.colors && typeof parsed.colors === 'object'
            ? parsed.colors
            : parsed;
        const currentTheme = settings.get('theme');
        if (!isCustomThemeId(currentTheme)) {
            alert('Select a custom theme slot before importing theme text.');
            return false;
        }

        flushThemeEditTransaction();
        const previousSnapshot = cloneThemeSnapshot(currentTheme);
        const currentThemeBaseId = getCustomThemeBaseId(currentTheme);
        const nextThemeColors = { ...settings.getActiveThemeColors() };
        THEME_COLOR_SECTIONS.forEach((section) => {
            section.items.forEach(({ key }) => {
                nextThemeColors[key] = decomposeThemeColor(importedColors[key], nextThemeColors[key]).css;
            });
        });

        const nextSnapshot = { baseThemeId: currentThemeBaseId, colors: nextThemeColors };
        if (!themeSnapshotsMatch(previousSnapshot, nextSnapshot)) {
            pushThemeUndoSnapshot(currentTheme, previousSnapshot);
            clearThemeRedoStack(currentTheme);
        }
        currentThemes[currentTheme] = nextThemeColors;
        settings.set('customThemes', currentThemes);
        return true;
    };

    const downloadThemeText = (text, filename) => {
        const blob = new Blob([text], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = filename;
        anchor.click();
        URL.revokeObjectURL(url);
    };

    const pickThemeFileText = async () => {
        if (window.showOpenFilePicker) {
            const [handle] = await window.showOpenFilePicker({
                types: [{
                    description: 'UkraTimer theme files',
                    accept: {
                        'application/json': ['.json'],
                        'text/plain': ['.txt'],
                    },
                }],
                multiple: false,
            });
            const file = await handle.getFile();
            return file.text();
        }

        return new Promise((resolve, reject) => {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = '.json,.txt';
            input.style.position = 'fixed';
            input.style.left = '-9999px';
            document.body.appendChild(input);

            input.addEventListener('change', () => {
                const file = input.files?.[0];
                document.body.removeChild(input);
                if (!file) {
                    reject(new Error('no-file'));
                    return;
                }
                file.text().then(resolve, reject);
            }, { once: true });

            input.addEventListener('cancel', () => {
                document.body.removeChild(input);
                reject(new Error('cancelled'));
            }, { once: true });

            input.click();
        });
    };

    const applyThemeColorChange = (key, nextColor) => {
        const currentTheme = settings.get('theme');
        if (!isCustomThemeId(currentTheme)) return;
        if (!nextColor) return;

        const nextCustomThemes = settings.get('customThemes');
        const currentColor = nextCustomThemes[currentTheme]?.[key];
        if (currentColor === nextColor) return;

        beginThemeEditTransaction(currentTheme);
        syncThemeColorControl(key, nextColor);

        nextCustomThemes[currentTheme][key] = nextColor;
        settings.set('customThemes', nextCustomThemes);
    };

    const flushDirectThemeColorSave = (key, controlMap = themeColorControls, debounceTimers = themeColorDebounceTimers) => {
        const controls = controlMap.get(key);
        if (!controls) return;

        const pendingTimer = debounceTimers.get(key);
        if (pendingTimer) {
            window.clearTimeout(pendingTimer);
            debounceTimers.delete(key);
        }

        const nextColor = composeThemeColor(
            controls.colorInput.value,
            controls.alphaInput ? controls.alphaInput.value : 100,
        );
        applyThemeColorChange(key, nextColor);
    };

    const scheduleDirectThemeColorSave = (key, controlMap = themeColorControls, debounceTimers = themeColorDebounceTimers) => {
        const existingTimer = debounceTimers.get(key);
        if (existingTimer) {
            window.clearTimeout(existingTimer);
        }

        debounceTimers.set(key, window.setTimeout(() => {
            debounceTimers.delete(key);
            flushDirectThemeColorSave(key, controlMap, debounceTimers);
        }, THEME_LIVE_EDIT_DEBOUNCE_MS));
    };

    const flushThemeColorSave = (key) => {
        flushDirectThemeColorSave(key, themeColorControls, themeColorDebounceTimers);
    };

    const scheduleThemeColorSave = (key) => {
        scheduleDirectThemeColorSave(key, themeColorControls, themeColorDebounceTimers);
    };

    const applyThemeBackgroundChange = (updater) => {
        const currentTheme = settings.get('theme');
        if (!isCustomThemeId(currentTheme)) return null;

        const nextCustomThemeBackgrounds = settings.get('customThemeBackgrounds');
        const currentBackground = normalizeThemeBackgroundSettings(nextCustomThemeBackgrounds[currentTheme]);
        const nextBackground = normalizeThemeBackgroundSettings(
            typeof updater === 'function' ? updater(currentBackground) : updater,
        );

        if (JSON.stringify(currentBackground) === JSON.stringify(nextBackground)) {
            return currentBackground;
        }

        beginThemeEditTransaction(currentTheme);
        nextCustomThemeBackgrounds[currentTheme] = nextBackground;
        settings.set('customThemeBackgrounds', nextCustomThemeBackgrounds);
        return nextBackground;
    };

    const commitThemeBackgroundImageLink = async () => {
        const currentTheme = settings.get('theme');
        if (!isCustomThemeId(currentTheme)) return false;

        const nextUrl = String(themeBackgroundImageUrlInput?.value || '').trim();
        const currentBackground = getThemeBackgroundSettings(currentTheme);
        const nextBackground = normalizeThemeBackgroundSettings({
            ...currentBackground,
            source: nextUrl ? 'link' : 'none',
            url: nextUrl,
        });
        const hasChanged = JSON.stringify(currentBackground) !== JSON.stringify(nextBackground);

        themeBackgroundImageModeOverride = 'link';

        if (hasChanged) {
            applyThemeBackgroundChange(nextBackground);
        } else {
            applyBackgroundImage();
            syncThemeBackgroundImageUI();
        }

        if (nextUrl) {
            try {
                await cacheLinkedBackgroundImage(nextUrl);
            } catch (error) {
                console.warn('Could not pre-cache background image link:', error);
                alert('The image link was saved, but offline caching failed for that URL.');
            }
        }

        return hasChanged;
    };

    const saveThemeColor = (key) => {
        flushThemeColorSave(key);
    };

    const flushThemeBackgroundOverlaySave = () => {
        if (themeBackgroundOverlayDebounceTimer) {
            window.clearTimeout(themeBackgroundOverlayDebounceTimer);
            themeBackgroundOverlayDebounceTimer = 0;
        }

        applyThemeBackgroundChange((background) => ({
            ...background,
            overlayColor: composeThemeColor(
                themeBackgroundOverlayColorInput?.value || '#000000',
                themeBackgroundOverlayAlphaInput?.value || 100,
            ),
        }));
    };

    const scheduleThemeBackgroundOverlaySave = () => {
        if (themeBackgroundOverlayDebounceTimer) {
            window.clearTimeout(themeBackgroundOverlayDebounceTimer);
        }
        themeBackgroundOverlayDebounceTimer = window.setTimeout(() => {
            themeBackgroundOverlayDebounceTimer = 0;
            flushThemeBackgroundOverlaySave();
        }, THEME_LIVE_EDIT_DEBOUNCE_MS);
    };

    const resetThemeColor = (key) => {
        const currentTheme = settings.get('theme');
        if (!isCustomThemeId(currentTheme)) return;

        const baseThemeColors = getThemePresetColors(getCustomThemeBaseId(currentTheme));
        applyThemeColorChange(key, baseThemeColors[key]);
    };

    const openThemeCustomizationModal = () => {
        const currentTheme = settings.get('theme');
        if (!themeCustomizationOverlayEl || !isCustomThemeId(currentTheme)) return;

        if (themeCustomizationCloseCleanupTimer) {
            window.clearTimeout(themeCustomizationCloseCleanupTimer);
            themeCustomizationCloseCleanupTimer = 0;
        }
        themeCustomizationOverlayEl.classList.remove('theme-customization-overlay-docked');
        themeCustomizationOverlayEl.classList.remove('theme-customization-overlay-docked-bottom-left');
        settingsOverlayEl?.classList.remove('theme-customization-host-docked');
        document.body.classList.remove('theme-customization-docked');
        ensureThemeUndoContext(currentTheme);
        syncThemeCustomizationModal();
        themeCustomizationOverlayEl.classList.add('active');
        setThemeCustomizationDockPosition('');
        syncThemeCustomizationDockButtons();
        settingsOverlayEl?.classList.remove('theme-customization-host-docked');
        settingsOverlayEl?.classList.remove('active');
    };

    const applyPresetToCurrentCustomTheme = (presetThemeId) => {
        const currentTheme = settings.get('theme');
        if (!isCustomThemeId(currentTheme)) return;

        flushThemeEditTransaction();
        const previousSnapshot = cloneThemeSnapshot(currentTheme);
        const nextCustomThemes = settings.get('customThemes');
        const nextCustomThemeBases = settings.get('customThemeBases');
        const nextCustomThemeBackgrounds = settings.get('customThemeBackgrounds');
        const preservedBackground = normalizeThemeBackgroundSettings(nextCustomThemeBackgrounds[currentTheme]);
        nextCustomThemes[currentTheme] = getThemePresetColors(presetThemeId);
        nextCustomThemeBases[currentTheme] = presetThemeId;
        nextCustomThemeBackgrounds[currentTheme] = preservedBackground;
        const nextSnapshot = {
            baseThemeId: presetThemeId,
            colors: nextCustomThemes[currentTheme],
            background: preservedBackground,
        };
        if (!themeSnapshotsMatch(previousSnapshot, nextSnapshot)) {
            pushThemeUndoSnapshot(currentTheme, previousSnapshot);
            clearThemeRedoStack(currentTheme);
        }
        settings.set('customThemes', nextCustomThemes);
        settings.set('customThemeBases', nextCustomThemeBases);
        settings.set('customThemeBackgrounds', nextCustomThemeBackgrounds);
    };

    themeColorControls.forEach((controls, key) => {
        controls.colorInput.addEventListener('input', () => scheduleThemeColorSave(key));
        controls.colorInput.addEventListener('change', () => saveThemeColor(key));
        controls.resetBtn?.addEventListener('click', () => resetThemeColor(key));

        if (controls.alphaInput) {
            controls.alphaInput.addEventListener('input', () => scheduleThemeColorSave(key));
            controls.alphaInput.addEventListener('change', () => saveThemeColor(key));
        }
    });

    simpleThemeColorControls.forEach((controls, key) => {
        if (SIMPLE_THEME_SEED_KEYS.includes(key)) {
            controls.colorInput.addEventListener('input', () => scheduleSimpleThemeColorSave(key));
            controls.colorInput.addEventListener('change', () => flushSimpleThemeColorSave(key));
            controls.alphaInput?.addEventListener('input', () => scheduleSimpleThemeColorSave(key));
            controls.alphaInput?.addEventListener('change', () => flushSimpleThemeColorSave(key));
            controls.resetBtn?.addEventListener('click', () => resetSimpleThemeColor(key));
            return;
        }

        controls.colorInput.addEventListener('input', () => scheduleDirectThemeColorSave(
            key,
            simpleThemeColorControls,
            simpleThemeColorDebounceTimers,
        ));
        controls.colorInput.addEventListener('change', () => flushDirectThemeColorSave(
            key,
            simpleThemeColorControls,
            simpleThemeColorDebounceTimers,
        ));
        controls.alphaInput?.addEventListener('input', () => scheduleDirectThemeColorSave(
            key,
            simpleThemeColorControls,
            simpleThemeColorDebounceTimers,
        ));
        controls.alphaInput?.addEventListener('change', () => flushDirectThemeColorSave(
            key,
            simpleThemeColorControls,
            simpleThemeColorDebounceTimers,
        ));
        controls.resetBtn?.addEventListener('click', () => resetThemeColor(key));
    });

    themeModeSimpleBtn?.addEventListener('click', () => {
        setThemeCustomizationColorMode(THEME_EDITOR_MODE_SIMPLE);
        themeModeSimpleBtn.blur();
    });
    themeModeFullBtn?.addEventListener('click', () => {
        setThemeCustomizationColorMode(THEME_EDITOR_MODE_FULL);
        themeModeFullBtn.blur();
    });
    themeCustomizationUndoBtn?.addEventListener('click', () => {
        if (themeCustomizationUndoBtn.disabled) return;
        undoThemeCustomizationChange();
        themeCustomizationUndoBtn.blur();
    });
    themeCustomizationRedoBtn?.addEventListener('click', () => {
        if (themeCustomizationRedoBtn.disabled) return;
        redoThemeCustomizationChange();
        themeCustomizationRedoBtn.blur();
    });
    registerShortcutTooltip(themeCustomizationUndoBtn, ['Ctrl', 'Z'], 'bottom');
    registerShortcutTooltip(themeCustomizationRedoBtn, ['Ctrl', 'Shift', 'Z'], 'bottom');
    syncThemeCustomizationModeUI();

    if (themeSelect) {
        themeSelect.value = settings.get('theme');
        themeSelect.onchange = () => {
            flushThemeEditTransaction();
            settings.set('theme', themeSelect.value);
            ensureThemeUndoContext(themeSelect.value);
            if (isThemeCustomizationOpen()) {
                if (isCustomThemeId(themeSelect.value)) {
                    syncThemeCustomizationModal();
                } else {
                    closeThemeCustomizationModal();
                }
            }
            themeSelect.blur();
        };
    }

    customizeThemeBtn?.addEventListener('click', openThemeCustomizationModal);
    themeCopyDefaultBtn?.addEventListener('click', () => applyPresetToCurrentCustomTheme(THEME_DEFAULT_ID));
    themeCopyOledBtn?.addEventListener('click', () => applyPresetToCurrentCustomTheme(THEME_OLED_ID));
    themeExportFileBtn?.addEventListener('click', () => {
        const text = getSingleThemeTransferPayload();
        if (!text) return;
        downloadThemeText(text, `ukratimer-theme-${formatDate(Date.now())}.txt`);
    });
    themeExportTextBtn?.addEventListener('click', async () => {
        const text = getSingleThemeTransferPayload();
        if (!text) return;
        let copied = false;
        try {
            await navigator.clipboard.writeText(text);
            copied = true;
        } catch (_) {
        }

        if (copied) {
            setThemeActionFeedback(themeExportTextBtn, 'Copied');
            return;
        }

        await customPrompt('Clipboard copy was blocked. Copy the selected theme text below.', text, 1000000, 'Export Theme As Text');
    });
    themeImportFileBtn?.addEventListener('click', async () => {
        try {
            const text = await pickThemeFileText();
            await applyImportedThemes(text);
        } catch (error) {
            if (error?.name === 'AbortError' || error?.message === 'cancelled' || error?.message === 'no-file') return;
            alert('Could not import theme file.');
        }
    });
    themeImportTextBtn?.addEventListener('click', async () => {
        const text = await customPrompt('Paste exported theme text or JSON for the currently selected custom slot.', '', 1000000, 'Import Theme From Text', 'ut3:d');
        if (!text || !text.trim()) return;
        await applyImportedThemes(text);
    });
    themeBackgroundImageModeSelect?.addEventListener('change', async () => {
        const currentTheme = settings.get('theme');
        if (!isCustomThemeId(currentTheme)) return;
        const nextMode = themeBackgroundImageModeSelect.value;
        if (nextMode === 'none') {
            themeBackgroundImageModeOverride = 'none';
            applyThemeBackgroundChange((background) => ({ ...background, source: 'none' }));
        } else if (nextMode === 'link') {
            themeBackgroundImageModeOverride = 'link';
            applyThemeBackgroundChange((background) => ({
                ...background,
                source: background.url ? 'link' : 'none',
            }));
        } else if (nextMode === 'upload') {
            themeBackgroundImageModeOverride = 'upload';
            if (hasAvailableBackgroundUpload(currentTheme)) {
                applyThemeBackgroundChange((background) => ({
                    ...background,
                    source: 'upload',
                }));
            }
        }
        applyBackgroundImage();
        syncThemeBackgroundImageUI();
        themeBackgroundImageModeSelect.blur();
    });
    themeBackgroundImageUploadBtn?.addEventListener('click', async () => {
        try {
            const currentTheme = settings.get('theme');
            if (!isCustomThemeId(currentTheme)) return;
            const file = await pickThemeImageFile();
            if (!await cacheUploadedBackgroundImage(currentTheme, file)) {
                throw new Error('background-upload-cache-unavailable');
            }
            liveBackgroundUploadPreviewUrl = URL.createObjectURL(file);
            liveBackgroundUploadPreviewThemeId = currentTheme;
            themeBackgroundImageModeOverride = 'upload';
            applyThemeBackgroundChange((background) => ({
                ...background,
                source: 'upload',
            }));
            applyBackgroundImage();
            syncThemeBackgroundImageUI();
            setThemeActionFeedback(themeBackgroundImageUploadBtn, 'Cached');
        } catch (error) {
            if (error?.name === 'AbortError' || error?.message === 'cancelled' || error?.message === 'no-file') return;
            if (error?.message === 'background-upload-cache-unavailable') {
                alert('This browser could not persist the uploaded background image.');
                return;
            }
            alert('Could not open that image file.');
        }
    });
    themeBackgroundImageClearUploadBtn?.addEventListener('click', async () => {
        const currentTheme = settings.get('theme');
        if (!isCustomThemeId(currentTheme)) return;
        themeBackgroundImageModeOverride = 'upload';
        await clearCachedBackgroundUpload(currentTheme);
        applyThemeBackgroundChange((background) => ({ ...background, source: 'none' }));
        applyBackgroundImage();
        syncThemeBackgroundImageUI();
    });
    themeBackgroundImageUrlInput?.addEventListener('blur', () => {
        void commitThemeBackgroundImageLink();
    });
    themeBackgroundImageUrlInput?.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        themeBackgroundImageUrlInput.blur();
    });
    themeBackgroundOverlayColorInput?.addEventListener('input', scheduleThemeBackgroundOverlaySave);
    themeBackgroundOverlayColorInput?.addEventListener('change', flushThemeBackgroundOverlaySave);
    themeBackgroundOverlayAlphaInput?.addEventListener('input', scheduleThemeBackgroundOverlaySave);
    themeBackgroundOverlayAlphaInput?.addEventListener('change', flushThemeBackgroundOverlaySave);
    themeBackgroundOverlayResetBtn?.addEventListener('click', () => {
        applyThemeBackgroundChange((background) => ({
            ...background,
            overlayColor: DEFAULTS.backgroundImageOverlayColor,
        }));
    });
    settings.on('change', (key) => {
        if (key === 'theme') {
            themeBackgroundImageModeOverride = '';
        }
        if (key !== 'theme' && key !== 'customThemes' && key !== 'customThemeBases' && key !== 'customThemeBackgrounds') return;
        updateThemeSettingsUI();
        scheduleScramblePreviewThemeRefresh();
        refreshTimeDistributionTheme();
    });
    settings.on('reset', () => {
        themeBackgroundImageModeOverride = '';
        updateThemeSettingsUI();
        refreshTimeDistributionTheme();
    });
    settings.on('change', (key) => {
        if (key !== 'settingsCollapsedSections') return;
        syncSettingsGroupCollapseUI();
        syncSettingsRowSeparators();
    });
    settings.on('reset', () => {
        syncSettingsGroupCollapseUI();
        syncSettingsRowSeparators();
    });
    initThemeBackgroundImage();
    syncThemeBackgroundImageUI();

    // Hide UI toggle
    const hideUIToggle = document.getElementById('setting-hide-ui');
    const centerTimerToggle = document.getElementById('setting-center-timer');
    const backgroundSpacebarToggle = document.getElementById('setting-background-spacebar');
    const backgroundSpacebarRow = backgroundSpacebarToggle?.closest('.setting-row') ?? null;
    const cameraBackgroundToggle = document.getElementById('setting-camera-background');
    const timeEntryRow = document.getElementById('setting-time-entry-row');
    const hardwareInputButton = document.getElementById('setting-hardware-input-btn');
    const stackmatDeviceRow = document.getElementById('setting-stackmat-device-row');
    const stackmatInputSelect = document.getElementById('setting-stackmat-input-select');
    const swipeDownGestureToggle = document.getElementById('setting-swipe-down-gesture');
    const swipeDownGestureRow = document.getElementById('setting-swipe-down-gesture-row');
    let syncSummarySettingsUI = () => { };
    const settingsGroupEls = Array.from(settingsOverlayEl?.querySelectorAll('.setting-group') || []);

    const syncSettingsGroupCollapseUI = () => {
        const collapsedSections = settings.get('settingsCollapsedSections') || {};
        settingsGroupEls.forEach((group) => {
            const sectionId = group.dataset.settingsSectionId;
            const toggleBtn = group.querySelector('[data-settings-section-toggle]');
            if (!sectionId || !toggleBtn) return;

            const isCollapsed = Boolean(collapsedSections[sectionId]);
            group.classList.toggle('collapsed', isCollapsed);
            toggleBtn.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
        });
    };

    settingsGroupEls.forEach((group) => {
        const sectionId = group.dataset.settingsSectionId;
        const toggleBtn = group.querySelector('[data-settings-section-toggle]');
        if (!sectionId || !toggleBtn) return;

        toggleBtn.addEventListener('click', () => {
            const isExpanded = toggleBtn.getAttribute('aria-expanded') !== 'false';
            const nextCollapsed = isExpanded;
            group.classList.toggle('collapsed', nextCollapsed);
            toggleBtn.setAttribute('aria-expanded', nextCollapsed ? 'false' : 'true');
            settings.set('settingsCollapsedSections', {
                ...settings.get('settingsCollapsedSections'),
                [sectionId]: nextCollapsed,
            });
            syncSettingsRowSeparators();
            toggleBtn.blur();
        });
    });

    syncSettingsGroupCollapseUI();

    syncSettingsRowSeparators = () => {
        const groups = settingsOverlayEl?.querySelectorAll('.setting-group');
        if (!groups) return;

        groups.forEach((group) => {
            const rows = Array.from(group.querySelectorAll('.setting-row'));
            rows.forEach((row) => row.classList.remove('setting-row-last-visible'));
            if (group.classList.contains('collapsed')) return;

            const visibleRows = rows.filter((row) => {
                if (row.hidden) return false;
                return window.getComputedStyle(row).display !== 'none';
            });

            const lastVisibleRow = visibleRows[visibleRows.length - 1];
            if (lastVisibleRow) {
                lastVisibleRow.classList.add('setting-row-last-visible');
            }
        });
    };

    const updateCenterTimerState = () => {
        if (!centerTimerToggle) return;

        const isMobile = mobileViewportQuery.matches;
        const hideUIEnabled = settings.get('hideUIWhileSolving');
        const shouldDisable = !isMobile && !hideUIEnabled;

        centerTimerToggle.disabled = shouldDisable;
        const row = centerTimerToggle.closest('.setting-row');
        if (row) {
            row.classList.toggle('setting-row-disabled', shouldDisable);
        }
    };

    const updateSwipeDownGestureVisibility = () => {
        if (!swipeDownGestureRow) return;
        swipeDownGestureRow.style.display = coarsePointerQuery.matches ? '' : 'none';
        syncSettingsRowSeparators();
    };

    const updateBackgroundSpacebarVisibility = () => {
        if (!backgroundSpacebarRow) return;
        backgroundSpacebarRow.style.display = finePointerQuery.matches && getSelectedTimeEntryMode() === TIME_ENTRY_MODE_TIMER ? '' : 'none';
        syncSettingsRowSeparators();
    };

    const updateMultiPhaseDetailVisibility = () => {
        const showDetailSettings = getConfiguredPhaseCount() > 1;
        [
            document.getElementById('setting-multi-phase-hide-splits')?.closest('.setting-row'),
            document.getElementById('setting-multi-phase-sound')?.closest('.setting-row'),
        ].forEach((row) => {
            if (!row) return;
            row.hidden = !showDetailSettings;
            row.style.display = showDetailSettings ? '' : 'none';
        });
        syncSettingsRowSeparators();
    };

    const updateTimeEntryVisibility = () => {
        if (!timeEntryRow) return;
        timeEntryRow.style.display = '';
        syncHardwareInputControls();
        syncCameraBackgroundSettingControls();
        if (stackmatDeviceRow) {
            const isStackmatMode = getSelectedTimeEntryMode() === TIME_ENTRY_MODE_STACKMAT;
            stackmatDeviceRow.hidden = !isStackmatMode;
            stackmatDeviceRow.style.display = isStackmatMode ? '' : 'none';
        }
        if (getSelectedTimeEntryMode() === TIME_ENTRY_MODE_STACKMAT) {
            void syncStackmatDeviceControls();
        }
        updateBackgroundSpacebarVisibility();
        syncSettingsRowSeparators();
    };

    const scopedSettingTargets = [
        { key: 'timerUpdate', controlId: 'setting-timer-update' },
        { key: 'timeEntryMode', controlId: 'setting-time-entry-mode', read: () => normalizeTimeEntryMode(settings.get('timeEntryMode')) },
        { key: 'multiPhaseCount', controlId: 'setting-multi-phase-count', read: () => getConfiguredPhaseCount() },
        { key: 'multiPhaseHideSplitsWhileSolving', controlId: 'setting-multi-phase-hide-splits' },
        { key: 'multiPhaseSoundEnabled', controlId: 'setting-multi-phase-sound' },
        { key: 'theme', controlId: 'setting-theme' },
        { key: 'animationMode', controlId: 'setting-animations' },
        { key: 'pillSize', controlId: 'setting-pill-size' },
        { key: 'backgroundSpacebarEnabled', controlId: 'setting-background-spacebar' },
        { key: 'showDelta', controlId: 'setting-show-delta' },
        { key: 'deltaReference', controlId: 'setting-delta-reference', read: () => String(settings.get('deltaReference') || '') },
        { key: 'newBestPopupEnabled', controlId: 'setting-new-best-popup' },
        { key: 'doubleClickPreventionEnabled', controlId: 'setting-double-click-prevention' },
        { key: 'inspectionTime', controlId: 'setting-inspection-time' },
        { key: 'inspectionAlerts', controlId: 'setting-inspection-alerts' },
        { key: 'hideUIWhileSolving', controlId: 'setting-hide-ui' },
        { key: 'centerTimer', controlId: 'setting-center-timer' },
        { key: 'largeScrambleText', controlId: 'setting-large-scramble-text' },
        { key: 'cameraBackgroundEnabled', controlId: 'setting-camera-background' },
        { key: 'displayFont', controlId: 'setting-display-font' },
        { key: 'summaryStatsPreset', controlId: 'setting-summary-stats-preset' },
        { key: 'summaryStatsCustom', controlId: 'setting-summary-stats-custom' },
        { key: 'solvesTableStat1', controlId: 'setting-solves-table-stat1', read: () => String(settings.get('solvesTableStat1') || DEFAULTS.solvesTableStat1) },
        { key: 'solvesTableStat2', controlId: 'setting-solves-table-stat2', read: () => String(settings.get('solvesTableStat2') || DEFAULTS.solvesTableStat2) },
        { key: TIME_TABLE_VERTICAL_GRID_LINES_SETTING, controlId: 'setting-time-table-vertical-grid-lines' },
        { key: 'graphTooltipDateEnabled', controlId: 'setting-graph-tooltip-date' },
        { key: 'graphLine1Stat', controlId: 'setting-graph-line1-stat', read: () => String(settings.get('graphLine1Stat') || DEFAULTS.graphLine1Stat) },
        { key: 'graphLine2Stat', controlId: 'setting-graph-line2-stat', read: () => String(settings.get('graphLine2Stat') || DEFAULTS.graphLine2Stat) },
        { key: 'graphLine3Stat', controlId: 'setting-graph-line3-stat', read: () => String(settings.get('graphLine3Stat') || DEFAULTS.graphLine3Stat) },
    ];
    const getScopeKeysForTarget = (target) => getLinkedSessionScopeKeys(target.key);
    const scopedSettingTargetKeys = new Set(scopedSettingTargets.flatMap((target) => getScopeKeysForTarget(target)));
    const nonPanelScopedSettingKeys = new Set(['mainStatsSource']);
    const missingScopedControlKeys = SESSION_SCOPABLE_SETTING_KEYS.filter((key) => (
        !scopedSettingTargetKeys.has(key)
        && !nonPanelScopedSettingKeys.has(key)
    ));
    if (missingScopedControlKeys.length > 0) {
        console.warn('Session-scopable settings without scope UI controls:', missingScopedControlKeys);
    }

    const getScopedControlValue = ({ key, read }) => {
        if (typeof read === 'function') return read();
        return settings.get(key);
    };

    const syncScopedControlValue = (target) => {
        const control = document.getElementById(target.controlId);
        if (!(control instanceof HTMLInputElement || control instanceof HTMLSelectElement || control instanceof HTMLTextAreaElement)) return;
        if (document.activeElement === control && (control.type === 'text' || control.tagName.toLowerCase() === 'textarea')) return;

        const value = getScopedControlValue(target);
        if (control instanceof HTMLInputElement && control.type === 'checkbox') {
            control.checked = Boolean(value);
            return;
        }
        control.value = String(value ?? '');
    };

    const syncScopedControlValues = (changedKey = '') => {
        scopedSettingTargets.forEach((target) => {
            if (changedKey && !getScopeKeysForTarget(target).includes(changedKey)) return;
            syncScopedControlValue(target);
        });
        updateCenterTimerState();
        updateTimeEntryVisibility();
        updateMultiPhaseDetailVisibility();
        syncScopeModeHardwareButtons();
        syncSummarySettingsUI();
        syncSettingsRowSeparators();
    };

    const syncSettingScopeControls = (changedKey = '') => {
        scopedSettingTargets.forEach((target) => {
            const { key, controlId } = target;
            if (changedKey && !getScopeKeysForTarget(target).includes(changedKey)) return;
            const control = document.getElementById(controlId);
            const scopeControl = control?.closest('.setting-row')?.querySelector(`[data-setting-scope-control="${key}"]`);
            if (!scopeControl) return;

            const currentScope = settings.getSettingScope(key);
            scopeControl.querySelectorAll('[data-setting-scope-value]').forEach((button) => {
                const isActive = button.dataset.settingScopeValue === currentScope;
                button.classList.toggle('active-toggle', isActive);
                button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
            });
        });
    };

    const createSettingScopeControl = (key, { muted = false } = {}) => {
        const scopeControl = document.createElement('div');
        scopeControl.className = `setting-scope-control${muted ? ' setting-scope-control-muted' : ''}`;
        scopeControl.dataset.settingScopeControl = key;
        scopeControl.setAttribute('aria-label', muted ? 'Setting storage scope unavailable' : 'Setting storage scope');
        scopeControl.innerHTML = `
                <button class="setting-scope-btn" type="button" data-setting-scope-value="${SETTING_SCOPE_GLOBAL}" aria-pressed="false">Global</button>
                <button class="setting-scope-btn" type="button" data-setting-scope-value="${SETTING_SCOPE_SESSION}" aria-pressed="false">Session</button>
            `;

        if (muted) {
            scopeControl.querySelectorAll('[data-setting-scope-value]').forEach((button) => {
                button.disabled = true;
                button.setAttribute('aria-disabled', 'true');
                const isGlobal = button.dataset.settingScopeValue === SETTING_SCOPE_GLOBAL;
                button.classList.toggle('active-toggle', isGlobal);
                button.setAttribute('aria-pressed', isGlobal ? 'true' : 'false');
            });
        }

        return scopeControl;
    };

    const installSettingScopeControls = () => {
        scopedSettingTargets.forEach((target) => {
            const { key, controlId } = target;
            if (!settings.canScopeSetting(key)) return;
            const control = document.getElementById(controlId);
            const row = control?.closest('.setting-row');
            if (!row || row.querySelector(`[data-setting-scope-control="${key}"]`)) return;

            row.classList.add('setting-row-has-scope');
            const scopeControl = createSettingScopeControl(key);
            row.append(scopeControl);

            scopeControl.addEventListener('click', (event) => {
                const button = event.target instanceof Element
                    ? event.target.closest('[data-setting-scope-value]')
                    : null;
                if (!(button instanceof HTMLButtonElement)) return;

                settings.setSettingScope(key, button.dataset.settingScopeValue || SETTING_SCOPE_GLOBAL);
                syncSettingScopeControls(key);
                syncScopedControlValues(key);
                button.blur();
            });
        });

        settingsOverlayEl?.querySelectorAll('.settings-body .setting-row').forEach((row, index) => {
            if (!(row instanceof HTMLElement)) return;
            if (row.querySelector('.setting-scope-control')) return;
            if (!row.querySelector(':scope > .setting-label')) return;
            if (row.classList.contains('setting-row-no-divider')) return;
            if (row.querySelector(':scope > button')) return;
            if (row.id === 'setting-stackmat-device-row') return;

            row.classList.add('setting-row-has-scope');
            row.append(createSettingScopeControl(`unavailable-${index}`, { muted: true }));
        });

        syncSettingScopeControls();
    };

    settings.on('scopeChange', (key) => {
        syncSettingScopeControls(key);
        syncScopedControlValues(key);
    });
    settings.on('change', (key) => {
        if (!scopedSettingTargetKeys.has(key)) return;
        syncScopedControlValues(key);
    });
    settings.on('sessionContextChange', () => {
        syncSettingScopeControls();
        syncScopedControlValues();
    });
    settings.on('reset', () => {
        syncSettingScopeControls();
        syncScopedControlValues();
    });

    if (hideUIToggle) {
        hideUIToggle.checked = settings.get('hideUIWhileSolving');

        hideUIToggle.onchange = () => {
            settings.set('hideUIWhileSolving', hideUIToggle.checked);
            updateCenterTimerState();
            hideUIToggle.blur();
        };
    }

    // Initial state sync and responsive listener
    updateCenterTimerState();
    updateSwipeDownGestureVisibility();
    updateBackgroundSpacebarVisibility();
    updateMultiPhaseDetailVisibility();
    updateTimeEntryVisibility();
    syncScopeModeHardwareButtons();
    syncCameraBackgroundSettingControls();

    const handleSettingsViewportChange = () => {
        updateCenterTimerState();
        updateSwipeDownGestureVisibility();
        updateBackgroundSpacebarVisibility();
        updateMultiPhaseDetailVisibility();
        updateTimeEntryVisibility();
        syncScopeModeHardwareButtons();
        void syncCameraBackgroundMode();
        syncSettingsRowSeparators();
    };

    if (typeof mobileViewportQuery.addEventListener === 'function') {
        mobileViewportQuery.addEventListener('change', handleSettingsViewportChange);
    } else {
        mobileViewportQuery.addListener(handleSettingsViewportChange);
    }

    if (typeof coarsePointerQuery.addEventListener === 'function') {
        coarsePointerQuery.addEventListener('change', handleSettingsViewportChange);
    } else {
        coarsePointerQuery.addListener(handleSettingsViewportChange);
    }

    if (typeof finePointerQuery.addEventListener === 'function') {
        finePointerQuery.addEventListener('change', handleSettingsViewportChange);
    } else {
        finePointerQuery.addListener(handleSettingsViewportChange);
    }

    // Center Timer toggle
    if (centerTimerToggle) {
        centerTimerToggle.checked = settings.get('centerTimer');
        centerTimerToggle.onchange = () => settings.set('centerTimer', centerTimerToggle.checked);
    }

    if (backgroundSpacebarToggle) {
        backgroundSpacebarToggle.checked = settings.get('backgroundSpacebarEnabled');
        backgroundSpacebarToggle.onchange = () => {
            settings.set('backgroundSpacebarEnabled', backgroundSpacebarToggle.checked);
            backgroundSpacebarToggle.blur();
        };
    }

    if (cameraBackgroundToggle) {
        cameraBackgroundToggle.checked = settings.get('cameraBackgroundEnabled') === true;
        cameraBackgroundToggle.onchange = () => {
            cameraBackgroundState.error = '';
            settings.set('cameraBackgroundEnabled', cameraBackgroundToggle.checked);
            setCameraBackgroundSuspended(false);
            cameraBackgroundToggle.blur();
        };
    }

    if (swipeDownGestureToggle) {
        swipeDownGestureToggle.checked = settings.get('swipeDownGestureEnabled');
        swipeDownGestureToggle.onchange = () => settings.set('swipeDownGestureEnabled', swipeDownGestureToggle.checked);
    }

    hardwareInputButton?.addEventListener('click', () => {
        void onHardwareInputActionButtonClick();
    });

    if (stackmatInputSelect) {
        stackmatInputSelect.value = String(settings.get('stackmatInputDeviceId') || '');
        stackmatInputSelect.addEventListener('change', () => {
            settings.set('stackmatInputDeviceId', stackmatInputSelect.value);
            if (getSelectedTimeEntryMode() === TIME_ENTRY_MODE_STACKMAT && _stackmatInput?.isConnected?.()) {
                currentHardwareSelectionTask += 1;
                void connectHardwareInput(TIME_ENTRY_MODE_STACKMAT, { selectionTaskId: currentHardwareSelectionTask });
            } else {
                void syncStackmatDeviceControls();
            }
            stackmatInputSelect.blur();
        });
    }

    const displayFontSelect = document.getElementById('setting-display-font');
    if (displayFontSelect) {
        displayFontSelect.value = settings.get('displayFont');
        if (!displayFontSelect.value) {
            displayFontSelect.value = DEFAULTS.displayFont;
        }
        displayFontSelect.onchange = () => {
            settings.set('displayFont', displayFontSelect.value);
            displayFontSelect.blur();
        };
    }

    const largeScrambleTextToggle = document.getElementById('setting-large-scramble-text');
    if (largeScrambleTextToggle) {
        largeScrambleTextToggle.checked = settings.get('largeScrambleText');
        largeScrambleTextToggle.onchange = () => settings.set('largeScrambleText', largeScrambleTextToggle.checked);
    }

    const summaryPresetSelect = document.getElementById('setting-summary-stats-preset');
    const summaryCustomRow = document.getElementById('setting-summary-stats-custom-row');
    const summaryCustomInput = document.getElementById('setting-summary-stats-custom');
    const summaryFeedback = document.getElementById('setting-summary-stats-feedback');

    const autoGrowSummaryCustomInput = () => {
        if (!summaryCustomInput) return;
        if (!summaryCustomInput.offsetParent) return;
        summaryCustomInput.style.height = '0px';
        summaryCustomInput.style.height = `${Math.max(summaryCustomInput.scrollHeight, 32)}px`;
    };

    const updateSummarySettingsUI = () => {
        if (!summaryPresetSelect || !summaryCustomRow || !summaryCustomInput || !summaryFeedback) return;

        const isCustom = summaryPresetSelect.value === 'custom';
        summaryCustomRow.style.display = isCustom ? 'flex' : 'none';

        if (isCustom) autoGrowSummaryCustomInput();

        if (!isCustom) {
            const presetTokens = getPresetSummaryTokens(summaryPresetSelect.value);
            summaryFeedback.classList.remove('is-error');
            summaryFeedback.textContent = `Will show: ${presetTokens.join(', ')}`;
            syncSettingsRowSeparators();
            return;
        }

        const parsed = parseSummaryStatInput(summaryCustomInput.value, { truncate: true });
        if (!parsed.ok) {
            summaryFeedback.classList.add('is-error');
            summaryFeedback.textContent = parsed.message;
            syncSettingsRowSeparators();
            return;
        }

        summaryFeedback.classList.remove('is-error');
        summaryFeedback.textContent = parsed.truncated
            ? `Will show first ${MAX_CUSTOM_SUMMARY_STATS}: ${parsed.tokens.join(', ')}`
            : parsed.tokens.length === 0
                ? 'Will show: none'
                : `Will show: ${parsed.tokens.join(', ')}`;
        syncSettingsRowSeparators();
    };
    syncSummarySettingsUI = updateSummarySettingsUI;

    if (summaryPresetSelect && summaryCustomRow && summaryCustomInput && summaryFeedback) {
        const savedPreset = String(settings.get('summaryStatsPreset') || 'basic').toLowerCase();
        summaryPresetSelect.value = (savedPreset in SUMMARY_STAT_PRESETS || savedPreset === 'custom') ? savedPreset : 'basic';

        const fallbackCustom = getConfiguredSummaryStatTokens().join(' ');
        summaryCustomInput.value = settings.get('summaryStatsCustom') || fallbackCustom;
        autoGrowSummaryCustomInput();
        updateSummarySettingsUI();

        summaryPresetSelect.onchange = () => {
            const preset = summaryPresetSelect.value;
            settings.set('summaryStatsPreset', preset);

            if (preset !== 'custom') {
                const tokens = getPresetSummaryTokens(preset);
                settings.set('summaryStatsList', tokens);
            } else {
                const parsed = parseSummaryStatInput(summaryCustomInput.value, { truncate: true });
                if (parsed.ok) settings.set('summaryStatsList', parsed.tokens);
            }

            updateSummarySettingsUI();
            summaryPresetSelect.blur();
        };

        summaryCustomInput.addEventListener('input', () => {
            autoGrowSummaryCustomInput();
            settings.set('summaryStatsCustom', summaryCustomInput.value);
            if (summaryPresetSelect.value !== 'custom') return;

            const parsed = parseSummaryStatInput(summaryCustomInput.value, { truncate: true });
            if (parsed.ok) {
                settings.set('summaryStatsList', parsed.tokens);
            }

            updateSummarySettingsUI();
        });
    }

    const solvesTableSettingRows = [
        { inputId: 'setting-solves-table-stat1', feedbackId: 'setting-solves-table-stat1-feedback', settingKey: 'solvesTableStat1', label: 'Column 1' },
        { inputId: 'setting-solves-table-stat2', feedbackId: 'setting-solves-table-stat2-feedback', settingKey: 'solvesTableStat2', label: 'Column 2' },
    ].map((row) => ({
        ...row,
        input: document.getElementById(row.inputId),
        feedback: document.getElementById(row.feedbackId),
    })).filter((row) => row.input && row.feedback);

    const timeTableVerticalGridLinesSelect = document.getElementById('setting-time-table-vertical-grid-lines');
    if (timeTableVerticalGridLinesSelect) {
        timeTableVerticalGridLinesSelect.value = String(
            settings.get(TIME_TABLE_VERTICAL_GRID_LINES_SETTING) || TIME_TABLE_VERTICAL_GRID_LINES_MULTI_PHASE_ONLY,
        );
        timeTableVerticalGridLinesSelect.onchange = () => {
            settings.set(TIME_TABLE_VERTICAL_GRID_LINES_SETTING, timeTableVerticalGridLinesSelect.value);
            timeTableVerticalGridLinesSelect.blur();
        };
    }

    if (solvesTableSettingRows.length) {
        const readSolvesTableSettingState = () => {
            const parsedRows = solvesTableSettingRows.map((row) => ({
                ...row,
                parsed: parseSolvesTableStatInput(row.input.value),
                duplicateLabel: '',
            }));
            const seen = new Map();

            parsedRows.forEach((row) => {
                if (!row.parsed.ok || row.parsed.empty) return;
                const firstSeen = seen.get(row.parsed.token);
                if (firstSeen) {
                    row.duplicateLabel = firstSeen;
                    return;
                }
                seen.set(row.parsed.token, row.label);
            });

            return parsedRows;
        };

        const updateSolvesTableSettingsUI = () => {
            const parsedRows = readSolvesTableSettingState();

            parsedRows.forEach((row) => {
                const { feedback, parsed, duplicateLabel } = row;
                if (!feedback) return;

                if (!parsed.ok) {
                    feedback.classList.add('is-error');
                    feedback.textContent = parsed.message;
                    return;
                }

                if (parsed.empty) {
                    feedback.classList.remove('is-error');
                    feedback.textContent = 'Hidden';
                    return;
                }

                if (duplicateLabel) {
                    feedback.classList.add('is-error');
                    feedback.textContent = `Already used in ${duplicateLabel}`;
                    return;
                }

                feedback.classList.remove('is-error');
                feedback.textContent = `Using ${parsed.token}`;
            });
        };

        solvesTableSettingRows.forEach(({ input, settingKey }) => {
            input.maxLength = MAX_ROLLING_STAT_INPUT_LENGTH;
            input.value = String(settings.get(settingKey) || '').slice(0, MAX_ROLLING_STAT_INPUT_LENGTH);
        });
        updateSolvesTableSettingsUI();

        solvesTableSettingRows.forEach(({ input, settingKey }) => {
            input.addEventListener('input', () => {
                const parsedRows = readSolvesTableSettingState();
                const currentRow = parsedRows.find((row) => row.settingKey === settingKey);
                if (currentRow?.parsed.ok && !currentRow.duplicateLabel) {
                    settings.set(settingKey, currentRow.parsed.token);
                }
                updateSolvesTableSettingsUI();
            });
        });
    }

    // Pill size select
    const pillSizeSelect = document.getElementById('setting-pill-size');
    pillSizeSelect.value = settings.get('pillSize');
    pillSizeSelect.onchange = () => {
        settings.set('pillSize', pillSizeSelect.value);
        pillSizeSelect.blur();
    };

    const dailyStreakGoalInput = document.getElementById('setting-daily-streak-goal');
    if (dailyStreakGoalInput) {
        const syncDailyStreakGoalInput = () => {
            dailyStreakGoalInput.value = String(normalizeDailyStreakGoal(settings.get('dailyStreakGoal'), 0));
        };

        const commitDailyStreakGoal = () => {
            const nextGoal = normalizeDailyStreakGoal(dailyStreakGoalInput.value, settings.get('dailyStreakGoal'));
            dailyStreakGoalInput.value = String(nextGoal);
            settings.set('dailyStreakGoal', nextGoal);
        };

        syncDailyStreakGoalInput();
        dailyStreakGoalInput.addEventListener('change', commitDailyStreakGoal);
        dailyStreakGoalInput.addEventListener('blur', commitDailyStreakGoal);
        settings.on('change', (key) => {
            if (key !== 'dailyStreakGoal') return;
            syncDailyStreakGoalInput();
        });
        settings.on('reset', syncDailyStreakGoalInput);
    }

    // Show delta toggle
    const deltaToggle = document.getElementById('setting-show-delta');
    deltaToggle.checked = settings.get('showDelta');
    deltaToggle.onchange = () => settings.set('showDelta', deltaToggle.checked);

    const deltaReferenceInput = document.getElementById('setting-delta-reference');
    const deltaReferenceFeedback = document.getElementById('setting-delta-reference-feedback');
    if (deltaReferenceInput && deltaReferenceFeedback) {
        deltaReferenceInput.maxLength = MAX_DELTA_REFERENCE_INPUT_LENGTH;
        deltaReferenceInput.value = String(settings.get('deltaReference') || '').slice(0, MAX_DELTA_REFERENCE_INPUT_LENGTH);

        const updateDeltaReferenceFeedback = () => {
            const parsed = parseDeltaReferenceInput(deltaReferenceInput.value);
            if (!parsed.ok) {
                deltaReferenceFeedback.classList.add('is-error');
                deltaReferenceFeedback.textContent = parsed.message;
                return null;
            }

            deltaReferenceFeedback.classList.remove('is-error');
            deltaReferenceFeedback.textContent = `Using ${parsed.label}`;
            return parsed;
        };

        updateDeltaReferenceFeedback();

        deltaReferenceInput.addEventListener('input', () => {
            const parsed = updateDeltaReferenceFeedback();
            if (!parsed) return;
            settings.set('deltaReference', parsed.empty ? '' : parsed.token);
        });
    }

    const newBestPopupToggle = document.getElementById('setting-new-best-popup');
    newBestPopupToggle.checked = settings.get('newBestPopupEnabled');
    newBestPopupToggle.onchange = () => settings.set('newBestPopupEnabled', newBestPopupToggle.checked);

    const doubleClickPreventionToggle = document.getElementById('setting-double-click-prevention');
    doubleClickPreventionToggle.checked = settings.get('doubleClickPreventionEnabled') !== false;
    doubleClickPreventionToggle.onchange = () => settings.set('doubleClickPreventionEnabled', doubleClickPreventionToggle.checked);

    const graphTooltipDateToggle = document.getElementById('setting-graph-tooltip-date');
    if (graphTooltipDateToggle) {
        graphTooltipDateToggle.checked = settings.get('graphTooltipDateEnabled');
        graphTooltipDateToggle.onchange = () => settings.set('graphTooltipDateEnabled', graphTooltipDateToggle.checked);
    }

    const graphLineSettingRows = [
        { inputId: 'setting-graph-line1-stat', feedbackId: 'setting-graph-line1-feedback', settingKey: 'graphLine1Stat' },
        { inputId: 'setting-graph-line2-stat', feedbackId: 'setting-graph-line2-feedback', settingKey: 'graphLine2Stat' },
        { inputId: 'setting-graph-line3-stat', feedbackId: 'setting-graph-line3-feedback', settingKey: 'graphLine3Stat' },
    ];

    graphLineSettingRows.forEach(({ inputId, feedbackId, settingKey }) => {
        const input = document.getElementById(inputId);
        const feedback = document.getElementById(feedbackId);
        if (!input || !feedback) return;

        input.maxLength = MAX_ROLLING_STAT_INPUT_LENGTH;
        input.value = String(settings.get(settingKey) || DEFAULTS[settingKey]).slice(0, MAX_ROLLING_STAT_INPUT_LENGTH);

        const updateFeedback = () => {
            const parsed = parseGraphLineStatInput(input.value);
            if (!parsed.ok) {
                feedback.classList.add('is-error');
                feedback.textContent = parsed.message;
                return false;
            }

            feedback.classList.remove('is-error');
            feedback.textContent = `Using ${parsed.token}`;
            return parsed.token;
        };

        updateFeedback();

        input.addEventListener('input', () => {
            const parsedToken = updateFeedback();
            if (!parsedToken) return;
            settings.set(settingKey, parsedToken);
        });
    });

    installSettingScopeControls();
    syncScopedControlValues();
    updateThemeSettingsUI();
    syncSettingsRowSeparators();

    const googleDriveStatus = document.getElementById('google-drive-status');
    const googleDriveAccountBtn = document.getElementById('btn-google-drive-account');
    const googleDriveExportBtn = document.getElementById('btn-google-drive-export');
    const googleDriveImportBtn = document.getElementById('btn-google-drive-import');
    const autoExportEvery100SolvesSelect = document.getElementById('setting-auto-export-every-100-solves');
    const autoExportEvery100SolvesGoogleDriveOption = autoExportEvery100SolvesSelect instanceof HTMLSelectElement
        ? autoExportEvery100SolvesSelect.querySelector(`option[value="${AUTO_EXPORT_EVERY_100_SOLVES_GOOGLE_DRIVE}"]`)
        : null;
    let googleDriveBusy = false;

    const setGoogleDriveStatus = (message, tone = '') => {
        if (!googleDriveStatus) return;
        googleDriveStatus.textContent = message;
        googleDriveStatus.classList.toggle('is-error', tone === 'error');
        googleDriveStatus.classList.toggle('is-success', tone === 'success');
    };

    const syncAutoExportEvery100SolvesControl = () => {
        if (!(autoExportEvery100SolvesSelect instanceof HTMLSelectElement)) return;

        const connected = hasGoogleDriveSession();
        autoExportEvery100SolvesSelect.value = getAutoExportEvery100SolvesMode();
        autoExportEvery100SolvesSelect.title = connected
            ? ''
            : 'Sign in to Google to use Google Drive auto export.';

        if (autoExportEvery100SolvesGoogleDriveOption instanceof HTMLOptionElement) {
            autoExportEvery100SolvesGoogleDriveOption.textContent = connected
                ? 'Google Drive'
                : 'Google Drive (sign in first)';
        }
    };

    const fallbackGoogleDriveAutoExportToRemindWithStatus = ({
        popupMessage = GOOGLE_DRIVE_AUTO_EXPORT_DISCONNECTED_MESSAGE,
        statusMessage = 'Google Drive needs permission again. Auto export was switched to Remind.',
        statusTone = 'error',
        showPopupMessage = true,
    } = {}) => {
        const downgraded = fallbackGoogleDriveAutoExportToRemind({
            popupMessage,
            showPopupMessage,
        });

        if (downgraded && statusMessage) {
            setGoogleDriveStatus(statusMessage, statusTone);
        }

        syncAutoExportEvery100SolvesControl();
        return downgraded;
    };

    const reportGoogleDriveError = (message) => {
        if (isSettingsPanelBlocking()) {
            setGoogleDriveStatus(message, 'error');
            return;
        }

        alert(message);
    };

    const ensureGoogleDriveSession = async () => {
        return ensureGoogleDriveSessionForExport({
            onMissingSession: () => {
                const downgraded = fallbackGoogleDriveAutoExportToRemindWithStatus();
                if (!downgraded) {
                    setGoogleDriveStatus('Google Drive needs permission again. Reconnect your account to continue.', 'error');
                }
            },
        });
    };

    if (autoExportEvery100SolvesSelect instanceof HTMLSelectElement) {
        syncAutoExportEvery100SolvesControl();
        autoExportEvery100SolvesSelect.onchange = async () => {
            const nextMode = normalizeAutoExportEvery100Solves(autoExportEvery100SolvesSelect.value, {
                defaultValue: DEFAULTS.autoExportEvery100Solves,
            });

            if (nextMode === AUTO_EXPORT_EVERY_100_SOLVES_GOOGLE_DRIVE) {
                if (!isGoogleDriveSyncConfigured()) {
                    setGoogleDriveStatus('Google Drive sync is not configured in this build.', 'error');
                    syncAutoExportEvery100SolvesControl();
                    autoExportEvery100SolvesSelect.blur();
                    return;
                }

                let connected = false;
                try {
                    connected = await ensureGoogleDriveSessionForExport({
                        onMissingSession: () => {
                            setGoogleDriveStatus('Google login is required before enabling Google Drive auto export.', 'error');
                        },
                    });
                } catch (error) {
                    setGoogleDriveStatus(error?.message || 'Could not verify your Google Drive session right now.', 'error');
                    syncAutoExportEvery100SolvesControl();
                    autoExportEvery100SolvesSelect.blur();
                    return;
                }

                if (!connected) {
                    syncAutoExportEvery100SolvesControl();
                    autoExportEvery100SolvesSelect.blur();
                    return;
                }
            }

            settings.set('autoExportEvery100Solves', nextMode);
            syncAutoExportEvery100SolvesControl();
            if (nextMode === AUTO_EXPORT_EVERY_100_SOLVES_GOOGLE_DRIVE) {
                void refreshGoogleDriveStatus();
            }
            autoExportEvery100SolvesSelect.blur();
        };

        settings.on('change', (key) => {
            if (key !== 'autoExportEvery100Solves') return;
            syncAutoExportEvery100SolvesControl();
        });
        settings.on('reset', syncAutoExportEvery100SolvesControl);
    }

    const syncGoogleDriveAccountButton = () => {
        if (!googleDriveAccountBtn) return;

        const configured = isGoogleDriveSyncConfigured();
        const connected = hasGoogleDriveSession();

        googleDriveAccountBtn.disabled = !configured || googleDriveBusy;
        googleDriveAccountBtn.textContent = connected
            ? 'Google Account Connected'
            : 'Connect Google Account';
        googleDriveAccountBtn.removeAttribute('title');
        delete googleDriveAccountBtn.dataset.shortcutTooltipAction;
        delete googleDriveAccountBtn.dataset.shortcutTooltipKeys;
        delete googleDriveAccountBtn.dataset.shortcutTooltipPlacement;
    };

    const syncGoogleDriveButtons = () => {
        const configured = isGoogleDriveSyncConfigured();
        const connected = hasGoogleDriveSession();

        syncGoogleDriveAccountButton();
        syncAutoExportEvery100SolvesControl();

        if (googleDriveExportBtn) {
            googleDriveExportBtn.disabled = !configured || googleDriveBusy || !connected;
        }

        if (googleDriveImportBtn) {
            googleDriveImportBtn.disabled = !configured || googleDriveBusy || !connected;
        }

        syncScopeModeHardwareButtons();
    };

    const setConnectedGoogleDriveBackupStatus = (file) => {
        const modifiedAt = file?.modifiedTime ? Date.parse(file.modifiedTime) : NaN;
        const accountPrefix = 'Connected. ';

        if (!file) {
            setGoogleDriveStatus(`${accountPrefix}No cloud backup found yet.`, 'success');
        } else if (Number.isFinite(modifiedAt)) {
            setGoogleDriveStatus(`${accountPrefix}Cloud backup last updated ${formatDateTime(modifiedAt)}.`, 'success');
        } else {
            setGoogleDriveStatus(`${accountPrefix}Cloud backup is available.`, 'success');
        }
    };

    const refreshGoogleDriveStatus = async () => {
        syncGoogleDriveButtons();

        if (!isGoogleDriveSyncConfigured()) {
            const downgraded = fallbackGoogleDriveAutoExportToRemindWithStatus({
                popupMessage: 'Google Drive auto export switched to Remind because Google Drive sync is not configured in this build.',
                statusMessage: 'Google Drive sync is not configured in this build. Auto export was switched to Remind.',
                statusTone: 'error',
            });
            if (downgraded) {
                syncGoogleDriveButtons();
                return;
            }
            setGoogleDriveStatus('Add a Google OAuth client ID in index.html to enable cloud backup.', 'error');
            return;
        }

        if (!hasGoogleDriveSession()) {
            const downgraded = fallbackGoogleDriveAutoExportToRemindWithStatus({
                statusMessage: 'Google Drive needs permission again. Auto export was switched to Remind.',
                statusTone: 'error',
            });
            if (downgraded) {
                syncGoogleDriveButtons();
                return;
            }
            setGoogleDriveStatus('Connect Google Drive to sync a backup file across your devices.');
            return;
        }

        try {
            const info = await getGoogleDriveBackupInfo();
            setConnectedGoogleDriveBackupStatus(info?.file);
        } catch (error) {
            setGoogleDriveStatus(error?.message || 'Could not read Google Drive backup status.', 'error');
        } finally {
            syncGoogleDriveButtons();
        }
    };

    if (googleDriveAccountBtn) {
        googleDriveAccountBtn.onclick = async () => {
            if (hasGoogleDriveSession()) {
                const confirmed = await customConfirm('Sign out of Google Drive?');
                if (!confirmed) return;

                googleDriveBusy = true;
                syncGoogleDriveButtons();
                setGoogleDriveStatus('Signing out of Google Drive...');

                try {
                    await signOutOfGoogleDrive();
                    const downgraded = fallbackGoogleDriveAutoExportToRemindWithStatus({
                        popupMessage: 'Google Drive auto export switched to Remind because you signed out of Google.',
                        statusMessage: 'Signed out of Google Drive. Auto export was switched to Remind.',
                        statusTone: '',
                    });
                    if (!downgraded) {
                        setGoogleDriveStatus('Signed out of Google Drive.');
                    }
                } catch (error) {
                    setGoogleDriveStatus(error?.message || 'Could not sign out of Google Drive.', 'error');
                } finally {
                    googleDriveBusy = false;
                    syncGoogleDriveButtons();
                }
                return;
            }

            googleDriveBusy = true;
            syncGoogleDriveButtons();
            setGoogleDriveStatus('Redirecting to Google sign-in...');

            try {
                await connectGoogleDrive();
                await refreshGoogleDriveStatus();
            } catch (error) {
                setGoogleDriveStatus(error?.message || 'Google Drive connection failed.', 'error');
            } finally {
                googleDriveBusy = false;
                syncGoogleDriveButtons();
            }
        };
    }

    if (googleDriveExportBtn) {
        googleDriveExportBtn.onclick = async () => {
            const confirmed = await customConfirm('This will overwrite the existing Google Drive cloud save. Continue?');
            if (!confirmed) return;

            googleDriveBusy = true;
            syncGoogleDriveButtons();
            setGoogleDriveStatus('Exporting backup to Google Drive...');

            try {
                const savedFile = await exportGoogleDriveBackupAndPersistCheckpoint(null, {
                    onMissingSession: () => {
                        const downgraded = fallbackGoogleDriveAutoExportToRemindWithStatus();
                        if (!downgraded) {
                            setGoogleDriveStatus('Google Drive needs permission again. Reconnect your account to continue.', 'error');
                        }
                    },
                });
                const modifiedAt = savedFile?.modifiedTime ? Date.parse(savedFile.modifiedTime) : Date.now();
                setGoogleDriveStatus(`Cloud backup updated ${formatDateTime(modifiedAt)}.`, 'success');
            } catch (error) {
                setGoogleDriveStatus(error?.message || 'Cloud export failed.', 'error');
            } finally {
                googleDriveBusy = false;
                syncGoogleDriveButtons();
            }
        };
    }

    if (googleDriveImportBtn) {
        googleDriveImportBtn.onclick = async () => {
            googleDriveBusy = true;
            syncGoogleDriveButtons();
            setGoogleDriveStatus('Checking Google Drive backup...');
            let didBeginImport = false;

            try {
                if (!(await ensureGoogleDriveSession())) return;
                const { file, text } = await importBackupFromGoogleDrive();
                let data = null;

                try {
                    data = JSON.parse(text);
                } catch (_) {
                    throw new Error('Google Drive backup is not valid JSON.');
                }

                if (!data || typeof data !== 'object') {
                    throw new Error('Google Drive backup is missing timer data.');
                }

                closeSettingsPanel({ isPopState: true });

                const importMode = await confirmImportMode(
                    'Choose how to import this Google Drive backup. Merge keeps solves that are missing from the backup. Rewrite replaces everything.',
                );

                if (!importMode) {
                    setConnectedGoogleDriveBackupStatus(file);
                    return;
                }

                await settings.waitForPendingSessionSettingsPersistence();
                await beginImportProgress('backup');
                didBeginImport = true;
                const { importAll } = await ensureStorageModule();
                await importAll(data, {
                    mode: importMode,
                    onProgress: applyImportProgress,
                });
                await waitForNextPaint();
                location.reload();
                return;
            } catch (error) {
                if (didBeginImport) {
                    failImportProgress('backup');
                }
                reportGoogleDriveError(error?.message || 'Cloud import failed.');
            } finally {
                googleDriveBusy = false;
                syncGoogleDriveButtons();
            }
        };
    }

    // After the OAuth redirect flow, the URL may contain an auth_session
    // hash fragment and auth_success/auth_error query params.
    // Consume the session ID from the hash first (stores it in localStorage),
    // then clean up the query params for a tidy URL.
    consumeAuthSession();

    const authReturnParams = new URLSearchParams(window.location.search);
    const authError = authReturnParams.get('auth_error') || '';
    if (authReturnParams.has('auth_success') || authReturnParams.has('auth_error')) {
        authReturnParams.delete('auth_success');
        authReturnParams.delete('auth_error');
        const cleanSearch = authReturnParams.toString();
        const cleanUrl = window.location.pathname + (cleanSearch ? `?${cleanSearch}` : '') + window.location.hash;
        window.history.replaceState(null, '', cleanUrl);
    }

    // Restore the Google Drive session from the auth Worker on init,
    // then refresh the UI status. This replaces the old localStorage hydration.
    void (async () => {
        if (authError) {
            const authErrorMessage = authError === 'access_denied'
                ? 'Google Drive access was denied.'
                : `Google Drive connection failed (${authError}).`;
            const downgraded = fallbackGoogleDriveAutoExportToRemindWithStatus({
                popupMessage: GOOGLE_DRIVE_AUTO_EXPORT_DISCONNECTED_MESSAGE,
                statusMessage: authErrorMessage,
                statusTone: 'error',
                showPopupMessage: getAutoExportEvery100SolvesMode() === AUTO_EXPORT_EVERY_100_SOLVES_GOOGLE_DRIVE,
            });
            if (!downgraded) {
                setGoogleDriveStatus(authErrorMessage, 'error');
            }
            syncGoogleDriveButtons();
            return;
        }

        // Try to silently restore the session (calls /auth/token on the Worker).
        try {
            await restoreGoogleDriveSession();
        } catch (error) {
            setGoogleDriveStatus(error?.message || 'Could not verify your Google Drive session right now.', 'error');
            syncGoogleDriveButtons();
            return;
        }
        await refreshGoogleDriveStatus();
    })();

    // // Export
    // document.getElementById('btn-export').onclick = async () => {
    //     const data = await exportAll();
    //     const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    //     const url = URL.createObjectURL(blob);
    //     const a = document.createElement('a');
    //     a.href = url;
    //     a.download = `ukratimer-backup-${formatDate(Date.now())}.json`;
    //     a.click();
    //     URL.revokeObjectURL(url);
    // };

    // Export as csTimer
    document.getElementById('btn-export-cstimer').onclick = async () => {
        await exportCsTimerFile({ persistCheckpoint: true });
    };

    // Import — uses modern File System Access API (Chrome/Edge) to avoid
    // the <input type="file"> change-event bugs entirely. Falls back to
    // a one-shot file input for Firefox/Safari.
    document.getElementById('btn-import').onclick = async () => {
        let text = '';
        try {
            if (window.showOpenFilePicker) {
                // Promise-based: no change events, no re-firing
                const [handle] = await window.showOpenFilePicker({
                    types: [{
                        description: 'Timer backup files',
                        accept: {
                            'application/json': ['.json'],
                            'text/plain': ['.txt'],
                            'text/csv': ['.csv'],
                        },
                    }],
                    multiple: false,
                });
                const file = await handle.getFile();
                text = await file.text();
            } else {
                // Fallback for browsers without showOpenFilePicker
                text = await new Promise((resolve, reject) => {
                    const inp = document.createElement('input');
                    inp.type = 'file';
                    inp.accept = '.json,.txt,.csv';
                    inp.style.position = 'fixed';
                    inp.style.left = '-9999px';
                    document.body.appendChild(inp);

                    inp.addEventListener('change', () => {
                        const f = inp.files[0];
                        document.body.removeChild(inp);
                        if (!f) { reject(new Error('no-file')); return; }
                        f.text().then(resolve, reject);
                    }, { once: true });

                    inp.addEventListener('cancel', () => {
                        document.body.removeChild(inp);
                        reject(new Error('cancelled'));
                    }, { once: true });

                    inp.click();
                });
            }

            let data = null;
            let isJsonImport = false;
            try {
                data = JSON.parse(text);
                isJsonImport = true;
            } catch (_) {
                data = null;
            }
            // Close UI without popping history to avoid back-navigation race condition
            // and ensure confirmation is visible (history state is reused by customConfirm)
            closeSettingsPanel({ isPopState: true });

            const importMode = await confirmImportMode(
                'Choose how to import this file. Merge keeps solves that are missing from the import. Rewrite replaces everything.',
            );

            if (importMode) {
                await settings.waitForPendingSessionSettingsPersistence();
                const storageMod = await ensureStorageModule();
                const importSource = isJsonImport && storageMod.isCsTimerFormat(data)
                    ? 'cstimer'
                    : isJsonImport && data && typeof data === 'object'
                        ? 'backup'
                        : 'csv';
                await beginImportProgress(importSource);

                if (isJsonImport && storageMod.isCsTimerFormat(data)) {
                    await storageMod.importCsTimer(data, {
                        mode: importMode,
                        onProgress: applyImportProgress,
                    });
                } else if (isJsonImport && data && typeof data === 'object') {
                    await storageMod.importAll(data, {
                        mode: importMode,
                        onProgress: applyImportProgress,
                    });
                } else {
                    await storageMod.importSessionCsv(text, {
                        mode: importMode,
                        onProgress: applyImportProgress,
                    });
                }
                await waitForNextPaint();
                location.reload();
            }
        } catch (e) {
            // Silently ignore user-cancelled or AbortError
            if (e.name === 'AbortError') return;
            if (e.message === 'cancelled' || e.message === 'no-file') return;
            failImportProgress();
            console.error('Import failed:', {
                message: e?.message || String(e),
                stack: e?.stack || null,
                preview: text.slice(0, 500),
            });
            const storageMod = await ensureStorageModule().catch(() => null);
            alert(storageMod?.isTwistyTimerOtherTimersCsvFormat?.(text)
                ? storageMod.TWISTY_TIMER_OTHER_TIMERS_EXPORT_MESSAGE
                : 'Invalid file format.');
        }
    };
}

function initShortcutsOverlay() {
    shortcutsOverlayEl = document.getElementById('shortcuts-overlay');
    renderKeyboardShortcuts();

    document.getElementById('shortcuts-close').onclick = closeKeyboardShortcutsOverlay;
    let _shortcutsMouseDownTarget = null;
    let _shortcutsMouseUpTarget = null;
    shortcutsOverlayEl.addEventListener('mousedown', (e) => {
        _shortcutsMouseDownTarget = e.target;
    });
    shortcutsOverlayEl.addEventListener('mouseup', (e) => {
        _shortcutsMouseUpTarget = e.target;
    });
    shortcutsOverlayEl.addEventListener('click', (e) => {
        if (_shortcutsMouseDownTarget === shortcutsOverlayEl && _shortcutsMouseUpTarget === shortcutsOverlayEl) closeKeyboardShortcutsOverlay();
        _shortcutsMouseDownTarget = null;
        _shortcutsMouseUpTarget = null;
    });

    document.addEventListener('keydown', (e) => {
        if (e.code === 'Escape' && shortcutsOverlayEl.classList.contains('active')) {
            e.preventDefault();
            e.stopImmediatePropagation();
            closeKeyboardShortcutsOverlay();
        }
    });
}

// ──── Init ────
init();
