<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import type { TrainerCase } from '../../domain/trainers.ts';
  import type { Solve } from '../../domain/solve.ts';
  import type { DialogProps } from './dialog.ts';
  import type { Stats as Groups } from './statistics.ts';
  import { bulk, dirty } from './selection.ts';
  import { backdrop, trapTab } from './interaction.ts';
  import Cases from './Cases.svelte';
  import Stats from './Stats.svelte';
  import Detail from './Detail.svelte';

  // Each mount owns one draft and receives a fixed catalogue and integration ports.
  const props: DialogProps = $props();
  const { id, config, initial, cases, ports } = untrack(() => props);
  const draft = new SvelteSet(initial);
  let family = $state(untrack(() => props.family));
  let scope = $state(untrack(() => props.scope));
  let tab = $state(untrack(() => props.tab));
  let restore = $state(untrack(() => props.caseId));
  let saved = initial;
  let casesVisited = $state(untrack(() => props.tab === 'cases'));
  function switchTab(next: 'cases' | 'stats') {
    tab = next;
    if (next === 'cases') {
      casesVisited = true;
      restore = undefined;
    }
  }
  const visible = $derived(family ? cases.filter((c) => c.family === family) : cases);
  let detail = $state.raw<{ entry: TrainerCase; solves: Solve[] }>();
  let busy = $state(false);
  let confirming = false;
  let disposed = $state(false);
  let navigation = 0;
  let overlay: HTMLDivElement;
  let box: HTMLDivElement;
  let closeButton: HTMLButtonElement;
  $effect(() => props.remember(family, scope));
  onMount(() => {
    // Resolve the inactive styles once before activating the newly mounted overlay.
    void getComputedStyle(box).transform;
    overlay.classList.add('active');
    closeButton.focus({ preventScroll: true });
    return stop;
  });

  function stop() {
    if (disposed) return;
    disposed = true;
    navigation++;
  }

  export async function leave() {
    stop();
    detail = undefined;
    await tick();
    if (!overlay?.isConnected) return;
    // Only the two modal surfaces own the exit. Descendant hover effects must not delay it.
    const motion = [...overlay.getAnimations(), ...box.getAnimations()];
    await Promise.allSettled(motion.map((animation) => animation.finished));
  }

  async function confirmClose(eligible = () => true) {
    if (!dirty(draft, saved)) return true;
    if (confirming) return false;
    confirming = true;
    const request = navigation;
    const focus = document.activeElement;
    try {
      const discard = await ports.confirmDiscard();
      if (disposed || request !== navigation || !overlay.isConnected) return false;
      if (discard && eligible()) return true;
      // An interrupted solve click expires, but this trainer still owns Back and focus.
      if (!ports.history.adopt()) ports.history.push();
      if (
        document.activeElement === document.body &&
        focus instanceof HTMLElement &&
        overlay.contains(focus) &&
        !focus.closest('[inert]') &&
        !document.querySelector(
          '.modal-overlay.active:not(#trainer-cases-overlay), .settings-overlay.active',
        )
      ) {
        focus.focus({ preventScroll: true });
      }
      return false;
    } finally {
      confirming = false;
    }
  }
  async function cancel(pop = false) {
    if (busy || confirming) {
      if (pop) ports.history.push();
      return;
    }
    navigation++;
    if ((await confirmClose()) && !disposed) props.close(pop);
  }
  function select(entry: TrainerCase, groups: Groups) {
    restore = undefined;
    detail = { entry, solves: groups.get(entry.id) ?? [] };
  }
  async function closeDetail() {
    const id = detail?.entry.id;
    navigation++;
    detail = undefined;
    await tick();
    if (disposed || detail || !id) return;
    const card = overlay.querySelector<HTMLElement>(
      '.trainer-stat-card[data-case-id="' + CSS.escape(id) + '"]',
    );
    card?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    card?.focus({ preventScroll: true });
  }
  export function back() {
    if (detail) {
      void closeDetail();
      if (!ports.history.adopt()) ports.history.push();
    } else void cancel(true);
  }
  async function openSolve(row: Solve) {
    const request = ++navigation;
    const eligible = ports.captureInteraction();
    const current = () => !disposed && request === navigation && eligible();
    try {
      const session = await ports.sessions.session(row.sessionId);
      if (!session || !current() || !detail) return;
      const index = session.solves.findIndex(
        (item) => item && typeof item === 'object' && 'id' in item && item.id === row.id,
      );
      if (index < 0 || !(await confirmClose(eligible)) || !current()) return;
      props.navigate(row, index, session.solves[index], detail.entry.name);
    } catch (error) {
      if (!disposed) console.error('Could not open trainer solve', error);
    }
  }
  async function save() {
    if (busy || !draft.size) return;
    busy = true;
    let persisted = false;
    try {
      const selection = config.caseIds.filter((key) => draft.has(key));
      ports.saveSelection(id, selection);
      saved = selection;
      persisted = true;
      if (!(await ports.switchType(config.scrambleType))) throw new Error('Session did not switch');
    } catch (error) {
      console.error('Trainer save failed', error);
      if (!disposed)
        window.alert(
          persisted
            ? 'Cases saved, but the puzzle could not be switched. Please try again.'
            : 'Could not save cases. Please try again.',
        );
      return;
    } finally {
      busy = false;
    }
    if (disposed) return;
    props.close(false);
    await ports.reload(config.scrambleType);
  }
  function keys(event: KeyboardEvent) {
    if (disposed) {
      // Prevent Tab from entering the timer UI while focus is between dialogs.
      if (event.key === 'Tab' && document.activeElement === document.body) event.preventDefault();
      return;
    }
    if (confirming) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (detail) void closeDetail();
      else void cancel();
    } else if (event.key === 'Tab')
      trapTab(overlay.querySelector('#trainer-stats-detail-layer') ?? overlay, event);
  }
  function tabs(event: KeyboardEvent) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    switchTab(
      event.key === 'Home'
        ? 'cases'
        : event.key === 'End'
          ? 'stats'
          : tab === 'cases'
            ? 'stats'
            : 'cases',
    );
    overlay.querySelector<HTMLElement>('#trainer-cases-tab-' + tab)?.focus({ preventScroll: true });
  }
</script>

<svelte:document onkeydown={keys} />
<div
  bind:this={overlay}
  id="trainer-cases-overlay"
  class="modal-overlay"
  class:secondary-active={!!detail}
  class:is-closing={disposed}
  inert={disposed}
  aria-hidden={disposed}
  use:backdrop={() => {
    if (!detail) void cancel();
  }}
>
  <div
    bind:this={box}
    class="modal-box trainer-cases-modal-box"
    role="dialog"
    aria-modal="true"
    aria-labelledby="trainer-cases-title"
    inert={!!detail || busy}
  >
    <div class="modal-header">
      <div>
        <h2 id="trainer-cases-title">{config.label} Trainer</h2>
        <span id="trainer-cases-count" class="trainer-cases-count">
          {draft.size} of {config.caseIds.length} selected
        </span>
      </div>
      <button
        bind:this={closeButton}
        id="trainer-cases-close"
        class="modal-close"
        type="button"
        aria-label="Close case selection"
        onclick={() => cancel()}
      >
        ✕
      </button>
    </div>
    <div class="modal-body trainer-cases-modal-body">
      <p id="trainer-cases-summary" class="trainer-cases-summary">
        {tab === 'stats'
          ? 'Review performance for each ' + config.label + ' case.'
          : 'Choose the cases that can appear when ' + config.label + ' is selected.'}
      </p>
      {#if config.families.length}
        <label id="trainer-family-filter" class="trainer-family-filter">
          Case family
          <select
            id="trainer-family-select"
            aria-label="Case family"
            bind:value={family}
            onchange={() => {
              restore = undefined;
              casesVisited = tab === 'cases';
            }}
          >
            <option value="">All families</option>
            {#each config.families as value (value)}<option {value}>{value}</option>{/each}
          </select>
        </label>
      {/if}
      <div class="trainer-cases-tabs" role="tablist" aria-label="Trainer sections">
        {#each ['cases', 'stats'] as key (key)}
          <button
            id={'trainer-cases-tab-' + key}
            class="trainer-cases-tab"
            class:active={tab === key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            aria-controls={'trainer-cases-panel-' + key}
            tabindex={tab === key ? 0 : -1}
            onkeydown={tabs}
            onclick={() => switchTab(key === 'cases' ? 'cases' : 'stats')}
          >
            {key === 'cases' ? 'Cases' : 'Stats'}
          </button>
        {/each}
      </div>
      <div
        id="trainer-cases-panel-cases"
        class="trainer-cases-tab-panel"
        class:active={tab === 'cases'}
        role="tabpanel"
        aria-labelledby="trainer-cases-tab-cases"
        hidden={tab !== 'cases'}
      >
        {#if casesVisited}
          {#key family}<Cases {config} cases={visible} {draft} {family} />{/key}
          <div class="trainer-cases-actions" aria-label="Case selection actions">
            <div class="trainer-cases-bulk-actions">
              <button
                id="trainer-cases-select-all"
                class="btn settings-action-btn"
                type="button"
                onclick={() => bulk(draft, visible, 'all')}
              >
                Select all
              </button>
              <button
                id="trainer-cases-select-none"
                class="btn settings-action-btn"
                type="button"
                onclick={() => bulk(draft, visible, 'none')}
              >
                Select none
              </button>
              <button
                id="trainer-cases-invert"
                class="btn settings-action-btn"
                type="button"
                onclick={() => bulk(draft, visible, 'invert')}
              >
                Invert
              </button>
            </div>
            <div class="trainer-cases-confirm-actions">
              <button
                id="trainer-cases-cancel"
                class="btn settings-action-btn"
                type="button"
                onclick={() => cancel()}
              >
                Cancel
              </button>
              <button
                id="trainer-cases-save"
                class="btn btn-primary"
                type="button"
                disabled={!draft.size || busy}
                onclick={save}
              >
                {ports.activeType() === config.scrambleType
                  ? 'Save cases'
                  : 'Save & switch to ' + config.label}
              </button>
            </div>
          </div>
        {/if}
      </div>
      <div
        id="trainer-cases-panel-stats"
        class="trainer-cases-tab-panel trainer-stats-panel"
        class:active={tab === 'stats'}
        role="tabpanel"
        aria-labelledby="trainer-cases-tab-stats"
        hidden={tab !== 'stats'}
      >
        {#if tab === 'stats'}<Stats
            {id}
            {config}
            cases={visible}
            closing={disposed}
            bind:scope
            sessions={ports.sessions}
            {select}
            bind:restore
          />{/if}
      </div>
    </div>
  </div>
  {#if detail}<Detail {config} {...detail} close={closeDetail} open={openSolve} />{/if}
</div>
