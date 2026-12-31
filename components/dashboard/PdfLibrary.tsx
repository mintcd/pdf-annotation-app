'use client';

import {
  ArrowRight,
  Calendar,
  ChevronDown,
  ChevronRight,
  Clock3,
  FileText,
  Layers3,
  LayoutGrid,
  List,
  Search,
  Settings,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { FaGithub } from 'react-icons/fa';
import { type ChangeEvent, type FormEvent, type RefObject, useMemo } from 'react';
import type { BadgeTone } from '../design-system/badge.ts';
import {
  highlightColorSemantics,
  type HighlightColor,
} from '../../core/domain/highlightColors.ts';
import {
  documentDistinctColors,
  documentHasNote,
  documentLocation,
  formatCompactUpdatedAt,
  formatUpdatedAt,
  type DocumentGroup,
  type DocumentSummary,
  type LibraryGroupBy,
  type LibrarySortBy,
  type LibraryViewMode,
} from '../../core/domain/library.ts';
import type { GithubDocumentEntry, GithubDocumentsConfig } from '../../core/github/documents.ts';
import { Dropdown } from '../Dropdown.tsx';
import { DashboardSettingsWindow } from './DashboardSettingsWindow.tsx';
import {
  GithubStoragePanel,
  type GithubEntryMoveState,
  type GithubEntryRenameState,
} from './GithubStoragePanel.tsx';

const GROUP_OPTIONS: readonly { readonly value: LibraryGroupBy; readonly label: string }[] = [
  { value: 'source', label: 'Source' },
  { value: 'date', label: 'Date' },
  { value: 'none', label: 'None' },
];

const SORT_OPTIONS: readonly { readonly value: LibrarySortBy; readonly label: string }[] = [
  { value: 'latestUpdate', label: 'Latest update' },
  { value: 'recentlyAdded', label: 'Recently added' },
  { value: 'mostHighlights', label: 'Most highlights' },
  { value: 'title', label: 'Title (A-Z)' },
];

export function PdfLibrary({
  documents,
  groups,
  totalAnnotations,
  totalDocuments,
  searchQuery,
  sortBy,
  groupBy,
  viewMode,
  collapsedGroups,
  hasNoteOnly,
  selectedColors,
  nowMs,
  loading,
  newUrl,
  urlError,
  githubStorageOpen,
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
  onSortByChange,
  onGroupByChange,
  onViewModeChange,
  onToggleGroupCollapsed,
  onToggleHasNoteOnly,
  onToggleColorFilter,
  onClearFilters,
  onToggleGithubStorage,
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
  readonly groups: readonly DocumentGroup[];
  readonly totalAnnotations: number;
  readonly totalDocuments: number;
  readonly searchQuery: string;
  readonly sortBy: LibrarySortBy;
  readonly groupBy: LibraryGroupBy;
  readonly viewMode: LibraryViewMode;
  readonly collapsedGroups: ReadonlySet<string>;
  readonly hasNoteOnly: boolean;
  readonly selectedColors: readonly string[];
  readonly nowMs: number;
  readonly loading: boolean;
  readonly newUrl: string;
  readonly urlError: string;
  readonly githubStorageOpen: boolean;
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
  readonly onSortByChange: (value: LibrarySortBy) => void;
  readonly onGroupByChange: (value: LibraryGroupBy) => void;
  readonly onViewModeChange: (value: LibraryViewMode) => void;
  readonly onToggleGroupCollapsed: (groupKey: string) => void;
  readonly onToggleHasNoteOnly: () => void;
  readonly onToggleColorFilter: (color: string) => void;
  readonly onClearFilters: () => void;
  readonly onToggleGithubStorage: () => void;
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
  const hasDocuments = documents.length > 0;
  const hasActiveFilters = Boolean(
    searchQuery.trim()
    || hasNoteOnly
    || selectedColors.length > 0,
  );
  const selectedColorSet = useMemo(
    () => new Set(selectedColors.map((color) => color.toLowerCase())),
    [selectedColors],
  );
  const activeGroupLabel =
    GROUP_OPTIONS.find((option) => option.value === groupBy)?.label ?? 'Source';
  const activeSortLabel =
    SORT_OPTIONS.find((option) => option.value === sortBy)?.label ?? 'Latest update';

  const syncToneClass = syncInfo.tone === 'danger'
    ? 'is-error'
    : syncInfo.tone === 'warning'
      ? 'is-busy'
      : '';

  const renderColorDots = (document: DocumentSummary) => {
    const colors = documentDistinctColors(document.annotations).slice(0, 4);
    if (colors.length === 0) return null;
    return (
      <span className="dashboard-page-color-dots" aria-hidden="true">
        {colors.map((hex) => (
          <span
            key={hex}
            className="dashboard-page-color-dot"
            style={{ backgroundColor: hex }}
            title={`${highlightColorSemantics(highlightColors, hex)} (${hex})`}
          />
        ))}
      </span>
    );
  };

  return (
    <section className="dashboard-library-view" aria-label="All annotated PDFs">
      <div className="dashboard-library-view-inner">
        <header className="dashboard-library-hero">
          <div className="dashboard-library-topbar">
            <div className="dashboard-library-brand">
              <span className="dashboard-brand-mark" aria-hidden="true">
                <Layers3 />
              </span>
              <div className="dashboard-library-heading-row">
                <h1 className="dashboard-library-title">All PDFs</h1>
                {(hasDocuments || !loading) && (
                  <span className="dashboard-library-summary">
                    {hasActiveFilters
                      ? `${documents.length} of ${totalDocuments} PDF${totalDocuments === 1 ? '' : 's'}`
                      : `${totalDocuments} PDF${totalDocuments === 1 ? '' : 's'} · ${totalAnnotations} highlight${totalAnnotations === 1 ? '' : 's'}`}
                  </span>
                )}
              </div>
            </div>

            <div className="dashboard-library-topbar-right">
              <button
                type="button"
                className={`dashboard-github-toggle${githubStorageOpen ? ' is-active' : ''}`}
                aria-expanded={githubStorageOpen}
                onClick={onToggleGithubStorage}
                title="Browse and upload PDFs in GitHub storage"
              >
                <FaGithub aria-hidden="true" />
                <span>Storage</span>
              </button>

              <div
                className={`dashboard-sync dashboard-library-sync ${syncToneClass}`}
                title={`Sync status: ${syncInfo.label}`}
              >
                <span className="dashboard-sync-state">
                  <span className="dashboard-sync-dot" aria-hidden="true" />
                  <span className="dashboard-sync-label">{syncInfo.label}</span>
                </span>
              </div>

              <div className="dashboard-settings">
                <button
                  type="button"
                  className="dashboard-icon-button dashboard-settings-button"
                  onClick={onSettingsToggle}
                  aria-label="Open settings"
                  aria-expanded={settingsOpen}
                  title="Settings"
                >
                  <Settings />
                </button>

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
          </div>

          <div className="dashboard-library-controls">
            <div className="dashboard-url-field-wrap">
              <form
                className={`dashboard-url-form dashboard-library-url-form${urlError ? ' is-invalid' : ''}`}
                onSubmit={onSubmitUrl}
              >
                <input
                  id="dashboard-url-input"
                  type="url"
                  className="dashboard-input dashboard-url-input"
                  placeholder="Paste PDF URL to annotate..."
                  value={newUrl}
                  aria-label="PDF URL to annotate"
                  aria-invalid={urlError ? true : undefined}
                  onChange={(event) => onNewUrlChange(event.target.value)}
                />
                <button
                  type="submit"
                  className="dashboard-submit-button"
                  aria-label="Open PDF in annotator"
                >
                  <ArrowRight />
                </button>
              </form>
              {urlError && <p className="dashboard-field-error" role="alert">{urlError}</p>}
            </div>

            <label className="dashboard-search dashboard-library-search">
              <Search aria-hidden="true" />
              <input
                ref={searchRef}
                type="search"
                className="dashboard-input"
                value={searchQuery}
                onChange={(event) => onSearchChange(event.target.value)}
                placeholder="Search PDFs, highlights, notes"
                aria-label="Search PDF annotations"
              />
              {searchQuery && (
                <button
                  type="button"
                  className="dashboard-search-clear"
                  onClick={() => onSearchChange('')}
                  aria-label="Clear search"
                  title="Clear search"
                >
                  <X aria-hidden="true" />
                </button>
              )}
            </label>

            <div className="dashboard-library-toolbar-actions">
              <Dropdown
                options={GROUP_OPTIONS}
                value={groupBy}
                onChange={onGroupByChange}
                align="start"
                ariaLabel="Group PDFs by"
                className="dashboard-control-select"
                buttonContent={(
                  <span className="dashboard-select-trigger">
                    <Layers3 aria-hidden="true" />
                    <span className="dashboard-select-prefix">Group:</span>
                    <span>{activeGroupLabel}</span>
                  </span>
                )}
              />

              <Dropdown
                options={SORT_OPTIONS}
                value={sortBy}
                onChange={onSortByChange}
                align="end"
                ariaLabel="Sort PDFs by"
                className="dashboard-control-select"
                buttonContent={(
                  <span className="dashboard-select-trigger">
                    <SlidersHorizontal aria-hidden="true" />
                    <span>{activeSortLabel}</span>
                  </span>
                )}
              />

              <div className="dashboard-view-toggle" role="group" aria-label="View mode">
                <button
                  type="button"
                  className={`dashboard-view-toggle-button${viewMode === 'list' ? ' is-active' : ''}`}
                  onClick={() => onViewModeChange('list')}
                  aria-pressed={viewMode === 'list'}
                  aria-label="List view"
                  title="List view"
                >
                  <List aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={`dashboard-view-toggle-button${viewMode === 'grid' ? ' is-active' : ''}`}
                  onClick={() => onViewModeChange('grid')}
                  aria-pressed={viewMode === 'grid'}
                  aria-label="Grid view"
                  title="Grid view"
                >
                  <LayoutGrid aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          <div className="dashboard-library-filters" role="group" aria-label="Quick filters">
            <button
              type="button"
              className={`dashboard-filter-chip${hasNoteOnly ? ' is-active' : ''}`}
              onClick={onToggleHasNoteOnly}
              aria-pressed={hasNoteOnly}
            >
              <FileText aria-hidden="true" />
              <span>Has note</span>
            </button>

            {highlightColors.length > 0 && (
              <>
                <span className="dashboard-filter-divider" aria-hidden="true" />
                {highlightColors.map((color) => {
                  const active = selectedColorSet.has(color.color.toLowerCase());
                  return (
                    <button
                      key={color.color}
                      type="button"
                      className={`dashboard-filter-chip dashboard-filter-color-chip${active ? ' is-active' : ''}`}
                      onClick={() => onToggleColorFilter(color.color)}
                      aria-pressed={active}
                      title={`Filter by ${color.semantics} (${color.color})`}
                    >
                      <span
                        className="dashboard-filter-color-swatch"
                        style={{ backgroundColor: color.color }}
                        aria-hidden="true"
                      />
                      <span>{color.semantics}</span>
                    </button>
                  );
                })}
              </>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                className="dashboard-filter-reset"
                onClick={onClearFilters}
              >
                <X aria-hidden="true" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </header>

        {githubStorageOpen && (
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
            onClose={onToggleGithubStorage}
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
        )}

        {!hasDocuments ? (
          <LibraryEmptyState
            searchQuery={searchQuery}
            hasActiveFilters={hasActiveFilters}
            loading={loading}
            githubStorageOpen={githubStorageOpen}
            onClearFilters={onClearFilters}
            onOpenGithubStorage={onToggleGithubStorage}
          />
        ) : (
          <div className="dashboard-page-groups">
            {groups.map((group) => {
              const showGroupHeader = group.kind !== 'all';
              const isCollapsed = showGroupHeader && collapsedGroups.has(group.key);
              const showItemSource = group.kind !== 'source';

              return (
                <section key={group.key} className="dashboard-site-section">
                  {showGroupHeader && (
                    <button
                      type="button"
                      className="dashboard-site-heading-button"
                      onClick={() => onToggleGroupCollapsed(group.key)}
                      aria-expanded={!isCollapsed}
                    >
                      <span className="dashboard-site-label">
                        <span className="dashboard-site-chevron" aria-hidden="true">
                          {isCollapsed ? <ChevronRight /> : <ChevronDown />}
                        </span>
                        <span className="dashboard-site-logo dashboard-site-logo-fallback" aria-hidden="true">
                          {group.kind === 'date' ? (
                            <Calendar />
                          ) : group.key === 'github:mintcd/documents' ? (
                            <FaGithub />
                          ) : (
                            <FileText />
                          )}
                        </span>
                        <h2 className="dashboard-site-title">{group.label}</h2>
                      </span>
                      <span className="dashboard-site-count">
                        {group.documents.length} PDF{group.documents.length === 1 ? '' : 's'} · {group.annotationCount} highlight{group.annotationCount === 1 ? '' : 's'}
                      </span>
                    </button>
                  )}

                  {!isCollapsed && (
                    viewMode === 'list' ? (
                      <div className="dashboard-page-list" role="list">
                        {group.documents.map((document) => {
                          const location = documentLocation(document);
                          const hasNote = documentHasNote(document);
                          const notePreview = document.annotations
                            .map((annotation) => annotation.comment?.replace(/\s+/g, ' ').trim())
                            .find(Boolean);
                          const displayTimestamp = sortBy === 'recentlyAdded' ? document.createdAt : document.updatedAt;
                          const pathText = showItemSource ? `${location.host}/${location.path}` : location.path;

                          return (
                            <article key={document.id} className="dashboard-page-row" role="listitem">
                              <button
                                type="button"
                                className="dashboard-page-row-body"
                                onClick={() => onSelectDocument(document.id)}
                                aria-label={`Open annotations for ${document.title}`}
                              >
                                {showItemSource && (
                                  <span className="dashboard-page-row-icon" aria-hidden="true">
                                    <FileText />
                                  </span>
                                )}
                                <span className="dashboard-page-row-copy">
                                  <span className="dashboard-page-row-title">{document.title}</span>
                                  <span className="dashboard-page-row-url" title={document.sourceUrl ?? document.fileName}>
                                    {pathText}
                                  </span>
                                </span>
                                <span className="dashboard-page-row-meta">
                                  {renderColorDots(document)}
                                  {hasNote && notePreview && (
                                    <span
                                      className="dashboard-page-row-note-badge"
                                      title={`Note: ${notePreview}`}
                                      aria-label="Has highlight note"
                                    >
                                      <FileText aria-hidden="true" />
                                    </span>
                                  )}
                                  <span
                                    className="dashboard-page-count-badge"
                                    title={`${document.annotations.length} highlight${document.annotations.length === 1 ? '' : 's'}`}
                                  >
                                    {document.annotations.length}
                                  </span>
                                  <span
                                    className="dashboard-page-row-date"
                                    title={formatUpdatedAt(displayTimestamp)}
                                  >
                                    {formatCompactUpdatedAt(displayTimestamp, nowMs)}
                                  </span>
                                </span>
                              </button>
                            </article>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="dashboard-page-grid">
                        {group.documents.map((document) => {
                          const location = documentLocation(document);
                          const notePreview = document.annotations
                            .map((annotation) => annotation.comment?.replace(/\s+/g, ' ').trim())
                            .find(Boolean);
                          const displayTimestamp = sortBy === 'recentlyAdded' ? document.createdAt : document.updatedAt;
                          const pathText = showItemSource ? `${location.host}/${location.path}` : location.path;

                          return (
                            <article key={document.id} className="dashboard-page-card">
                              <button
                                type="button"
                                className="dashboard-page-card-body"
                                onClick={() => onSelectDocument(document.id)}
                                aria-label={`Open annotations for ${document.title}`}
                              >
                                <span className="dashboard-page-card-top">
                                  <span className="dashboard-page-card-heading">
                                    {showItemSource && (
                                      <span className="dashboard-page-card-icon" aria-hidden="true">
                                        <FileText />
                                      </span>
                                    )}
                                    <span className="dashboard-page-card-title">{document.title}</span>
                                  </span>
                                  <span
                                    className="dashboard-page-count-badge"
                                    title={`${document.annotations.length} highlight${document.annotations.length === 1 ? '' : 's'}`}
                                  >
                                    {document.annotations.length}
                                  </span>
                                </span>

                                <span className="dashboard-page-card-url" title={document.sourceUrl ?? document.fileName}>
                                  {pathText}
                                </span>

                                {notePreview && (
                                  <span className="dashboard-page-card-note" title={notePreview}>
                                    <FileText aria-hidden="true" />
                                    <span>{notePreview}</span>
                                  </span>
                                )}
                              </button>

                              <div className="dashboard-page-card-footer">
                                <span className="dashboard-page-card-footer-meta">
                                  <span
                                    className="dashboard-page-card-date"
                                    title={formatUpdatedAt(displayTimestamp)}
                                  >
                                    <Clock3 aria-hidden="true" />
                                    {formatCompactUpdatedAt(displayTimestamp, nowMs)}
                                  </span>
                                  {renderColorDots(document)}
                                </span>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

function LibraryEmptyState({
  searchQuery,
  hasActiveFilters,
  loading,
  githubStorageOpen,
  onClearFilters,
  onOpenGithubStorage,
}: {
  readonly searchQuery: string;
  readonly hasActiveFilters: boolean;
  readonly loading: boolean;
  readonly githubStorageOpen: boolean;
  readonly onClearFilters: () => void;
  readonly onOpenGithubStorage: () => void;
}) {
  const { icon, title, description } = loading
    ? { icon: <Clock3 />, title: 'Loading annotated PDFs', description: null }
    : hasActiveFilters
      ? {
          icon: <Search />,
          title: 'Nothing matches',
          description: searchQuery.trim()
            ? `No PDF, highlight, or note matches "${searchQuery.trim()}" with the current filters.`
            : 'No PDFs match the active filters.',
        }
      : {
          icon: <FileText />,
          title: 'No annotated PDFs yet',
          description: 'Paste a PDF URL above or browse GitHub storage to begin annotating.',
        };

  return (
    <section className="dashboard-empty" aria-busy={loading}>
      <div className="dashboard-empty-card">
        <div className="dashboard-empty-visual" aria-hidden="true">
          {icon}
        </div>
        <h2 className="dashboard-empty-title">{title}</h2>
        {description && <p className="dashboard-empty-description">{description}</p>}
        {!loading && hasActiveFilters && (
          <div className="dashboard-empty-actions">
            <button
              type="button"
              className="dashboard-button dashboard-button-secondary"
              onClick={onClearFilters}
            >
              <X aria-hidden="true" />
              Clear filters
            </button>
          </div>
        )}
        {!loading && !hasActiveFilters && !githubStorageOpen && (
          <div className="dashboard-empty-actions">
            <button
              type="button"
              className="dashboard-button dashboard-button-secondary"
              onClick={onOpenGithubStorage}
            >
              <FaGithub aria-hidden="true" />
              Open GitHub storage
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
