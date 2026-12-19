export interface PuzzlePanels {
  root: HTMLElement;
  trigger: HTMLButtonElement;
  dropdown: HTMLElement;
  mainPanel: HTMLElement;
  subsetPanel: HTMLElement;
}
export function positionPuzzleMenu(
  { root: menuEl, trigger: buttonEl, dropdown: dropdownEl, mainPanel, subsetPanel }: PuzzlePanels,
  ensureActiveVisible = false,
) {
  const viewport = window.visualViewport;
  const viewportLeft = viewport?.offsetLeft || 0;
  const viewportTop = viewport?.offsetTop || 0;
  const viewportWidth = viewport?.width || window.innerWidth;
  const viewportHeight = viewport?.height || window.innerHeight;
  const viewportRight = viewportLeft + viewportWidth;
  const viewportBottom = viewportTop + viewportHeight;
  const buttonRect = buttonEl.getBoundingClientRect();
  const gap = parseFloat(getComputedStyle(menuEl).getPropertyValue('--scramble-type-dropdown-gap')) || 8;
  const submenuGap =
    parseFloat(getComputedStyle(menuEl).getPropertyValue('--scramble-type-submenu-gap')) || gap;
  const viewportPadding = 12;
  const preferredMaxHeight = 360;
  const availableAbove = Math.max(0, Math.floor(buttonRect.top - viewportTop - gap - viewportPadding));
  const availableBelow = Math.max(
    0,
    Math.floor(viewportBottom - buttonRect.bottom - gap - viewportPadding),
  );
  const shouldOpenUp = availableBelow < preferredMaxHeight && availableAbove > availableBelow;
  const availableSpace = shouldOpenUp ? availableAbove : availableBelow;
  const maxHeight = availableSpace > 0 ? Math.min(preferredMaxHeight, availableSpace) : null;

  menuEl.classList.toggle('dropdown-up', shouldOpenUp && availableAbove > 0);

  if (typeof maxHeight === 'number') {
    dropdownEl.style.setProperty('--scramble-type-dropdown-max-height', `${maxHeight}px`);
  } else {
    dropdownEl.style.removeProperty('--scramble-type-dropdown-max-height');
  }

  if (menuEl.id === 'scramble-type-menu-mobile') {
    dropdownEl.style.setProperty('--scramble-type-mobile-offset-x', '0px');
    const zenButtonEl = document.getElementById('btn-zen');
    const zenButtonRect = zenButtonEl?.getBoundingClientRect();
    if (zenButtonRect && zenButtonRect.width > 0) {
      const unclampedDropdownRect = dropdownEl.getBoundingClientRect();
      const offsetX = Math.min(0, Math.floor(zenButtonRect.right - unclampedDropdownRect.right));
      dropdownEl.style.setProperty('--scramble-type-mobile-offset-x', `${offsetX}px`);
    }
  } else {
    dropdownEl.style.removeProperty('--scramble-type-mobile-offset-x');
  }

  const activeOptionEl = mainPanel.querySelector('.scramble-type-puzzle-option.active');
  if (ensureActiveVisible && activeOptionEl instanceof HTMLElement) {
    activeOptionEl.scrollIntoView({ block: 'nearest' });
  }

  if (!menuEl.classList.contains('subset-open')) {
    return;
  }

  const subsetWidth = Math.max(
    subsetPanel.offsetWidth,
    subsetPanel.scrollWidth,
    subsetPanel.getBoundingClientRect().width,
  );
  const dropdownRect = dropdownEl.getBoundingClientRect();
  const mainRect = mainPanel.getBoundingClientRect();
  const availableRight = Math.max(
    0,
    Math.floor(viewportRight - mainRect.right - submenuGap - viewportPadding),
  );
  const availableLeft = Math.max(
    0,
    Math.floor(mainRect.left - viewportLeft - submenuGap - viewportPadding),
  );
  const shouldOpenLeft = subsetWidth > availableRight && availableLeft > availableRight;
  const anchorPuzzleId = menuEl.dataset.subsetAnchorPuzzleId || menuEl.dataset.subsetPuzzleId || '';
  const anchorOptionEl = anchorPuzzleId
    ? mainPanel.querySelector(`.scramble-type-puzzle-option[data-scramble-puzzle="${anchorPuzzleId}"]`)
    : null;

  if (anchorOptionEl instanceof HTMLElement) {
    const anchorRect = anchorOptionEl.getBoundingClientRect();
    const desiredTop = anchorRect.top - dropdownRect.top;
    const maxTop = Math.max(0, dropdownEl.offsetHeight - subsetPanel.offsetHeight);
    const resolvedTop = Math.max(0, Math.min(desiredTop, maxTop));
    subsetPanel.style.top = `${resolvedTop}px`;
  }

  dropdownEl.classList.toggle('subset-left', shouldOpenLeft && availableLeft > 0);

  const activeSubsetOptionEl = subsetPanel.querySelector('.scramble-type-subset-option.active');
  if (ensureActiveVisible && activeSubsetOptionEl instanceof HTMLElement) {
    activeSubsetOptionEl.scrollIntoView({ block: 'nearest' });
  }
}
