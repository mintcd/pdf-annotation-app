import {
  normalizeUsernameInput,
  syncSessionForUserId,
  type SyncSession,
} from './syncIdentity.ts';

export const SESSION_COOKIE = 'pdf_annotation_session';
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

const SESSION_TOKEN_RE = /^[a-f0-9]{64}$/;

export type CredentialsInput = {
  readonly username: string;
  readonly password: string;
};

export type OriginCheckInput = {
  readonly requestUrl: string;
  readonly originHeader: string | null;
  readonly secFetchSiteHeader: string | null;
};

export function readSessionTokenFromCookieHeader(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  const match = cookieHeader
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`));
  const token = match?.slice(SESSION_COOKIE.length + 1);
  return token && SESSION_TOKEN_RE.test(token) ? token : null;
}

export function isSameOriginHeaders(input: OriginCheckInput): boolean {
  let expectedOrigin: string;
  try {
    expectedOrigin = new URL(input.requestUrl).origin;
  } catch {
    return false;
  }
  return (
    input.secFetchSiteHeader !== 'cross-site'
    && (input.originHeader === null || input.originHeader === expectedOrigin)
  );
}

export function formatSessionCookie(input: {
  readonly requestUrl: string;
  readonly token: string;
  readonly maxAgeSeconds: number;
}): string {
  let isHttps = false;
  try {
    isHttps = new URL(input.requestUrl).protocol === 'https:';
  } catch {
    isHttps = false;
  }
  return `${SESSION_COOKIE}=${input.token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${input.maxAgeSeconds}${isHttps ? '; Secure' : ''}`;
}

export function validateCredentialsPayload(
  body: unknown,
): { readonly ok: true; readonly credentials: CredentialsInput } | { readonly ok: false; readonly error: string } {
  if (body === null || typeof body !== 'object') {
    return { ok: false, error: 'Enter username and password' };
  }

  const record = body as Record<string, unknown>;
  const rawUsername = record.username;
  const rawPassword = record.password;
  if (typeof rawUsername !== 'string' || typeof rawPassword !== 'string') {
    return { ok: false, error: 'Enter username and password' };
  }

  const usernameResult = normalizeUsernameInput(rawUsername);
  if (!usernameResult.ok) {
    return { ok: false, error: usernameResult.error };
  }

  const password = rawPassword.trim();
  if (password === '') {
    return { ok: false, error: 'Enter username and password' };
  }

  return { ok: true, credentials: { username: usernameResult.username, password } };
}

export function parseSessionResponsePayload(
  body: unknown,
): { readonly ok: true; readonly session: SyncSession } | { readonly ok: false; readonly error: string } {
  if (body === null || typeof body !== 'object') {
    return { ok: false, error: 'The session response is invalid.' };
  }
  const record = body as Partial<SyncSession>;
  if (typeof record.authenticated !== 'boolean') {
    return { ok: false, error: 'The session response is invalid.' };
  }
  if (!record.authenticated) {
    return { ok: true, session: syncSessionForUserId(undefined) };
  }
  if (typeof record.userId !== 'string') {
    return { ok: false, error: 'The authenticated session has no account.' };
  }
  const session = syncSessionForUserId(
    record.userId,
    typeof record.username === 'string' ? record.username : null,
  );
  if (!session.authenticated) {
    return { ok: false, error: 'The authenticated session has an invalid account.' };
  }
  return { ok: true, session };
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}
