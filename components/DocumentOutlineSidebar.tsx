'use client';

import {
  BookOpen,
  CornerDownRight,
  ListTree,
  Pencil,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { type CSSProperties, useMemo, useState } from 'react';
import type { PdfOutlineNode } from '../core/pdf/geometry.ts';
import {
  countBookmarks,
  getBookmarkAtPath,
  getBookmarkTarget,
  getTargetTitle,
  pathsEqual,
  removeBookmarkAtPath,
  resolveNextSelectedPath,
  updateBookmarkTree,
  validateOutlineDraft,
  type BookmarkTarget,
  type OutlineDraft,
} from '../core/pdf/outline.ts';
import { Badge } from './design-system/badge.ts';
import { Button } from './design-system/button.ts';
import { IconButton } from './design-system/icon-button.ts';
import styles from './PdfAnnotatorToolbar.module.css';

type DocumentOutlineSidebarProps = {
  readonly outline: PdfOutlineNode[];
  readonly documentTitle?: string;
  readonly documentDetail?: string;
  readonly loading: boolean;
  readonly error?: string;
  readonly currentPage: number;
  readonly totalPages: number;
  readonly onOutlineChange: (next: PdfOutlineNode[]) => void;
  readonly onClose: () => void;
  readonly onPageJump: (pageNumber: number) => void;
};

export default function DocumentOutlineSidebar({
  outline: bookmarks,
  documentTitle = 'PDF document',
  documentDetail = 'Current document',
  loading,
  error,
  currentPage,
  totalPages,
  onOutlineChange,
  onClose,
  onPageJump,
}: DocumentOutlineSidebarProps) {
  const [selectedPathState, setSelectedPath] = useState<number[] | null>(null);
  const [draftState, setDraft] = useState<OutlineDraft | null>(null);
  const status = loading ? 'loading' : error ? 'error' : 'ready';
  const selectedPath = loading ? null : selectedPathState;
  const draft = loading ? null : draftState;

  const itemCount = useMemo(() => countBookmarks(bookmarks), [bookmarks]);
  const selectedBookmark = selectedPath ? getBookmarkAtPath(bookmarks, selectedPath) : null;
  const pageCount = Math.max(totalPages, 1);

  const startDraft = (mode: OutlineDraft['mode']) => {
    if ((mode === 'child' || mode === 'edit') && !selectedPath) return;

    const bookmark = mode === 'edit' ? selectedBookmark : null;
    const pageTarget = bookmark ? getBookmarkTarget(bookmark) : null;
    const draftPage = Math.min(Math.max(currentPage || 1, 1), pageCount);

    setDraft({
      mode,
      targetPath: selectedPath ? [...selectedPath] : null,
      title: bookmark?.title || 'New outline',
      pageDraft: String(pageTarget?.type === 'page' ? pageTarget.pageIndex + 1 : draftPage),
      error: '',
    });
  };

  const saveDraft = () => {
    if (!draft) return;

    const validated = validateOutlineDraft(draft, pageCount);
    if (!validated.ok) {
      setDraft({ ...draft, error: validated.error });
      return;
    }

    const nextBookmarks = updateBookmarkTree(bookmarks, draft, validated.bookmark);
    if (!nextBookmarks) {
      setDraft({ ...draft, error: 'Select an outline entry first.' });
      return;
    }

    onOutlineChange(nextBookmarks);
    setSelectedPath(resolveNextSelectedPath(draft, bookmarks));
    setDraft(null);
  };

  const deleteSelected = () => {
    if (!selectedPath || !selectedBookmark) return;

    const hasChildren = (selectedBookmark.children?.length ?? 0) > 0;
    const confirmed = window.confirm(
      hasChildren ? 'Delete this outline and its sub-outlines?' : 'Delete this outline?',
    );
    if (!confirmed) return;

    onOutlineChange(removeBookmarkAtPath(bookmarks, selectedPath));
    setSelectedPath(null);
    setDraft(null);
  };

  const activateTarget = (target: BookmarkTarget) => {
    if (target.type === 'uri') return;
    onPageJump(target.pageIndex + 1);
  };

  return (
    <div className={styles.modalBackdrop}>
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close table of contents modal"
        className={styles.modalOverlay}
        onClick={onClose}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="PDF table of contents"
        className={`${styles.modalCard} ${styles.modalCardOutline}`}
      >
        <header className={styles.modalHeader}>
          <div className={styles.modalHeaderIdentity}>
            <span className={styles.modalBrandMark} aria-hidden="true">
              <ListTree size={17} />
            </span>
            <div className={styles.modalTitleBlock}>
              <div className={styles.modalTitleRow}>
                <h2 className={styles.modalTitle}>Table of contents</h2>
                <Badge tone="neutral" size="small">
                  {status === 'ready' ? itemCount : '...'}
                </Badge>
              </div>
              <span className={styles.modalSubtitle} title={documentDetail}>
                {documentTitle} · {documentDetail}
              </span>
            </div>
          </div>

          <div className={styles.modalHeaderActions}>
            <IconButton label="Close table of contents" title="Close" size="small" onClick={onClose}>
              <X size={15} aria-hidden="true" />
            </IconButton>
          </div>
        </header>

        <div className={styles.modalBody}>
          <div className="outline-actions" aria-label="Table of contents actions">
            <Button
              variant="secondary"
              size="small"
              leadingIcon={<Plus aria-hidden="true" />}
              disabled={status !== 'ready'}
              onClick={() => startDraft('sibling')}
            >
              Add outline
            </Button>
            <Button
              variant="secondary"
              size="small"
              leadingIcon={<CornerDownRight aria-hidden="true" />}
              disabled={status !== 'ready' || !selectedBookmark}
              onClick={() => startDraft('child')}
            >
              Add sub-outline
            </Button>
            <IconButton
              label="Edit outline"
              size="small"
              disabled={status !== 'ready' || !selectedBookmark}
              onClick={() => startDraft('edit')}
            >
              <Pencil aria-hidden="true" />
            </IconButton>
            <IconButton
              label="Delete outline"
              size="small"
              tone="danger"
              disabled={status !== 'ready' || !selectedBookmark}
              onClick={deleteSelected}
            >
              <Trash2 aria-hidden="true" />
            </IconButton>
          </div>

          {draft && (
            <form
              className="outline-form"
              onSubmit={(event) => {
                event.preventDefault();
                saveDraft();
              }}
            >
              <label>
                <span>Name</span>
                <input
                  value={draft.title}
                  onChange={(event) => setDraft({ ...draft, title: event.target.value, error: '' })}
                />
              </label>
              <label>
                <span>Page</span>
                <input
                  value={draft.pageDraft}
                  inputMode="numeric"
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      pageDraft: event.target.value.replace(/\D/g, ''),
                      error: '',
                    })
                  }
                />
              </label>
              {draft.error && <p className="outline-form-error">{draft.error}</p>}
              <div className="outline-form-actions">
                <Button type="submit" size="small" leadingIcon={<Save aria-hidden="true" />}>
                  Save
                </Button>
                <Button variant="ghost" size="small" onClick={() => setDraft(null)}>
                  Cancel
                </Button>
              </div>
            </form>
          )}

          {status === 'loading' && (
            <div className={styles.modalEmptyState} role="status">
              <span className={styles.modalEmptyIcon} aria-hidden="true">
                <ListTree size={18} />
              </span>
              <h3>Loading table of contents...</h3>
            </div>
          )}

          {status === 'error' && (
            <div className="outline-error" role="alert">
              {error}
            </div>
          )}

          {status === 'ready' && bookmarks.length === 0 && (
            <div className={styles.modalEmptyState} role="status">
              <span className={styles.modalEmptyIcon} aria-hidden="true">
                <BookOpen size={18} />
              </span>
              <h3>No document outline</h3>
              <p>This PDF does not include an outline. Add entries above and export to save them.</p>
            </div>
          )}

          {status === 'ready' && bookmarks.length > 0 && (
            <OutlineList
              bookmarks={bookmarks}
              level={0}
              onActivate={activateTarget}
              onSelect={setSelectedPath}
              selectedPath={selectedPath}
            />
          )}
        </div>

        <footer className={styles.modalFooter}>
          <span>Outline edits are included when you download this PDF</span>
          <kbd className={styles.shortcut}>Esc</kbd>
        </footer>
      </div>
    </div>
  );
}

function OutlineList({
  bookmarks,
  level,
  onActivate,
  onSelect,
  parentPath = [],
  selectedPath,
}: {
  readonly bookmarks: readonly PdfOutlineNode[];
  readonly level: number;
  readonly onActivate: (target: BookmarkTarget) => void;
  readonly onSelect: (path: number[]) => void;
  readonly parentPath?: number[];
  readonly selectedPath: number[] | null;
}) {
  return (
    <ol className="outline-list">
      {bookmarks.map((bookmark, index) => {
        const path = [...parentPath, index];
        const target = getBookmarkTarget(bookmark);
        const children = bookmark.children ?? [];
        const selected = pathsEqual(path, selectedPath);
        const key = `${path.join('.')}-${bookmark.title}`;

        return (
          <li key={key} className="outline-item">
            <button
              className={`outline-row${selected ? ' is-selected' : ''}`}
              type="button"
              aria-pressed={selected}
              style={{ '--outline-indent': `${level * 14}px` } as CSSProperties}
              title={target ? getTargetTitle(target) : 'This entry has no page target'}
              onClick={() => {
                onSelect(path);
                if (target) onActivate(target);
              }}
            >
              <span>{bookmark.title || 'Untitled section'}</span>
              {target?.type === 'page' && <small>Page {target.pageIndex + 1}</small>}
              {target?.type === 'uri' && <small>Link</small>}
            </button>

            {children.length > 0 && (
              <OutlineList
                bookmarks={children}
                level={level + 1}
                onActivate={onActivate}
                onSelect={onSelect}
                parentPath={path}
                selectedPath={selectedPath}
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}
