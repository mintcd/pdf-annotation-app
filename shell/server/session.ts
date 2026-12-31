import {
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  bytesToHex,
  formatSessionCookie,
  isSameOriginHeaders,
  readSessionTokenFromCookieHeader,
} from '../../core/auth/sessionPolicy.ts';
import { syncSessionForUserId, type SyncSession } from '../../core/auth/syncIdentity.ts';

export { SESSION_COOKIE };

export function readSessionToken(request: Request): string | null {
  return readSessionTokenFromCookieHeader(request.headers.get('cookie'));
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return bytesToHex(new Uint8Array(digest));
}

export const tokenHash = sha256Hex;

export async function readTrustedSession(
  request: Request,
  database: D1Database,
  nowMs = Date.now(),
): Promise<SyncSession> {
  const token = readSessionToken(request);
  if (!token) return syncSessionForUserId(undefined);
  const user = await database
    .prepare(
      'SELECT users.id, users.username FROM auth_sessions JOIN users ON users.id = auth_sessions.user_id WHERE token_hash = ? AND expires_at > ? LIMIT 1',
    )
    .bind(await sha256Hex(token), nowMs)
    .first<{ id: string; username: string }>();
  return syncSessionForUserId(user?.id, user?.username);
}

export async function issueSessionCookie(
  request: Request,
  database: D1Database,
  userId: string,
  nowMs = Date.now(),
): Promise<string> {
  const token = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
  await database
    .prepare('INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256Hex(token), userId, nowMs + SESSION_MAX_AGE_SECONDS * 1000)
    .run();
  return formatSessionCookie({
    requestUrl: request.url,
    token,
    maxAgeSeconds: SESSION_MAX_AGE_SECONDS,
  });
}

export async function revokeSession(
  request: Request,
  database: D1Database,
): Promise<string> {
  const token = readSessionToken(request);
  if (token) {
    await database
      .prepare('DELETE FROM auth_sessions WHERE token_hash = ?')
      .bind(await sha256Hex(token))
      .run();
  }
  return formatSessionCookie({
    requestUrl: request.url,
    token: '',
    maxAgeSeconds: 0,
  });
}

export function isSameOriginRequest(request: Request): boolean {
  return isSameOriginHeaders({
    requestUrl: request.url,
    originHeader: request.headers.get('origin'),
    secFetchSiteHeader: request.headers.get('sec-fetch-site'),
  });
}
