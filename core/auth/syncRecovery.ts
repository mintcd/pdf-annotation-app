const LOCAL_IDB_ERROR_NAMES = new Set([
  'VersionError',
  'NotFoundError',
  'InvalidStateError',
  'UnknownError',
  'DataError',
  'ConstraintError',
]);

function errorFields(error: unknown): Record<string, unknown> {
  return error !== null && typeof error === 'object'
    ? (error as Record<string, unknown>)
    : {};
}

/**
 * Identify genuine local IndexedDB corruption or schema-version mismatch.
 * Server HTTP responses, auth denials, network failures, and normal OCC rebase
 * conflicts must NEVER trigger destructive local IndexedDB deletion.
 */
export function isLocalSyncStorageError(error: unknown): boolean {
  if (error === null || error === undefined) return false;
  if (typeof error === 'string') {
    return /IndexedDB|VersionError|InvalidStateError|DataError|NotFoundError/i.test(error)
      && !/\bHTTP\s*[45]\d\d\b/i.test(error)
      && !/SyncHttpError/i.test(error);
  }

  const { name, status, httpStatus, message } = errorFields(error);
  if (typeof status === 'number' || typeof httpStatus === 'number') return false;
  if (typeof name === 'string' && (name === 'SyncHttpError' || name.startsWith('Http'))) {
    return false;
  }
  if (typeof name === 'string' && LOCAL_IDB_ERROR_NAMES.has(name)) {
    return true;
  }
  if (
    typeof message === 'string'
    && /IndexedDB|IDBDatabase|object store.*not found|schema.*version/i.test(message)
  ) {
    return true;
  }
  return false;
}

/** Include stable diagnostics without exposing stack traces or credentials. */
export function formatSyncError(error: unknown): string {
  if (typeof error === 'string') return error;
  const { name, code, message, status, httpStatus } = errorFields(error);
  const codeStatus = typeof httpStatus === 'number'
    ? httpStatus
    : typeof status === 'number'
      ? status
      : undefined;
  const details = [
    typeof name === 'string' ? name : undefined,
    typeof code === 'string' ? code : undefined,
    codeStatus !== undefined ? `HTTP ${codeStatus}` : undefined,
  ]
    .filter(Boolean)
    .join(' / ');
  const description = typeof message === 'string' ? message : String(error);
  return details ? `${details}: ${description}` : description;
}
