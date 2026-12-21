import {
  SCRAMBLE_TYPE_OPTIONS,
  SUBSET_MENU_ORDER,
  TYPE_PUZZLES,
  type ScrambleType,
  type PuzzleType,
} from '../../domain/scrambles.ts';
import { isTrainerId, trainers, SCRAMBLE_TYPE_TRAINERS, type TrainerId } from '../../domain/trainers.ts';

export function scrambleMeta(type: ScrambleType) {
  return SCRAMBLE_TYPE_OPTIONS.find((option) => option.id === type) ?? SCRAMBLE_TYPE_OPTIONS[0];
}

export function puzzleFor(type: ScrambleType): PuzzleType {
  const option = scrambleMeta(type);
  return 'eventId' in option ? option.id : (TYPE_PUZZLES[option.id] ?? '333');
}

const subsets: Partial<Record<PuzzleType, readonly ScrambleType[]>> = SUBSET_MENU_ORDER;
export function hasSubsets(id: PuzzleType) {
  return !!subsets[id]?.length;
}

function panel(name: string) {
  const panel = document.createElement('div');
  panel.className = 'scramble-type-dropdown-panel ' + name;
  const scroll = document.createElement('div');
  scroll.className = 'scramble-type-dropdown-scroll';
  panel.append(scroll);
  return { panel, scroll };
}

function optionButton(type: ScrambleType, puzzle: PuzzleType) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'scramble-type-option';
  button.dataset.scrambleType = type;
  button.dataset.scramblePuzzle = puzzle;
  button.setAttribute('role', 'menuitemradio');
  button.setAttribute('aria-checked', 'false');
  return button;
}

function indicator(name: string, text: string) {
  const span = document.createElement('span');
  span.className = name;
  span.setAttribute('aria-hidden', 'true');
  span.textContent = text;
  return span;
}

function mainOption(id: PuzzleType) {
  const button = optionButton(id, id);
  button.classList.add('scramble-type-puzzle-option');
  const label = document.createElement('span');
  label.className = 'scramble-type-option-label';
  label.textContent = scrambleMeta(id).menuLabel;
  button.append(label);
  if (hasSubsets(id)) {
    button.classList.add('has-subsets');
    button.setAttribute('aria-haspopup', 'menu');
    button.append(indicator('scramble-type-option-indicator', '▸'));
  }
  return button;
}

function subsetOption(type: ScrambleType, puzzle: PuzzleType) {
  const button = optionButton(type, puzzle);
  button.classList.add('scramble-type-subset-option');
  button.textContent = scrambleMeta(type).menuLabel;
  const id = SCRAMBLE_TYPE_TRAINERS[type];
  if (!id) return button;

  const row = document.createElement('div');
  row.className = 'scramble-type-option-row';
  row.setAttribute('role', 'none');
  const configure = document.createElement('button');
  configure.type = 'button';
  configure.className = 'scramble-type-option scramble-case-configure-option scramble-case-count-option';
  configure.dataset.configureCases = id;
  configure.setAttribute('role', 'menuitem');
  configure.title = `Edit ${trainers[id].label} cases`;
  configure.append(document.createElement('span'), indicator('scramble-case-count-indicator', '›'));
  row.append(button, configure);
  return row;
}

export function populatePuzzleMenu(root: HTMLElement, selectedCount: (id: TrainerId) => number) {
  const trigger = root.querySelector<HTMLButtonElement>('.scramble-type-btn')!;
  const dropdown = root.querySelector<HTMLElement>('.scramble-type-dropdown')!;
  const main = panel('scramble-type-dropdown-main');
  const subset = panel('scramble-type-subset-dropdown');
  for (const option of SCRAMBLE_TYPE_OPTIONS) {
    if ('eventId' in option) main.scroll.append(mainOption(option.id));
  }
  subset.panel.dataset.scramblePuzzle = '';
  subset.panel.setAttribute('aria-label', 'Scramble subset options');
  dropdown.replaceChildren(main.panel, subset.panel);

  // A committed selection can arrive while a different subset is being used.
  // Refresh labels and checks in place without replacing focused options.
  function sync(type: ScrambleType) {
    const meta = scrambleMeta(type);
    const puzzle = puzzleFor(type);
    trigger.textContent = meta.buttonLabel;
    trigger.setAttribute('aria-label', `Scramble type: ${meta.menuLabel}`);
    for (const option of dropdown.querySelectorAll<HTMLElement>('[role=menuitemradio]')) {
      const active = option.dataset.scrambleType === (main.panel.contains(option) ? puzzle : meta.id);
      option.classList.toggle('active', active);
      option.setAttribute('aria-checked', String(active));
    }
    if (!root.classList.contains('subset-open')) return;
    for (const configure of subset.scroll.querySelectorAll<HTMLButtonElement>(
      '[data-configure-cases]',
    )) {
      const id = configure.dataset.configureCases;
      if (!isTrainerId(id)) continue;
      const count = selectedCount(id);
      const total = trainers[id].caseIds.length;
      configure.setAttribute('aria-label', `${configure.title}, ${count} of ${total} selected`);
      configure.firstElementChild!.textContent = `${count}/${total}`;
    }
  }

  function showSubset(id: PuzzleType, type: ScrambleType, reveal = false) {
    if (root.dataset.subsetPuzzleId !== id) {
      subset.panel.dataset.scramblePuzzle = id;
      subset.panel.setAttribute('aria-label', `${scrambleMeta(id).menuLabel} subset options`);
      subset.scroll.replaceChildren(...(subsets[id] ?? []).map((type) => subsetOption(type, id)));
      root.dataset.subsetPuzzleId = root.dataset.subsetAnchorPuzzleId = id;
      root.classList.add('subset-open');
      sync(type);
    }
    if (reveal) subset.scroll.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }
  function hideSubset() {
    root.classList.remove('subset-open');
    delete root.dataset.subsetPuzzleId;
  }
  return {
    root,
    trigger,
    dropdown,
    mainPanel: main.panel,
    subsetPanel: subset.panel,
    sync,
    showSubset,
    hideSubset,
  };
}
