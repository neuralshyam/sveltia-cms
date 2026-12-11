import { isStagingEnabled, stagingFetch } from './client';

/**
 * @type {{ entries: number, media: number, total: number, ready: boolean }}
 */
export const stagingState = $state({ entries: 0, media: 0, total: 0, ready: false });

/**
 * Refresh the number of pending drafts shown in the toolbar.
 * @returns {Promise<void>}
 */
export const refreshStagingStatus = async () => {
  if (!isStagingEnabled()) {
    return;
  }

  try {
    const response = await stagingFetch('/status');

    if (!response.ok) {
      return;
    }

    const data = await response.json();

    Object.assign(stagingState, {
      entries: data.entries ?? 0,
      media: data.media ?? 0,
      total: data.total ?? 0,
      ready: true,
    });
  } catch {
    // A status check is cosmetic; a failure shouldn’t block editing
  }
};
