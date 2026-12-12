<script lang="ts">
  import { untrack } from 'svelte';
  import type { TrainerCase, TrainerDefinition } from '../../domain/trainers.ts';
  import { grouped, bulk } from './selection.ts';
  import { previewGrid, scrollbar } from './preview.ts';
  let {
    config,
    cases,
    draft,
    family,
  }: { config: TrainerDefinition; cases: readonly TrainerCase[]; draft: Set<string>; family: string } =
    $props();
  let grid: HTMLDivElement;
  const preview = previewGrid(
    untrack(() => config),
    'trainer-case-preview',
    () => grid,
    () => cases.length > 100,
  );
  const groups = $derived(config.groupByCategory ? grouped(cases) : []);
</script>

{#snippet tile(entry: TrainerCase)}
  <label
    class="trainer-case-option"
    class:trainer-case-option-preview-only={config.hideCaseNames}
    title={config.hideCaseNames ? entry.name : entry.category || entry.name}
  >
    <input
      type="checkbox"
      class="trainer-case-input"
      data-case-id={entry.id}
      aria-label={entry.name}
      checked={draft.has(entry.id)}
      onchange={() => bulk(draft, [entry], 'invert')}
    />
    <span class="trainer-case-preview" aria-hidden="true" use:preview={entry}></span>
    {#if !config.hideCaseNames}<span class="trainer-case-name">
        {entry.gridLabel ?? entry.name}
      </span>{/if}
  </label>
{/snippet}
<div
  id="trainer-cases-grid"
  class="trainer-cases-grid"
  class:is-grouped={config.groupByCategory}
  bind:this={grid}
  use:scrollbar
>
  {#if config.groupByCategory}
    {#each groups as [name, entries] (name)}
      {@const count = entries.filter((e) => draft.has(e.id)).length}
      {@const all = count === entries.length}
      <section
        class="trainer-case-group"
        class:is-all-selected={all}
        class:is-none-selected={!count}
        class:is-partially-selected={!!count && !all}
        data-group-name={name}
        style:--trainer-case-group-columns={Math.min(entries.length, 6)}
      >
        <button
          type="button"
          class="trainer-case-group-toggle"
          aria-pressed={all ? true : count ? 'mixed' : false}
          aria-label={(all ? 'Disable' : 'Enable') + ' all ' + name + ' cases'}
          onclick={() => bulk(draft, entries, all ? 'none' : 'all')}
        >
          <span class="trainer-case-group-title">{name}</span>
        </button>
        <div class="trainer-case-group-grid">
          {#each entries as entry (entry.id)}{@render tile(entry)}{/each}
        </div>
      </section>
    {/each}
  {:else}
    {#each cases as entry (entry.id)}{@render tile(entry)}{/each}
  {/if}
</div>
<p
  id="trainer-cases-selection-hint"
  class="trainer-cases-selection-hint"
  role="status"
  aria-live="polite"
>
  {family ? 'Bulk actions affect only the ' + family + ' family.' : ''}
</p>
