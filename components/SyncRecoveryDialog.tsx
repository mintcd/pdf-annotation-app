'use client';

import { useMemo, useRef, useState } from 'react';
import { Button } from './design-system/button.ts';
import { useSyncEngine } from '../lib/sync.ts';
import { formatSyncError, isLocalSyncStorageError } from '../core/auth/syncRecovery.ts';
import { useAuthSession } from '../shell/sync/AuthSyncProvider.tsx';

type Issue = {
  readonly identity: string;
  readonly key: string;
  readonly detail: string;
  readonly localStorageFailure: boolean;
  readonly pendingCount: number | undefined;
};

export default function SyncRecoveryDialog() {
  const auth = useAuthSession();
  if (!auth.sessionReady) return null;

  if (!auth.session.authenticated) {
    if (!auth.sessionError) return null;
    return <SignedOutSessionErrorDialog error={auth.sessionError} onRetry={auth.refreshSession} />;
  }

  return <SignedInSyncRecoveryDialog />;
}

function SignedOutSessionErrorDialog({
  error,
  onRetry,
}: {
  readonly error: unknown;
  readonly onRetry: () => Promise<unknown>;
}) {
  const detail = formatSyncError(error);
  const [dismissedKey, setDismissedKey] = useState<string>();
  const [retrying, setRetrying] = useState(false);
  if (dismissedKey === detail && !retrying) return null;

  return (
    <div className="dashboard-dialog-layer" role="presentation">
      <button
        type="button"
        className="dashboard-dialog-scrim"
        aria-label="Keep working"
        disabled={retrying}
        onClick={() => setDismissedKey(detail)}
      />
      <section className="dashboard-dialog" role="dialog" aria-modal="true" aria-busy={retrying}>
        <h2>Session check failed</h2>
        {retrying ? (
          <p role="status" aria-live="polite">Checking session...</p>
        ) : (
          <>
            <p>Existing local data is kept. Retry checking your session, or dismiss this message.</p>
            <details>
              <summary style={{ cursor: 'pointer' }}>Error details</summary>
              <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 'inherit' }}>{detail}</pre>
            </details>
            <div className="dashboard-dialog-actions">
              <Button variant="secondary" onClick={() => setDismissedKey(detail)}>
                Keep working
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  setRetrying(true);
                  void onRetry().finally(() => setRetrying(false));
                }}
              >
                Retry
              </Button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function SignedInSyncRecoveryDialog() {
  const auth = useAuthSession();
  const { status, conflicts, clearConflicts, sync } = useSyncEngine();
  const identity = JSON.stringify([auth.session.userId, auth.session.streamId]);

  const rawError = auth.sessionError ?? (status.state === 'error' ? status.lastError : undefined);
  const observedIssue = useMemo<Issue | undefined>(() => {
    if (rawError != null) {
      const detail = formatSyncError(rawError);
      const localStorageFailure = isLocalSyncStorageError(rawError);
      return {
        identity,
        key: JSON.stringify([identity, detail]),
        detail,
        localStorageFailure,
        pendingCount: localStorageFailure ? status.pendingCount : undefined,
      };
    }
    return undefined;
  }, [identity, rawError, status.pendingCount]);

  const [retainedIssue, setRetainedIssue] = useState<Issue>();
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const [operation, setOperation] = useState<'retry' | 'reset'>();
  const [failure, setFailure] = useState<{ identity: string; detail: string; operation: 'retry' | 'reset' }>();
  const operationInProgress = useRef(false);
  const busy = operation !== undefined;
  const transitional = status.state === 'syncing';
  const localFailure = failure?.identity === identity ? failure : undefined;

  const issue =
    observedIssue
    ?? (retainedIssue?.identity === identity && (busy || transitional || localFailure)
      ? retainedIssue
      : undefined);

  if ((!issue || (dismissed.has(issue.key) && !busy)) && conflicts.length > 0) {
    const conflictSummary = conflicts
      .map((c) => `${c.source}: ${c.reason.kind} (tx ${c.transaction.meta.txId})`)
      .join('\n');
    return (
      <div className="dashboard-dialog-layer" role="presentation">
        <button
          type="button"
          className="dashboard-dialog-scrim"
          aria-label="Dismiss"
          onClick={clearConflicts}
        />
        <section className="dashboard-dialog" role="dialog" aria-modal="true">
          <h2>Sync conflict resolved from server</h2>
          <p>
            {conflicts.length} offline {conflicts.length === 1 ? 'edit conflicted' : 'edits conflicted'} with newer server changes and {conflicts.length === 1 ? 'was' : 'were'} rolled back to confirmed state.
          </p>
          <details>
            <summary style={{ cursor: 'pointer' }}>Conflict details</summary>
            <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 'inherit' }}>
              {conflictSummary}
            </pre>
          </details>
          <div className="dashboard-dialog-actions">
            <Button variant="primary" onClick={clearConflicts}>
              Dismiss
            </Button>
          </div>
        </section>
      </div>
    );
  }

  if (!issue || (dismissed.has(issue.key) && !busy)) return null;

  const dismiss = () => {
    if (operationInProgress.current) return;
    setDismissed((previous) => new Set(previous).add(issue.key));
    setFailure(undefined);
  };

  const run = async (action: 'retry' | 'reset') => {
    if (operationInProgress.current) return;
    operationInProgress.current = true;
    setRetainedIssue(issue);
    setOperation(action);
    setFailure(undefined);
    try {
      if (action === 'reset') {
        await auth.resetLocalSync();
      } else {
        await auth.refreshSession();
        await sync();
        setRetainedIssue(undefined);
      }
    } catch (caught) {
      setFailure({ identity, detail: formatSyncError(caught), operation: action });
    } finally {
      operationInProgress.current = false;
      setOperation(undefined);
    }
  };

  return (
    <div className="dashboard-dialog-layer" role="presentation">
      <button
        type="button"
        className="dashboard-dialog-scrim"
        aria-label="Keep working"
        disabled={busy}
        onClick={dismiss}
      />
      <section className="dashboard-dialog" role="dialog" aria-modal="true" aria-busy={busy}>
        <h2>{issue.localStorageFailure ? 'Reset local sync data?' : 'Sync could not complete'}</h2>
        {busy ? (
          <p role="status" aria-live="polite">
            {operation === 'retry' ? 'Retrying sync...' : 'Resetting local sync data and reloading...'}
          </p>
        ) : (
          <>
            {issue.localStorageFailure ? (
              <>
                <p>The app could not use its local sync storage. Resetting it may fix this problem.</p>
                <p><strong>Only annotations already synced to the server will be restored. Unsynced edits will be lost.</strong></p>
                <p>
                  {issue.pendingCount === undefined
                    ? 'The app cannot count unsynced changes because local storage is unavailable.'
                    : `${issue.pendingCount} local sync ${issue.pendingCount === 1 ? 'change has' : 'changes have'} not yet been confirmed by the server.`}
                </p>
                <p>Choose Keep working to leave local data intact.</p>
              </>
            ) : (
              <p>Existing local data is kept. Retry sync, or dismiss this message and try again later.</p>
            )}
            {localFailure && (
              <p role="alert" style={{ color: 'var(--ds-color-danger, #b42318)' }}>
                {localFailure.operation === 'reset' ? 'Reset failed' : 'Retry failed'}: {localFailure.detail}
              </p>
            )}
            <details>
              <summary style={{ cursor: 'pointer' }}>Error details</summary>
              <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 'inherit' }}>
                {issue.detail}
              </pre>
            </details>
            <div className="dashboard-dialog-actions">
              <Button variant="secondary" onClick={dismiss}>
                Keep working
              </Button>
              <Button
                variant={issue.localStorageFailure ? 'secondary' : 'primary'}
                onClick={() => { void run('retry'); }}
              >
                Retry
              </Button>
              {issue.localStorageFailure && (
                <Button variant="danger" onClick={() => { void run('reset'); }}>
                  Reset and reload
                </Button>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
