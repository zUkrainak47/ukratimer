<script lang="ts">
  import type { Sessions } from './sessions.ts';

  let { sessions }: { sessions: Pick<Sessions, 'subscribe' | 'create' | 'rename' | 'remove'> } =
    $props();
</script>

<button
  id="btn-new-session"
  type="button"
  disabled={!$sessions.canCreate}
  onclick={() => sessions.create()}
  title="New session"
  class="btn-icon-small"
>
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <line x1="12" y1="5" x2="12" y2="19"></line>
    <line x1="5" y1="12" x2="19" y2="12"></line>
  </svg>
</button>
<button
  id="btn-rename-session"
  type="button"
  disabled={!$sessions.canRename}
  onclick={() => sessions.rename()}
  title="Rename session"
  class="btn-icon-small"
>
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
  </svg>
</button>
<button
  id="btn-delete-session"
  type="button"
  disabled={!$sessions.canDelete}
  onclick={() => sessions.remove()}
  title="Delete session"
  class="btn-icon-small btn-danger"
>
  <span class="icon-mask icon-mask-trash" aria-hidden="true"></span>
</button>
