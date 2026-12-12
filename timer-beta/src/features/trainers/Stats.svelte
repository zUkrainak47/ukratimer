<script lang="ts">
  import { untrack } from 'svelte';
  import type { TrainerCase, TrainerDefinition, TrainerId } from '../../domain/trainers.ts';
  import { formatTime } from '../../../js/utils.js';
  import { collect, overview, type Scope, type Sessions, type Stats } from './statistics.ts';
  import { previewGrid, scrollbar } from './preview.ts';
  let {
    id,
    config,
    cases,
    scope = $bindable(),
    sessions,
    closing,
    select,
    restore = $bindable(),
  }: {
    id: TrainerId;
    config: TrainerDefinition;
    cases: readonly TrainerCase[];
    scope: Scope;
    sessions: Sessions;
    closing: boolean;
    select: (entry: TrainerCase, solves: Stats) => void;
    restore?: string;
  } = $props();
  let grid = $state<HTMLDivElement>();
  const preview = previewGrid(
    untrack(() => config),
    'trainer-stat-preview',
    () => grid!,
    () => cases.length > 100,
  );
  let result = $state.raw<Awaited<ReturnType<typeof collect>>>();
  let failed = $state(false);
  let refresh = $state(0);
  const summary = $derived(result ? overview(result.groups, cases) : undefined);

  function choose(entry: TrainerCase) {
    if (!result) return;
    if (scope === 'session' && sessions.activeId() !== result.sessionId) {
      refresh++;
      return;
    }
    select(entry, result.groups);
  }
  $effect(() => {
    if (closing) return;
    const controller = new AbortController();
    void refresh;
    failed = false;
    result = undefined;
    collect(sessions, id, scope, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        result = data;
        if (restore) {
          const entry = cases.find((e) => e.id === restore);
          restore = undefined;
          if (entry) choose(entry);
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          failed = true;
          console.error('Failed to load trainer stats', error);
        }
      });
    return () => controller.abort();
  });
  const time = (ms: number) => (Number.isFinite(ms) ? formatTime(ms) : '—');
</script>

<div class="trainer-stats-toolbar">
  <div class="trainer-stats-scope" role="group" aria-label="Statistics scope">
    {#each ['session', 'all'] as key (key)}
      <button
        id={'trainer-stats-scope-' + key}
        class="trainer-stats-scope-btn"
        class:active={scope === key}
        type="button"
        aria-pressed={scope === key}
        onclick={() => {
          if (key !== scope) restore = undefined;
          scope = key === 'all' ? 'all' : 'session';
        }}
      >
        {key === 'session' ? 'This session' : 'All sessions'}
      </button>
    {/each}
  </div>
</div>
<p id="trainer-stats-status" class="trainer-stats-status" role="status" aria-live="polite">
  {failed
    ? 'Could not load trainer stats.'
    : summary
      ? summary.total + ' included solve' + (summary.total === 1 ? '' : 's') + '.'
      : scope === 'all'
        ? 'Loading all sessions…'
        : 'Loading session…'}
</p>
{#key cases}
  <div id="trainer-stats-overview" class="trainer-stats-overview" bind:this={grid} use:scrollbar>
    <div id="trainer-stats-grid" class="trainer-stats-grid" aria-busy={!summary && !failed}>
      {#each summary?.cards ?? [] as card (card.entry.id)}
        <button
          type="button"
          class="trainer-stat-card"
          class:has-solves={card.attempts > 0}
          data-case-id={card.entry.id}
          onclick={() => choose(card.entry)}
        >
          <span class="trainer-stat-preview" aria-hidden="true" use:preview={card.entry}></span>
          <span class="trainer-stat-info">
            <span class="trainer-stat-name">{card.entry.gridLabel ?? card.entry.name}</span>
            <span class="trainer-stat-attempts">
              {card.attempts} solve{card.attempts === 1 ? '' : 's'}
            </span>
            <span class="trainer-stat-metric">mean <strong>{time(card.mean)}</strong></span>
            <span class="trainer-stat-metric">best <strong>{time(card.best)}</strong></span>
          </span>
        </button>
      {/each}
    </div>
  </div>
{/key}
