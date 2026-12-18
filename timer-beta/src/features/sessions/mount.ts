import { mount, unmount } from 'svelte';
import SessionSelector from './SessionSelector.svelte';
import SessionActions from './SessionActions.svelte';
import type { Sessions } from './sessions.ts';

export interface SessionMenus {
  allowed(): boolean;
  toggle(menu: HTMLElement, trigger: HTMLButtonElement): void;
  close(): void;
}

export function mountSessionControls(sessions: Sessions, menus: SessionMenus) {
  // Timer guards already hold these roots. Only mount into their contents.
  const desktop = document.getElementById('session-select-menu')!;
  const mobile = document.getElementById('mobile-session-select-menu')!;
  const actions = document.querySelector<HTMLElement>('#session-bar .session-actions')!;
  const selectors = [desktop, mobile].map((menu) =>
    mount(SessionSelector, { target: menu, props: { menu, sessions, menus } }),
  );
  const buttons = mount(SessionActions, { target: actions, props: { sessions } });

  return () => {
    if (desktop.classList.contains('open') || mobile.classList.contains('open')) menus.close();
    for (const selector of selectors) void unmount(selector);
    void unmount(buttons);
  };
}
