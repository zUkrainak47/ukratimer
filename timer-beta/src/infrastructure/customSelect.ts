interface SelectActions {
  toggle(menu: HTMLElement, trigger: HTMLButtonElement): void;
  close(): void;
}

// The native select remains the value and event boundary for Stats and Search.
export function bindCustomSelect(
  select: HTMLSelectElement,
  ariaLabel: string,
  actions: SelectActions,
  signal: AbortSignal,
) {
  const menu = select.closest<HTMLElement>('.custom-select-menu')!;
  const trigger = menu.querySelector<HTMLButtonElement>('.custom-select-btn')!;
  const label = trigger.querySelector('.custom-select-label')!;
  const dropdown = menu.querySelector<HTMLElement>('.custom-select-dropdown')!;
  const scroll =
    dropdown.querySelector(':scope > .custom-select-dropdown-scroll') ?? document.createElement('div');
  scroll.className = 'custom-select-dropdown-scroll';
  if (!scroll.parentNode) dropdown.replaceChildren(scroll);

  function sync() {
    const options = Array.from(select.options);
    const selected = options.find((option) => option.value === select.value) ?? options[0];
    const title = selected?.textContent ?? '';
    label.textContent = title;
    trigger.title = title;
    trigger.setAttribute('aria-label', selected ? `${ariaLabel}: ${title}` : ariaLabel);
    trigger.disabled = select.disabled || !options.some((option) => !option.hidden && !option.disabled);
    const visible = options.filter((option) => !option.hidden);
    scroll.replaceChildren(
      ...visible.map((option) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'custom-select-option';
        button.dataset.value = option.value;
        button.setAttribute('role', 'option');
        button.disabled = option.disabled;
        const active = option.value === select.value;
        button.classList.toggle('active', active);
        button.setAttribute('aria-selected', String(active));
        button.textContent = option.textContent;
        return button;
      }),
    );
  }

  trigger.addEventListener(
    'click',
    (event) => {
      event.stopPropagation();
      actions.toggle(menu, trigger);
    },
    { signal },
  );
  dropdown.addEventListener(
    'click',
    (event) => {
      if (!(event.target instanceof Element)) return;
      const button = event.target.closest<HTMLButtonElement>('.custom-select-option');
      if (!button || button.disabled) return;
      const next = button.dataset.value ?? '';
      actions.close();
      if (select.value !== next) {
        select.value = next;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      } else sync();
      trigger.blur();
    },
    { signal },
  );
  select.addEventListener('change', sync, { signal });
  sync();
  return sync;
}
