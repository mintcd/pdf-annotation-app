'use client';

import { Minimize2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDatabase, useLiveQuery, useSyncStatus } from '../lib/sync.ts';
import { FALLBACK_HIGHLIGHT_COLOR } from '../core/domain/highlightColors.ts';
import {
  annotationFromRow,
  type PdfAnnotationRecord,
  type PdfDocumentRecord,
} from '../core/domain/records.ts';
import type { PdfOutlineNode, PdfSelectionGeometry } from '../core/pdf/geometry.ts';
import type { PdfSource } from '../core/pdf/source.ts';
import {
  INITIAL_PAGE_HISTORY,
  INITIAL_UNDO_REDO_STATE,
  canStepPageHistory,
  derivePersistenceStatus,
  planHistoryReplay,
  pushUndoBatch,
  recordPageJump,
  stepPageHistory,
  type AnnotationChange,
  type PageHistory,
  type UndoRedoState,
} from '../core/pdf/viewerState.ts';
import { downloadPdfBytes } from '../shell/browser/download.ts';
import {
  createPdfViewerController,
  type PdfTextSelection,
  type PdfViewerController,
  type PdfViewState,
} from '../shell/pdf/pdfViewerController.ts';
import { useAuthSession } from '../shell/sync/AuthSyncProvider.tsx';
import {
  applyAnnotationChangesAtomically,
  createHighlightsAtomically,
  deleteAnnotation,
  ensurePdfDocument,
  readAnnotationById,
  syncTimestamp,
  updateAnnotation,
} from '../shell/sync/syncWrites.ts';
import { useHighlightColors } from '../shell/sync/useHighlightColors.ts';
import { useOnlineStatus } from '../shell/sync/useOnlineStatus.ts';
import AnnotationSidebar from './AnnotationSidebar.tsx';
import DocumentOutlineSidebar from './DocumentOutlineSidebar.tsx';
import SelectionPanel from './SelectionPanel.tsx';
import ViewerToolbar from './ViewerToolbar.tsx';

type PDFViewerProps = {
  readonly chromeVisible?: boolean;
  readonly source: PdfSource;
  readonly initialAnnotationId?: string;
  readonly onChromeToggle?: () => void;
};

export default function PDFViewer(props: PDFViewerProps) {
  const auth = useAuthSession();
  return <PdfWorkspace key={`${auth.session.streamId}:${props.source.documentKey}`} {...props} />;
}

function PdfWorkspace({
  chromeVisible = true,
  source,
  initialAnnotationId,
  onChromeToggle,
}: PDFViewerProps) {
  const db = useDatabase();
  const { ready, status, sync } = useSyncStatus();
  const isOnline = useOnlineStatus();
  const colors = useHighlightColors();

  const [documentRow, setDocumentRow] = useState<PdfDocumentRecord | null>(null);
  const [documentError, setDocumentError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [mutationError, setMutationError] = useState('');
  const [loading, setLoading] = useState(true);
  const [controller, setController] = useState<PdfViewerController | null>(null);
  const [view, setView] = useState<PdfViewState>({ currentPage: 1, totalPages: 0, zoom: 1 });
  const [selection, setSelection] = useState<PdfTextSelection | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(() => initialAnnotationId ?? null);
  const [highlightColor, setHighlightColor] = useState(FALLBACK_HIGHLIGHT_COLOR);
  const [panel, setPanel] = useState<'outline' | 'annotations' | null>(() =>
    initialAnnotationId ? 'annotations' : null,
  );
  const [outline, setOutline] = useState<PdfOutlineNode[]>([]);
  const [outlineLoading, setOutlineLoading] = useState(true);
  const [outlineError, setOutlineError] = useState('');
  const [outlineEdited, setOutlineEdited] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [writing, setWriting] = useState(false);
  const [historyState, setHistoryState] = useState({ canUndo: false, canRedo: false });
  const [pageHistory, setPageHistory] = useState<PageHistory>(INITIAL_PAGE_HISTORY);

  const viewportRef = useRef<HTMLDivElement>(null);
  const pagesRef = useRef<HTMLDivElement>(null);
  const undoRedoRef = useRef<UndoRedoState>(INITIAL_UNDO_REDO_STATE);
  const writeQueue = useRef<Promise<unknown>>(Promise.resolve());
  const initialSelectionHandled = useRef(false);
  const mounted = useRef(true);

  const activeDocumentId = documentRow?.id ?? source.documentKey;
  const annotationsQuery = useLiveQuery(
    (q) => q.from('Annotation').select().where('document', '=', activeDocumentId),
    { syncOnMount: true },
  );

  const annotationRows = useMemo(
    () => (documentRow ? annotationsQuery.rows.map(annotationFromRow) : []),
    [annotationsQuery.rows, documentRow],
  );
  const annotationRowsRef = useRef(annotationRows);
  useEffect(() => {
    annotationRowsRef.current = annotationRows;
  }, [annotationRows]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const triggerSync = useCallback(() => {
    void sync().catch((error) => console.error('PDF annotation sync failed', error));
  }, [sync]);

  useEffect(() => {
    if (!ready) return;
    let active = true;
    void ensurePdfDocument(db, source)
      .then(({ row, changed }) => {
        if (!active) return;
        setDocumentRow(row);
        setDocumentError('');
        if (changed) triggerSync();
      })
      .catch((error) => {
        if (active) {
          setDocumentError(error instanceof Error ? error.message : 'Document sync could not be opened.');
        }
      });
    return () => {
      active = false;
    };
  }, [db, ready, source, triggerSync]);

  const recordJump = useCallback((fromPage: number, toPage: number) => {
    setPageHistory((current) => recordPageJump(current, fromPage, toPage));
  }, []);

  useEffect(() => {
    const container = viewportRef.current;
    const viewerElement = pagesRef.current;
    if (!container || !viewerElement) return;
    const abort = new AbortController();
    setLoading(true);
    setLoadError('');
    void createPdfViewerController({
      container,
      viewerElement,
      source,
      signal: abort.signal,
      onState: setView,
      onSelection: setSelection,
      onSelectAnnotation: (id) => {
        setSelectedId(id);
        setPanel('annotations');
      },
      onOutline: (items) => {
        setOutline(items);
        setOutlineLoading(false);
      },
      onOutlineError: (message) => {
        setOutlineError(message);
        setOutlineLoading(false);
      },
      onNavigate: recordJump,
      onError: setLoadError,
    })
      .then((next) => {
        if (abort.signal.aborted) return;
        setController(next);
        setLoading(false);
      })
      .catch((error) => {
        if (abort.signal.aborted) return;
        setLoadError(error instanceof Error ? error.message : 'The PDF could not be opened.');
        setLoading(false);
        setOutlineLoading(false);
      });
    return () => {
      abort.abort();
    };
  }, [recordJump, source]);

  useEffect(() => {
    controller?.setHighlights(annotationRows, selectedId);
  }, [annotationRows, controller, selectedId]);

  useEffect(() => {
    if (!controller || !initialAnnotationId || initialSelectionHandled.current) return;
    const row = annotationRows.find((item) => item.id === initialAnnotationId);
    if (!row) return;
    initialSelectionHandled.current = true;
    controller.goToPage(row.pageIndex + 1);
  }, [annotationRows, controller, initialAnnotationId]);

  const activeHighlightColor = useMemo(
    () =>
      colors.data.length && !colors.data.some((option) => option.color === highlightColor)
        ? colors.data[0].color
        : highlightColor,
    [colors.data, highlightColor],
  );

  const persistenceStatus = derivePersistenceStatus({
    hasError: Boolean(documentError || mutationError || annotationsQuery.error),
    ready,
    hasDocumentRow: Boolean(documentRow),
    syncState: status.state,
    pendingCount: status.pendingCount,
    isOnline,
  });

  const syncHistoryFlags = (next: UndoRedoState) => {
    undoRedoRef.current = next;
    if (mounted.current) {
      setHistoryState({ canUndo: next.past.length > 0, canRedo: next.future.length > 0 });
    }
  };

  const enqueueWrite = (operation: () => Promise<void>) => {
    const pending = writeQueue.current.then(async () => {
      if (mounted.current) {
        setWriting(true);
        setMutationError('');
      }
      try {
        await operation();
      } catch (error) {
        if (mounted.current) {
          setMutationError(error instanceof Error ? error.message : 'The annotation could not be saved.');
        }
        throw error;
      } finally {
        if (mounted.current) setWriting(false);
      }
    });
    writeQueue.current = pending.catch(() => undefined);
    return pending;
  };

  const createHighlight = (input: {
    color: string;
    geometry: PdfSelectionGeometry[];
    text: string;
  }) =>
    enqueueWrite(async () => {
      if (!documentRow) throw new Error('Document sync is not ready yet.');
      const created = await createHighlightsAtomically(db, {
        documentId: documentRow.id,
        color: input.color,
        geometry: input.geometry,
        text: input.text,
      });
      const batch: AnnotationChange[] = created.map((after) => ({ before: null, after }));
      syncHistoryFlags(pushUndoBatch(undoRedoRef.current, batch));
      triggerSync();
    });

  const editAnnotation = (
    row: PdfAnnotationRecord,
    patch: { color?: string; comment?: string | null },
  ) =>
    enqueueWrite(async () => {
      const result = await updateAnnotation(db, row.id, patch);
      if (!result) return;
      syncHistoryFlags(pushUndoBatch(undoRedoRef.current, [result]));
      triggerSync();
    }).catch(() => undefined);

  const handleDeleteAnnotation = (row: PdfAnnotationRecord) =>
    enqueueWrite(async () => {
      const before = await deleteAnnotation(db, row.id);
      if (!before) return;
      syncHistoryFlags(pushUndoBatch(undoRedoRef.current, [{ before, after: null }]));
      if (mounted.current) setSelectedId((id) => (id === row.id ? null : id));
      triggerSync();
    }).catch(() => undefined);

  const navigateHistory = (redo: boolean) => {
    void enqueueWrite(async () => {
      if (!documentRow) return;
      const origin = redo ? undoRedoRef.current.future : undoRedoRef.current.past;
      const batch = origin.at(-1);
      if (!batch) return;

      const currentById = new Map<string, PdfAnnotationRecord | undefined>();
      await Promise.all(
        batch.map(async ({ before, after }) => {
          const target = after ?? before;
          if (!target) return;
          currentById.set(target.id, await readAnnotationById(db, target.id));
        }),
      );

      const now = syncTimestamp();
      const plan = planHistoryReplay({
        state: undoRedoRef.current,
        redo,
        currentById,
        now,
      });
      if (plan.kind === 'empty') return;
      if (plan.kind === 'conflict') {
        syncHistoryFlags(plan.clearedState);
        throw new Error(plan.message);
      }

      await applyAnnotationChangesAtomically(db, documentRow.id, plan.changesToWrite, now);
      syncHistoryFlags(plan.nextState);
      triggerSync();
    }).catch(() => undefined);
  };

  const goToPage = (page: number) => {
    if (!controller) return;
    const target = Math.min(view.totalPages, Math.max(1, Math.trunc(page)));
    recordJump(controller.viewer.currentPageNumber, target);
    controller.goToPage(target);
  };

  const navigateJumpHistory = (direction: -1 | 1) => {
    if (!controller) return;
    const { next, targetPage } = stepPageHistory(pageHistory, direction);
    if (targetPage === null) return;
    setPageHistory(next);
    controller.goToPage(targetPage);
  };

  const download = async () => {
    if (!controller || downloading) return;
    setDownloading(true);
    setMutationError('');
    try {
      await writeQueue.current;
      const { exportAnnotatedPdf } = await import('../core/pdf/export.ts');
      const data = await exportAnnotatedPdf(
        await controller.getData(),
        annotationRowsRef.current,
        outlineEdited ? outline : undefined,
      );
      downloadPdfBytes(data, source.name);
    } catch (error) {
      setMutationError(error instanceof Error ? error.message : 'The PDF could not be downloaded.');
    } finally {
      if (mounted.current) setDownloading(false);
    }
  };

  const togglePanel = (mode: 'outline' | 'annotations') =>
    setPanel((current) => (current === mode ? null : mode));

  const { canJumpBack, canJumpForward } = canStepPageHistory(pageHistory);

  return (
    <section className="viewer-shell">
      <div className={`viewer-workspace${panel ? ' has-sidebar' : ''}`}>
        <div className="viewer-main">
          <ViewerToolbar
            currentPage={view.currentPage}
            totalPages={view.totalPages}
            zoom={view.zoom}
            annotationCount={annotationRows.length}
            annotationsOpen={panel === 'annotations'}
            outlineOpen={panel === 'outline'}
            canJumpBack={canJumpBack}
            canJumpForward={canJumpForward}
            onJumpBack={() => navigateJumpHistory(-1)}
            onJumpForward={() => navigateJumpHistory(1)}
            onPageChange={goToPage}
            onZoomIn={() => controller?.zoomIn()}
            onZoomOut={() => controller?.zoomOut()}
            onFitWidth={() => controller?.fitWidth()}
            onUndo={() => navigateHistory(false)}
            onRedo={() => navigateHistory(true)}
            canUndo={!writing && historyState.canUndo}
            canRedo={!writing && historyState.canRedo}
            onDownload={download}
            downloading={downloading || loading || !controller || !documentRow || !ready}
            onChromeToggle={onChromeToggle}
            onAnnotationsToggle={() => togglePanel('annotations')}
            onOutlineToggle={() => togglePanel('outline')}
            persistenceStatus={persistenceStatus}
          />
          {(loadError || documentError || mutationError) && (
            <div className="viewer-inline-error" role="alert">
              {loadError || documentError || mutationError}
            </div>
          )}
          <div className="pdf-viewport-frame">
            <div
              ref={viewportRef}
              className="pdfjs-viewport"
              tabIndex={0}
              aria-label="PDF document"
              aria-busy={loading}
            >
              <div ref={pagesRef} className="pdfViewer" />
            </div>
            {loading && <div className="pdfjs-loading" role="status">Opening PDF...</div>}
            <SelectionPanel
              color={activeHighlightColor}
              selection={selection}
              highlightColors={colors.data}
              onCreateHighlight={createHighlight}
              onColorChange={setHighlightColor}
              onSelectionClear={() => controller?.clearSelection()}
            />
          </div>
          {!chromeVisible && onChromeToggle && (
            <button
              className="viewer-fullscreen-exit"
              type="button"
              aria-label="Exit fullscreen"
              title="Exit fullscreen"
              onClick={onChromeToggle}
            >
              <Minimize2 size={20} aria-hidden="true" />
            </button>
          )}
        </div>
        {panel && (
          <button
            className="annotation-backdrop"
            type="button"
            aria-label="Close side panel"
            onClick={() => setPanel(null)}
          />
        )}
        {panel === 'annotations' && (
          <AnnotationSidebar
            annotations={annotationRows}
            highlightColors={colors.data}
            onClose={() => setPanel(null)}
            onColorChange={(row, color) => editAnnotation(row, { color })}
            onCommentChange={(row, comment) => editAnnotation(row, { comment: comment.trim() || null })}
            onDelete={handleDeleteAnnotation}
            onSelect={(row) => {
              setSelectedId(row.id);
              goToPage(row.pageIndex + 1);
            }}
            selectedId={selectedId}
          />
        )}
        {panel === 'outline' && (
          <DocumentOutlineSidebar
            outline={outline}
            loading={outlineLoading}
            error={outlineError}
            currentPage={view.currentPage}
            totalPages={view.totalPages}
            onClose={() => setPanel(null)}
            onPageJump={goToPage}
            onOutlineChange={(items) => {
              setOutline(items);
              setOutlineEdited(true);
            }}
          />
        )}
      </div>
    </section>
  );
}
