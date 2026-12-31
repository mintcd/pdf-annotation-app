'use client';

import {
  ArrowUpDown,
  Crosshair,
  Highlighter,
  MessageSquare,
  Trash2,
  X,
} from 'lucide-react';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { Badge } from './design-system/badge.ts';
import { Button } from './design-system/button.ts';
import { IconButton } from './design-system/icon-button.ts';
import { AnnotationNoteEditor } from './AnnotationNoteEditor.tsx';
import { Dropdown } from './Dropdown.tsx';
import {
  INITIAL_HIGHLIGHT_COLORS,
  highlightColorSemantics,
  type HighlightColor,
} from '../core/domain/highlightColors.ts';
import {
  highlightTint,
  sortAnnotationsForModal,
  type AnnotationSortOption,
} from '../core/domain/library.ts';
import type { PdfAnnotationRecord } from '../core/domain/records.ts';
import styles from './PdfAnnotatorToolbar.module.css';

const SORT_OPTIONS: readonly { readonly value: AnnotationSortOption; readonly label: string }[] = [
  { value: 'page-order', label: 'Page Order' },
  { value: 'created-desc', label: 'Newest First' },
  { value: 'created-asc', label: 'Oldest First' },
  { value: 'modified-desc', label: 'Recently Modified' },
  { value: 'modified-asc', label: 'Least Recently Modified' },
];

type AnnotationSidebarProps = {
  readonly annotations: readonly PdfAnnotationRecord[];
  readonly documentTitle?: string;
  readonly documentDetail?: string;
  readonly highlightColors: readonly HighlightColor[];
  readonly onClose: () => void;
  readonly onColorChange: (annotation: PdfAnnotationRecord, color: string) => Promise<void>;
  readonly onCommentChange: (annotation: PdfAnnotationRecord, comment: string) => Promise<void>;
  readonly onDelete: (annotation: PdfAnnotationRecord) => Promise<void>;
  readonly onLocate?: (annotation: PdfAnnotationRecord) => void;
  readonly onSelect: (annotation: PdfAnnotationRecord) => void;
  readonly selectedId: string | null;
};

export default function AnnotationSidebar({
  annotations,
  documentTitle = 'PDF document',
  documentDetail = 'Current document',
  highlightColors,
  onClose,
  onColorChange,
  onCommentChange,
  onDelete,
  onLocate,
  onSelect,
  selectedId,
}: AnnotationSidebarProps) {
  const [sortOption, setSortOption] = useState<AnnotationSortOption>('page-order');
  const colorOptions = highlightColors.length > 0 ? highlightColors : INITIAL_HIGHLIGHT_COLORS;
  const sortedAnnotations = useMemo(
    () => sortAnnotationsForModal(annotations, sortOption),
    [annotations, sortOption],
  );
  const activeSortLabel =
    SORT_OPTIONS.find((option) => option.value === sortOption)?.label ?? 'Sort';

  return (
    <div className={styles.modalBackdrop}>
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close annotations modal"
        className={styles.modalOverlay}
        onClick={onClose}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="PDF annotations"
        className={styles.modalCard}
      >
        <header className={styles.modalHeader}>
          <div className={styles.modalHeaderIdentity}>
            <span className={styles.modalBrandMark} aria-hidden="true">
              <Highlighter size={17} />
            </span>
            <div className={styles.modalTitleBlock}>
              <div className={styles.modalTitleRow}>
                <h2 className={styles.modalTitle}>Annotations</h2>
                <Badge tone="neutral" size="small">
                  {annotations.length}
                </Badge>
              </div>
              <span className={styles.modalSubtitle} title={documentDetail}>
                {documentTitle} · {documentDetail}
              </span>
            </div>
          </div>

          <div className={styles.modalHeaderActions}>
            <Dropdown
              options={SORT_OPTIONS}
              value={sortOption}
              onChange={setSortOption}
              align="end"
              ariaLabel="Sort annotations"
              buttonContent={(
                <span className={styles.sortTriggerContent}>
                  <ArrowUpDown size={13} aria-hidden="true" />
                  <span>{activeSortLabel}</span>
                </span>
              )}
            />
            <IconButton label="Close annotations" title="Close" size="small" onClick={onClose}>
              <X size={15} aria-hidden="true" />
            </IconButton>
          </div>
        </header>

        <div className={styles.modalBody}>
          {sortedAnnotations.length === 0 ? (
            <div className={styles.modalEmptyState} role="status">
              <span className={styles.modalEmptyIcon} aria-hidden="true">
                <Highlighter size={18} />
              </span>
              <h3>No highlights yet</h3>
              <p>Select text in the PDF to capture your first annotation.</p>
            </div>
          ) : (
            <div className={styles.modalAnnotationList} role="list">
              {sortedAnnotations.map((annotation) => {
                const selected = selectedId === annotation.id;
                const semantics = highlightColorSemantics(colorOptions, annotation.color);

                return (
                  <article
                    key={annotation.id}
                    role="listitem"
                    className={`${styles.modalAnnotationCard} ${selected ? styles.modalAnnotationCardSelected : ''}`}
                  >
                    <div className={styles.modalAnnotationRow}>
                      <button
                        className={`annotation-summary ${styles.modalAnnotationSummary}`}
                        type="button"
                        onClick={() => onSelect(annotation)}
                      >
                        <span
                          className={styles.modalColorIndicator}
                          style={{
                            backgroundColor: annotation.color,
                            boxShadow: `0 0 0 4px ${highlightTint(annotation.color, 0.14)}`,
                          }}
                          aria-hidden="true"
                        />
                        <span className={styles.modalAnnotationCopy}>
                          <span className={styles.modalHighlightLabel}>
                            Page {annotation.pageIndex + 1} · {semantics}
                          </span>
                          <span className={styles.modalExcerpt}>
                            {annotation.text || 'Selected text'}
                          </span>
                          {!selected && annotation.comment && (
                            <span className={styles.modalCommentPreview}>
                              <MessageSquare size={11} aria-hidden="true" />
                              <span>{annotation.comment}</span>
                            </span>
                          )}
                        </span>
                      </button>

                      {onLocate && (
                        <div className={styles.modalRowQuickActions}>
                          <IconButton
                            label={`Locate page ${annotation.pageIndex + 1} highlight`}
                            title="Locate on page"
                            size="small"
                            onClick={() => onLocate(annotation)}
                          >
                            <Crosshair size={13} aria-hidden="true" />
                          </IconButton>
                        </div>
                      )}
                    </div>

                    {selected && (
                      <div className={`annotation-editor ${styles.modalAnnotationEditor}`}>
                        <div className="color-swatches" role="radiogroup" aria-label="Annotation color">
                          {colorOptions.map((option) => {
                            const optionLabel = option.semantics.trim() || option.color;
                            return (
                              <button
                                key={option.color}
                                className="color-swatch"
                                type="button"
                                role="radio"
                                aria-checked={annotation.color === option.color}
                                aria-label={`${optionLabel} highlight (${option.color})`}
                                title={`${optionLabel} (${option.color})`}
                                style={{ '--swatch-color': option.color } as CSSProperties}
                                onClick={() => void onColorChange(annotation, option.color)}
                              />
                            );
                          })}
                        </div>

                        <AnnotationCommentEditor annotation={annotation} onCommentChange={onCommentChange} />

                        <div className={styles.modalAnnotationEditorFooter}>
                          {onLocate && (
                            <Button
                              variant="secondary"
                              size="small"
                              leadingIcon={<Crosshair size={13} aria-hidden="true" />}
                              onClick={() => onLocate(annotation)}
                            >
                              Locate on page
                            </Button>
                          )}
                          <Button
                            variant="danger"
                            size="small"
                            leadingIcon={<Trash2 size={13} aria-hidden="true" />}
                            onClick={() => void onDelete(annotation)}
                          >
                            Delete
                          </Button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>

        <footer className={styles.modalFooter}>
          <span>Select a highlight to edit or locate it on the page</span>
          <kbd className={styles.shortcut}>Esc</kbd>
        </footer>
      </div>
    </div>
  );
}

function AnnotationCommentEditor({
  annotation,
  onCommentChange,
}: {
  readonly annotation: PdfAnnotationRecord;
  readonly onCommentChange: AnnotationSidebarProps['onCommentChange'];
}) {
  type Draft = { value: string; original: string };
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editorRevision, setEditorRevision] = useState(0);
  const dirtyRef = useRef<Draft | null>(null);
  const annotationRef = useRef(annotation);
  useEffect(() => {
    annotationRef.current = annotation;
  }, [annotation]);

  const save = (editorValue: string) => {
    const pending = dirtyRef.current;
    const latest = annotationRef.current;
    const currentComment = latest.comment ?? '';
    if (!pending) {
      // The shared editor preserves focused DOM. Refresh it after an external
      // update rather than treating its old DOM text as a new user edit.
      if (editorValue !== currentComment) setEditorRevision((value) => value + 1);
      return;
    }
    // Outside clicks and native blur can both fire; consume each dirty draft once.
    dirtyRef.current = null;
    setDraft(null);
    setEditorRevision((value) => value + 1);
    if (pending.original !== currentComment) return;
    void onCommentChange(latest, pending.value);
  };

  return (
    <AnnotationNoteEditor
      key={editorRevision}
      value={draft?.value ?? annotation.comment ?? ''}
      label={`Note for page ${annotation.pageIndex + 1}`}
      onBlur={save}
      onChange={(value) => {
        const original = dirtyRef.current?.original ?? annotationRef.current.comment ?? '';
        const next = value === original ? null : { value, original };
        dirtyRef.current = next;
        setDraft(next);
      }}
    />
  );
}
