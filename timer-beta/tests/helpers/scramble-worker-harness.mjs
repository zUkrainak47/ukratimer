import fs from 'node:fs';
import vm from 'node:vm';
const base = new URL('../../js/scramblers/', import.meta.url);
export function createScrambleWorkerContext(postMessage = () => {}) {
    const context = vm.createContext({ URL, Date, Math, setTimeout, clearTimeout, postMessage, location: { href: 'http://localhost/scramble-worker.js' } });
    context.self = context;
    context.importScripts = (name) => vm.runInContext(fs.readFileSync(new URL(name.split('?')[0], base), 'utf8'), context);
    vm.runInContext(fs.readFileSync(new URL('scramble-worker.js', base), 'utf8'), context);
    return context;
}

// Runs the actual vendored scrambler and worker protocol, with async delivery.
export class ScrambleWorkerHarness {
    static instances = [];
    constructor() {
        this.listeners = new Map();
        this.requests = [];
        this.context = createScrambleWorkerContext((data) => {
            queueMicrotask(() => this.listeners.get('message')?.({ data: structuredClone(data) }));
        });
        ScrambleWorkerHarness.instances.push(this);
    }
    addEventListener(type, callback) { this.listeners.set(type, callback); }
    postMessage(data) {
        this.requests.push(structuredClone(data));
        queueMicrotask(() => this.context.onmessage({ data: structuredClone(data) }));
    }
    terminate() { this.listeners.clear(); }
}
