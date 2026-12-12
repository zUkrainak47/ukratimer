// Both real DB implementations share this isolated store. Record the actual
// chunks returned, so a tail write cannot disguise a full-session read.
export function createStorageHarness() {
    const stores = { sessions: new Map(), solveChunks: new Map(), solves: new Map() };
    const reads = [], writes = [];
    const storage = new Map([['cubetimer_db_v2_ready', '1'], ['cubetimer_activeSessionId', '"source"']]);
    const inRange = (key, range) => !range || (key >= range.lower && key <= range.upper);
    const database = {
        objectStoreNames: { contains: (name) => name in stores },
        close() {},
        transaction(names) {
            const tx = {
                objectStoreNames: { contains: (name) => [names].flat().includes(name) },
                objectStore(name) {
                    const records = stores[name];
                    const request = (callback) => {
                        const req = {};
                        queueMicrotask(() => {
                            req.result = callback();
                            req.onsuccess?.({ target: req });
                        });
                        return req;
                    };
                    const recordRead = (rows) => {
                        if (name === 'solveChunks') reads.push(...rows.map((row) => ({ sessionId: row.sessionId, chunkIndex: row.chunkIndex })));
                        return structuredClone(rows);
                    };
                    return {
                        get: (key) => request(() => recordRead(records.has(key) ? [records.get(key)] : [])[0]),
                        getAll: (range) => request(() => recordRead([...records.entries()]
                            .filter(([key]) => inRange(key, range)).sort(([a], [b]) => a < b ? -1 : 1).map(([, row]) => row))),
                        count: () => request(() => records.size),
                        openCursor: () => {
                            const req = {};
                            const rows = [...records.values()];
                            let index = 0;
                            const next = () => queueMicrotask(() => {
                                req.result = index < rows.length ? {
                                    value: recordRead([rows[index++]])[0],
                                    continue: next,
                                } : null;
                                req.onsuccess?.({ target: req });
                            });
                            next();
                            return req;
                        },
                        put: (row) => request(() => {
                            if (name === 'solveChunks') writes.push({ sessionId: row.sessionId, chunkIndex: row.chunkIndex });
                            records.set(row.id, structuredClone(row));
                            return row.id;
                        }),
                        clear: () => request(() => records.clear()),
                        delete: (keyOrRange) => request(() => {
                            if (typeof keyOrRange === 'object') {
                                [...records.keys()].filter((key) => inRange(key, keyOrRange)).forEach((key) => records.delete(key));
                            } else records.delete(keyOrRange);
                        }),
                    };
                },
            };
            // All requests and dependent requests settle in microtasks first.
            setTimeout(() => tx.oncomplete?.(), 0);
            return tx;
        },
    };
    return {
        reads, writes, stores,
        indexedDB: {
            open() {
                const request = { result: database };
                queueMicrotask(() => request.onsuccess?.({ target: request }));
                return request;
            },
        },
        IDBKeyRange: { bound: (lower, upper) => ({ lower, upper }) },
        localStorage: {
            getItem: (key) => storage.get(key) ?? null,
            setItem: (key, value) => storage.set(key, String(value)),
            removeItem: (key) => storage.delete(key),
        },
        document: {
            body: { classList: { toggle() {}, add() {}, remove() {} } },
            documentElement: { style: { setProperty() {} } },
            querySelector: () => null,
        },
        resetCounts() { reads.length = writes.length = 0; },
    };
}

