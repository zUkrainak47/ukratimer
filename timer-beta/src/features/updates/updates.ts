export type Status =
  | 'development'
  | 'invalid'
  | 'unsupported'
  | 'idle'
  | 'checking'
  | 'current'
  | 'available'
  | 'installing'
  | 'ready'
  | 'offline'
  | 'failed'
  | 'conflict';

export interface UpdateState {
  status: Status;
  ready: boolean;
}

export interface Ports {
  workers?: ServiceWorkerContainer;
  online(): boolean;
  owns(worker: ServiceWorker | null): worker is ServiceWorker;
  register(): Promise<ServiceWorkerRegistration | undefined>;
  identify(worker: ServiceWorker, signal: AbortSignal): Promise<string | null>;
  release(signal: AbortSignal): Promise<string>;
  notify(registration: ServiceWorkerRegistration, worker: ServiceWorker | null): void;
  reload(registration: ServiceWorkerRegistration, worker: ServiceWorker): Promise<boolean>;
}

function validBuild(id: string | null | undefined): id is string {
  return !!id && /^[a-f0-9]{20}$/.test(id);
}

export type Updates = ReturnType<typeof createUpdates>;

export function createUpdates(marker: string | undefined, development: boolean, ports: Ports) {
  const running = !development && validBuild(marker) ? marker : null;
  const { workers, owns } = ports;
  const unavailable = development
    ? 'development'
    : !running
      ? 'invalid'
      : !workers
        ? 'unsupported'
        : null;
  const initialController = workers?.controller ?? null;
  const previousBeta = owns(initialController);
  const lifetime = new AbortController();
  const listeners = new Set<(state: UpdateState) => void>();
  let registration: ServiceWorkerRegistration | undefined;
  let registering: Promise<void> | undefined;
  let checking: AbortController | undefined;
  const watched = new Set<ServiceWorker>();
  let installing: ServiceWorker | null = null;
  let observed: ServiceWorker | null = null;
  let installedId: string | null = null;
  let notified: ServiceWorker | null = null;
  let activating: ServiceWorker | null = null;
  let revision = 0;
  let available: string | null = null;
  let result: 'idle' | 'failed' | 'offline' = 'idle';

  // An installed candidate takes precedence over the controller it would replace.
  // Never infer identity from the registration URL, or reload into a stale target.
  function target() {
    const waiting = registration?.waiting;
    if (waiting && waiting.state === 'installed' && owns(waiting)) return waiting;
    const active = registration?.active;
    return active && active === workers?.controller && owns(active) && active.state === 'activated'
      ? active
      : null;
  }

  function readyWorker() {
    return observed && observed === target() && installedId && installedId !== running ? observed : null;
  }

  function state(): UpdateState {
    const ready = !!readyWorker();
    if (unavailable) return { status: unavailable, ready };
    if (checking) return { status: 'checking', ready };
    if (result !== 'idle') return { status: result, ready };
    if (registration?.installing || registration?.active?.state === 'activating')
      return { status: 'installing', ready };
    if (ready) return { status: available && available !== installedId ? 'conflict' : 'ready', ready };
    if (!available) return { status: 'idle', ready };
    if (available !== running) return { status: 'available', ready };
    // A waiting same-build worker still has to take control.
    const current = installedId === running && observed === target() && !registration?.waiting;
    return { status: current ? 'current' : 'failed', ready };
  }

  function publish() {
    const next = state();
    for (const listener of listeners) listener(next);
  }

  const identities = new WeakMap<ServiceWorker, Promise<string | null>>();
  async function inspect() {
    if (!registration || lifetime.signal.aborted) return;
    const ticket = ++revision;
    const worker = target();
    if (observed !== worker) {
      observed = worker;
      installedId = null;
      if (notified && notified !== worker && registration.active !== notified) {
        notified = null;
        ports.notify(registration, null);
      }
    }
    publish();
    if (!worker) return;
    let reply = identities.get(worker);
    if (!reply) {
      reply = ports.identify(worker, lifetime.signal).catch(() => null);
      identities.set(worker, reply);
    }
    const id = await reply;
    if (!validBuild(id)) identities.delete(worker);
    if (ticket !== revision || worker !== target() || lifetime.signal.aborted) return;
    installedId = validBuild(id) ? id : null;
    if (installedId === running) {
      if (notified === worker) {
        notified = null;
        ports.notify(registration, null);
      }
      if (registration.waiting === worker && activating !== worker) {
        try {
          worker.postMessage({ type: 'SKIP_WAITING' });
          activating = worker;
        } catch {
          result = 'failed';
        }
      }
    } else if ((installedId || (previousBeta && worker !== initialController)) && notified !== worker) {
      // Preserve the legacy automatic notice for a non-responding beta worker.
      notified = worker;
      ports.notify(registration, worker);
    }
    publish();
  }

  function onChange() {
    if (!registration || lifetime.signal.aborted) return;
    const { installing: next, waiting, active } = registration;
    // controllerchange may precede the activated state. Keep watching through
    // activation, and drop superseded workers and failed candidates promptly.
    const continuing = (waiting && watched.has(waiting)) || (active && watched.has(active));
    const pending = [next, waiting, active].filter(
      (worker): worker is ServiceWorker =>
        !!worker && !['activated', 'redundant'].includes(worker.state),
    );
    for (const worker of watched) {
      if (!pending.includes(worker)) {
        worker.removeEventListener('statechange', onChange);
        watched.delete(worker);
      }
    }
    for (const worker of pending) {
      if (watched.has(worker)) continue;
      worker.addEventListener('statechange', onChange);
      watched.add(worker);
    }

    if (installing?.state === 'redundant' && !next) {
      result = 'failed';
      available = null;
    } else {
      result = 'idle';
      // Keep the manual snapshot through the installation it observed.
      if (!checking && !continuing) available = null;
    }
    installing = next;
    void inspect();
  }

  async function connect() {
    const reg = await ports.register();
    if (!reg || lifetime.signal.aborted) return;
    registration = reg;
    workers?.addEventListener('controllerchange', onChange);
    reg.addEventListener('updatefound', onChange);
    onChange();
  }

  function start() {
    if (unavailable || lifetime.signal.aborted) return;
    if (registration) {
      // A rejected first installation can leave a detached registration.
      if (registration.active || registration.waiting || registration.installing) return;
      registration.removeEventListener('updatefound', onChange);
      workers?.removeEventListener('controllerchange', onChange);
      registration = undefined;
    }
    registering ??= connect()
      .catch((error) => {
        console.warn('Service worker registration failed:', error);
      })
      .finally(() => {
        registering = undefined;
      });
    return registering;
  }

  async function verify(signal: AbortSignal) {
    await start();
    if (signal.aborted) return;
    if (!ports.online()) {
      result = 'offline';
      return;
    }
    if (!registration) throw new Error('Registration unavailable');
    const before = target();
    const release = await ports.release(signal);
    if (signal.aborted) return;
    if (before && before !== target() && target()) {
      // A newer installation or controller owns the status, even if its ID
      // reply is still in flight. Discard the older host snapshot.
      await inspect();
      if (!signal.aborted && !readyWorker()) result = 'failed';
      return;
    }
    if (!validBuild(release)) throw new Error('Invalid release');
    available = release;
    if (!registration.installing && registration.active?.state !== 'activating') {
      await registration.update();
    }
    if (signal.aborted) return;
    await inspect();
  }

  async function check() {
    if (unavailable || checking || lifetime.signal.aborted) return;
    const initialWorker = target();
    const attempt = new AbortController();
    checking = attempt;
    result = 'idle';
    available = null;
    publish();
    // Registration and browser installation are shared with automatic detection.
    // Only the manual attempt expires. A late install still owns its state changes.
    const timeout = setTimeout(() => attempt.abort(), 10000);
    try {
      await Promise.race([
        verify(attempt.signal),
        new Promise((_, reject) =>
          attempt.signal.addEventListener('abort', () => reject(), { once: true }),
        ),
      ]);
    } catch {
      // A late rejection cannot displace a worker installed during this check.
      if (!target() || initialWorker === target() || !readyWorker()) {
        available = null;
        result = ports.online() ? 'failed' : 'offline';
      }
    } finally {
      clearTimeout(timeout);
      attempt.abort();
      checking = undefined;
      if (!lifetime.signal.aborted) publish();
    }
  }

  return {
    running,
    start,
    check,
    state,
    clearCurrentResult() {
      if (state().status !== 'current') return;
      available = null;
      publish();
    },
    subscribe(listener: (state: UpdateState) => void) {
      listeners.add(listener);
      listener(state());
      return () => {
        listeners.delete(listener);
      };
    },
    async reload() {
      const worker = readyWorker();
      if (!worker || !registration || checking || lifetime.signal.aborted) return false;
      return ports.reload(registration, worker);
    },
    dispose() {
      lifetime.abort();
      checking?.abort();
      listeners.clear();
      for (const worker of watched) worker.removeEventListener('statechange', onChange);
      watched.clear();
      registration?.removeEventListener('updatefound', onChange);
      workers?.removeEventListener('controllerchange', onChange);
    },
  };
}
