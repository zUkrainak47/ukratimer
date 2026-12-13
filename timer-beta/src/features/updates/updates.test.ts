import { afterEach, expect, test, vi } from 'vitest';
import { createUpdates, type Ports } from './updates.ts';

const a = 'aaaaaaaaaaaaaaaaaaaa';
const b = 'bbbbbbbbbbbbbbbbbbbb';
const c = 'cccccccccccccccccccc';
function worker(id: string, state: ServiceWorkerState = 'activated') {
  return Object.assign(new EventTarget(), { id, state, postMessage: vi.fn() });
}

function fixture() {
  const active = worker(a);
  type Worker = typeof active;
  const container = Object.assign(new EventTarget(), { controller: active });
  const reg = Object.assign(new EventTarget(), {
    active,
    installing: null as Worker | null,
    waiting: null as Worker | null,
    update: vi.fn(async () => {}),
  });
  const register = vi.fn(async () => reg as unknown as ServiceWorkerRegistration);
  const notify = vi.fn();
  const identify = vi.fn(async (w: ServiceWorker): Promise<string | null> => Reflect.get(w, 'id'));
  const release = vi.fn<Ports['release']>(async () => a);
  const online = vi.fn(() => true);
  const reload = vi.fn(async () => true);
  const ports: Ports = {
    workers: container as unknown as ServiceWorkerContainer,
    owns: (w): w is ServiceWorker => w !== null,
    register,
    identify,
    release,
    online,
    notify,
    reload,
  };
  const updates = createUpdates(a, false, ports);
  function install(id: string) {
    const candidate = worker(id, 'installing');
    reg.installing = candidate;
    reg.dispatchEvent(new Event('updatefound'));
    return (success: boolean) => {
      reg.installing = null;
      if (success) reg.waiting = candidate;
      candidate.state = success ? 'installed' : 'redundant';
      candidate.dispatchEvent(new Event('statechange'));
    };
  }
  function claim(next: Worker) {
    reg.waiting = null;
    container.controller = reg.active = next;
    container.dispatchEvent(new Event('controllerchange'));
  }
  return {
    ports,
    updates,
    reg,
    register,
    notify,
    identify,
    release,
    online,
    reload,
    install,
    claim,
    container,
  };
}

afterEach(() => vi.useRealTimers());

test('manual and deferred starts share registration, listeners and a single concurrent check', async () => {
  const { updates, register, release, reg, container } = fixture();
  const pending = Promise.withResolvers<ServiceWorkerRegistration>();
  register.mockReturnValueOnce(pending.promise);
  const listen = vi.spyOn(reg, 'addEventListener');
  const unlisten = vi.spyOn(container, 'removeEventListener');
  const check = updates.check();
  expect(updates.state().status).toBe('checking');
  await updates.check();
  const start = updates.start();
  pending.resolve(reg as unknown as ServiceWorkerRegistration);
  await Promise.all([start, check]);
  expect(register).toHaveBeenCalledTimes(1);
  expect(listen).toHaveBeenCalledTimes(1);
  expect(reg.update).toHaveBeenCalledTimes(1);
  expect(release).toHaveBeenCalledTimes(1);
  expect(updates.state()).toEqual({ status: 'current', ready: false });
  updates.dispose();
  expect(unlisten).toHaveBeenCalledWith('controllerchange', expect.any(Function));
});

test('different remote ID alone cannot make an update ready, even on rollback', async () => {
  const { updates, release, reload } = fixture();
  release.mockResolvedValue('00000000000000000000');
  await updates.check();
  expect(updates.state()).toEqual({ status: 'available', ready: false });
  expect(await updates.reload()).toBe(false);
  expect(reload).not.toHaveBeenCalled();
});

test('shares an installing worker, observes failure and allows a later successful retry', async () => {
  const { updates, release, reg, install, notify } = fixture();
  await updates.start();
  const finish = install(b);
  release.mockResolvedValue(b);
  await updates.check();
  expect(reg.update).not.toHaveBeenCalled();
  expect(updates.state()).toEqual({ status: 'installing', ready: false });
  finish(false);
  expect(updates.state()).toEqual({ status: 'failed', ready: false });
  expect(notify).not.toHaveBeenCalled();
  reg.update.mockImplementationOnce(async () => install(b)(true));
  await updates.check();
  expect(updates.state()).toEqual({ status: 'ready', ready: true });
  expect(notify).toHaveBeenCalledTimes(1);
});

test('waiting and then active build stays distinct from the running build, even offline', async () => {
  const { updates, reg, release, notify, online, reload, claim } = fixture();
  const next = worker(b, 'installed');
  reg.waiting = next;
  await updates.start();
  expect(updates.state().ready).toBe(true);
  online.mockReturnValue(false);
  await updates.check();
  expect(updates.state()).toEqual({ status: 'offline', ready: true });
  expect(release).not.toHaveBeenCalled();
  next.state = 'activating';
  claim(next);
  next.state = 'activated';
  next.dispatchEvent(new Event('statechange'));
  await Promise.resolve();
  expect(updates.state()).toEqual({ status: 'ready', ready: true });
  online.mockReturnValue(true);
  release.mockResolvedValue(b);
  await updates.check();
  expect(notify).toHaveBeenCalledTimes(1);
  expect(updates.running).toBe(a);
  await updates.reload();
  expect(reload).toHaveBeenCalledWith(reg, next);
});

test('different installed and hosted builds never imply currency or readiness of the hosted release', async () => {
  const { updates, reg, release } = fixture();
  reg.waiting = worker(b, 'installed');
  await updates.check();
  expect(updates.state().status).toBe('conflict');
  release.mockResolvedValue(c);
  await updates.check();
  expect(updates.state().status).toBe('conflict');
  release.mockResolvedValue(b);
  await updates.check();
  expect(updates.state().status).toBe('ready');
});

test('late worker identity and host replies cannot displace a newer controller', async () => {
  const { updates, reg, identify, claim, notify, release } = fixture();
  const identity = Promise.withResolvers<string>();
  const network = Promise.withResolvers<string>();
  reg.waiting = worker(b, 'installed');
  identify.mockReturnValueOnce(identity.promise);
  release.mockReturnValueOnce(network.promise);
  await updates.start();
  const check = updates.check();
  await Promise.resolve();
  const next = worker(c);
  claim(next);
  await Promise.resolve();
  identity.resolve(b);
  network.resolve(a);
  await check;
  expect(updates.state()).toEqual({ status: 'ready', ready: true });
  expect(notify).toHaveBeenCalledTimes(1);
  expect(notify).toHaveBeenCalledWith(reg, next);
});

test('a late rejected update cannot conceal a newly installed worker', async () => {
  const { updates, reg, install, release } = fixture();
  release.mockResolvedValue(b);
  reg.update.mockImplementationOnce(async () => {
    install(b)(true);
    throw new Error('stale');
  });
  await updates.check();
  expect(updates.state()).toEqual({ status: 'ready', ready: true });
});

test('an unanswered worker identity fails closed and can be retried', async () => {
  const { updates, identify } = fixture();
  identify.mockResolvedValue(null);
  await updates.check();
  expect(updates.state()).toEqual({ status: 'failed', ready: false });
  identify.mockResolvedValue(a);
  await updates.check();
  expect(updates.state().status).toBe('current');
});

test('invalid host markers, network errors and update rejection can be retried', async () => {
  const { updates, release, reg } = fixture();
  release.mockResolvedValueOnce('garbage').mockRejectedValueOnce(new Error('Network'));
  reg.update.mockRejectedValueOnce(new Error('Update'));
  for (const status of ['failed', 'failed', 'failed', 'current']) {
    await updates.check();
    expect(updates.state().status).toBe(status);
  }
});

test('timeout aborts the request and ignores a late completion after retry', async () => {
  vi.useFakeTimers();
  const { updates, release, reg } = fixture();
  const pending = Promise.withResolvers<string>();
  release.mockReturnValueOnce(pending.promise);
  const check = updates.check();
  await vi.advanceTimersByTimeAsync(10001);
  await check;
  expect(release.mock.calls[0][0].aborted).toBe(true);
  expect(updates.state().status).toBe('failed');
  await updates.check();
  pending.resolve(b);
  await Promise.resolve();
  expect(reg.update).toHaveBeenCalledTimes(1);
  expect(updates.state().status).toBe('current');
  expect(vi.getTimerCount()).toBe(0);
});

test('timeout leaves automatic install monitoring intact, disposal cancels further work', async () => {
  vi.useFakeTimers();
  const { updates, reg, release, install, notify } = fixture();
  const pending = Promise.withResolvers<void>();
  release.mockResolvedValue(b);
  reg.update.mockReturnValueOnce(pending.promise);
  const check = updates.check();
  await vi.advanceTimersByTimeAsync(10001);
  await check;
  expect(updates.state().status).toBe('failed');
  install(b)(true);
  pending.resolve();
  await vi.advanceTimersByTimeAsync(0);
  expect(updates.state().status).toBe('ready');
  const finish = install(c);
  const remove = vi.spyOn(reg.installing!, 'removeEventListener');
  updates.dispose();
  finish(true);
  await Promise.resolve();
  expect(remove).toHaveBeenCalledTimes(1);
  expect(notify).toHaveBeenCalledTimes(1);
});

test('development, unsupported and malformed release environments do no work', async () => {
  const { ports, register, release } = fixture();
  for (const [marker, dev, status] of [
    [undefined, true, 'development'],
    [undefined, false, 'invalid'],
    ['xyz', false, 'invalid'],
    [a, false, 'unsupported'],
  ] as const) {
    const updates = createUpdates(marker, dev, { ...ports, workers: undefined });
    await updates.start();
    await updates.check();
    expect(updates.state().status).toBe(status);
    expect(updates.running).toBe(marker === a ? a : null);
  }
  expect(register).not.toHaveBeenCalled();
  expect(release).not.toHaveBeenCalled();
});

test('a check during first installation stays conservative until the new controller is active', async () => {
  const { updates, install, reg, claim } = fixture();
  Reflect.set(reg, 'active', null);
  const finish = install(a);
  await updates.check();
  expect(updates.state().status).toBe('installing');
  updates.clearCurrentResult();
  finish(true);
  const first = reg.waiting!;
  first.state = 'activating';
  claim(first);
  expect(updates.state().status).toBe('installing');
  first.state = 'activated';
  first.dispatchEvent(new Event('statechange'));
  await new Promise(setImmediate);
  expect(updates.state()).toEqual({ status: 'current', ready: false });
  updates.clearCurrentResult();
  expect(updates.state()).toEqual({ status: 'idle', ready: false });
});

test('retry registers again after a failed first install leaves an empty registration', async () => {
  const { updates, install, reg, register, container } = fixture();
  Reflect.set(reg, 'active', null);
  const finish = install(a);
  await updates.start();
  finish(false);
  expect(updates.state().status).toBe('failed');
  register.mockImplementationOnce(async () => {
    reg.active = container.controller;
    return reg as unknown as ServiceWorkerRegistration;
  });
  await updates.check();
  expect(register).toHaveBeenCalledTimes(2);
  expect(updates.state().status).toBe('current');
});
