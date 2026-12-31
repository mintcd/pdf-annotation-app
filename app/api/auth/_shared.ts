import { validateCredentialsPayload, type CredentialsInput } from '../../../core/auth/sessionPolicy.ts';
import {
  normalizeUserId,
  normalizeUsernameInput,
  syncSessionForUserId,
  type SyncSession,
} from '../../../core/auth/syncIdentity.ts';
import { getEnv } from '../../../shell/server/env.ts';
import {
  isSameOriginRequest,
  issueSessionCookie,
  revokeSession,
  sha256Hex,
} from '../../../shell/server/session.ts';

export class AuthRequestError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
  ) {
    super(message);
  }
}

export type Credentials = CredentialsInput;

export type UserRow = {
  readonly id: string;
  readonly username: string;
  readonly password_hash: string | null;
};

export async function readCredentials(request: Request): Promise<Credentials> {
  assertSameOrigin(request);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new AuthRequestError('Enter username and password');
  }

  const parsed = validateCredentialsPayload(body);
  if (!parsed.ok) {
    throw new AuthRequestError(parsed.error);
  }
  return parsed.credentials;
}

export function normalizeUsername(value: string): string {
  const result = normalizeUsernameInput(value);
  if (!result.ok) throw new AuthRequestError(result.error);
  return result.username;
}

export async function userIdForUsername(username: string): Promise<string> {
  return sha256Hex(normalizeUsername(username));
}

export async function hashPassword(password: string): Promise<string> {
  return sha256Hex(password);
}

export async function findUserByUsername(username: string): Promise<UserRow | null> {
  return getEnv().DB.prepare(
    'SELECT id, username, password_hash FROM users WHERE username = ? LIMIT 1',
  )
    .bind(normalizeUsername(username))
    .first<UserRow>();
}

export async function findUserById(userId: string): Promise<UserRow | null> {
  return getEnv().DB.prepare(
    'SELECT id, username, password_hash FROM users WHERE id = ? LIMIT 1',
  )
    .bind(normalizeUserId(userId))
    .first<UserRow>();
}

export async function sessionResponse(
  request: Request,
  session: SyncSession,
  init: ResponseInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('cache-control', 'no-store');
  headers.set('set-cookie', await issueSessionCookie(request, getEnv().DB, session.userId));
  return Response.json(session, {
    ...init,
    headers,
  });
}

export async function signedOutResponse(
  request: Request,
  init: ResponseInit = {},
): Promise<Response> {
  assertSameOrigin(request);
  const headers = new Headers(init.headers);
  headers.set('cache-control', 'no-store');
  headers.set('set-cookie', await revokeSession(request, getEnv().DB));
  return Response.json(syncSessionForUserId(undefined), {
    ...init,
    headers,
  });
}

export function errorResponse(error: unknown): Response {
  if (error instanceof AuthRequestError) {
    return Response.json(
      { error: error.message },
      {
        status: error.status,
        headers: { 'cache-control': 'no-store' },
      },
    );
  }

  console.error('Authentication request failed', error);
  return Response.json(
    { error: 'Authentication failed' },
    {
      status: 500,
      headers: { 'cache-control': 'no-store' },
    },
  );
}

export function assertSameOrigin(request: Request): void {
  if (!isSameOriginRequest(request)) {
    throw new AuthRequestError('Cross-origin request denied', 403);
  }
}
