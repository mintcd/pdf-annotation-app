'use client';

import {
  ArrowLeft,
  Check,
  Clock3,
  Edit2,
  ExternalLink,
  FileSearch,
  FileText,
  Highlighter,
  MessageSquare,
  Trash2,
  X,
} from 'lucide-react';
import type { CSSProperties, FormEvent } from 'react';
import { Badge } from '../design-system/badge.ts';
import { Button } from '../design-system/button.ts';
import { Card } from '../design-system/card.ts';
import { IconButton } from '../design-system/icon-button.ts';
import { AnnotationNoteEditor } from '../AnnotationNoteEditor.tsx';
import {
  documentRemoteUrl,
  formatUpdatedAt,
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
                      <IconButton
                        className="dashboard-title-action"
                        label="Save PDF title"
                        title="Save title"
                        type="submit"
                        disabled={savingTitle}
                      >
                        <Check aria-hidden="true" />
                      </IconButton>
                      <IconButton
                        className="dashboard-title-action"
                        label="Cancel title edit"
                        title="Cancel"
                        disabled={savingTitle}
                        onClick={onCancelTitleEdit}
                      >
                        <X aria-hidden="true" />
                      </IconButton>
                    </form>
                  ) : (
                    <>
                      <h1 className="dashboard-hero-title">{document.title}</h1>
                      <IconButton
                        className="dashboard-title-edit-button"
                        label={`Edit title for ${document.title}`}
                        title="Edit title"
                        size="small"
                        onClick={onTitleEdit}
                      >
                        <Edit2 aria-hidden="true" />
                      </IconButton>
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
                  <Highlighter aria-hidden="true" />
                  {document.annotations.length} highlight{document.annotations.length === 1 ? '' : 's'}
                </span>
                <span className="dashboard-meta-chip">
                  <Clock3 aria-hidden="true" />
                  Updated {formatUpdatedAt(document.updatedAt)}
                </span>
              </div>
            </div>

            <div className="dashboard-hero-actions">
              <Button
                variant="primary"
                disabled={!url}
                trailingIcon={<ExternalLink aria-hidden="true" />}
                onClick={() => onOpenDocument()}
              >
                Open PDF
              </Button>
              <Button
                variant="danger"
                loading={deleting}
                leadingIcon={<Trash2 aria-hidden="true" />}
                onClick={onDeleteDocument}
              >
                Delete
              </Button>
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
            <Card className="dashboard-empty-annotations" variant="subtle">
              <FileSearch aria-hidden="true" />
              <h3>No highlights yet</h3>
              <p>Open this PDF and select text to create the first annotation.</p>
            </Card>
          ) : (
            <div className="dashboard-detail-annotation-list">
              {document.annotations.map((annotation) => (
                <AnnotationDetailCard
                  key={annotation.id}
                  annotation={annotation}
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
    <article className="dashboard-detail-annotation-card">
      <div className="dashboard-annotation-topline">
        <Badge tone="blue" size="small">Page {annotation.pageIndex + 1}</Badge>
        <span
          className="dashboard-highlight-color"
          style={{ '--highlight-color': annotation.color } as CSSProperties}
          aria-label={`Highlight color ${annotation.color}`}
        />
      </div>

      <blockquote>{annotation.text || 'Selected text'}</blockquote>

      {editingComment ? (
        <form
          className="dashboard-comment-edit-form"
          onSubmit={(event) => {
            event.preventDefault();
            onSaveComment();
          }}
        >
          <AnnotationNoteEditor
            value={editingComment.comment}
            label={`Note for page ${annotation.pageIndex + 1}`}
            placeholder="Add a note"
            disabled={saving}
            autoFocus
            onChange={onUpdateDraftComment}
            onEscape={onCancelCommentEdit}
          />
          <div className="dashboard-comment-actions">
            <Button
              type="button"
              variant="secondary"
              size="small"
              disabled={saving}
              leadingIcon={<X aria-hidden="true" />}
              onClick={onCancelCommentEdit}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="small"
              loading={saving}
              leadingIcon={<Check aria-hidden="true" />}
            >
              Save note
            </Button>
          </div>
        </form>
      ) : annotation.comment ? (
        <AnnotationNoteEditor
          className="dashboard-annotation-comment"
          value={annotation.comment}
          editing={false}
          label={`Note for page ${annotation.pageIndex + 1}`}
          onChange={() => undefined}
          onStartEditing={onStartCommentEdit}
        />
      ) : null}

      <div className="dashboard-annotation-actions">
        <button
          type="button"
          className="dashboard-inline-action"
          disabled={disabled}
          onClick={onOpen}
        >
          <ExternalLink aria-hidden="true" />
          Open highlight
        </button>
        <button
          type="button"
          className="dashboard-inline-action"
          onClick={onStartCommentEdit}
        >
          <MessageSquare aria-hidden="true" />
          {annotation.comment ? 'Edit note' : 'Add note'}
        </button>
        <button
          type="button"
          className="dashboard-inline-action dashboard-inline-action-danger"
          disabled={saving}
          onClick={onDelete}
        >
          <Trash2 aria-hidden="true" />
          Delete
        </button>
      </div>
    </article>
  );
}
