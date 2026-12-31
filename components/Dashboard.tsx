'use client';

import { Layers3, Lock, LogIn, User, UserPlus } from 'lucide-react';
import {
  type ChangeEvent,
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useDatabase, useLiveQuery, useSyncStatus } from '../lib/sync.ts';
import type { HighlightColor } from '../core/domain/highlightColors.ts';
import {
  buildDocumentDeletePlan,
  composeDocumentSummaries,
  documentRemoteUrl,
  filterDocumentSummariesWithOptions,
  groupDocumentSummaries,
  planGithubDocumentRelink,
  remotePdfOpenHref,
  syncPresentation,
  toAbsoluteHttpUrl,
  type DocumentSummary,
  type LibraryGroupBy,
  type LibrarySortBy,
  type LibraryViewMode,
} from '../core/domain/library.ts';
import {
  annotationFromRow,
  documentFromRow,
  type PdfAnnotationRecord,
} from '../core/domain/records.ts';
import {
  githubFileCdnUrl,
  githubParentPath,
  githubPathName,
  pathFromGithubBlobUrl,
  type GithubDocumentEntry,
  type GithubDocumentsConfig,
  type GithubDocumentsListResponse,
  type GithubDocumentsMutationResponse,
  type GithubDocumentsUploadResponse,
} from '../core/github/documents.ts';
import {
  clearGithubDocumentsReplicaFolders,
  folderSnapshotFromGithubReplica,
  mergeGithubDocumentsFetch,
  type GithubDocumentsReplica,
} from '../core/github/replica.ts';
import {
  readDashboardPreferences,
  writeDashboardPreferences,
} from '../shell/browser/dashboardPreferencesStore.ts';
import {
  readGithubDocumentsReplica,
  writeGithubDocumentsReplica,
} from '../shell/browser/githubDocumentsReplicaStore.ts';
import { useAuthSession, type AuthSessionContextValue } from '../shell/sync/AuthSyncProvider.tsx';
import {
  applyGithubDocumentRelinkAtomically,
  deleteAnnotation,
  deleteDocumentAtomically,
  deleteHighlightColor,
  syncTimestamp,
  updateAnnotation,
  updateDocumentTitle,
  upsertHighlightColor,
} from '../shell/sync/syncWrites.ts';
import { useHighlightColors } from '../shell/sync/useHighlightColors.ts';
import { useOnlineStatus } from '../shell/sync/useOnlineStatus.ts';
import { ConfirmDialog } from './dashboard/ConfirmDialog.tsx';
import type {
  GithubEntryMoveState,
  GithubEntryRenameState,
} from './dashboard/GithubStoragePanel.tsx';
import {
  PdfDocumentDetail,
  type EditingCommentState,
} from './dashboard/PdfDocumentDetail.tsx';
import { PdfLibrary } from './dashboard/PdfLibrary.tsx';

type GithubEntryDeletePrompt = {
  readonly entry: GithubDocumentEntry;
  readonly parentPath: string;
};

export default function Dashboard() {
  const auth = useAuthSession();

  if (!auth.sessionReady) {
    return <DashboardSessionLoading />;
  }

  if (!auth.session.authenticated) {
    return <AuthDashboard auth={auth} />;
  }

  return <AuthenticatedDashboard />;
}

function DashboardSessionLoading() {
  return (
    <div className="dashboard-shell dashboard-auth-shell">
      <main className="dashboard-auth-main">
        <section className="dashboard-auth-panel" aria-busy="true">
          <div className="dashboard-auth-brand">
            <span className="dashboard-brand-mark" aria-hidden="true"><Layers3 /></span>
            <div>
              <h1 className="dashboard-auth-title">Annotation Studio</h1>
              <p className="dashboard-auth-subtitle">Opening session</p>
            </div>
          </div>
          <p className="dashboard-auth-status">Loading...</p>
        </section>
      </main>
    </div>
  );
}

function AuthDashboard({ auth }: { readonly auth: AuthSessionContextValue }) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setAuthError(null);

    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ username, password }),
      });
      const body = (await response.json().catch(() => ({}))) as { error?: unknown };
      if (!response.ok) {
        throw new Error(
          typeof body.error === 'string'
            ? body.error
            : `Authentication failed with HTTP ${response.status}`,
        );
      }
      await auth.refreshSession();
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="dashboard-shell dashboard-auth-shell">
      <main className="dashboard-auth-main">
        <section className="dashboard-auth-panel">
          <div className="dashboard-auth-brand">
            <span className="dashboard-brand-mark" aria-hidden="true"><Layers3 /></span>
            <div>
              <h1 className="dashboard-auth-title">Annotation Studio</h1>
              <p className="dashboard-auth-subtitle">Account</p>
            </div>
          </div>

          <div className="dashboard-auth-tabs" role="tablist" aria-label="Account mode">
            <button
              type="button"
              className={`dashboard-auth-tab${mode === 'login' ? ' is-selected' : ''}`}
              onClick={() => {
                setMode('login');
                setAuthError(null);
              }}
              aria-selected={mode === 'login'}
              role="tab"
            >
              <LogIn aria-hidden="true" />
              Login
            </button>
            <button
              type="button"
              className={`dashboard-auth-tab${mode === 'signup' ? ' is-selected' : ''}`}
              onClick={() => {
                setMode('signup');
                setAuthError(null);
              }}
              aria-selected={mode === 'signup'}
              role="tab"
            >
              <UserPlus aria-hidden="true" />
              Sign up
            </button>
          </div>

          <form className="dashboard-auth-form" onSubmit={submitAuth}>
            <label className="dashboard-auth-field">
              <span>Username</span>
              <span className="dashboard-auth-input-row">
                <User aria-hidden="true" />
                <input
                  className="dashboard-input"
                  autoComplete="username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  required
                />
              </span>
            </label>

            <label className="dashboard-auth-field">
              <span>Password</span>
              <span className="dashboard-auth-input-row">
                <Lock aria-hidden="true" />
                <input
                  className="dashboard-input"
                  type="password"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
              </span>
            </label>

            {authError && (
              <p className="dashboard-auth-error" role="alert">
                {authError}
              </p>
            )}

            <button
              type="submit"
              className="dashboard-button dashboard-button-primary"
              disabled={submitting}
            >
              {mode === 'login'
                ? <LogIn aria-hidden="true" />
                : <UserPlus aria-hidden="true" />}
              {submitting ? 'Working...' : mode === 'login' ? 'Login' : 'Create account'}
            </button>
          </form>
        </section>
      </main>
    </div>
  );
}

function AuthenticatedDashboard() {
  const auth = useAuthSession();
  const db = useDatabase();
  const { ready, status } = useSyncStatus();
  const isOnline = useOnlineStatus();
  const docsQuery = useLiveQuery((q) => q.from('Document').select(), { syncOnMount: true });
  const annotationsQuery = useLiveQuery((q) => q.from('Annotation').select());
  const highlightColors = useHighlightColors();

  const [initialPreferences] = useState(() => readDashboardPreferences());
  const [sortBy, setSortBy] = useState<LibrarySortBy>(initialPreferences.sortBy);
  const [groupBy, setGroupBy] = useState<LibraryGroupBy>(initialPreferences.groupBy);
  const [viewMode, setViewMode] = useState<LibraryViewMode>(initialPreferences.viewMode);
  const [collapsedGroupKeys, setCollapsedGroupKeys] = useState<string[]>(
    () => [...initialPreferences.collapsedGroupKeys],
  );
  const [githubStorageOpen, setGithubStorageOpen] = useState(initialPreferences.githubStorageOpen);
  const [hasNoteOnly, setHasNoteOnly] = useState(false);
  const [selectedColors, setSelectedColors] = useState<string[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [newUrl, setNewUrl] = useState('');
  const [urlError, setUrlError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [annotationActionId, setAnnotationActionId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [savingTitle, setSavingTitle] = useState(false);
  const [editingComment, setEditingComment] = useState<EditingCommentState | null>(null);
  const [deleteDocumentPrompt, setDeleteDocumentPrompt] = useState<DocumentSummary | null>(null);
  const [deleteAnnotationPrompt, setDeleteAnnotationPrompt] = useState<{
    document: DocumentSummary;
    annotation: PdfAnnotationRecord;
  } | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [githubConfig, setGithubConfig] = useState<GithubDocumentsConfig | null>(null);
  const [githubEntries, setGithubEntries] = useState<GithubDocumentEntry[]>([]);
  const [githubPath, setGithubPath] = useState('');
  const [githubLoading, setGithubLoading] = useState(false);
  const [githubError, setGithubError] = useState<string | null>(null);
  const [githubUploading, setGithubUploading] = useState(false);
  const [githubUploadError, setGithubUploadError] = useState<string | null>(null);
  const [githubUploadMessage, setGithubUploadMessage] = useState<string | null>(null);
  const [githubCreateFolderName, setGithubCreateFolderName] = useState('');
  const [githubRenameState, setGithubRenameState] = useState<GithubEntryRenameState | null>(null);
  const [githubMoveState, setGithubMoveState] = useState<GithubEntryMoveState | null>(null);
  const [githubDeletePrompt, setGithubDeletePrompt] = useState<GithubEntryDeletePrompt | null>(null);
  const [githubMutating, setGithubMutating] = useState(false);
  const [githubMutationError, setGithubMutationError] = useState<string | null>(null);
  const githubReplicaRef = useRef<GithubDocumentsReplica | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const collapsedGroups = useMemo(() => new Set(collapsedGroupKeys), [collapsedGroupKeys]);

  const toggleGroupCollapsed = (groupKey: string) => {
    setCollapsedGroupKeys((previous) =>
      previous.includes(groupKey)
        ? previous.filter((key) => key !== groupKey)
        : [...previous, groupKey],
    );
  };

  useEffect(() => {
    writeDashboardPreferences({
      sortBy,
      groupBy,
      viewMode,
      collapsedGroupKeys,
      githubStorageOpen,
    });
  }, [collapsedGroupKeys, githubStorageOpen, groupBy, sortBy, viewMode]);

  useEffect(() => {
    const interval = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  const loadGithubDocuments = useCallback(async (path: string) => {
    if (!githubReplicaRef.current) {
      githubReplicaRef.current = readGithubDocumentsReplica();
    }
    const cached = folderSnapshotFromGithubReplica(githubReplicaRef.current, path);
    const cachedConfig = githubReplicaRef.current?.config ?? null;
    if (cachedConfig) setGithubConfig(cachedConfig);
    setGithubEntries(cached ? cached.entries : []);
    setGithubLoading(true);
    setGithubError(null);

    try {
      const params = new URLSearchParams();
      if (path) params.set('path', path);
      const response = await fetch(`/api/github/documents${params.toString() ? `?${params}` : ''}`, {
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
      });
      const body = (await response.json().catch(() => ({}))) as Partial<GithubDocumentsListResponse> & {
        error?: unknown;
      };
      if (!response.ok) {
        throw new Error(
          typeof body.error === 'string'
            ? body.error
            : `GitHub storage returned HTTP ${response.status}`,
        );
      }

      if (!body.config || typeof body.path !== 'string' || !Array.isArray(body.entries)) {
        throw new Error('GitHub storage returned an invalid folder snapshot.');
      }

      const snapshot: GithubDocumentsListResponse = {
        config: body.config,
        path: body.path,
        entries: body.entries,
      };
      const nextReplica = mergeGithubDocumentsFetch(githubReplicaRef.current, snapshot, syncTimestamp());
      githubReplicaRef.current = nextReplica;
      writeGithubDocumentsReplica(nextReplica);

      setGithubConfig(snapshot.config);
      setGithubEntries(snapshot.entries);
      setGithubPath(snapshot.path);
    } catch (error) {
      setGithubError(error instanceof Error ? error.message : 'GitHub storage is unavailable.');
    } finally {
      setGithubLoading(false);
    }
  }, []);

  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSelectedId(null);
        window.requestAnimationFrame(() => searchRef.current?.focus());
      }
    };
    window.addEventListener('keydown', focusSearch);
    return () => window.removeEventListener('keydown', focusSearch);
  }, []);

  useEffect(() => {
    if (!githubStorageOpen) return;
    void loadGithubDocuments(githubPath);
  }, [githubPath, githubStorageOpen, loadGithubDocuments]);

  const documents = useMemo<DocumentSummary[]>(() => {
    const docRecords = docsQuery.rows.map(documentFromRow);
    const annRecords = annotationsQuery.rows.map(annotationFromRow);
    return composeDocumentSummaries(docRecords, annRecords);
  }, [docsQuery.rows, annotationsQuery.rows]);

  const activeColors = useMemo(() => {
    if (selectedColors.length === 0) return selectedColors;
    const validColors = new Set(highlightColors.data.map((entry) => entry.color.toLowerCase()));
    return selectedColors.filter((color) => validColors.has(color.toLowerCase()));
  }, [highlightColors.data, selectedColors]);

  const filteredDocuments = useMemo(
    () =>
      filterDocumentSummariesWithOptions(documents, {
        searchQuery,
        hasNoteOnly,
        colors: activeColors,
      }),
    [activeColors, documents, hasNoteOnly, searchQuery],
  );

  const groupedDocuments = useMemo(
    () => groupDocumentSummaries(filteredDocuments, groupBy, sortBy, nowMs),
    [filteredDocuments, groupBy, nowMs, sortBy],
  );

  const toggleColorFilter = (color: string) => {
    const normalized = color.toLowerCase();
    setSelectedColors((previous) =>
      previous.includes(normalized)
        ? previous.filter((entry) => entry !== normalized)
        : [...previous, normalized],
    );
  };

  const clearFilters = () => {
    setSearchQuery('');
    setHasNoteOnly(false);
    setSelectedColors([]);
  };

  const selectedDocument = selectedId
    ? documents.find((document) => document.id === selectedId) ?? null
    : null;
  const totalAnnotations = documents.reduce((total, document) => total + document.annotations.length, 0);

  const dataError =
    docsQuery.error
    ?? annotationsQuery.error
    ?? auth.sessionError
    ?? (status.state === 'error' ? status.lastError : undefined);
  const syncInfo = syncPresentation({
    state: status.state,
    ready,
    pendingCount: status.pendingCount,
    isOnline,
    hasError: Boolean(dataError),
  });

  const selectDocument = useCallback((id: string | null) => {
    setSelectedId(id);
    setEditingTitle(false);
    setEditingComment(null);
  }, []);

  const openUrl = (rawUrl: string, annotationId?: string) => {
    try {
      const absoluteUrl = toAbsoluteHttpUrl(rawUrl);
      if (!absoluteUrl) throw new Error('Enter a valid PDF URL.');
      window.location.assign(remotePdfOpenHref(absoluteUrl, annotationId));
    } catch (error) {
      setUrlError(error instanceof Error ? error.message : 'Enter a valid PDF URL.');
    }
  };

  const submitUrl = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setUrlError('');
    openUrl(newUrl);
  };

  const navigateGithubPath = (path: string) => {
    setGithubUploadError(null);
    setGithubUploadMessage(null);
    setGithubMutationError(null);
    setGithubRenameState(null);
    setGithubMoveState(null);
    setGithubPath(path);
  };

  const openGithubEntry = (entry: GithubDocumentEntry) => {
    if (entry.type === 'dir') navigateGithubPath(entry.path);
  };

  const invalidateGithubReplica = () => {
    const nextReplica = clearGithubDocumentsReplicaFolders(githubReplicaRef.current, syncTimestamp());
    githubReplicaRef.current = nextReplica;
    if (nextReplica) writeGithubDocumentsReplica(nextReplica);
  };

  const uploadGithubPdf = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = '';
    if (!file || githubUploading) return;

    setGithubUploadError(null);
    setGithubUploadMessage(null);
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setGithubUploadError('Choose a PDF file.');
      return;
    }

    setGithubUploading(true);
    try {
      const formData = new FormData();
      formData.set('file', file);
      formData.set('path', githubPath);

      const response = await fetch('/api/github/documents', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
        body: formData,
      });
      const body = (await response.json().catch(() => ({}))) as Partial<GithubDocumentsUploadResponse> & {
        error?: unknown;
      };
      if (!response.ok) {
        throw new Error(
          typeof body.error === 'string'
            ? body.error
            : `GitHub upload returned HTTP ${response.status}`,
        );
      }
      if (!body.cdnUrl || !body.name) {
        throw new Error('GitHub upload did not return a PDF URL.');
      }

      setGithubUploadMessage(`Uploaded ${body.name}`);
      await loadGithubDocuments(githubPath);
      openUrl(body.cdnUrl);
    } catch (error) {
      setGithubUploadError(error instanceof Error ? error.message : 'GitHub upload failed.');
    } finally {
      setGithubUploading(false);
    }
  };

  const runGithubMutation = async (
    payload: Record<string, unknown>,
    successMessage: (body: GithubDocumentsMutationResponse) => string,
  ): Promise<GithubDocumentsMutationResponse | null> => {
    if (githubMutating) return null;

    setGithubMutating(true);
    setGithubMutationError(null);
    setGithubUploadError(null);
    setGithubUploadMessage(null);

    try {
      const response = await fetch('/api/github/documents', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const body = (await response.json().catch(() => ({}))) as Partial<GithubDocumentsMutationResponse> & {
        error?: unknown;
      };
      if (!response.ok) {
        throw new Error(
          typeof body.error === 'string'
            ? body.error
            : `GitHub storage returned HTTP ${response.status}`,
        );
      }
      if (!body.config || !body.action || typeof body.path !== 'string' || typeof body.parentPath !== 'string') {
        throw new Error('GitHub storage returned an invalid mutation response.');
      }

      invalidateGithubReplica();
      setGithubUploadMessage(successMessage(body as GithubDocumentsMutationResponse));
      if (githubStorageOpen) {
        await loadGithubDocuments(githubPath);
      }
      return body as GithubDocumentsMutationResponse;
    } catch (error) {
      setGithubMutationError(error instanceof Error ? error.message : 'GitHub storage action failed.');
      return null;
    } finally {
      setGithubMutating(false);
    }
  };

  const syncEditedGithubFileDocument = async (input: {
    oldPath: string;
    oldUrl: string;
    nextPath: string;
    nextUrl: string;
  }): Promise<number | null> => {
    const plan = planGithubDocumentRelink(documents, { ...input, now: syncTimestamp() });
    if (plan.kind === 'none') return null;

    const { nextSelectedDocumentId } = await applyGithubDocumentRelinkAtomically(db, plan);
    if (
      plan.kind !== 'update-in-place'
      && selectedId === plan.sourceDocumentId
      && nextSelectedDocumentId
    ) {
      setSelectedId(nextSelectedDocumentId);
    }
    return plan.annotationCount;
  };

  const syncEditedGithubFileDocumentFromMutation = async (
    entry: GithubDocumentEntry,
    result: GithubDocumentsMutationResponse,
    successLabel: string,
  ) => {
    if (entry.type !== 'file') return;

    const oldUrl = entry.cdnUrl ?? (githubConfig ? githubFileCdnUrl(githubConfig, entry.path) : null);
    if (!oldUrl) return;

    try {
      const annotationCount = await syncEditedGithubFileDocument({
        oldPath: entry.path,
        oldUrl,
        nextPath: result.path,
        nextUrl: githubFileCdnUrl(result.config, result.path),
      });
      if (annotationCount && annotationCount > 0) {
        setGithubUploadMessage(
          `${successLabel} and kept ${annotationCount} annotation${annotationCount === 1 ? '' : 's'}`,
        );
      }
    } catch (error) {
      setGithubMutationError(
        `GitHub file changed, but annotation records were not updated: ${
          error instanceof Error ? error.message : 'local database update failed'
        }`,
      );
    }
  };

  const createGithubFolder = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = githubCreateFolderName.trim();
    if (!name) {
      setGithubMutationError('Enter a folder name.');
      return;
    }

    const result = await runGithubMutation(
      { action: 'create-folder', path: githubPath, name },
      () => `Created folder ${name}`,
    );
    if (result) setGithubCreateFolderName('');
  };

  const saveGithubRename = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!githubRenameState) return;

    const name = githubRenameState.name.trim();
    const entry = githubRenameState.entry;
    if (!name) {
      setGithubMutationError('Enter a name.');
      return;
    }

    const previousName = entry.name;
    const result = await runGithubMutation(
      { action: 'rename', path: githubPath, entryPath: entry.path, entryType: entry.type, name },
      () => `Renamed ${previousName} to ${name}`,
    );
    if (result) {
      await syncEditedGithubFileDocumentFromMutation(entry, result, `Renamed ${previousName} to ${name}`);
      setGithubRenameState(null);
    }
  };

  const startGithubMove = (entry: GithubDocumentEntry) => {
    const childFolder = githubEntries.find((candidate) => candidate.type === 'dir')?.path;
    setGithubRenameState(null);
    setGithubMoveState({
      entry,
      path: childFolder ?? githubParentPath(githubPath),
    });
  };

  const saveGithubMove = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!githubMoveState) return;

    const entry = githubMoveState.entry;
    const targetPath = githubMoveState.path.trim();
    const result = await runGithubMutation(
      { action: 'move', path: githubPath, entryPath: entry.path, entryType: entry.type, targetPath },
      () => `Moved ${entry.name}`,
    );
    if (result) {
      await syncEditedGithubFileDocumentFromMutation(entry, result, `Moved ${entry.name}`);
      setGithubMoveState(null);
    }
  };

  const deleteGithubEntry = async (prompt: GithubEntryDeletePrompt) => {
    const result = await runGithubMutation(
      { action: 'delete', path: prompt.parentPath, entryPath: prompt.entry.path, entryType: prompt.entry.type },
      () => `Deleted ${prompt.entry.name}`,
    );
    if (result) setGithubDeletePrompt(null);
  };

  const saveDocumentTitle = async (document: DocumentSummary, title: string) => {
    const nextTitle = title.trim() || document.fileName;
    setSavingTitle(true);

    try {
      const ghPath = document.sourceUrl ? pathFromGithubBlobUrl(document.sourceUrl) : null;
      if (ghPath && document.sourceUrl) {
        const previousName = githubPathName(ghPath);
        const result = await runGithubMutation(
          {
            action: 'rename',
            path: githubParentPath(ghPath),
            entryPath: ghPath,
            entryType: 'file',
            name: nextTitle,
          },
          () => `Renamed ${previousName} to ${nextTitle}`,
        );
        if (!result) return;

        await syncEditedGithubFileDocument({
          oldPath: ghPath,
          oldUrl: document.sourceUrl,
          nextPath: result.path,
          nextUrl: githubFileCdnUrl(result.config, result.path),
        });
        setEditingTitle(false);
        return;
      }

      await updateDocumentTitle(db, document.id, nextTitle);
      setEditingTitle(false);
    } finally {
      setSavingTitle(false);
    }
  };

  const handleDeleteDocument = async (document: DocumentSummary) => {
    setDeletingId(document.id);
    try {
      await deleteDocumentAtomically(db, buildDocumentDeletePlan(document));
      if (selectedId === document.id) setSelectedId(null);
      setDeleteDocumentPrompt(null);
    } finally {
      setDeletingId(null);
    }
  };

  const handleDeleteAnnotation = async (annotation: PdfAnnotationRecord) => {
    setAnnotationActionId(annotation.id);
    try {
      await deleteAnnotation(db, annotation.id);
      setDeleteAnnotationPrompt(null);
    } finally {
      setAnnotationActionId(null);
    }
  };

  const saveAnnotationComment = async () => {
    if (!editingComment || !selectedDocument) return;

    const annotation = selectedDocument.annotations.find((row) => row.id === editingComment.annotationId);
    if (!annotation) {
      setEditingComment(null);
      return;
    }

    setAnnotationActionId(annotation.id);
    try {
      await updateAnnotation(db, annotation.id, { comment: editingComment.comment.trim() || null });
      setEditingComment(null);
    } finally {
      setAnnotationActionId(null);
    }
  };

  const handleSaveHighlightColor = async (input: HighlightColor, previousColor?: string) => {
    await upsertHighlightColor(db, input, previousColor);
  };

  const handleDeleteHighlightColor = async (color: string) => {
    if (highlightColors.data.length <= 1) {
      throw new Error('Keep at least one highlight color.');
    }
    await deleteHighlightColor(db, color);
  };

  async function signOut() {
    if (signingOut) return;

    setSigningOut(true);
    setSignOutError(null);

    try {
      await auth.logoutSync();
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
      });
      const body = (await response.json().catch(() => ({}))) as { error?: unknown };
      if (!response.ok) {
        throw new Error(
          typeof body.error === 'string'
            ? body.error
            : `Logout failed with HTTP ${response.status}`,
        );
      }

      await auth.refreshSession();
      setSettingsOpen(false);
    } catch (error) {
      setSignOutError(error instanceof Error ? error.message : 'Unable to log out');
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div className="dashboard-shell">
      {dataError != null && (
        <div className="dashboard-error" role="alert">
          <strong>Local data is unavailable.</strong>{' '}
          {String(dataError)}
        </div>
      )}

      <main className="dashboard-main">
        {selectedDocument ? (
          <PdfDocumentDetail
            document={selectedDocument}
            highlightColors={highlightColors.data}
            deleting={deletingId === selectedDocument.id}
            editingComment={editingComment}
            editingTitle={editingTitle}
            draftTitle={draftTitle}
            savingAnnotationId={annotationActionId}
            savingTitle={savingTitle}
            onBack={() => selectDocument(null)}
            onCancelTitleEdit={() => {
              setDraftTitle(selectedDocument.title);
              setEditingTitle(false);
            }}
            onDeleteAnnotation={(annotation) => {
              setDeleteAnnotationPrompt({ document: selectedDocument, annotation });
            }}
            onDeleteDocument={() => setDeleteDocumentPrompt(selectedDocument)}
            onDraftTitleChange={setDraftTitle}
            onOpenDocument={(annotationId) => {
              const url = documentRemoteUrl(selectedDocument);
              if (url) openUrl(url, annotationId);
            }}
            onSaveComment={() => void saveAnnotationComment()}
            onSaveTitle={(event) => {
              event.preventDefault();
              void saveDocumentTitle(selectedDocument, draftTitle);
            }}
            onStartCommentEdit={(annotation) => {
              setEditingComment({
                documentId: selectedDocument.id,
                annotationId: annotation.id,
                comment: annotation.comment ?? '',
              });
            }}
            onTitleEdit={() => {
              setDraftTitle(selectedDocument.title);
              setEditingTitle(true);
            }}
            onUpdateDraftComment={(comment) => {
              setEditingComment((current) => (current ? { ...current, comment } : current));
            }}
            onCancelCommentEdit={() => setEditingComment(null)}
          />
        ) : (
          <PdfLibrary
            documents={filteredDocuments}
            groups={groupedDocuments}
            totalAnnotations={totalAnnotations}
            totalDocuments={documents.length}
            searchQuery={searchQuery}
            sortBy={sortBy}
            groupBy={groupBy}
            viewMode={viewMode}
            collapsedGroups={collapsedGroups}
            hasNoteOnly={hasNoteOnly}
            selectedColors={activeColors}
            nowMs={nowMs}
            loading={!ready || docsQuery.status === 'loading'}
            newUrl={newUrl}
            urlError={urlError}
            githubStorageOpen={githubStorageOpen}
            githubConfig={githubConfig}
            githubEntries={githubEntries}
            githubError={githubError}
            githubLoading={githubLoading}
            githubPath={githubPath}
            githubUploading={githubUploading}
            githubUploadError={githubUploadError}
            githubUploadMessage={githubUploadMessage}
            githubCreateFolderName={githubCreateFolderName}
            githubMutating={githubMutating}
            githubMutationError={githubMutationError}
            githubMoveState={githubMoveState}
            githubRenameState={githubRenameState}
            highlightColors={highlightColors.data}
            highlightColorsLoading={highlightColors.loading}
            highlightColorError={highlightColors.error ?? null}
            searchRef={searchRef}
            settingsOpen={settingsOpen}
            syncInfo={syncInfo}
            accountLabel={auth.session.username ?? 'Account'}
            signingOut={signingOut}
            signOutError={signOutError}
            onCloseSettings={() => setSettingsOpen(false)}
            onNewUrlChange={(value) => {
              setNewUrl(value);
              if (urlError) setUrlError('');
            }}
            onSearchChange={setSearchQuery}
            onSortByChange={setSortBy}
            onGroupByChange={setGroupBy}
            onViewModeChange={setViewMode}
            onToggleGroupCollapsed={toggleGroupCollapsed}
            onToggleHasNoteOnly={() => setHasNoteOnly((value) => !value)}
            onToggleColorFilter={toggleColorFilter}
            onClearFilters={clearFilters}
            onToggleGithubStorage={() => setGithubStorageOpen((open) => !open)}
            onSelectDocument={selectDocument}
            onSettingsToggle={() => setSettingsOpen((open) => !open)}
            onSignOut={() => void signOut()}
            onSubmitUrl={submitUrl}
            onGithubCreateFolder={createGithubFolder}
            onGithubCreateFolderNameChange={setGithubCreateFolderName}
            onGithubDeleteEntry={(entry) => setGithubDeletePrompt({ entry, parentPath: githubPath })}
            onGithubEntryOpen={openGithubEntry}
            onGithubMoveCancel={() => setGithubMoveState(null)}
            onGithubMovePathChange={(path) => {
              setGithubMoveState((current) => (current ? { ...current, path } : current));
            }}
            onGithubMoveStart={startGithubMove}
            onGithubMoveSubmit={saveGithubMove}
            onGithubPathChange={navigateGithubPath}
            onGithubRefresh={() => void loadGithubDocuments(githubPath)}
            onGithubRenameCancel={() => setGithubRenameState(null)}
            onGithubRenameNameChange={(name) => {
              setGithubRenameState((current) => (current ? { ...current, name } : current));
            }}
            onGithubRenameStart={(entry) => {
              setGithubMoveState(null);
              setGithubRenameState({ entry, name: entry.name });
            }}
            onGithubRenameSubmit={saveGithubRename}
            onGithubUpload={uploadGithubPdf}
            onSaveHighlightColor={handleSaveHighlightColor}
            onDeleteHighlightColor={handleDeleteHighlightColor}
          />
        )}
      </main>

      {deleteDocumentPrompt && (
        <ConfirmDialog
          title="Delete PDF"
          message={`Delete "${deleteDocumentPrompt.title}" and all of its annotations? This action cannot be undone.`}
          confirmLabel="Delete"
          busy={deletingId === deleteDocumentPrompt.id}
          onCancel={() => setDeleteDocumentPrompt(null)}
          onConfirm={() => handleDeleteDocument(deleteDocumentPrompt)}
        />
      )}

      {deleteAnnotationPrompt && (
        <ConfirmDialog
          title="Delete annotation"
          message="Delete this highlight and its note? This action cannot be undone."
          confirmLabel="Delete"
          busy={annotationActionId === deleteAnnotationPrompt.annotation.id}
          onCancel={() => setDeleteAnnotationPrompt(null)}
          onConfirm={() => handleDeleteAnnotation(deleteAnnotationPrompt.annotation)}
        />
      )}

      {githubDeletePrompt && (
        <ConfirmDialog
          title={githubDeletePrompt.entry.type === 'dir' ? 'Delete folder' : 'Delete file'}
          message={
            githubDeletePrompt.entry.type === 'dir'
              ? `Delete "${githubDeletePrompt.entry.name}" and everything inside it from GitHub? This action cannot be undone.`
              : `Delete "${githubDeletePrompt.entry.name}" from GitHub? This action cannot be undone.`
          }
          confirmLabel="Delete"
          busy={githubMutating}
          onCancel={() => setGithubDeletePrompt(null)}
          onConfirm={() => deleteGithubEntry(githubDeletePrompt)}
        />
      )}
    </div>
  );
}
