<script lang="ts">
  import { onMount } from 'svelte';
  import { formatTime, formatSolveTime } from '../../../js/utils.js';
  import type { Solve } from '../../domain/solve.ts';
  import type { TrainerCase, TrainerDefinition } from '../../domain/trainers.ts';
  import { summarize } from './statistics.ts';
  import { detailPreview } from './preview.ts';
  import { backdrop } from './interaction.ts';
  let {
    config,
    entry,
    solves,
    close,
    open,
  }: {
    config: TrainerDefinition;
    entry: TrainerCase;
    solves: Solve[];
    close: () => void;
    open: (row: Solve) => void;
  } = $props();
  const sorted = $derived([...solves].sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0)));
  const summary = $derived(summarize(solves));
  const time = (ms: number) => (Number.isFinite(ms) ? formatTime(ms) : '—');
  let button: HTMLButtonElement;

  onMount(() => {
    button.focus({ preventScroll: true });
  });
</script>

<div
  id="trainer-stats-detail-layer"
  class="modal-secondary-layer trainer-stats-detail-layer"
  use:backdrop={close}
>
  <div
    class="modal-box modal-secondary-box trainer-stats-detail-modal-box"
    role="dialog"
    aria-modal="true"
    aria-labelledby="trainer-stats-detail-title"
  >
    <div class="modal-header">
      <h2 id="trainer-stats-detail-title">{entry.name} Stats</h2>
      <button
        bind:this={button}
        id="trainer-stats-detail-close"
        class="modal-close"
        type="button"
        aria-label="Close case statistics"
        onclick={close}
      >
        ✕
      </button>
    </div>
    <div class="trainer-stats-detail-heading">
      <div
        use:detailPreview={{ entry, config }}
        id="trainer-stats-detail-preview"
        class="trainer-stats-detail-preview"
        aria-hidden="true"
      ></div>
      <p id="trainer-stats-detail-summary">
        {summary.attempts} attempt{summary.attempts === 1 ? '' : 's'} · mean {time(summary.mean)} · best {time(
          summary.best,
        )}
      </p>
    </div>
    <div id="trainer-stats-detail" class="modal-body trainer-stats-detail">
      <div id="trainer-stats-times" class="trainer-stats-times">
        {#each sorted as solve (solve)}
          <button
            type="button"
            class="trainer-stat-time"
            data-solve-id={solve.id}
            data-session-id={solve.sessionId}
            onclick={() => open(solve)}
          >
            <span class="trainer-stat-time-value">{formatSolveTime(solve)}</span>
          </button>
        {:else}<p class="trainer-stats-empty">No recorded solves for this case yet.</p>{/each}
      </div>
    </div>
  </div>
</div>
