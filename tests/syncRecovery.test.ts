import assert from 'node:assert/strict';
import test from 'node:test';
import { formatSyncError, isLocalSyncStorageError } from '../core/auth/syncRecovery.ts';
import { syncSessionForUserId } from '../core/auth/syncIdentity.ts';
import {
  cacheVerifiedSyncSession,
  readCachedSyncSession,
  type SessionStorageLike,
} from '../shell/browser/syncSessionCache.ts';
import { resetLocalSyncStorage } from '../shell/sync/resetSyncReplica.ts';

function memoryStorage(): SessionStorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

test('isLocalSyncStorageError identifies IndexedDB corruption and excludes HTTP/network errors', () => {
  assert.equal(isLocalSyncStorageError({ name: 'VersionError', message: 'version mismatch' }), true);
  assert.equal(isLocalSyncStorageError({ name: 'DataError', message: 'bad key' }), true);
  assert.equal(isLocalSyncStorageError(new Error('IndexedDB object store not found')), true);
  assert.equal(isLocalSyncStorageError({ name: 'SyncHttpError', status: 500, message: 'HTTP 500' }), false);
  assert.equal(isLocalSyncStorageError({ name: 'TypeError', message: 'Failed to fetch' }), false);
  assert.equal(isLocalSyncStorageError('HTTP 403 Forbidden'), false);
  assert.equal(formatSyncError({ name: 'SyncHttpError', status: 403, message: 'Denied' }), 'SyncHttpError / HTTP 403: Denied');
});

test('syncSessionCache persists verified user ID and clears on anonymous sign-out', () => {
  const storage = memoryStorage();
  cacheVerifiedSyncSession(storage, syncSessionForUserId('alice', 'Alice'));
  const cached = readCachedSyncSession(storage);
  assert.deepEqual(cached, syncSessionForUserId('alice', 'Alice'));

  cacheVerifiedSyncSession(storage, syncSessionForUserId(undefined));
  assert.equal(readCachedSyncSession(storage), undefined);
});

test('resetLocalSyncStorage acquires the per-scope lock, clears registry, and deletes only pdf-annotation', async () => {
  const events: string[] = [];
  await resetLocalSyncStorage({
    scope: 'user:alice',
    locks: {
      async request(name, fn) {
        events.push(`lock:${name}`);
        return fn();
      },
    },
    clearRegistry() {
      events.push('clear-registry');
    },
    async deleteDatabase(name) {
      events.push(`delete:${name}`);
    },
  });
  assert.deepEqual(events, ['lock:sync-engine:user:alice', 'clear-registry', 'delete:pdf-annotation']);
});
