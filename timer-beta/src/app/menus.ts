import type { SessionMenus } from '../features/sessions/mount.ts';
import { bindCustomSelect } from '../infrastructure/customSelect.ts';

interface MenuPorts {
  allowed(): boolean;
  closePuzzles(): void;
  closeFloating(): void;
}

export function createMenus(ports: MenuPorts) {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let syncFilter: (() => void) | undefined;
  let syncDestinations: (() => void) | undefined;

  function syncOverflow() {
    const open = !!document.querySelector('.custom-select-menu.open');
    for (const id of ['left-panel', 'stats-panel'])
      document.getElementById(id)?.classList.toggle('custom-select-open', open);
  }
  function close() {
    if (signal.aborted) return;
    for (const menu of document.querySelectorAll('.custom-select-menu')) {
      menu.classList.remove('open');
      menu.querySelector('.custom-select-btn')?.setAttribute('aria-expanded', 'false');
    }
    ports.closeFloating();
    syncOverflow();
  }
  function closeAll() {
    if (signal.aborted) return;
    close();
    ports.closePuzzles();
  }
  const selects: SessionMenus = {
    allowed: () => !signal.aborted && ports.allowed(),
    close,
    toggle(menu, trigger) {
      if (!selects.allowed()) return;
      const opening = !menu.classList.contains('open');
      closeAll();
      if (!opening || trigger.disabled) return;
      menu.classList.add('open');
      trigger.setAttribute('aria-expanded', 'true');
      syncOverflow();
    },
  };

  function listen() {
    if (signal.aborted || syncFilter) return;
    syncFilter = bindCustomSelect(
      document.querySelector<HTMLSelectElement>('#stats-filter-select')!,
      'Stats filter',
      selects,
      signal,
    );
    syncDestinations = bindCustomSelect(
      document.querySelector<HTMLSelectElement>('#search-bulk-move-select')!,
      'Move selected solves',
      selects,
      signal,
    );
    document.addEventListener(
      'pointerdown',
      (event) => {
        if (!ports.allowed()) return;
        // The modal reparents its dropdown into the overlay.
        if (
          event.target instanceof Element &&
          event.target.closest('.custom-select-menu, .floating-move-session-dropdown')
        )
          return;
        close();
      },
      { capture: true, signal },
    );
    document.addEventListener(
      'keydown',
      (event) => {
        if (event.code === 'Escape') closeAll();
      },
      { signal },
    );
  }

  // Registered later with scramble controls, after timer and modal guards.
  let onOutside: ((target: Node) => void) | undefined;
  function outsidePuzzle(event: PointerEvent) {
    if (!ports.allowed()) return;
    if (event.target instanceof Element && event.target.closest('.scramble-type-menu')) return;
    ports.closePuzzles();
    if (event.target instanceof Node) onOutside?.(event.target);
  }

  return {
    selects,
    closeAll,
    listen,
    listenForPuzzleDismissal(onDismiss: (target: Node) => void) {
      if (signal.aborted) return;
      onOutside = onDismiss;
      document.addEventListener('pointerdown', outsidePuzzle, { capture: true, signal });
    },
    syncFilter: () => syncFilter?.(),
    syncDestinations: () => syncDestinations?.(),
    dispose() {
      close();
      lifetime.abort();
      onOutside = undefined;
      syncFilter = syncDestinations = undefined;
    },
  };
}
