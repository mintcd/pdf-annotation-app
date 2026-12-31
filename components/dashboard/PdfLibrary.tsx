'use client';

import {
  ArrowRight,
  Clock3,
  FileText,
  Layers3,
  Search,
  Settings,
} from 'lucide-react';
import { type ChangeEvent, type FormEvent, type RefObject, useMemo } from 'react';
import { Badge, type BadgeTone } from '../design-system/badge.ts';
import { Card } from '../design-system/card.ts';
import { IconButton } from '../design-system/icon-button.ts';
import type { HighlightColor } from '../../core/domain/highlightColors.ts';
import {
  documentLocation,
  formatUpdatedAt,
  groupDocumentsBySource,
  type DocumentSummary,
} from '../../core/domain/library.ts';
import type { GithubDocumentEntry, GithubDocumentsConfig } from '../../core/github/documents.ts';
import { DashboardSettingsWindow } from './DashboardSettingsWindow.tsx';
import {
  GithubStoragePanel,
  type GithubEntryMoveState,
  type GithubEntryRenameState,
} from './GithubStoragePanel.tsx';

export function PdfLibrary({
  documents,
  totalAnnotations,
  totalDocuments,
  searchQuery,
  loading,
  newUrl,
  urlError,
  githubConfig,
  githubEntries,
  githubError,
  githubLoading,
  githubPath,
  githubUploading,
  githubUploadError,
  githubUploadMessage,
  githubCreateFolderName,
  githubMutating,
  githubMutationError,
  githubMoveState,
  githubRenameState,
  highlightColors,
  highlightColorsLoading,
  highlightColorError,
  searchRef,
  settingsOpen,
  syncInfo,
  accountLabel,
  signingOut,
  signOutError,
  onCloseSettings,
  onNewUrlChange,
  onSearchChange,
  onSelectDocument,
  onSettingsToggle,
  onSignOut,
  onSubmitUrl,
  onGithubCreateFolder,
  onGithubCreateFolderNameChange,
  onGithubDeleteEntry,
  onGithubEntryOpen,
  onGithubMoveCancel,
  onGithubMovePathChange,
  onGithubMoveStart,
  onGithubMoveSubmit,
  onGithubPathChange,
  onGithubRefresh,
  onGithubRenameCancel,
  onGithubRenameNameChange,
  onGithubRenameStart,
  onGithubRenameSubmit,
  onGithubUpload,
  onSaveHighlightColor,
  onDeleteHighlightColor,
}: {
  readonly documents: readonly DocumentSummary[];
  readonly totalAnnotations: number;
  readonly totalDocuments: number;
  readonly searchQuery: string;
  readonly loading: boolean;
  readonly newUrl: string;
  readonly urlError: string;
  readonly githubConfig: GithubDocumentsConfig | null;
  readonly githubEntries: readonly GithubDocumentEntry[];
  readonly githubError: string | null;
  readonly githubLoading: boolean;
  readonly githubPath: string;
  readonly githubUploading: boolean;
  readonly githubUploadError: string | null;
  readonly githubUploadMessage: string | null;
  readonly githubCreateFolderName: string;
  readonly githubMutating: boolean;
  readonly githubMutationError: string | null;
  readonly githubMoveState: GithubEntryMoveState | null;
  readonly githubRenameState: GithubEntryRenameState | null;
  readonly highlightColors: readonly HighlightColor[];
  readonly highlightColorsLoading: boolean;
  readonly highlightColorError: string | null;
  readonly searchRef: RefObject<HTMLInputElement | null>;
  readonly settingsOpen: boolean;
  readonly syncInfo: { readonly label: string; readonly tone: BadgeTone };
  readonly accountLabel: string;
  readonly signingOut: boolean;
  readonly signOutError: string | null;
  readonly onCloseSettings: () => void;
  readonly onNewUrlChange: (value: string) => void;
  readonly onSearchChange: (value: string) => void;
  readonly onSelectDocument: (id: string) => void;
  readonly onSettingsToggle: () => void;
  readonly onSignOut: () => void;
  readonly onSubmitUrl: (event: FormEvent<HTMLFormElement>) => void;
  readonly onGithubCreateFolder: (event: FormEvent<HTMLFormElement>) => void;
  readonly onGithubCreateFolderNameChange: (value: string) => void;
  readonly onGithubDeleteEntry: (entry: GithubDocumentEntry) => void;
  readonly onGithubEntryOpen: (entry: GithubDocumentEntry) => void;
  readonly onGithubMoveCancel: () => void;
  readonly onGithubMovePathChange: (value: string) => void;
  readonly onGithubMoveStart: (entry: GithubDocumentEntry) => void;
  readonly onGithubMoveSubmit: (event: FormEvent<HTMLFormElement>) => void;
  readonly onGithubPathChange: (path: string) => void;
  readonly onGithubRefresh: () => void;
  readonly onGithubRenameCancel: () => void;
  readonly onGithubRenameNameChange: (value: string) => void;
  readonly onGithubRenameStart: (entry: GithubDocumentEntry) => void;
  readonly onGithubRenameSubmit: (event: FormEvent<HTMLFormElement>) => void;
  readonly onGithubUpload: (event: ChangeEvent<HTMLInputElement>) => void;
  readonly onSaveHighlightColor: (input: HighlightColor, previousColor?: string) => Promise<void>;
  readonly onDeleteHighlightColor: (color: string) => Promise<void>;
}) {
  const groups = useMemo(() => groupDocumentsBySource(documents), [documents]);
  const hasDocuments = documents.length > 0;

  return (
    <section className="dashboard-library-view" aria-label="All annotated PDFs">
      <div className="dashboard-library-view-inner">
        <header className="dashboard-library-hero">
          <div className="dashboard-library-topbar">
            <div className="dashboard-library-brand">
              <span className="dashboard-brand-mark" aria-hidden="true"><Layers3 /></span>
              <div>
                <h1 className="dashboard-library-title">All PDFs</h1>
                <p className="dashboard-library-summary">
                  {searchQuery
                    ? `${documents.length} result${documents.length === 1 ? '' : 's'} matching "${searchQuery}"`
                    : `${totalDocuments} PDF${totalDocuments === 1 ? '' : 's'} with ${totalAnnotations} highlight${totalAnnotations === 1 ? '' : 's'}`}
                </p>
              </div>
            </div>

            <div className="dashboard-settings">
              <IconButton
                className="dashboard-settings-button"
                label="Open settings"
                aria-expanded={settingsOpen}
                title="Settings"
                onClick={onSettingsToggle}
              >
                <Settings />
              </IconButton>

              {settingsOpen && (
                <DashboardSettingsWindow
                  accountLabel={accountLabel}
                  signOutError={signOutError}
                  signingOut={signingOut}
                  syncInfo={syncInfo}
                  highlightColors={highlightColors}
                  highlightColorsLoading={highlightColorsLoading}
                  highlightColorError={highlightColorError}
                  onClose={onCloseSettings}
                  onSignOut={onSignOut}
                  onSaveHighlightColor={onSaveHighlightColor}
                  onDeleteHighlightColor={onDeleteHighlightColor}
                />
              )}
            </div>
          </div>

          <div className="dashboard-library-controls">
            <form className="dashboard-library-url-form" onSubmit={onSubmitUrl}>
              <div className={`dashboard-control dashboard-url-control${urlError ? ' is-invalid' : ''}`}>
                <FileText aria-hidden="true" />
                <input
                  className="dashboard-input"
                  type="url"
                  value={newUrl}
                  placeholder="Paste a PDF URL"
                  aria-label="PDF URL to annotate"
                  aria-invalid={urlError ? true : undefined}
                  onChange={(event) => onNewUrlChange(event.target.value)}
                />
                <IconButton label="Open PDF" tone="primary" size="small" type="submit">
                  <ArrowRight />
                </IconButton>
              </div>
              {urlError && <p className="dashboard-field-error" role="alert">{urlError}</p>}
            </form>

            <label className="dashboard-control dashboard-library-search">
              <Search aria-hidden="true" />
              <input
                ref={searchRef}
                className="dashboard-input"
                type="search"
                value={searchQuery}
                placeholder="Search PDFs, highlights, and notes"
                aria-label="Search PDF annotations"
                onChange={(event) => onSearchChange(event.target.value)}
              />
              <kbd className="dashboard-shortcut">Ctrl K</kbd>
            </label>

            <div className="dashboard-library-sync" title={`Sync status: ${syncInfo.label}`}>
              <Badge tone={syncInfo.tone} size="small" dot>
                Sync · {syncInfo.label}
              </Badge>
            </div>
          </div>
        </header>

        <GithubStoragePanel
          config={githubConfig}
          entries={githubEntries}
          error={githubError}
          loading={githubLoading}
          path={githubPath}
          uploading={githubUploading}
          uploadError={githubUploadError}
          uploadMessage={githubUploadMessage}
          createFolderName={githubCreateFolderName}
          mutating={githubMutating}
          mutationError={githubMutationError}
          moveState={githubMoveState}
          renameState={githubRenameState}
          onCreateFolder={onGithubCreateFolder}
          onCreateFolderNameChange={onGithubCreateFolderNameChange}
          onDeleteEntry={onGithubDeleteEntry}
          onEntryOpen={onGithubEntryOpen}
          onMoveCancel={onGithubMoveCancel}
          onMovePathChange={onGithubMovePathChange}
          onMoveStart={onGithubMoveStart}
          onMoveSubmit={onGithubMoveSubmit}
          onPathChange={onGithubPathChange}
          onRefresh={onGithubRefresh}
          onRenameCancel={onGithubRenameCancel}
          onRenameNameChange={onGithubRenameNameChange}
          onRenameStart={onGithubRenameStart}
          onRenameSubmit={onGithubRenameSubmit}
          onUpload={onGithubUpload}
        />

        {!hasDocuments ? (
          <LibraryEmptyState searchQuery={searchQuery} loading={loading} />
        ) : (
          <div className="dashboard-page-groups">
            {groups.map((group) => (
              <section key={group.key} className="dashboard-site-section">
                <div className="dashboard-site-heading">
                  <span className="dashboard-site-label">
                    <span className="dashboard-site-logo dashboard-site-logo-fallback" aria-hidden="true">
                      <FileText />
                    </span>
                    <h2 className="dashboard-site-title">{group.label}</h2>
                  </span>
                  <span className="dashboard-site-count">
                    {group.documents.length} PDF{group.documents.length === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="dashboard-page-grid">
                  {group.documents.map((document) => {
                    const location = documentLocation(document);
                    const notePreview = document.annotations
                      .map((annotation) => annotation.comment?.replace(/\s+/g, ' ').trim())
                      .find(Boolean);

                    return (
                      <button
                        key={document.id}
                        type="button"
                        className="dashboard-page-card"
                        onClick={() => onSelectDocument(document.id)}
                        aria-label={`Open annotations for ${document.title}`}
                      >
                        <span className="dashboard-page-card-top">
                          <span className="dashboard-page-card-icon" aria-hidden="true">
                            <FileText />
                          </span>
                          <span className="dashboard-page-card-count">
                            {document.annotations.length}
                          </span>
                        </span>
                        <span className="dashboard-page-card-title">{document.title}</span>
                        <span className="dashboard-page-card-url" title={document.sourceUrl ?? document.fileName}>
                          {location.path}
                        </span>
                        {notePreview && (
                          <span className="dashboard-page-card-note">
                            {notePreview}
                          </span>
                        )}
                        <span className="dashboard-page-card-footer">
                          <span className="dashboard-page-card-date">
                            <Clock3 aria-hidden="true" />
                            {formatUpdatedAt(document.updatedAt)}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function LibraryEmptyState({
  searchQuery,
  loading,
}: {
  readonly searchQuery: string;
  readonly loading: boolean;
}) {
  return (
    <section className="dashboard-empty">
      <Card className="dashboard-empty-card" variant="elevated" padding="large">
        <span className="dashboard-empty-visual" aria-hidden="true">
          {searchQuery ? <Search /> : <FileText />}
        </span>
        <h2 className="dashboard-empty-title">
          {searchQuery ? 'Nothing found' : 'No annotated PDFs yet'}
        </h2>
        <p className="dashboard-empty-description">
          {searchQuery
            ? `No PDF, highlight, or note matches "${searchQuery}".`
            : loading
              ? 'Loading your PDF library...'
              : 'Paste a PDF URL to begin.'}
        </p>
      </Card>
    </section>
  );
}
