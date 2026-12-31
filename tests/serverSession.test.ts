import assert from 'node:assert/strict';
import test from 'node:test';
import type { SyncOperation } from '@mintcd/sync-engine/server';
import { authorize } from '../authorize.ts';
import { syncSessionForUserId } from '../core/auth/syncIdentity.ts';
import { evaluateSyncAuthorization } from '../core/auth/syncServerAuth.ts';
import {
  SESSION_COOKIE,
  issueSessionCookie,
  readSessionToken,
  readTrustedSession,
  revokeSession,
  tokenHash,
} from '../shell/server/session.ts';

interface StoredSession {
  userId: string;
  expiresAt: number;
}
interface Query {
  sql: string;
  values: readonly unknown[];
  operation: 'first' | 'run';
}
interface SessionStatement {
  bind(...values: unknown[]): SessionStatement;
  first<Value>(): Promise<Value | null>;
  run(): Promise<{ success: true }>;
}

/** Models the session/user join and expiry boundary without a Worker runtime. */
function sessionDatabase() {
  const sessions = new Map<string, StoredSession>();
  const users = new Map<string, { id: string; username: string }>([
    ['alice', { id: 'alice', username: 'Alice' }],
    ['bob', { id: 'bob', username: 'Bob' }],
  ]);
  const queries: Query[] = [];
  const prepare = (sql: string, values: readonly unknown[] = []): SessionStatement => ({
    bind(...bound: unknown[]) {
      return prepare(sql, bound);
    },
    async first<Value>() {
      queries.push({ sql, values, operation: 'first' });
      assert.match(sql, /FROM auth_sessions JOIN users ON users\.id = auth_sessions\.user_id/);
      assert.match(sql, /WHERE token_hash = \? AND expires_at > \? LIMIT 1/);
      const stored = sessions.get(String(values[0]));
      const user = stored && stored.expiresAt > Number(values[1]) ? users.get(stored.userId) : undefined;
      return (user ? { ...user } : null) as Value | null;
    },
    async run() {
      queries.push({ sql, values, operation: 'run' });
      if (sql.startsWith('INSERT INTO auth_sessions')) {
        assert.match(sql, /\(token_hash, user_id, expires_at\) VALUES \(\?, \?, \?\)/);
        assert.equal(values.length, 3);
        sessions.set(String(values[0]), { userId: String(values[1]), expiresAt: Number(values[2]) });
      } else if (sql.startsWith('DELETE FROM auth_sessions')) {
        assert.match(sql, /WHERE token_hash = \?/);
        sessions.delete(String(values[0]));
      } else {
        throw new Error(`Unexpected session mutation: ${sql}`);
      }
      return { success: true };
    },
  });
  const database = { prepare } as unknown as D1Database;
  return { database, sessions, users, queries };
}

const request = (headers: HeadersInit = {}, url = 'https://pdf.example/api/sync') =>
  new Request(url, { method: 'POST', headers });
const requestWithToken = (token: string, extra: Record<string, string> = {}) =>
  request({ cookie: `${SESSION_COOKIE}=${token}`, ...extra });
const tokenFromCookie = (cookie: string) => cookie.slice(SESSION_COOKIE.length + 1).split(';')[0];
const pullOp = (scope: string): SyncOperation => ({
  kind: 'pull',
  scope,
  streams: [],
  afterSeq: 0,
});

test('legacy user IDs, request headers and malformed cookies never authenticate or query sessions', async () => {
  const fake = sessionDatabase();
  const malformedCases: HeadersInit[] = [
    { 'x-user-id': 'alice' },
    { cookie: 'pdf_annotation_user_id=alice; userId=alice; user_id=alice; username=Alice', 'x-user-id': 'alice' },
    { cookie: `${SESSION_COOKIE}=alice`, 'x-user-id': 'alice' },
    { cookie: `${SESSION_COOKIE}=${'a'.repeat(63)}`, 'x-user-id': 'alice' },
    { cookie: `${SESSION_COOKIE}=${'a'.repeat(65)}`, 'x-user-id': 'alice' },
    { cookie: `${SESSION_COOKIE}=${'A'.repeat(64)}`, 'x-user-id': 'alice' },
    { cookie: `${SESSION_COOKIE}=${'%61'.repeat(64)}`, 'x-user-id': 'alice' },
  ];
  for (const headers of malformedCases) {
    const input = request(headers);
    assert.equal(readSessionToken(input), null);
    assert.deepEqual(await readTrustedSession(input, fake.database), syncSessionForUserId(undefined));
  }
  assert.deepEqual(fake.queries, []);
  const unissued = await readTrustedSession(requestWithToken('a'.repeat(64), { 'x-user-id': 'alice' }), fake.database);
  assert.equal(unissued.authenticated, false);
  assert.equal(fake.queries.length, 1);
});

test('issued tokens are random opaque secrets while only their hash and expiry are stored', async () => {
  const now = 1_800_000_000_000;
  const fake = sessionDatabase();
  const firstCookie = await issueSessionCookie(request(), fake.database, 'alice', now);
  const secondCookie = await issueSessionCookie(request(), fake.database, 'alice', now);
  const first = tokenFromCookie(firstCookie);
  const second = tokenFromCookie(secondCookie);
  assert.match(first, /^[a-f0-9]{64}$/);
  assert.match(second, /^[a-f0-9]{64}$/);
  assert.notEqual(first, second);
  assert.equal(first.includes('alice'), false);
  const hash = await tokenHash(first);
  assert.notEqual(hash, first);
  assert.equal(hash, await tokenHash(first));
  assert.equal(fake.sessions.has(first), false);
  assert.deepEqual(fake.sessions.get(hash), { userId: 'alice', expiresAt: now + 30 * 24 * 60 * 60 * 1000 });
  assert.equal(JSON.stringify(fake.queries).includes(first), false);
  assert.match(firstCookie, /; Path=\/; HttpOnly; SameSite=Lax; Max-Age=2592000; Secure$/);
  const httpCookie = await issueSessionCookie(request({}, 'http://localhost:3000/api/auth/login'), fake.database, 'alice', now);
  assert.equal(httpCookie.includes('; Secure'), false);
});

test('trusted session lookup hashes tokens, joins the current user and rejects expiry or removed users', async () => {
  const now = 1_800_000_000_000;
  const fake = sessionDatabase();
  const cookie = await issueSessionCookie(request(), fake.database, 'alice', now);
  const token = tokenFromCookie(cookie);
  const input = requestWithToken(token, { 'x-user-id': 'bob' });
  assert.deepEqual(await readTrustedSession(input, fake.database, now), syncSessionForUserId('alice', 'Alice'));
  const stored = fake.sessions.get(await tokenHash(token))!;
  stored.expiresAt = now;
  assert.equal((await readTrustedSession(input, fake.database, now)).authenticated, false);
  stored.expiresAt = now + 1;
  assert.equal((await readTrustedSession(input, fake.database, now)).authenticated, true);
  fake.users.delete('alice');
  assert.equal((await readTrustedSession(input, fake.database, now)).authenticated, false);
});

test('revocation deletes the hashed token, invalidates lookup and expires the secure cookie', async () => {
  const fake = sessionDatabase();
  const issued = await issueSessionCookie(request(), fake.database, 'alice');
  const token = tokenFromCookie(issued);
  const input = requestWithToken(token);
  assert.equal((await readTrustedSession(input, fake.database)).authenticated, true);
  const expired = await revokeSession(input, fake.database);
  assert.equal(expired, `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure`);
  assert.equal(fake.sessions.has(await tokenHash(token)), false);
  assert.equal((await readTrustedSession(input, fake.database)).authenticated, false);
});

test('pure evaluateSyncAuthorization enforces origin, authenticated session, top-level scope and every push tx scope', () => {
  const alice = syncSessionForUserId('alice', 'Alice');
  const ok = evaluateSyncAuthorization({
    requestUrl: 'https://pdf.example/api/sync',
    originHeader: 'https://pdf.example',
    secFetchSiteHeader: 'same-origin',
    session: alice,
    operation: {
      kind: 'push',
      scope: alice.streamId,
      transactions: [{ meta: { scope: alice.streamId } }],
    },
  });
  assert.equal(ok.ok, true);

  const mixedPush = evaluateSyncAuthorization({
    requestUrl: 'https://pdf.example/api/sync',
    originHeader: 'https://pdf.example',
    secFetchSiteHeader: 'same-origin',
    session: alice,
    operation: {
      kind: 'push',
      scope: alice.streamId,
      transactions: [{ meta: { scope: alice.streamId } }, { meta: { scope: 'user:bob' } }],
    },
  });
  assert.deepEqual(mixedPush.ok ? null : mixedPush.code, 'stream-denied');

  const unauth = evaluateSyncAuthorization({
    requestUrl: 'https://pdf.example/api/sync',
    originHeader: 'https://pdf.example',
    secFetchSiteHeader: 'same-origin',
    session: syncSessionForUserId(undefined),
    operation: { kind: 'pull', scope: alice.streamId },
  });
  assert.deepEqual(unauth.ok ? null : unauth.status, 401);
});

test('fail-closed authorize rejects cross-origin before touching D1 and enforces opaque session scope', async () => {
  const fake = sessionDatabase();
  const cookie = await issueSessionCookie(request(), fake.database, 'alice');
  const token = tokenFromCookie(cookie);
  const queriesBefore = fake.queries.length;

  const deniedHeaders: HeadersInit[] = [
    { origin: 'https://attacker.example', cookie: `${SESSION_COOKIE}=${token}` },
    { origin: 'https://pdf.example.attacker.example', cookie: `${SESSION_COOKIE}=${token}` },
    { origin: 'https://pdf.example', 'sec-fetch-site': 'cross-site', cookie: `${SESSION_COOKIE}=${token}` },
    { 'sec-fetch-site': 'cross-site', cookie: `${SESSION_COOKIE}=${token}` },
    { origin: 'null', cookie: `${SESSION_COOKIE}=${token}` },
    { cookie: `${SESSION_COOKIE}=${token}` }, // missing Origin rejected fail-closed
  ];
  for (const headers of deniedHeaders) {
    const allowed = await authorize(
      request(headers),
      pullOp('user:alice'),
      { DB: fake.database },
    );
    assert.equal(allowed, false);
  }
  assert.equal(fake.queries.length, queriesBefore, 'cross-origin checks must short-circuit before D1');

  const allowedOwn = await authorize(
    requestWithToken(token, { origin: 'https://pdf.example', 'sec-fetch-site': 'same-origin' }),
    pullOp('user:alice'),
    { DB: fake.database },
  );
  assert.equal(allowedOwn, true);

  const deniedOther = await authorize(
    requestWithToken(token, { origin: 'https://pdf.example', 'sec-fetch-site': 'same-origin' }),
    pullOp('user:bob'),
    { DB: fake.database },
  );
  assert.equal(deniedOther, false);
});
