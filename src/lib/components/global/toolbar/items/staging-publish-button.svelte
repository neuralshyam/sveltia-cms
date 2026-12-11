<script>
  import { Alert, Button, Icon, Toast } from '@sveltia/ui';

  import { checkForRemoteChanges } from '$lib/services/backends/refresh';
  import {
    discardStagedChanges,
    publishStagedChanges,
  } from '$lib/services/backends/staging/actions';
  import { isStagingEnabled } from '$lib/services/backends/staging/client';
  import { refreshStagingStatus, stagingState } from '$lib/services/backends/staging/state.svelte';
  import { env } from '$lib/services/user/env.svelte';

  /** @type {boolean} */
  let busy = $state(false);
  /** @type {boolean} */
  let showToast = $state(false);
  /** @type {'info' | 'error' | 'success'} */
  let toastStatus = $state('info');
  /** @type {string} */
  let toastMessage = $state('');

  $effect(() => {
    if (!isStagingEnabled()) {
      return;
    }

    refreshStagingStatus();

    const timer = setInterval(refreshStagingStatus, 5000);

    return () => clearInterval(timer);
  });

  /**
   * Show a toast message.
   * @param {'info' | 'error' | 'success'} status Status.
   * @param {string} message Message.
   */
  const notify = (status, message) => {
    toastStatus = status;
    toastMessage = message;
    showToast = true;
  };

  const publish = async () => {
    const count = stagingState.total;

    busy = true;

    try {
      const result = await publishStagedChanges();

      if (result.ok) {
        notify('success', `Published ${count} ${count === 1 ? 'file' : 'files'}`);
        await checkForRemoteChanges();
      } else if (result.status === 409) {
        const conflicts = result.conflicts?.length ?? 0;

        notify('error', `Publish stopped: ${conflicts} file(s) changed upstream`);
      } else {
        notify('error', `Publish failed: ${result.error ?? result.status}`);
      }
    } catch (ex) {
      // eslint-disable-next-line no-console
      console.error(ex);
      notify('error', 'Publish failed');
    } finally {
      busy = false;
      refreshStagingStatus();
    }
  };

  const discard = async () => {
    // eslint-disable-next-line no-alert
    if (!window.confirm('Discard all pending drafts? This cannot be undone.')) {
      return;
    }

    busy = true;

    try {
      const result = await discardStagedChanges();

      if (result.ok) {
        notify('info', 'Drafts discarded');
        await checkForRemoteChanges();
      } else {
        notify('error', `Discard failed: ${result.error ?? result.status}`);
      }
    } catch (ex) {
      // eslint-disable-next-line no-console
      console.error(ex);
      notify('error', 'Discard failed');
    } finally {
      busy = false;
      refreshStagingStatus();
    }
  };
</script>

{#if isStagingEnabled() && stagingState.ready}
  <Button
    variant="primary"
    size={env.isSmallScreen ? 'small' : 'medium'}
    label={`Publish (${stagingState.total})`}
    disabled={busy || stagingState.total === 0}
    onclick={() => publish()}
  />
  {#if stagingState.total > 0}
    <Button
      variant="ghost"
      iconic
      aria-label="Discard all drafts"
      disabled={busy}
      onclick={() => discard()}
    >
      {#snippet startIcon()}
        <Icon name="delete" />
      {/snippet}
    </Button>
  {/if}
  <Toast bind:show={showToast}>
    <Alert status={toastStatus}>
      {toastMessage}
    </Alert>
  </Toast>
{/if}
