import { isScrambleType, type ScrambleType } from '../../domain/scrambles.ts';
import { isTrainerId, type TrainerId } from '../../domain/trainers.ts';
import { positionPuzzleMenu } from './puzzleMenuPosition.ts';
import { hasSubsets, populatePuzzleMenu, puzzleFor } from './puzzleMenuView.ts';
import { createPuzzleSelection, type SelectionPorts } from './puzzleSelection.ts';

interface PuzzlePorts extends SelectionPorts {
  allowed(): boolean;
  battleLocked(): boolean;
  loading(): boolean;
  coarse(): boolean;
  currentType(): ScrambleType;
  selectedCount(id: TrainerId): number;
  openTrainer(id: TrainerId, trigger: HTMLButtonElement): void;
}

type Menu = ReturnType<typeof populatePuzzleMenu>;

export function createPuzzleMenus(ports: PuzzlePorts) {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const menus: Menu[] = [];
  let listening = false;
  const selection = createPuzzleSelection(ports);

  function populate() {
    if (signal.aborted || menus.length) return;
    for (const root of document.querySelectorAll<HTMLElement>('.scramble-type-menu'))
      menus.push(populatePuzzleMenu(root, ports.selectedCount));
  }
  function sync(type: ScrambleType) {
    for (const menu of menus) menu.sync(type);
  }
  function close() {
    selection.invalidate();
    for (const menu of menus) {
      menu.root.classList.remove('open', 'dropdown-up');
      menu.hideSubset();
      menu.trigger.setAttribute('aria-expanded', 'false');
      menu.dropdown.style.removeProperty('--scramble-type-dropdown-max-height');
    }
  }

  function bind(menu: Menu, closeSelects: () => void) {
    const { trigger, dropdown, root } = menu;
    trigger.addEventListener(
      'click',
      (event) => {
        event.stopPropagation();
        if (!ports.allowed()) return;
        if (ports.battleLocked() || root.classList.contains('battle-control-locked')) {
          close();
          return;
        }
        if (trigger.disabled || ports.loading()) return;
        const opening = !root.classList.contains('open');
        closeSelects();
        close();
        if (!opening) return;
        root.classList.add('open');
        trigger.setAttribute('aria-expanded', 'true');
        const type = ports.currentType();
        const id = puzzleFor(type);
        if (hasSubsets(id)) menu.showSubset(id, type);
        positionPuzzleMenu(menu, true);
      },
      { signal },
    );

    function preview(event: PointerEvent | FocusEvent) {
      if (!ports.allowed() || ports.coarse() || !root.classList.contains('open')) return;
      if (event instanceof PointerEvent && event.pointerType !== 'mouse') return;
      if (!(event.target instanceof Element)) return;
      const type = event.target.closest<HTMLElement>('.scramble-type-puzzle-option')?.dataset
        .scrambleType;
      if (!type || !isScrambleType(type)) return;
      const id = puzzleFor(type);
      const focus = event.type === 'focusin';
      if (focus && !hasSubsets(id)) return;
      selection.invalidate();
      if (hasSubsets(id)) menu.showSubset(id, ports.currentType(), focus);
      else menu.hideSubset();
      // Focus lands between pointerdown and click. Don't scroll the main list
      // back to the old selection underneath the pressed pointer.
      positionPuzzleMenu(menu);
    }
    dropdown.addEventListener('pointerover', preview, { signal });
    dropdown.addEventListener('focusin', preview, { signal });
    dropdown.addEventListener(
      'click',
      (event) => {
        if (!ports.allowed() || !root.classList.contains('open') || !(event.target instanceof Element))
          return;
        const button = event.target.closest<HTMLButtonElement>('.scramble-type-option');
        if (!button || !dropdown.contains(button)) return;
        const { configureCases, scrambleType } = button.dataset;
        if (isTrainerId(configureCases)) {
          close();
          ports.openTrainer(configureCases, trigger);
        } else if (scrambleType && isScrambleType(scrambleType)) {
          const id = puzzleFor(scrambleType);
          const keepOpen = ports.coarse() && id === scrambleType && hasSubsets(id);
          void selection.choose(scrambleType, {
            close,
            subset: keepOpen
              ? {
                  show: () => menu.showSubset(id, ports.currentType(), true),
                  position: () => positionPuzzleMenu(menu, true),
                }
              : undefined,
          });
        }
      },
      { signal },
    );
  }

  function listen(closeSelects: () => void) {
    if (signal.aborted || listening) return;
    listening = true;
    for (const menu of menus) bind(menu, closeSelects);
    const reposition = () => {
      for (const menu of menus) if (menu.root.classList.contains('open')) positionPuzzleMenu(menu);
    };
    window.addEventListener('resize', reposition, { signal });
    window.visualViewport?.addEventListener('resize', reposition, { signal });
    window.visualViewport?.addEventListener('scroll', reposition, { signal });
  }

  return {
    populate,
    sync,
    listen,
    close,
    dispose() {
      close();
      lifetime.abort();
      menus.length = 0;
    },
  };
}
