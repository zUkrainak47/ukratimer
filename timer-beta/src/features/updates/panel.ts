import { mount, unmount } from 'svelte';
import BuildPanel from './BuildPanel.svelte';
import type { Updates } from './updates.ts';

export function render(target: HTMLElement, updates: Updates) {
  const panel = mount(BuildPanel, {
    target,
    props: { updates, copy: (id: string) => navigator.clipboard.writeText(id) },
  });
  return () => unmount(panel);
}
