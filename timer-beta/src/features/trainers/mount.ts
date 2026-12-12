import { mount, unmount } from 'svelte';
import Dialog from './Dialog.svelte';
import type { DialogProps, MountedDialog } from './dialog.ts';

export function render(target: HTMLElement, props: DialogProps): MountedDialog {
  const component = mount(Dialog, { target, props });
  return {
    back: () => component.back(),
    leave: () => component.leave(),
    dispose: () => {
      void unmount(component);
    },
  };
}
