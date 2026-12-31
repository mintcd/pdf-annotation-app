import { MessageSquare, Trash2, X } from 'lucide-react';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { Badge } from './design-system/badge.ts';
import { Button } from './design-system/button.ts';
import { IconButton } from './design-system/icon-button.ts';
import { Panel, PanelBody, PanelFooter, PanelHeader } from './design-system/panel.ts';
import { AnnotationNoteEditor } from './AnnotationNoteEditor.tsx';
import {
  INITIAL_HIGHLIGHT_COLORS,
  type HighlightColor,
} from '../core/domain/highlightColors.ts';
import { sortAnnotationsForSidebar } from '../core/domain/library.ts';
import type { PdfAnnotationRecord } from '../core/domain/records.ts';

type AnnotationSidebarProps = {
  readonly annotations: readonly PdfAnnotationRecord[];
  readonly highlightColors: readonly HighlightColor[];
  readonly onClose: () => void;
  readonly onColorChange: (annotation: PdfAnnotationRecord, color: string) => Promise<void>;
  readonly onCommentChange: (annotation: PdfAnnotationRecord, comment: string) => Promise<void>;
  readonly onDelete: (annotation: PdfAnnotationRecord) => Promise<void>;
  readonly onSelect: (annotation: PdfAnnotationRecord) => void;
  readonly selectedId: string | null;
};

export default function AnnotationSidebar({
  annotations,
  highlightColors,
  onClose,
  onColorChange,
  onCommentChange,
  onDelete,
  onSelect,
  selectedId,
}: AnnotationSidebarProps) {
  const colorOptions = highlightColors.length > 0 ? highlightColors : INITIAL_HIGHLIGHT_COLORS;
  const sortedAnnotations = useMemo(() => sortAnnotationsForSidebar(annotations), [annotations]);

  return (
    <Panel as="aside" variant="glass" className="annotation-sidebar" aria-label="PDF annotations">
      <PanelHeader className="sidebar-header">
        <div>
          <strong>Annotations</strong>
          <Badge size="small">{annotations.length}</Badge>
        </div>
        <IconButton label="Close annotations" size="small" onClick={onClose}>
          <X aria-hidden="true" />
        </IconButton>
      </PanelHeader>

      <PanelBody className="annotation-panel-body">
        {sortedAnnotations.length === 0 ? (
          <div className="empty-state">
            <MessageSquare size={22} aria-hidden="true" />
            <p>No annotations yet.</p>
          </div>
        ) : (
          <div className="annotation-list">
            {sortedAnnotations.map((annotation) => {
              const selected = selectedId === annotation.id;

              return (
                <article
                  key={annotation.id}
                  className={`annotation-card ${selected ? 'is-selected' : ''}`}
                >
                  <button
                    className="annotation-summary"
                    type="button"
                    onClick={() => onSelect(annotation)}
                  >
                    <span
                      className="annotation-color"
                      style={{ '--annotation-color': annotation.color } as CSSProperties}
                      aria-hidden="true"
                    />
                    <span>
                      <strong>Page {annotation.pageIndex + 1}</strong>
                      <small>{annotation.text || 'Selected text'}</small>
                    </span>
                  </button>

                  {selected && (
                    <div className="annotation-editor">
                      <div className="color-swatches" role="radiogroup" aria-label="Annotation color">
                        {colorOptions.map((option) => {
                          const semantics = option.semantics.trim() || option.color;
                          return (
                            <button
                              key={option.color}
                              className="color-swatch"
                              type="button"
                              role="radio"
                              aria-checked={annotation.color === option.color}
                              aria-label={`${semantics} highlight (${option.color})`}
                              title={`${semantics} (${option.color})`}
                              style={{ '--swatch-color': option.color } as CSSProperties}
                              onClick={() => void onColorChange(annotation, option.color)}
                            />
                          );
                        })}
                      </div>

                      <AnnotationCommentEditor annotation={annotation} onCommentChange={onCommentChange} />

                      <Button
                        variant="danger"
                        size="small"
                        fullWidth
                        leadingIcon={<Trash2 aria-hidden="true" />}
                        onClick={() => void onDelete(annotation)}
                      >
                        Delete
                      </Button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </PanelBody>
      <PanelFooter className="sidebar-footer">
        Select a highlight to locate it on the page.
      </PanelFooter>
    </Panel>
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
