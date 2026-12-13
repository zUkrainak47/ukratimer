<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { Status, Updates, UpdateState } from './updates.ts';

  let { updates, copy }: { updates: Updates; copy: (id: string) => Promise<void> } = $props();
  const messages: Record<Status, string> = {
    development: 'Development build',
    invalid: 'Build ID unavailable',
    unsupported: 'Updates unsupported in this browser',
    idle: '',
    checking: 'Checking…',
    current: 'Up to date',
    available: 'Update available. Check again shortly.',
    installing: 'Installing update…',
    ready: 'Update ready',
    offline: 'Offline. Reconnect to check.',
    failed: 'Couldn’t verify. Try again.',
    conflict: 'Different release online. Check again shortly.',
  };
  let view = $state<UpdateState>({ status: 'idle', ready: false });
  let copied = $state(false);
  let fallback = $state(false);
  let copying = $state(false);
  let saving = $state(false);
  let blocked = $state(false);
  let field = $state<HTMLInputElement>();
  let timeout: ReturnType<typeof setTimeout>;
  let disposed = false;

  onMount(() => {
    const unsubscribe = updates.subscribe((next) => {
      view = next;
      if (!next.ready || next.status === 'checking') blocked = false;
    });
    return () => {
      disposed = true;
      clearTimeout(timeout);
      unsubscribe();
    };
  });

  async function copyBuild(event: MouseEvent) {
    if (!updates.running || copying) return;
    const button = event.currentTarget;
    copying = true;
    clearTimeout(timeout);
    try {
      await copy(updates.running);
      if (disposed) return;
      copied = true;
      fallback = false;
      timeout = setTimeout(() => (copied = false), 2200);
    } catch {
      copied = false;
      fallback = true;
      await tick();
      if (!disposed && document.activeElement === button) field?.select();
    } finally {
      copying = false;
    }
  }

  async function reload() {
    saving = true;
    blocked = !(await updates.reload());
    saving = false;
  }
</script>

<div class="build">
  <div class="line">
    <div class="setting-label">
      Running build
      <small>{updates.running?.slice(0, 10) ?? messages[view.status]}</small>
    </div>
    {#if updates.running}
      <button
        class="btn settings-action-btn"
        type="button"
        aria-label="Copy full build ID"
        onclick={copyBuild}
      >
        <span role="status">{copied ? 'Copied' : 'Copy ID'}</span>
      </button>
    {/if}
  </div>
  {#if fallback}
    <label class="setting-label">
      Copy the full ID manually
      <input bind:this={field} readonly value={updates.running} onfocus={() => field?.select()} />
    </label>
  {/if}
  {#if updates.running}
    <div class="line">
      <div class="setting-label">
        Updates
        <small role="status">
          {blocked ? 'Reload blocked. Finish solving or retry unsaved changes.' : messages[view.status]}
        </small>
      </div>
      {#if view.status !== 'unsupported'}
        <button
          class="btn settings-action-btn"
          type="button"
          disabled={saving}
          aria-disabled={view.status === 'checking'}
          onclick={updates.check}
        >
          Check for updates
        </button>
      {/if}
    </div>
    {#if view.ready}
      <button
        class="btn settings-action-btn reload"
        type="button"
        disabled={saving || view.status === 'checking'}
        onclick={reload}
      >
        {saving
          ? 'Saving…'
          : view.status === 'conflict'
            ? 'Reload installed update'
            : 'Reload to update'}
      </button>
    {/if}
  {/if}
</div>

<style>
  .build {
    display: grid;
    gap: var(--space-sm);
    width: 100%;
    min-width: 0;
  }
  .line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-sm);
    flex-wrap: wrap;
  }
  .setting-label {
    flex: 1 1 95px;
    overflow-wrap: anywhere;
  }
  small {
    color: var(--text-secondary);
  }
  input {
    display: block;
    box-sizing: border-box;
    width: 100%;
    padding: var(--space-sm);
    color: var(--text-primary);
    background: var(--bg-tertiary);
    border: 1px solid var(--surface-border);
    border-radius: var(--radius-md);
  }
  .reload {
    color: var(--accent);
  }
  button[aria-disabled='true'] {
    cursor: progress;
    opacity: 0.65;
  }
  button:focus-visible,
  input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
</style>
