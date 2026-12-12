function getServiceWorkerBuildId(
  worker: ServiceWorker,
  browser: Window & typeof globalThis,
): Promise<string | null> {
  return new Promise((resolve) => {
    const channel = new browser.MessageChannel();
    let settled = false;
    const finish = (buildId: string | null = null) => {
      if (settled) return;
      settled = true;
      browser.clearTimeout(timeoutId);
      channel.port1.close();
      channel.port2.close();
      resolve(buildId);
    };
    const timeoutId = browser.setTimeout(() => finish(), 1500);
    channel.port1.onmessage = ({ data }) =>
      finish(typeof data?.buildId === 'string' ? data.buildId : null);
    try {
      worker.postMessage({ type: 'GET_BUILD_ID' }, [channel.port2]);
    } catch {
      finish();
    }
  });
}

export async function registerServiceWorker(
  buildId: string | undefined,
  showServiceWorkerUpdateToast: (registration: ServiceWorkerRegistration, worker: ServiceWorker) => void,
  browser: Window & typeof globalThis = window,
) {
  const { navigator, location } = browser;
  if (!buildId || !('serviceWorker' in navigator) || location.protocol === 'file:') return;
  try {
    const serviceWorkerUrl = new URL('./sw.js', location.href);
    const isOwnWorker = (worker: ServiceWorker | null): worker is ServiceWorker =>
      !!worker?.scriptURL && new URL(worker.scriptURL).pathname === serviceWorkerUrl.pathname;
    const hadOwnController = isOwnWorker(navigator.serviceWorker.controller);
    // A legacy controller can already serve this build at a versioned URL.
    // Changing that URL requires a fetch. Keep watching it until an online load.
    const registration =
      hadOwnController && navigator.onLine === false
        ? await navigator.serviceWorker.getRegistration()
        : await navigator.serviceWorker.register(serviceWorkerUrl, { updateViaCache: 'none' });
    if (!registration) return;
    const watchedWorkers = new WeakSet();
    const installedWorkers = new WeakSet();
    const handleWorker = async (worker: ServiceWorker, { activate = false } = {}) => {
      // scriptURL is not a build identity: an older registration can fetch
      // new worker contents at its existing URL after a deployment.
      const installedBuild = await getServiceWorkerBuildId(worker, browser);
      if (installedBuild === buildId) {
        if (activate && registration.waiting === worker) {
          worker.postMessage({ type: 'SKIP_WAITING' });
        }
        return;
      }
      if (installedBuild !== null || hadOwnController) {
        showServiceWorkerUpdateToast(registration, worker);
      }
    };
    const notify = (worker: ServiceWorker | null, options?: { activate: boolean }) => {
      if (!isOwnWorker(worker)) return;
      void handleWorker(worker, options).catch((error) => {
        console.warn('Unable to activate service worker:', error);
        if (hadOwnController) showServiceWorkerUpdateToast(registration, worker);
      });
    };
    const watchInstallingWorker = (installing: ServiceWorker | null) => {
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
