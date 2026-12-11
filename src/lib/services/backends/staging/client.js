import { isAdditionsEnabled } from '$lib/services/app/additions';
import { cmsConfig } from '$lib/services/config';
import { user } from '$lib/services/user/account.svelte';

/**
 * Whether server-side staging is available. It’s opt-in for Additions sites with the
 * `backend.staging` option, so a fork build stays a drop-in replacement for upstream unless a site
 * asks for it.
 * @returns {boolean} Whether staging is enabled.
 */
export const isStagingEnabled = () =>
  cmsConfig.current?.backend?.staging === true && isAdditionsEnabled();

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
