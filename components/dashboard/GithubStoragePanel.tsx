'use client';

import {
  ArrowRight,
  Check,
  Edit2,
  ExternalLink,
  FileText,
  Folder,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { FaGithub } from 'react-icons/fa';
import type { ChangeEvent, FormEvent } from 'react';
import { IconButton } from '../design-system/icon-button.ts';
import {
  githubBreadcrumbs,
  type GithubDocumentEntry,
  type GithubDocumentsConfig,
} from '../../core/github/documents.ts';
import { formatFileSize, safeRemotePdfOpenHref } from '../../core/domain/library.ts';

export type GithubEntryRenameState = {
  readonly entry: GithubDocumentEntry;
  readonly name: string;
};

export type GithubEntryMoveState = {
  readonly entry: GithubDocumentEntry;
  readonly path: string;
};

export function GithubStoragePanel({
  config,
  entries,
  error,
  loading,
  path,
  uploading,
  uploadError,
  uploadMessage,
  createFolderName,
  mutating,
  mutationError,
  moveState,
  renameState,
  onClose,
  onCreateFolder,
  onCreateFolderNameChange,
  onDeleteEntry,
  onEntryOpen,
  onMoveCancel,
  onMovePathChange,
  onMoveStart,
  onMoveSubmit,
  onPathChange,
  onRefresh,
  onRenameCancel,
  onRenameNameChange,
  onRenameStart,
  onRenameSubmit,
  onUpload,
}: {
  readonly config: GithubDocumentsConfig | null;
  readonly entries: readonly GithubDocumentEntry[];
  readonly error: string | null;
  readonly loading: boolean;
  readonly path: string;
  readonly uploading: boolean;
  readonly uploadError: string | null;
  readonly uploadMessage: string | null;
  readonly createFolderName: string;
  readonly mutating: boolean;
  readonly mutationError: string | null;
  readonly moveState: GithubEntryMoveState | null;
  readonly renameState: GithubEntryRenameState | null;
  readonly onClose: () => void;
  readonly onCreateFolder: (event: FormEvent<HTMLFormElement>) => void;
  readonly onCreateFolderNameChange: (value: string) => void;
  readonly onDeleteEntry: (entry: GithubDocumentEntry) => void;
  readonly onEntryOpen: (entry: GithubDocumentEntry) => void;
  readonly onMoveCancel: () => void;
  readonly onMovePathChange: (value: string) => void;
  readonly onMoveStart: (entry: GithubDocumentEntry) => void;
  readonly onMoveSubmit: (event: FormEvent<HTMLFormElement>) => void;
  readonly onPathChange: (path: string) => void;
  readonly onRefresh: () => void;
  readonly onRenameCancel: () => void;
  readonly onRenameNameChange: (value: string) => void;
  readonly onRenameStart: (entry: GithubDocumentEntry) => void;
  readonly onRenameSubmit: (event: FormEvent<HTMLFormElement>) => void;
  readonly onUpload: (event: ChangeEvent<HTMLInputElement>) => void;
}) {
  const visibleEntries = entries.filter((entry) => entry.type === 'dir' || entry.isPdf);
  const breadcrumbs = githubBreadcrumbs(path, config?.repo ?? 'documents');
  const canUpload = Boolean(config?.canUpload);
  const owner = config?.owner ?? 'mintcd';
  const repo = config?.repo ?? 'documents';
  const branch = config?.branch ?? 'main';

  return (
    <section className="dashboard-github-storage" aria-labelledby="dashboard-github-title">
      <div className="dashboard-github-header">
        <div className="dashboard-github-heading">
          <span className="dashboard-github-mark" aria-hidden="true">
            <FaGithub />
          </span>
          <div className="dashboard-github-title-row">
            <h2 id="dashboard-github-title">GitHub storage</h2>
            <span>{owner}/{repo} · {branch}</span>
          </div>
        </div>

        <div className="dashboard-github-actions">
          <IconButton
            label="Refresh GitHub files"
            title="Refresh"
            size="small"
            disabled={loading || mutating}
            onClick={onRefresh}
          >
            <RefreshCw aria-hidden="true" />
          </IconButton>
          <label
            className={`dashboard-github-upload${!canUpload || uploading || mutating ? ' is-disabled' : ''}`}
            aria-disabled={!canUpload || uploading || mutating}
            title="Upload PDF"
          >
            <Upload aria-hidden="true" />
            <span>{uploading ? 'Uploading' : 'Upload PDF'}</span>
            <input
              type="file"
              accept="application/pdf,.pdf"
              disabled={!canUpload || uploading || mutating}
              onChange={onUpload}
            />
          </label>
          <IconButton
            label="Close GitHub storage"
            title="Close"
            size="small"
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </IconButton>
        </div>
      </div>

      <div className="dashboard-github-toolbar">
        <nav className="dashboard-github-breadcrumbs" aria-label="GitHub folder">
          {breadcrumbs.map((crumb, index) => (
            <button
              key={crumb.path || 'root'}
              type="button"
              className={index === breadcrumbs.length - 1 ? 'is-current' : ''}
              disabled={index === breadcrumbs.length - 1}
              onClick={() => onPathChange(crumb.path)}
            >
              {index === 0 ? <Folder aria-hidden="true" /> : null}
              <span>{crumb.label}</span>
            </button>
          ))}
        </nav>

        <form className="dashboard-github-create-folder" onSubmit={onCreateFolder}>
          <Folder aria-hidden="true" />
          <input
            type="text"
            value={createFolderName}
            placeholder="New folder..."
            aria-label="New GitHub folder name"
            disabled={!canUpload || mutating}
            onChange={(event) => onCreateFolderNameChange(event.target.value)}
          />
          <IconButton
            label="Create folder"
            title="Create folder"
            type="submit"
            size="small"
            disabled={!canUpload || mutating || !createFolderName.trim()}
          >
            <Plus aria-hidden="true" />
          </IconButton>
        </form>
      </div>

      {(error || uploadError || mutationError || uploadMessage || !canUpload) && (
        <div className="dashboard-github-statuses">
          {error && <p className="dashboard-github-status is-error" role="alert">{error}</p>}
          {uploadError && <p className="dashboard-github-status is-error" role="alert">{uploadError}</p>}
          {mutationError && <p className="dashboard-github-status is-error" role="alert">{mutationError}</p>}
          {uploadMessage && <p className="dashboard-github-status is-success">{uploadMessage}</p>}
          {!canUpload && !uploadError && !mutationError && (
            <p className="dashboard-github-status">Set GITHUB_DOCUMENTS_TOKEN to edit GitHub storage.</p>
          )}
        </div>
      )}

      <div className="dashboard-github-list" aria-busy={loading}>
        {loading && visibleEntries.length === 0 ? (
          <div className="dashboard-github-empty">Loading GitHub files...</div>
        ) : visibleEntries.length === 0 ? (
          <div className="dashboard-github-empty">No PDF files here</div>
        ) : (
          visibleEntries.map((entry) => {
            const pdfHref = entry.type === 'file' ? safeRemotePdfOpenHref(entry.cdnUrl) : null;
            const isRenaming = renameState?.entry.path === entry.path;
            const isMoving = moveState?.entry.path === entry.path;
            if (isRenaming) {
              return (
                <form
                  key={entry.path}
                  className="dashboard-github-entry-edit"
                  onSubmit={onRenameSubmit}
                >
                  <span className="dashboard-github-entry-icon" aria-hidden="true">
                    {entry.type === 'dir' ? <Folder /> : <FileText />}
                  </span>
                  <input
                    value={renameState.name}
                    aria-label={`Rename ${entry.name}`}
                    disabled={mutating}
                    onChange={(event) => onRenameNameChange(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') {
                        event.preventDefault();
                        onRenameCancel();
                      }
                    }}
                    autoFocus
                  />
                  <IconButton
                    label={`Save name for ${entry.name}`}
                    title="Save"
                    type="submit"
                    size="small"
                    disabled={mutating || !renameState.name.trim()}
                  >
                    <Check aria-hidden="true" />
                  </IconButton>
                  <IconButton
                    label={`Cancel rename for ${entry.name}`}
                    title="Cancel"
                    size="small"
                    disabled={mutating}
                    onClick={onRenameCancel}
                  >
                    <X aria-hidden="true" />
                  </IconButton>
                </form>
              );
            }
            if (isMoving) {
              return (
                <form
                  key={entry.path}
                  className="dashboard-github-entry-edit"
                  onSubmit={onMoveSubmit}
                >
                  <span className="dashboard-github-entry-icon" aria-hidden="true">
                    <Folder />
                  </span>
                  <input
                    value={moveState.path}
                    aria-label={`Move ${entry.name} to folder`}
                    placeholder="Destination folder path"
                    disabled={mutating}
                    onChange={(event) => onMovePathChange(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') {
                        event.preventDefault();
                        onMoveCancel();
                      }
                    }}
                    autoFocus
                  />
                  <IconButton
                    label={`Move ${entry.name}`}
                    title="Move"
                    type="submit"
                    size="small"
                    disabled={mutating}
                  >
                    <Check aria-hidden="true" />
                  </IconButton>
                  <IconButton
                    label={`Cancel move for ${entry.name}`}
                    title="Cancel"
                    size="small"
                    disabled={mutating}
                    onClick={onMoveCancel}
                  >
                    <X aria-hidden="true" />
                  </IconButton>
                </form>
              );
            }

            const entryContent = (
              <>
                <span className="dashboard-github-entry-icon" aria-hidden="true">
                  {entry.type === 'dir' ? <Folder /> : <FileText />}
                </span>
                <span className="dashboard-github-entry-main">
                  <strong title={entry.path}>{entry.name}</strong>
                  <small>
                    {entry.type === 'dir' ? 'Folder' : formatFileSize(entry.size)}
                  </small>
                </span>
                {entry.type === 'file' && <ExternalLink aria-hidden="true" />}
              </>
            );

            return (
              <div key={entry.path} className="dashboard-github-entry-row">
                {pdfHref ? (
                  <a className={`dashboard-github-entry is-${entry.type}`} href={pdfHref}>
                    {entryContent}
                  </a>
                ) : (
                  <button
                    type="button"
                    className={`dashboard-github-entry is-${entry.type}`}
                    disabled={entry.type === 'file'}
                    onClick={() => onEntryOpen(entry)}
                  >
                    {entryContent}
                  </button>
                )}
                <div className="dashboard-github-entry-actions">
                  <IconButton
                    label={`Rename ${entry.name}`}
                    title="Rename"
                    size="small"
                    disabled={!canUpload || mutating}
                    onClick={() => onRenameStart(entry)}
                  >
                    <Edit2 aria-hidden="true" />
                  </IconButton>
                  {entry.type === 'file' && (
                    <IconButton
                      label={`Move ${entry.name}`}
                      title="Move"
                      size="small"
                      disabled={!canUpload || mutating}
                      onClick={() => onMoveStart(entry)}
                    >
                      <ArrowRight aria-hidden="true" />
                    </IconButton>
                  )}
                  <IconButton
                    label={`Delete ${entry.name}`}
                    title="Delete"
                    size="small"
                    tone="danger"
                    disabled={!canUpload || mutating}
                    onClick={() => onDeleteEntry(entry)}
                  >
                    <Trash2 aria-hidden="true" />
                  </IconButton>
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
