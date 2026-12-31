'use client';

import { defaultBrowserEngineRegistry } from '@mintcd/sync-engine/client';
import syncConfig from '../../sync.config.ts';

export type ResetSyncOptions = {
  readonly scope: string;
  readonly dbName?: string;
  readonly deleteDatabase?: (name: string) => Promise<void>;
  readonly locks?: { request<T>(name: string, fn: () => Promise<T>): Promise<T> };
  readonly clearRegistry?: () => void;
};

function defaultDeleteIndexedDB(name: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error(`Failed to delete IndexedDB "${name}".`));
    req.onblocked = () =>
      reject(new Error('Close other tabs using this app, then retry the reset.'));
  });
}

/**
 * Close active sync engines, acquire the per-scope Web Lock, and delete only
 * the sync-engine IndexedDB database. Preserves the GitHub folder cache in localStorage.
 */
export async function resetLocalSyncStorage(options: ResetSyncOptions): Promise<void> {
  const dbName = options.dbName ?? syncConfig.dbName;
  const clearRegistry = options.clearRegistry ?? (() => defaultBrowserEngineRegistry.clear());
  const del = options.deleteDatabase ?? defaultDeleteIndexedDB;
  const locks =
    options.locks ?? (typeof navigator !== 'undefined' ? navigator.locks : undefined);

  const run = async () => {
    clearRegistry();
    await del(dbName);
  };

  if (locks) {
    await locks.request(`sync-engine:${options.scope}`, run);
  } else {
    await run();
  }
}
