import { repositoryHead } from '$lib/services/backends/git/shared/head';
import { cmsConfig } from '$lib/services/config';

import { stagingFetch } from './client';
import { invalidateStagedSnapshot } from './overlay';

/**
 * @import { FileChange } from '$lib/types/private';
 */

/**
 * Read a Blob as a Base64 string without the data URL prefix.
 * @param {Blob} blob Blob.
 * @returns {Promise<string>} Base64-encoded bytes.
 */
const blobToBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();

    /**
     *
     */
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    /**
     *
     */
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/**
 * Send the changes to the Additions Worker so they’re kept as drafts rather than committed.
 * @param {FileChange[]} changes Changes to stage.
 * @returns {Promise<{ entries: number, media: number, total: number }>} Staged counts.
 */
export const stageChanges = async (changes) => {
  const remove = changes
    .filter(({ action }) => action === 'delete' || action === 'move')
    .map(({ action, path, previousPath }) => {
      if (action === 'move') {
        if (!previousPath) {
          throw new Error(`A move of ${path} is missing its previous path`);
        }

        return previousPath;
      }

      return path;
    });

  const writable = changes.filter(({ action }) => action !== 'delete');
  const missing = writable.find(({ data }) => data === undefined);

  if (missing) {
    throw new Error(`A ${missing.action} of ${missing.path} is missing its data`);
  }

  const entries = writable
    .filter(({ data }) => typeof data === 'string')
    .map(({ path, data }) => ({ path, content: /** @type {string} */ (data) }));

  const media = await Promise.all(
    writable
      .filter(({ data }) => typeof data !== 'string')
      .map(async ({ path, data }) => ({
        path,
        mime: /** @type {Blob} */ (data).type || 'application/octet-stream',
        base64: await blobToBase64(/** @type {Blob} */ (data)),
      })),
  );

  const { repo, branch } = cmsConfig.current?.backend ?? {};

  const response = await stagingFetch('/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ repo, branch, baseSha: repositoryHead.current, entries, media, remove }),
  });

  const result = await response.json();

  if (!response.ok) {
    throw new Error(`Failed to stage the changes: ${result?.error ?? response.status}`);
  }

  invalidateStagedSnapshot();

  return result;
};
