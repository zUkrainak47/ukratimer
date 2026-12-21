// Keep visible controls as hit targets. Disabling a whole panel can redirect a
// press on an unavailable action to the timer or background underneath it.
const appControls = [
  'button',
  'input',
  'textarea',
  'select',
  'a',
  '[role="button"]',
  '[data-no-timer-start]',
  '.panel',
  '.modal-overlay',
  '.settings-overlay',
  '#timer-info',
  '#mobile-panel-tabs',
  '.custom-select-menu',
  '.scramble-type-menu',
  '.floating-move-session-dropdown',
].join(', ');

const readOnlyActions = [
  '#scramble-text:not(.loading):not(:has(button))',
  '#btn-copy-scramble',
  '#graph-controls [data-action]',
  '#btn-graph-tools',
].join(', ');

export function createTimerGuards(allowed: () => boolean, cancelInspection: () => void) {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let menus: NodeListOf<HTMLElement> | undefined;
  let suspended: HTMLElement[] = [];

  function guard(event: Event) {
    if (allowed()) return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest('#inspection-cancel-wrap')) return;
    // Camera layout can move the actual timer inside a panel.
    if (target.closest('#timer-display-wrapper') && !target.closest('button, input')) return;
    if (!target.closest(appControls)) return;
    if (event.type === 'focusin') {
      if (target instanceof HTMLElement) target.blur();
      return;
    }
    // A queued reload still needs to report the update guard's refusal.
    if (event.type === 'click' && target.closest('#changelog-build .reload, .sw-update-toast-reload'))
      return;
    if (
      !document.body.classList.contains('solving') &&
      !target.closest('.modal-overlay') &&
      target.closest(readOnlyActions)
    ) {
      if (event.type === 'pointerdown') event.preventDefault();
      return;
    }
    // Leave scrolling, hover and pointer release alone.
    if (event.type === 'click' || target.closest('button, input, textarea, select, a, [tabindex]')) {
      event.preventDefault();
    }
    event.stopImmediatePropagation();
  }

  function keydown(event: KeyboardEvent) {
    if (allowed()) return;
    if (event.key === 'Tab') event.preventDefault();
    // Window capture precedes even the document's Enter-to-confirm handlers.
    if (suspended.length) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === 'Escape') cancelInspection();
    }
  }

  function restoreDialogs() {
    for (const dialog of suspended) dialog.inert = false;
    suspended = [];
  }

  function setSolving(hide: boolean) {
    if (!menus || document.body.classList.contains('solving') === hide) return;
    document.body.classList.toggle('solving', hide);
    for (const menu of menus) menu.inert = hide;
  }

  return {
    install() {
      if (signal.aborted || menus) return;
      menus = document.querySelectorAll<HTMLElement>('.custom-select-menu, .scramble-type-menu');
      const options = { capture: true, signal };
      document.addEventListener('pointerdown', guard, options);
      document.addEventListener('click', guard, options);
      document.addEventListener('focusin', guard, options);
      window.addEventListener('keydown', keydown, options);
    },
    blur() {
      const active = document.activeElement;
      if (!signal.aborted && active instanceof HTMLElement && active !== document.body) active.blur();
    },
    suspendDialogs() {
      if (signal.aborted || suspended.length) return;
      suspended = Array.from(
        document.querySelectorAll<HTMLElement>(
          '.modal-overlay.active:not([inert]), .settings-overlay.active:not([inert])',
        ),
      );
      for (const dialog of suspended) dialog.inert = true;
    },
    hasSuspendedDialogs: () => suspended.length > 0,
    restoreDialogs,
    setSolving,
    dispose() {
      lifetime.abort();
      restoreDialogs();
      setSolving(false);
      menus = undefined;
    },
  };
}
