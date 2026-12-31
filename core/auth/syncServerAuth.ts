import type { SyncSession } from './syncIdentity.ts';

export type SyncAuthorizationOperation =
  | { readonly kind: 'query' | 'pull' | 'snapshot'; readonly scope: string }
  | {
      readonly kind: 'push';
      readonly scope: string;
      readonly transactions: readonly { readonly meta: { readonly scope: string } }[];
    };

export type SyncOriginCheckInput = {
  readonly requestUrl: string;
  readonly originHeader: string | null;
  readonly secFetchSiteHeader: string | null;
};

export type SyncAuthorizationInput = SyncOriginCheckInput & {
  readonly session: SyncSession;
  readonly operation: SyncAuthorizationOperation;
};

export type SyncAuthorizationDecision =
  | { readonly ok: true; readonly session: SyncSession }
  | {
      readonly ok: false;
      readonly status: 401 | 403;
      readonly code: 'unauthenticated' | 'origin-denied' | 'stream-denied';
      readonly message: string;
    };

/**
 * Pure, fail-closed origin check executed BEFORE any D1 session lookup.
 * Requires an exact same-origin `Origin` header and forbids cross-site Fetch Metadata.
 */
export function evaluateSyncRequestOrigin(
  input: SyncOriginCheckInput,
): { readonly ok: true } | { readonly ok: false; readonly status: 403; readonly code: 'origin-denied'; readonly message: string } {
  let expectedOrigin: string;
  try {
    expectedOrigin = new URL(input.requestUrl).origin;
  } catch {
    return {
      ok: false,
      status: 403,
      code: 'origin-denied',
      message: 'Sync request origin denied.',
    };
  }

  if (
    input.originHeader !== expectedOrigin
    || input.secFetchSiteHeader === 'cross-site'
  ) {
    return {
      ok: false,
      status: 403,
      code: 'origin-denied',
      message: 'Sync request origin denied.',
    };
  }

  return { ok: true };
}

/**
 * Pure, fail-closed authorization check for every incoming v3 sync operation.
 * Requires same-origin `Origin`, no cross-site Fetch Metadata, a verified
 * opaque-session `SyncSession`, matching top-level `operation.scope`, and
 * matching `tx.meta.scope` across every pushed transaction.
 */
export function evaluateSyncAuthorization(
  input: SyncAuthorizationInput,
): SyncAuthorizationDecision {
  const originCheck = evaluateSyncRequestOrigin(input);
  if (!originCheck.ok) return originCheck;

  if (!input.session.authenticated) {
    return {
      ok: false,
      status: 401,
      code: 'unauthenticated',
      message: 'Sign in to synchronize your library.',
    };
  }

  if (input.operation.scope !== input.session.streamId) {
    return {
      ok: false,
      status: 403,
      code: 'stream-denied',
      message: 'This stream belongs to another account.',
    };
  }

  if (
    input.operation.kind === 'push'
    && !input.operation.transactions.every(
      (tx) => tx.meta.scope === input.operation.scope,
    )
  ) {
    return {
      ok: false,
      status: 403,
      code: 'stream-denied',
      message: 'This stream belongs to another account.',
    };
  }

  return { ok: true, session: input.session };
}
