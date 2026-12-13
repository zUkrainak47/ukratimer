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
            let aborted = false;
            const tx = {
                abort() { aborted = true; },
                objectStoreNames: { contains: (name) => [names].flat().includes(name) },
                objectStore(name) {
                    const records = stores[name];
                    const request = (callback) => {
                        const req = {};
                        queueMicrotask(() => {
                            if (aborted) return;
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
                        index(field) {
                            return { openCursor: range => this.openCursor(range, field) };
                        },
                        openCursor: (range, field = 'id') => {
                            const req = {};
                            const rows = [...records.values()].filter(row => inRange(row[field], range));
                            let index = 0;
                            const next = () => queueMicrotask(() => {
                                if (aborted) return;
                                const row = rows[index++];
                                req.result = row ? {
                                    value: recordRead([row])[0],
                                    delete: () => request(() => records.delete(row.id)),
                                    continue: next,
                                } : null;
                                req.onsuccess?.({ target: req });
                            });
                            next();
                            return req;
                        },
                        add: (row) => request(() => {
                            if (records.has(row.id)) return tx.abort();
                            records.set(row.id, structuredClone(row));
                            return row.id;
                        }),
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
            setTimeout(() => aborted ? tx.onabort?.({ target: tx }) : tx.oncomplete?.(), 0);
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
        IDBKeyRange: {
            bound: (lower, upper) => ({ lower, upper }),
            only: value => ({ lower: value, upper: value }),
        },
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

