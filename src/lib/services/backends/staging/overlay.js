import { isStagingEnabled, stagingFetch } from './client';

/**
 * @import { BaseFileListItem, BaseFileListItemProps } from '$lib/types/private';
 * @import { RepositoryContentsMap } from '$lib/types/private';
 * @import { RepositoryMetadataMap } from '$lib/services/backends/git/shared/fetch';
 */

/**
 * @typedef {object} StagedSnapshot
 * @property {boolean} active Whether there is anything staged.
 * @property {Map<string, string>} entries Staged entry text, keyed with a file path.
 * @property {Map<string, { mime: string, size: number }>} media Staged media info, keyed with a
 * path.
 * @property {Set<string>} paths All staged paths, both entries and media.
 */

/**
 * @typedef {object} StagedListPayload
 * @property {{ path: string, content: string }[]} [entries] Staged entry text.
 * @property {{ path: string, mime: string, size: number }[]} [media] Staged media info.
 */

/**
 * @typedef {(files: BaseFileListItem[], lastHash: string) => Promise<RepositoryContentsMap>}
 * RepositoryFetch
 * Function to read the contents from the repository.
 */

/** @type {StagedSnapshot | undefined} */
let snapshot;
/** @type {number} */
let fetchedAt = 0;
const TTL = 4000;
/** @type {StagedSnapshot} */
const EMPTY = { active: false, entries: new Map(), media: new Map(), paths: new Set() };

/**
 * Drop the cached snapshot, e.g. right after a save, so the next read sees the change.
 */
export const invalidateStagedSnapshot = () => {
  snapshot = undefined;
  fetchedAt = 0;
};

/**
 * Fetch the staged entries and media from the Additions Worker, with a short-lived in-memory cache
 * so a single load doesn’t hit the store more than once.
 * @param {object} [options] Options.
 * @param {boolean} [options.force] Whether to bypass the cache.
 * @returns {Promise<StagedSnapshot>} Snapshot.
 */
export const loadStagedSnapshot = async ({ force = false } = {}) => {
  if (!isStagingEnabled()) {
    return EMPTY;
  }

  if (!force && snapshot && Date.now() - fetchedAt < TTL) {
    return snapshot;
  }

  let response;

  try {
    response = await stagingFetch('/list');
  } catch (ex) {
    console.warn('Failed to reach the staging store; showing the committed files only.', ex);

    return EMPTY;
  }

  if (!response.ok) {
    console.warn(`Failed to load staged files: ${response.status}`);

    return EMPTY;
  }

  const { entries = [], media = [] } = /** @type {StagedListPayload} */ (await response.json());
  const entryMap = new Map(entries.map(({ path, content }) => [path, content]));
  const mediaMap = new Map(media.map(({ path, mime, size }) => [path, { mime, size }]));

  snapshot = {
    active: entryMap.size > 0 || mediaMap.size > 0,
    entries: entryMap,
    media: mediaMap,
    paths: new Set([...entryMap.keys(), ...mediaMap.keys()]),
  };
  fetchedAt = Date.now();

  return snapshot;
};

/**
 * Add staged files that aren’t in the repository file list yet.
 * @param {BaseFileListItemProps[]} list Repository file list.
 * @returns {Promise<BaseFileListItemProps[]>} Merged file list.
 */
export const mergeStagedFileList = async (list) => {
  const staged = await loadStagedSnapshot();

  if (!staged.active) {
    return list;
  }

  const seen = new Set(list.map(({ path }) => path));

  const extra = /** @type {BaseFileListItemProps[]} */ (
    [...staged.paths]
      .filter((path) => !seen.has(path))
      .map((path) => {
        const media = staged.media.get(path);
        const text = staged.entries.get(path);
        const size = media ? media.size : new TextEncoder().encode(text ?? '').length;

        return { path, name: path.split('/').pop() ?? path, sha: `staged:${path}`, size };
      })
  );

  return extra.length ? [...list, ...extra] : list;
};

/**
 * Read the contents of the given files, substituting staged text for staged paths.
 * @param {BaseFileListItem[]} files Files to read.
 * @param {string} lastHash Commit hash to read the repository at.
 * @param {RepositoryFetch} fetchBase Function to read the contents from the repository.
 * @returns {Promise<RepositoryContentsMap>} Contents map.
 */
export const mergeStagedContents = async (files, lastHash, fetchBase) => {
  const staged = await loadStagedSnapshot();

  if (!staged.active) {
    return fetchBase(files, lastHash);
  }

  const base = files.filter(({ path }) => !staged.entries.has(path));
  /** @type {RepositoryContentsMap} */
  const result = base.length ? await fetchBase(base, lastHash) : {};

  files.forEach(({ path, sha }) => {
    const text = staged.entries.get(path);

    if (text !== undefined) {
      result[path] = { sha, size: new TextEncoder().encode(text).length, text };
    }
  });

  return result;
};

/**
 * Read the commit metadata of the given files. Staged files have no repository metadata, so they
 * get an empty object, which completes the fetch without pretending to know an author.
 * @param {BaseFileListItem[]} files Files to read.
 * @param {(files: BaseFileListItem[]) => Promise<RepositoryMetadataMap>} fetchBase Function to read
 * the metadata from the repository.
 * @returns {Promise<RepositoryMetadataMap>} Metadata map.
 */
export const mergeStagedMetadata = async (files, fetchBase) => {
  const staged = await loadStagedSnapshot();

  if (!staged.active) {
    return fetchBase(files);
  }

  const base = files.filter(({ path }) => !staged.paths.has(path));
  /** @type {RepositoryMetadataMap} */
  const result = base.length ? await fetchBase(base) : {};

  files.forEach(({ path }) => {
    if (staged.paths.has(path)) {
      result[path] = {};
    }
  });

  return result;
};

/**
 * Read the bytes of a staged media file.
 * @param {string} path File path.
 * @returns {Promise<Blob | undefined>} Blob, or `undefined` if the path isn’t staged.
 */
export const fetchStagedMedia = async (path) => {
  const staged = await loadStagedSnapshot();

  if (!staged.media.has(path)) {
    return undefined;
  }

  const response = await stagingFetch(`/media?path=${encodeURIComponent(path)}`);

  if (!response.ok) {
    throw new Error(`Failed to load staged media: ${response.status}`);
  }

  return response.blob();
};

/**
 * @typedef {object} DraftRow
 * @property {string} path File path.
 * @property {'entry' | 'media'} type Draft type.
 * @property {string | null} owner User ID of the editor who staged it.
 * @property {string | null} ownerName Display name of that editor, if known.
 * @property {number | null} updatedAt When it was staged, as a Unix timestamp in milliseconds.
 * @property {number} size File size in bytes.
 * @property {string} [mime] Media type, for a media draft.
 */

/**
 * Load the full list of pending drafts, with enough detail to show them in a panel. This is read
 * fresh rather than from the short-lived snapshot, because the panel is opened deliberately and
 * needs the owner and timestamp of every row.
 * @returns {Promise<DraftRow[]>} Drafts, entries first.
 */
export const loadDraftRows = async () => {
  if (!isStagingEnabled()) {
    return [];
  }

  const response = await stagingFetch('/list');

  if (!response.ok) {
    throw new Error(`Failed to load drafts: ${response.status}`);
  }

  /** @type {{ entries?: any[], media?: any[] }} */
  const { entries = [], media = [] } = await response.json();

  return [
    ...entries.map(({ path, content, owner, ownerName, updatedAt }) => ({
      path,
      type: 'entry',
      owner: owner ?? null,
      ownerName: ownerName ?? null,
      updatedAt: updatedAt ?? null,
      size: new TextEncoder().encode(content ?? '').length,
    })),
    ...media.map(({ path, mime, size, owner, ownerName, updatedAt }) => ({
      path,
      type: 'media',
      owner: owner ?? null,
      ownerName: ownerName ?? null,
      updatedAt: updatedAt ?? null,
      size: size ?? 0,
      mime,
    })),
  ];
};
