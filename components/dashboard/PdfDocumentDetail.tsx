'use client';

import {
  ArrowLeft,
  Check,
  Clock3,
  Edit2,
  ExternalLink,
  FileText,
  Highlighter,
  Layers3,
  MessageSquare,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import type { FormEvent } from 'react';
import { Button } from '../design-system/button.ts';
import { AnnotationNoteEditor } from '../AnnotationNoteEditor.tsx';
import {
  highlightColorSemantics,
  type HighlightColor,
} from '../../core/domain/highlightColors.ts';
import {
  documentRemoteUrl,
  formatUpdatedAt,
  highlightTint,
  type DocumentSummary,
} from '../../core/domain/library.ts';
import type { PdfAnnotationRecord } from '../../core/domain/records.ts';

export type EditingCommentState = {
  readonly documentId: string;
  readonly annotationId: string;
  readonly comment: string;
};

export function PdfDocumentDetail({
  document,
  highlightColors,
  deleting,
  editingComment,
  editingTitle,
  draftTitle,
  savingAnnotationId,
  savingTitle,
  onBack,
  onCancelCommentEdit,
  onCancelTitleEdit,
  onDeleteAnnotation,
  onDeleteDocument,
  onDraftTitleChange,
  onOpenDocument,
  onSaveComment,
  onSaveTitle,
  onStartCommentEdit,
  onTitleEdit,
  onUpdateDraftComment,
}: {
  readonly document: DocumentSummary;
  readonly highlightColors: readonly HighlightColor[];
  readonly deleting: boolean;
  readonly editingComment: EditingCommentState | null;
  readonly editingTitle: boolean;
  readonly draftTitle: string;
  readonly savingAnnotationId: string | null;
  readonly savingTitle: boolean;
  readonly onBack: () => void;
  readonly onCancelCommentEdit: () => void;
  readonly onCancelTitleEdit: () => void;
  readonly onDeleteAnnotation: (annotation: PdfAnnotationRecord) => void;
  readonly onDeleteDocument: () => void;
  readonly onDraftTitleChange: (value: string) => void;
  readonly onOpenDocument: (annotationId?: string) => void;
  readonly onSaveComment: () => void;
  readonly onSaveTitle: (event: FormEvent<HTMLFormElement>) => void;
  readonly onStartCommentEdit: (annotation: PdfAnnotationRecord) => void;
  readonly onTitleEdit: () => void;
  readonly onUpdateDraftComment: (comment: string) => void;
}) {
  const url = documentRemoteUrl(document);

  return (
    <>
      <header className="dashboard-page-hero">
        <div className="dashboard-page-hero-inner">
          <button type="button" className="dashboard-detail-back" onClick={onBack}>
            <ArrowLeft aria-hidden="true" />
            All PDFs
          </button>

          <div className="dashboard-hero-layout">
            <div className="dashboard-hero-copy">
              <div className="dashboard-hero-title-row">
                <span className="dashboard-hero-logo dashboard-hero-logo-fallback" aria-hidden="true">
                  <FileText />
                </span>
                <div className="dashboard-hero-title-wrap">
                  {editingTitle ? (
                    <form className="dashboard-title-edit-form" onSubmit={onSaveTitle}>
                      <input
                        className="dashboard-input dashboard-title-input"
                        value={draftTitle}
                        onChange={(event) => onDraftTitleChange(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Escape') {
                            event.preventDefault();
                            onCancelTitleEdit();
                          }
                        }}
                        aria-label="PDF title"
                        disabled={savingTitle}
                        autoFocus
                      />
                      <button
                        type="submit"
                        className="dashboard-title-action"
                        aria-label="Save PDF title"
                        title="Save title"
                        disabled={savingTitle}
                      >
                        <Check aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="dashboard-title-action"
                        onClick={onCancelTitleEdit}
                        aria-label="Cancel title edit"
                        title="Cancel"
                        disabled={savingTitle}
                      >
                        <X aria-hidden="true" />
                      </button>
                    </form>
                  ) : (
                    <>
                      <h1 className="dashboard-hero-title">{document.title}</h1>
                      <button
                        type="button"
                        className="dashboard-icon-button dashboard-title-edit-button"
                        onClick={onTitleEdit}
                        aria-label={`Edit title for ${document.title}`}
                        title="Edit title"
                      >
                        <Edit2 aria-hidden="true" />
                      </button>
                    </>
                  )}
                </div>
              </div>
              {url ? (
                <a
                  className="dashboard-hero-url"
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  title={url}
                >
                  <span>{url}</span>
                </a>
              ) : (
                <p className="dashboard-hero-url" title={document.fileName}>
                  <span>{document.fileName}</span>
                </p>
              )}
              <div className="dashboard-meta-row">
                <span className="dashboard-meta-chip">
                  <Layers3 aria-hidden="true" />
                  {document.annotations.length} annotation{document.annotations.length === 1 ? '' : 's'}
                </span>
                <span className="dashboard-meta-chip">
                  <Clock3 aria-hidden="true" />
                  Updated {formatUpdatedAt(document.updatedAt)}
                </span>
              </div>
            </div>

            <div className="dashboard-hero-actions">
              <button
                type="button"
                className="dashboard-button dashboard-button-primary"
                disabled={!url}
                onClick={() => onOpenDocument()}
              >
                Open annotator
                <ExternalLink aria-hidden="true" />
              </button>
              <button
                type="button"
                className="dashboard-button dashboard-button-danger"
                onClick={onDeleteDocument}
                disabled={deleting}
              >
                <Trash2 aria-hidden="true" />
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      </header>

      <div className="dashboard-content">
        <div className="dashboard-content-inner">
          <div className="dashboard-content-heading">
            <div>
              <h2 className="dashboard-content-title">Highlights & notes</h2>
              <p className="dashboard-content-description">Everything captured in this PDF.</p>
            </div>
            <span className="dashboard-result-count">{document.annotations.length}</span>
          </div>

          {document.annotations.length === 0 ? (
            <div className="dashboard-empty-annotations" role="status">
              <span className="dashboard-empty-annotations-icon" aria-hidden="true">
                <Highlighter size={18} />
              </span>
              <h3>No highlights yet</h3>
              <p>Open this PDF and select text to capture your first annotation.</p>
            </div>
          ) : (
            <div className="dashboard-detail-annotation-list" role="list">
              {document.annotations.map((annotation) => (
                <AnnotationDetailCard
                  key={annotation.id}
                  annotation={annotation}
                  semantics={highlightColorSemantics(highlightColors, annotation.color)}
                  disabled={!url}
                  editingComment={
                    editingComment?.documentId === document.id
                    && editingComment.annotationId === annotation.id
                      ? editingComment
                      : null
                  }
                  saving={savingAnnotationId === annotation.id}
                  onCancelCommentEdit={onCancelCommentEdit}
                  onDelete={() => onDeleteAnnotation(annotation)}
                  onOpen={() => onOpenDocument(annotation.id)}
                  onSaveComment={onSaveComment}
                  onStartCommentEdit={() => onStartCommentEdit(annotation)}
                  onUpdateDraftComment={onUpdateDraftComment}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function AnnotationDetailCard({
  annotation,
  semantics,
  disabled,
  editingComment,
  saving,
  onCancelCommentEdit,
  onDelete,
  onOpen,
  onSaveComment,
  onStartCommentEdit,
  onUpdateDraftComment,
}: {
  readonly annotation: PdfAnnotationRecord;
  readonly semantics: string;
  readonly disabled: boolean;
  readonly editingComment: EditingCommentState | null;
  readonly saving: boolean;
  readonly onCancelCommentEdit: () => void;
  readonly onDelete: () => void;
  readonly onOpen: () => void;
  readonly onSaveComment: () => void;
  readonly onStartCommentEdit: () => void;
  readonly onUpdateDraftComment: (comment: string) => void;
}) {
  return (
    <article className="dashboard-detail-annotation-card" role="listitem">
      <div className="dashboard-card-header">
        <span
          className="dashboard-card-marker"
          style={{
            background: annotation.color,
            boxShadow: `0 0 0 3px ${highlightTint(annotation.color, 0.2)}`,
          }}
          aria-hidden="true"
        />
        <span className="dashboard-card-eyebrow">
          Page {annotation.pageIndex + 1} · {semantics}
        </span>
      </div>

      <blockquote
        className="dashboard-card-quote"
        style={{
          borderLeftColor: annotation.color,
          background: `linear-gradient(90deg, ${highlightTint(annotation.color, 0.18)}, ${highlightTint(annotation.color, 0.07)})`,
        }}
      >
        {annotation.text || 'Selected text'}
      </blockquote>

      {editingComment ? (
        <form
          className="dashboard-comment-edit-form"
          onSubmit={(event) => {
            event.preventDefault();
            onSaveComment();
          }}
        >
          <span className="dashboard-comment-editor-label">Note</span>
          <AnnotationNoteEditor
            value={editingComment.comment}
            label={`Note for page ${annotation.pageIndex + 1}`}
            placeholder="Add context, a question, or a reminder..."
            disabled={saving}
            autoFocus
            onChange={onUpdateDraftComment}
            onEscape={onCancelCommentEdit}
          />
          <div className="dashboard-comment-footer">
            <span className="dashboard-comment-hint">Esc to cancel</span>
            <div className="dashboard-comment-actions">
              <Button
                type="button"
                variant="ghost"
                size="small"
                disabled={saving}
                leadingIcon={<X size={12} aria-hidden="true" />}
                onClick={onCancelCommentEdit}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="small"
                loading={saving}
                leadingIcon={<Save size={12} aria-hidden="true" />}
              >
                Save note
              </Button>
            </div>
          </div>
        </form>
      ) : annotation.comment ? (
        <div className="dashboard-card-comment-section">
          <span className="dashboard-card-comment-icon" aria-hidden="true">
            <MessageSquare size={12} />
          </span>
          <AnnotationNoteEditor
            className="dashboard-card-comment-text"
            value={annotation.comment}
            editing={false}
            label={`Note for page ${annotation.pageIndex + 1}`}
            onChange={() => undefined}
            onStartEditing={onStartCommentEdit}
          />
        </div>
      ) : null}

      {!editingComment && (
        <div className="dashboard-annotation-actions">
          <Button
            size="small"
            variant="ghost"
            disabled={disabled}
            leadingIcon={<ExternalLink size={12} aria-hidden="true" />}
            onClick={onOpen}
          >
            Open highlight
          </Button>
          <Button
            size="small"
            variant="ghost"
            leadingIcon={<Edit2 size={12} aria-hidden="true" />}
            onClick={onStartCommentEdit}
          >
            {annotation.comment ? 'Edit note' : 'Add note'}
          </Button>
          <Button
            size="small"
            variant="danger"
            disabled={saving}
            leadingIcon={<Trash2 size={12} aria-hidden="true" />}
            onClick={onDelete}
          >
            Delete
          </Button>
        </div>
      )}
    </article>
  );
}
