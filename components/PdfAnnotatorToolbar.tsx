'use client';

import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Highlighter,
  Layers3,
  LayoutDashboard,
  ListTree,
  Maximize2,
  Minimize2,
  Redo2,
  Scan,
  Search,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { HighlightColor } from '../core/domain/highlightColors.ts';
import type { PdfAnnotationRecord } from '../core/domain/records.ts';
import type { PdfOutlineNode } from '../core/pdf/geometry.ts';
import { countBookmarks } from '../core/pdf/outline.ts';
import type { PersistenceStatus } from '../core/pdf/viewerState.ts';
import { useBottomRightAnchorStyle } from '../shell/browser/useViewportAnchor.ts';
import { Badge, type BadgeTone } from './design-system/badge.ts';
import AcademicPaperToggle from './AcademicPaperToggle.tsx';
import AnnotationSidebar from './AnnotationSidebar.tsx';
import DocumentOutlineSidebar from './DocumentOutlineSidebar.tsx';
import styles from './PdfAnnotatorToolbar.module.css';

export type PdfOverlayPanel = 'closed' | 'toolbar' | 'annotations' | 'outline';

type PdfAnnotatorToolbarProps = {
  readonly panel: PdfOverlayPanel;
  readonly onPanelChange: (panel: PdfOverlayPanel) => void;
  readonly onOpenFind?: () => void;
  readonly documentTitle: string;
  readonly documentDetail: string;
  readonly originalUrl?: string;
  readonly isFullscreen?: boolean;
  readonly onToggleFullscreen?: () => void;
  readonly onBackToDashboard?: () => void;
  readonly currentPage: number;
  readonly totalPages: number;
  readonly zoom: number;
  readonly canJumpBack: boolean;
  readonly canJumpForward: boolean;
  readonly onJumpBack: () => void;
  readonly onJumpForward: () => void;
  readonly onPageChange: (page: number) => void;
  readonly onZoomIn: () => void;
  readonly onZoomOut: () => void;
  readonly onFitWidth: () => void;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onDownload: () => Promise<void>;
  readonly downloading: boolean;
  readonly persistenceStatus: PersistenceStatus;
  readonly annotations: readonly PdfAnnotationRecord[];
  readonly highlightColors: readonly HighlightColor[];
  readonly selectedAnnotationId: string | null;
  readonly onSelectAnnotation: (row: PdfAnnotationRecord) => void;
  readonly onLocateAnnotation: (row: PdfAnnotationRecord) => void;
  readonly onAnnotationColorChange: (row: PdfAnnotationRecord, color: string) => Promise<void>;
  readonly onAnnotationCommentChange: (row: PdfAnnotationRecord, comment: string) => Promise<void>;
  readonly onDeleteAnnotation: (row: PdfAnnotationRecord) => Promise<void>;
  readonly outline: PdfOutlineNode[];
  readonly outlineLoading: boolean;
  readonly outlineError: string;
  readonly onOutlineChange: (next: PdfOutlineNode[]) => void;
};

export function PdfAnnotatorToolbar({
  panel,
  onPanelChange,
  onOpenFind,
  documentTitle,
  documentDetail,
  originalUrl,
  isFullscreen = false,
  onToggleFullscreen,
  onBackToDashboard,
  currentPage,
  totalPages,
  zoom,
  canJumpBack,
  canJumpForward,
  onJumpBack,
  onJumpForward,
  onPageChange,
  onZoomIn,
  onZoomOut,
  onFitWidth,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onDownload,
  downloading,
  persistenceStatus,
  annotations,
  highlightColors,
  selectedAnnotationId,
  onSelectAnnotation,
  onLocateAnnotation,
  onAnnotationColorChange,
  onAnnotationCommentChange,
  onDeleteAnnotation,
  outline,
  outlineLoading,
  outlineError,
  onOutlineChange,
}: PdfAnnotatorToolbarProps) {
  const [editingPageDraft, setEditingPageDraft] = useState<string | null>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const anchorStyle = useBottomRightAnchorStyle(16);

  const menuOpen = panel === 'toolbar';
  const showTrigger = panel === 'closed' || panel === 'toolbar';
  const pageDraft = editingPageDraft ?? String(Math.max(1, currentPage || 1));
  const zoomPercent = Math.round((zoom || 1) * 100);
  const outlineCount = countBookmarks(outline);

  const goToDraftPage = () => {
    if (totalPages < 1) {
      setEditingPageDraft(null);
      return;
    }
    const pageNumber = Math.min(
      Math.max(Number.parseInt(pageDraft, 10) || 1, 1),
      Math.max(totalPages, 1),
    );
    onPageChange(pageNumber);
    setEditingPageDraft(null);
  };

  // Alt/Cmd + S toggles the floating toolbar menu, matching html-annotation-app.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.altKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        onPanelChange(panel === 'closed' ? 'toolbar' : 'closed');
        return;
      }
      if (event.key === 'Escape' && !event.defaultPrevented && panel !== 'closed') {
        event.preventDefault();
        onPanelChange('closed');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onPanelChange, panel]);

  // Close the drop-up menu when clicking outside its anchor.
  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (anchorRef.current && target && !anchorRef.current.contains(target)) {
        onPanelChange('closed');
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [menuOpen, onPanelChange]);

  const saveLabel = persistenceStatus === 'loading'
    ? 'Loading'
    : persistenceStatus === 'error'
      ? 'Sync failed'
      : persistenceStatus === 'syncing'
        ? 'Syncing'
        : persistenceStatus === 'queued'
          ? 'Changes pending'
          : 'Synced';
  const saveTone: BadgeTone = persistenceStatus === 'error'
    ? 'danger'
    : persistenceStatus === 'syncing'
      ? 'blue'
      : persistenceStatus === 'queued'
        ? 'warning'
        : persistenceStatus === 'synced'
          ? 'success'
          : 'neutral';

  return (
    <>
      <div
        ref={anchorRef}
        className={styles.anchor}
        style={anchorStyle}
      >
        {menuOpen && (
          <div
            role="menu"
            aria-label="PDF controls"
            className={styles.menu}
          >
            <div className={styles.menuHeader}>
              <div className={styles.menuStatusGroup}>
                <Badge tone={saveTone} size="small" dot title={saveLabel}>
                  {saveLabel}
                </Badge>
              </div>
              <div className={styles.headerActions} role="group" aria-label="Edit history">
                <button
                  type="button"
                  className={styles.headerMiniButton}
                  aria-label="Undo"
                  title="Undo (Ctrl/⌘ + Z)"
                  disabled={!canUndo}
                  onClick={onUndo}
                >
                  <Undo2 size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={styles.headerMiniButton}
                  aria-label="Redo"
                  title="Redo (Ctrl/⌘ + Shift + Z)"
                  disabled={!canRedo}
                  onClick={onRedo}
                >
                  <Redo2 size={14} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className={styles.controlsSection}>
              <div className={styles.controlRow}>
                <div className={styles.controlCluster} role="group" aria-label="Jump navigation">
                  <button
                    type="button"
                    className={styles.controlButton}
                    aria-label="Back to previous link or table of contents location"
                    title="Back"
                    disabled={!canJumpBack}
                    onClick={onJumpBack}
                  >
                    <ChevronLeft size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={styles.controlButton}
                    aria-label="Forward to next link or table of contents location"
                    title="Forward"
                    disabled={!canJumpForward}
                    onClick={onJumpForward}
                  >
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                </div>

                <label className={styles.pageControl}>
                  <span className="sr-only">Page number</span>
                  <span>Page</span>
                  <input
                    className={styles.pageInput}
                    value={pageDraft}
                    inputMode="numeric"
                    aria-label="Page number"
                    onChange={(event) => setEditingPageDraft(event.target.value.replace(/\D/g, ''))}
                    onBlur={goToDraftPage}
                    onFocus={(event) => event.currentTarget.select()}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') goToDraftPage();
                    }}
                  />
                  <span>of {Math.max(totalPages, 1)}</span>
                </label>
              </div>

              <div className={styles.controlRow}>
                <div className={styles.controlCluster} role="group" aria-label="Zoom controls">
                  <button
                    type="button"
                    className={styles.controlButton}
                    aria-label="Zoom out"
                    title="Zoom out"
                    disabled={totalPages < 1}
                    onClick={onZoomOut}
                  >
                    <ZoomOut size={15} aria-hidden="true" />
                  </button>
                  <span className={styles.zoomValue} aria-label={`Zoom ${zoomPercent}%`}>
                    {zoomPercent}%
                  </span>
                  <button
                    type="button"
                    className={styles.controlButton}
                    aria-label="Zoom in"
                    title="Zoom in"
                    disabled={totalPages < 1}
                    onClick={onZoomIn}
                  >
                    <ZoomIn size={15} aria-hidden="true" />
                  </button>
                </div>

                <button
                  type="button"
                  className={styles.fitButton}
                  aria-label="Fit page width"
                  title="Fit page width"
                  disabled={totalPages < 1}
                  onClick={onFitWidth}
                >
                  <Scan size={13} aria-hidden="true" />
                  <span>Fit width</span>
                </button>
              </div>
            </div>

            <div className={styles.menuList}>
              <button
                type="button"
                role="menuitem"
                className={styles.menuItem}
                aria-label="Open annotations"
                onClick={() => onPanelChange('annotations')}
              >
                <span className={`${styles.menuItemIcon} ${styles.menuItemIconActive}`} aria-hidden="true">
                  <Highlighter size={15} />
                </span>
                <span className={styles.menuItemLabel}>Annotations</span>
                <span className={styles.menuItemTrailing}>
                  <span
                    className={`${styles.menuCountPill} ${annotations.length === 0 ? styles.menuCountPillEmpty : ''}`}
                  >
                    {annotations.length}
                  </span>
                  <ChevronRight size={14} aria-hidden="true" />
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                className={styles.menuItem}
                aria-label="Open table of contents"
                onClick={() => onPanelChange('outline')}
              >
                <span
                  className={`${styles.menuItemIcon} ${outlineCount > 0 ? styles.menuItemIconActive : ''}`}
                  aria-hidden="true"
                >
                  <ListTree size={15} />
                </span>
                <span className={styles.menuItemLabel}>Table of contents</span>
                <span className={styles.menuItemTrailing}>
                  {!outlineLoading && (
                    <span
                      className={`${styles.menuCountPill} ${outlineCount === 0 ? styles.menuCountPillEmpty : ''}`}
                    >
                      {outlineCount}
                    </span>
                  )}
                  <ChevronRight size={14} aria-hidden="true" />
                </span>
              </button>

              {onOpenFind && (
                <button
                  type="button"
                  role="menuitem"
                  className={styles.menuItem}
                  aria-label="Find in document"
                  disabled={totalPages < 1}
                  onClick={() => onOpenFind()}
                >
                  <span className={styles.menuItemIcon} aria-hidden="true">
                    <Search size={15} />
                  </span>
                  <span className={styles.menuItemLabel}>Find in document</span>
                </button>
              )}

              <div className={styles.menuDivider} role="separator" />

              <button
                type="button"
                role="menuitem"
                className={styles.menuItem}
                aria-label="Download"
                disabled={totalPages < 1 || downloading}
                onClick={() => void onDownload()}
              >
                <span className={styles.menuItemIcon} aria-hidden="true">
                  <Download size={15} />
                </span>
                <span className={styles.menuItemLabel}>
                  {downloading ? 'Preparing PDF...' : 'Download PDF'}
                </span>
              </button>

              {onToggleFullscreen && (
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={isFullscreen}
                  className={styles.menuItem}
                  onClick={onToggleFullscreen}
                >
                  <span
                    className={`${styles.menuItemIcon} ${isFullscreen ? styles.menuItemIconActive : ''}`}
                    aria-hidden="true"
                  >
                    {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                  </span>
                  <span className={styles.menuItemLabel}>Fullscreen</span>
                  <span className={styles.menuItemTrailing} aria-hidden="true">
                    <span
                      className={`${styles.switchTrack} ${isFullscreen ? styles.switchTrackChecked : ''}`}
                    >
                      <span className={styles.switchThumb} />
                    </span>
                  </span>
                </button>
              )}

              <AcademicPaperToggle />

              {originalUrl && (
                <button
                  type="button"
                  role="menuitem"
                  className={styles.menuItem}
                  onClick={() => {
                    window.open(originalUrl, '_blank', 'noopener,noreferrer');
                    onPanelChange('closed');
                  }}
                >
                  <span className={styles.menuItemIcon} aria-hidden="true">
                    <ExternalLink size={15} />
                  </span>
                  <span className={styles.menuItemLabel}>Original PDF</span>
                </button>
              )}

              {onBackToDashboard && (
                <>
                  <div className={styles.menuDivider} role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.menuItem}
                    onClick={onBackToDashboard}
                  >
                    <span className={styles.menuItemIcon} aria-hidden="true">
                      <LayoutDashboard size={15} />
                    </span>
                    <span className={styles.menuItemLabel}>Back to dashboard</span>
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {showTrigger && (
          <button
            type="button"
            onClick={() => onPanelChange(menuOpen ? 'closed' : 'toolbar')}
            className={`${styles.trigger} ${menuOpen ? styles.triggerOpen : ''}`}
            aria-label={
              menuOpen
                ? 'Close annotator toolbar'
                : `Open annotator toolbar. ${annotations.length} annotations.`
            }
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            title="Annotator toolbar (Alt/⌘ + S)"
          >
            <span className={`${styles.triggerIcon} ${menuOpen ? styles.triggerIconOpen : ''}`}>
              {menuOpen ? <X size={20} aria-hidden="true" /> : <Layers3 size={21} aria-hidden="true" />}
            </span>
            {!menuOpen && annotations.length > 0 && (
              <span className={styles.triggerCount}>{annotations.length}</span>
            )}
          </button>
        )}
      </div>

      {panel === 'annotations' && (
        <AnnotationSidebar
          annotations={annotations}
          documentTitle={documentTitle}
          documentDetail={documentDetail}
          highlightColors={highlightColors}
          onClose={() => onPanelChange('closed')}
          onColorChange={onAnnotationColorChange}
          onCommentChange={onAnnotationCommentChange}
          onDelete={onDeleteAnnotation}
          onLocate={onLocateAnnotation}
          onSelect={onSelectAnnotation}
          selectedId={selectedAnnotationId}
        />
      )}

      {panel === 'outline' && (
        <DocumentOutlineSidebar
          outline={outline}
          documentTitle={documentTitle}
          documentDetail={documentDetail}
          loading={outlineLoading}
          error={outlineError}
          currentPage={currentPage}
          totalPages={totalPages}
          onClose={() => onPanelChange('closed')}
          onPageJump={onPageChange}
          onOutlineChange={onOutlineChange}
        />
      )}
    </>
  );
}

export default PdfAnnotatorToolbar;
