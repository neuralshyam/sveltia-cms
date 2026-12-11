import { isAdditionsEnabled } from '$lib/services/app/additions';
import { cmsConfig } from '$lib/services/config';
import { user } from '$lib/services/user/account.svelte';

/**
 * Whether server-side staging is available. The custom additions backend for this fork always
 * stages saves on the Additions Worker, so it’s enabled together with Additions itself.
 * @returns {boolean} Whether staging is enabled.
 */
export const isStagingEnabled = () => isAdditionsEnabled();

/**
 * Get the base URL of the Additions Worker that hosts the staging store.
 * @returns {string} Base URL without a trailing slash.
 */
const getBaseURL = () => (cmsConfig.current?.backend?.base_url ?? '').replace(/\/+$/, '');

/**
 * Send a request to a staging endpoint with the current Additions-issued Git token.
 * @param {string} path Endpoint path below `/staging`.
 * @param {RequestInit} [init] Fetch options.
 * @returns {Promise<Response>} Response.
 */
export const stagingFetch = async (path, init = {}) => {
  const token = user.account?.token;

  if (!token) {
    throw new Error('No staging token available');
  }

  return fetch(`${getBaseURL()}/staging${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...init.headers },
  });
};
