import type { AuthorizeFn } from '@mintcd/sync-engine/server';
import {
  evaluateSyncAuthorization,
  evaluateSyncRequestOrigin,
} from './core/auth/syncServerAuth.ts';
import { readTrustedSession } from './shell/server/session.ts';

type SyncAuthEnv = {
  readonly DB?: D1Database;
};

/**
 * Fail-closed authorization hook for `POST /api/sync`.
 * Rejects cross-origin requests before querying D1, verifies the revocable
 * opaque `pdf_annotation_session` token against `auth_sessions`, and enforces
 * exact scope matching on the operation and every pushed transaction.
 */
export const authorize: AuthorizeFn<SyncAuthEnv> = async (request, operation, env) => {
  const originHeader = request.headers.get('origin');
  const secFetchSiteHeader = request.headers.get('sec-fetch-site');

  const originCheck = evaluateSyncRequestOrigin({
    requestUrl: request.url,
    originHeader,
    secFetchSiteHeader,
  });
  if (!originCheck.ok) return false;
  if (!env?.DB) return false;

  const session = await readTrustedSession(request, env.DB);
  const decision = evaluateSyncAuthorization({
    requestUrl: request.url,
    originHeader,
    secFetchSiteHeader,
    session,
    operation,
  });
  return decision.ok;
};
