<script lang="ts">
  import type { SessionMenus } from './mount.ts';
  import type { Sessions, SessionSummary } from './sessions.ts';

  let {
    menu,
    sessions,
    menus,
  }: {
    menu: HTMLElement;
    sessions: Pick<Sessions, 'subscribe' | 'select'>;
    menus: SessionMenus;
  } = $props();

  let trigger: HTMLButtonElement;
  const id = $derived(menu.id.replace(/-menu$/, ''));
  const rows = $derived($sessions.sessions);
  const activeId = $derived($sessions.activeId);
  const selected = $derived(rows.find((row) => row.id === activeId));
  const label = $derived(selected ? format(selected) : '');

  function format(row: SessionSummary) {
    return `${row.name} (${row.solveCount})`;
  }

  function choose(id: string, option: HTMLButtonElement) {
    if (!menus.allowed()) return;
    menus.close();
    // Selecting the committed ID can cancel a pending activation.
    void sessions.select(id);
    option.blur();
    trigger.blur();
  }
</script>

<!-- Shared menu coordination owns .open and aria-expanded after mount. -->
<button
  bind:this={trigger}
  id="btn-{id}"
  class="custom-select-btn"
  type="button"
  aria-haspopup="listbox"
  aria-expanded="false"
  aria-controls="{id}-dropdown"
  aria-label={label ? `Session: ${label}` : 'Session'}
  title={label}
  aria-busy={$sessions.activationPending}
  disabled={!$sessions.canSelect}
  onclick={(event) => {
    event.stopPropagation();
    if (menus.allowed()) menus.toggle(menu, trigger);
  }}
>
  <span class="custom-select-label">{label}</span>
  <span class="custom-select-caret" aria-hidden="true">▾</span>
</button>
<div
  id="{id}-dropdown"
  class="custom-select-dropdown"
  role="listbox"
  aria-label={id === 'mobile-session-select' ? 'Mobile sessions' : 'Sessions'}
>
  <div class="custom-select-dropdown-scroll">
    {#each rows as row (row.id)}
      <button
        type="button"
        class="custom-select-option"
        class:active={row.id === activeId}
        data-value={row.id}
        role="option"
        aria-selected={row.id === activeId}
        onclick={(event) => choose(row.id, event.currentTarget)}
      >
        {format(row)}
      </button>
    {/each}
  </div>
</div>
