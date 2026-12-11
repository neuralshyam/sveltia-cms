import { stagingFetch } from './client';
import { invalidateStagedSnapshot } from './overlay';
import { refreshStagingStatus } from './state.svelte';

/**
 * @typedef {object} StagingActionResult
 * @property {boolean} ok Whether the action succeeded.
 * @property {number} status HTTP status code.
 * @property {string} [error] Error code.
 * @property {string} [commit] Published commit SHA.
 * @property {string} [url] Published commit URL.
 * @property {{ path: string, reason: string }[]} [conflicts] Conflicting files.
 * @property {number} [entries] Remaining staged entries.
 * @property {number} [media] Remaining staged media.
 * @property {number} [total] Remaining staged files.
 */

/**
 * Publish pending drafts as a single commit.
 * @param {string[]} [paths] Paths to publish. Omit to publish everything staged.
 * @returns {Promise<StagingActionResult>} Result.
 */
export const publishStagedChanges = async (paths) => {
  const response = await stagingFetch('/publish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(paths?.length ? { paths } : {}),
  });

  const result = await response.json();

  if (response.ok) {
    invalidateStagedSnapshot();
    await refreshStagingStatus();
  }

  return { ...result, ok: response.ok, status: response.status };
};

/**
 * Discard drafts, either the given paths or everything.
 * @param {string[]} [paths] Paths to discard. Omit to discard everything.
 * @returns {Promise<StagingActionResult>} Result.
 */
export const discardStagedChanges = async (paths) => {
  const response = await stagingFetch('/discard', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(paths?.length ? { paths } : {}),
  });

  const result = await response.json();

  if (response.ok) {
    invalidateStagedSnapshot();
    await refreshStagingStatus();
  }

  return { ...result, ok: response.ok, status: response.status };
};
