export function backdrop(node: HTMLElement, close: () => void) {
  let down = false,
    up = false;
  const controller = new AbortController();
  const options = { signal: controller.signal };
  node.addEventListener(
    'mousedown',
    (e) => {
      down = e.target === node;
      up = false;
    },
    options,
  );
  node.addEventListener(
    'mouseup',
    (e) => {
      up = e.target === node;
    },
    options,
  );
  node.addEventListener(
    'click',
    () => {
      if (down && up) close();
      down = up = false;
    },
    options,
  );
  return { destroy: () => controller.abort() };
}
export function trapTab(root: HTMLElement, e: KeyboardEvent) {
  const items = Array.from(
    root.querySelectorAll<HTMLElement>('button,input,select,[href],[tabindex]'),
  ).filter((el) => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[hidden],[inert]'));
  const first = items[0],
    last = items.at(-1);
  const current = document.activeElement;
  if (!current || !root.contains(current) || current === (e.shiftKey ? first : last)) {
    e.preventDefault();
    (e.shiftKey ? last : first)?.focus();
  }
}
