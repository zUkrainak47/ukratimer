export const STORAGE_PREFIX = 'cubetimer_';

const beforeDataExportHooks = new Set();

export function registerBeforeDataExportHook(callback) {
    if (typeof callback !== 'function') {
        return () => { };
    }

    beforeDataExportHooks.add(callback);
    return () => {
        beforeDataExportHooks.delete(callback);
    };
}

export async function runBeforeDataExportHooks() {
    if (beforeDataExportHooks.size === 0) return;

    await Promise.all(
        Array.from(beforeDataExportHooks, (callback) => callback()),
    );
}

/**
 * Load data from localStorage.
 * @param {string} key
 * @param {*} defaultValue
 * @returns {*}
 */
export function load(key, defaultValue = null) {
    try {
        const raw = localStorage.getItem(STORAGE_PREFIX + key);
        if (raw === null) return defaultValue;
        return JSON.parse(raw);
    } catch (e) {
        console.warn(`Failed to load ${key}:`, e);
        return defaultValue;
    }
}

/**
 * Save data to localStorage.
 * @param {string} key
 * @param {*} data
 */
export function save(key, data) {
    try {
        localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(data));
        return true;
    } catch (e) {
        console.error(`Failed to save ${key}:`, e);
        return false;
    }
}

/**
 * Remove a key from localStorage.
 * @param {string} key
 */
export function remove(key) {
    localStorage.removeItem(STORAGE_PREFIX + key);
}
