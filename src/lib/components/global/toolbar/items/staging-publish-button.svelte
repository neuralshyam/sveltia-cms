<script>
  import { Button, Dialog } from '@sveltia/ui';

  import { checkForRemoteChanges } from '$lib/services/backends/refresh';
  import {
    discardStagedChanges,
    publishStagedChanges,
  } from '$lib/services/backends/staging/actions';
  import { isStagingEnabled } from '$lib/services/backends/staging/client';
  import { invalidateStagedSnapshot, loadDraftRows } from '$lib/services/backends/staging/overlay';
  import { refreshStagingStatus, stagingState } from '$lib/services/backends/staging/state.svelte';
  import { env } from '$lib/services/user/env.svelte';

  /** @type {boolean} */
  let open = $state(false);
  /** @type {import('$lib/services/backends/staging/overlay').DraftRow[]} */
  let rows = $state([]);
  /** @type {string[]} */
  let selected = $state([]);
  /** @type {boolean} */
  let loading = $state(false);
  /** @type {boolean} */
  let busy = $state(false);
  /** @type {string} */
  let error = $state('');
  /** @type {{ path: string, reason: string }[]} */
  let conflicts = $state([]);

  const allSelected = $derived(rows.length > 0 && selected.length === rows.length);

  $effect(() => {
    const timer = isStagingEnabled()
      ? setInterval(() => {
          refreshStagingStatus();
        }, 5000)
      : undefined;

    if (isStagingEnabled()) {
      refreshStagingStatus();
    }

    return () => {
      if (timer) {
        clearInterval(timer);
      }
    };
  });

  /**
   * Reload the draft list, dropping any selection that no longer exists.
   */
  const load = async () => {
    loading = true;
    error = '';

    try {
      rows = await loadDraftRows();

      const present = new Set(rows.map(({ path }) => path));

      selected = selected.filter((path) => present.has(path));
    } catch (ex) {
      error = ex instanceof Error ? ex.message : 'Failed to load drafts';
    } finally {
      loading = false;
    }
  };

  /**
   * Open the drawer and load the current drafts.
   */
  const show = () => {
    error = '';
    conflicts = [];
    open = true;
    load();
  };

  /**
   * Add or remove a draft from the selection.
   * @param {string} path File path.
   */
  const toggle = (path) => {
    selected = selected.includes(path)
      ? selected.filter((selectedPath) => selectedPath !== path)
      : [...selected, path];
  };

  /**
   * Select every draft, or none when all are already selected.
   */
  const toggleAll = () => {
    selected = allSelected ? [] : rows.map(({ path }) => path);
  };

  /**
   * Publish the selected drafts as one commit. Used as the dialog’s OK handler: a conflict keeps
   * the dialog open with the affected files, and nothing is committed.
   * @returns {Promise<boolean>} Whether the dialog can close.
   */
  const publish = async () => {
    if (!selected.length) {
      return false;
    }

    busy = true;
    error = '';
    conflicts = [];

    try {
      const result = await publishStagedChanges(selected);

      if (result.ok) {
        invalidateStagedSnapshot();
        selected = [];
        await refreshStagingStatus();
        await load();
        checkForRemoteChanges().catch(() => {});

        return true;
      }

      if (result.status === 409) {
        conflicts = result.conflicts ?? [];

        return false;
      }

      error = result.error
        ? `Publish failed: ${result.error}`
        : `Publish failed (${result.status})`;

      return false;
    } catch (ex) {
      error = ex instanceof Error ? ex.message : 'Publish failed';

      return false;
    } finally {
      busy = false;
    }
  };

  /**
   * Discard the selected drafts.
   */
  const discard = async () => {
    if (!selected.length) {
      return;
    }

    // eslint-disable-next-line no-alert
    if (!window.confirm(`Discard ${selected.length} selected draft(s)? This cannot be undone.`)) {
      return;
    }

    busy = true;
    error = '';

    try {
      const result = await discardStagedChanges(selected);

      if (!result.ok) {
        throw new Error(result.error ? `Discard failed: ${result.error}` : 'Discard failed');
      }

      invalidateStagedSnapshot();
      selected = [];
      await refreshStagingStatus();
      await load();
    } catch (ex) {
      error = ex instanceof Error ? ex.message : 'Discard failed';
    } finally {
      busy = false;
    }
  };

  /**
   * Format a staging timestamp for the list.
   * @param {number | null} value Unix timestamp in milliseconds.
   * @returns {string} Localized date and time, or an empty string.
   */
  const formatTime = (value) => (value ? new Date(value).toLocaleString() : '');
</script>

{#if isStagingEnabled() && stagingState.ready}
  <Button
    variant={stagingState.total > 0 ? 'primary' : 'secondary'}
    size={env.isSmallScreen ? 'small' : 'medium'}
    label={`Drafts (${stagingState.total})`}
    onclick={show}
  />
  <Dialog
    bind:open
    title={`Drafts (${stagingState.total})`}
    size="medium"
    okLabel="Publish selected"
    okDisabled={busy || loading || !selected.length}
    cancelLabel="Close"
    onBeforeOk={publish}
    onOk={() => {}}
    onClose={() => {
      error = '';
      conflicts = [];
    }}
  >
    {#if loading}
      <p>Loading drafts…</p>
    {:else if !rows.length}
      <p>No pending drafts.</p>
    {:else}
      <div class="drafts">
        <label class="select-all">
          <input type="checkbox" checked={allSelected} onchange={toggleAll} />
          Select all
        </label>

        <ul class="draft-list">
          {#each rows as row (row.path)}
            <li>
              <label class="draft">
                <input
                  type="checkbox"
                  checked={selected.includes(row.path)}
                  disabled={busy}
                  onchange={() => toggle(row.path)}
                />
                <span class="path" title={row.path}>{row.path}</span>
                <span class="type">{row.type}</span>
                <span class="owner">{row.ownerName || 'Unknown'}</span>
                <span class="time">{formatTime(row.updatedAt)}</span>
              </label>
            </li>
          {/each}
        </ul>

        <div class="actions">
          <Button
            variant="secondary"
            size="small"
            label="Discard selected"
            disabled={busy || !selected.length}
            onclick={discard}
          />
        </div>
      </div>
    {/if}

    {#if conflicts.length}
      <p role="alert" class="error">
        Nothing was published. Changed upstream since it was staged:
        {conflicts.map(({ path }) => path).join(', ')}
      </p>
    {:else if error}
      <p role="alert" class="error">{error}</p>
    {/if}
  </Dialog>
{/if}

<style>
  .drafts {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .select-all,
  .draft {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .select-all {
    font-weight: bold;
  }

  .draft-list {
    max-height: 320px;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    border: 1px solid var(--sui-border-color, #ddd);
    border-radius: 4px;
    list-style: none;
  }

  .draft-list li + li {
    border-top: 1px solid var(--sui-border-color, #ddd);
  }

  .actions {
    display: flex;
    justify-content: flex-end;
  }

  .draft {
    padding: 8px;
  }

  .path {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .type,
  .owner,
  .time {
    flex: none;
    font-size: 0.85em;
    opacity: 0.8;
  }

  .error {
    margin-top: 12px;
    color: var(--sui-error-color, #c00);
  }
</style>
