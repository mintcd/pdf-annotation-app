'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDatabase, useLiveQuery, useSyncStatus } from '../lib/sync.ts';
import { FALLBACK_HIGHLIGHT_COLOR } from '../core/domain/highlightColors.ts';
import {
  annotationFromRow,
  type PdfAnnotationRecord,
  type PdfDocumentRecord,
} from '../core/domain/records.ts';
import {
  INITIAL_PDF_FIND_SNAPSHOT,
  extractInitialFindQuery,
  resolveFindShortcut,
  type PdfFindSnapshot,
} from '../core/pdf/find.ts';
import type { PdfOutlineNode, PdfSelectionGeometry } from '../core/pdf/geometry.ts';
import { resolvePageArrowNavigation } from '../core/pdf/keyboardNavigation.ts';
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
import {
  DEFAULT_PDF_PLUGINS,
  PdfPluginProvider,
  type InternalLinkInterceptor,
  type PdfPluginHostContext,
} from '../shell/plugins/index.ts';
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
import AcademicPaperDialog from './AcademicPaperDialog.tsx';
import MobileScrollScrubber from './MobileScrollScrubber.tsx';
import PdfAnnotatorToolbar, { type PdfOverlayPanel } from './PdfAnnotatorToolbar.tsx';
import PdfFindBar from './PdfFindBar.tsx';
import SelectionPanel from './SelectionPanel.tsx';

type PDFViewerProps = {
  readonly source: PdfSource;
  readonly documentTitle?: string;
  readonly initialAnnotationId?: string;
  readonly isFullscreen?: boolean;
  readonly onToggleFullscreen?: () => void;
  readonly onBackToDashboard?: () => void;
};

function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function isArrowNavigationBlockedTarget(target: EventTarget | null): boolean {
  if (isEditableEventTarget(target)) return true;
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(
    target.closest('[role="radiogroup"], [role="slider"], [role="menu"], [role="listbox"], [role="tablist"], [role="dialog"]'),
  );
}

export default function PDFViewer(props: PDFViewerProps) {
  const auth = useAuthSession();
  return <PdfWorkspace key={`${auth.session.streamId}:${props.source.documentKey}`} {...props} />;
}

function PdfWorkspace({
  source,
  documentTitle: documentTitleProp,
  initialAnnotationId,
  isFullscreen = false,
  onToggleFullscreen,
  onBackToDashboard,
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
  const [panel, setPanel] = useState<PdfOverlayPanel>(() =>
    initialAnnotationId ? 'annotations' : 'closed',
  );
  const [outline, setOutline] = useState<PdfOutlineNode[]>([]);
  const [outlineLoading, setOutlineLoading] = useState(true);
  const [outlineError, setOutlineError] = useState('');
  const [outlineEdited, setOutlineEdited] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [writing, setWriting] = useState(false);
  const [historyState, setHistoryState] = useState({ canUndo: false, canRedo: false });
  const [pageHistory, setPageHistory] = useState<PageHistory>(INITIAL_PAGE_HISTORY);
  const [findOpen, setFindOpen] = useState(false);
  const [findFocusNonce, setFindFocusNonce] = useState(0);
  const [findQuery, setFindQuery] = useState('');
  const [findCaseSensitive, setFindCaseSensitive] = useState(false);
  const [findEntireWord, setFindEntireWord] = useState(false);
  const [findSnapshot, setFindSnapshot] = useState<PdfFindSnapshot>(INITIAL_PDF_FIND_SNAPSHOT);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [viewportElement, setViewportElement] = useState<HTMLDivElement | null>(null);
  const [mobileScrubberEnabled, setMobileScrubberEnabled] = useState(false);
  const pagesRef = useRef<HTMLDivElement | null>(null);
  const [viewerElement, setViewerElement] = useState<HTMLDivElement | null>(null);
  const internalLinkInterceptorRef = useRef<InternalLinkInterceptor | null>(null);
  const undoRedoRef = useRef<UndoRedoState>(INITIAL_UNDO_REDO_STATE);
  const writeQueue = useRef<Promise<unknown>>(Promise.resolve());
  const initialSelectionHandled = useRef(false);
  const mounted = useRef(true);

  const attachViewportRef = useCallback((node: HTMLDivElement | null) => {
    viewportRef.current = node;
    setViewportElement(node);
  }, []);

  const attachPagesRef = useCallback((node: HTMLDivElement | null) => {
    pagesRef.current = node;
    setViewerElement(node);
  }, []);

  const registerInternalLinkInterceptor = useCallback(
    (interceptor: InternalLinkInterceptor | null) => {
      internalLinkInterceptorRef.current = interceptor;
    },
    [],
  );

  const openPdfInAnnotator = useCallback((pdfUrl: string) => {
    window.open(`/?url=${encodeURIComponent(pdfUrl)}`, '_blank', 'noopener,noreferrer');
  }, []);

  const openExternal = useCallback((url: string) => {
    window.open(url, '_blank', 'noopener,noreferrer');
  }, []);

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
      onInternalLink: (destination, proceed) =>
        internalLinkInterceptorRef.current
          ? internalLinkInterceptorRef.current(destination, proceed)
          : Promise.resolve(false),
      onFindState: setFindSnapshot,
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

  const syncHistoryFlags = useCallback((next: UndoRedoState) => {
    undoRedoRef.current = next;
    if (mounted.current) {
      setHistoryState({ canUndo: next.past.length > 0, canRedo: next.future.length > 0 });
    }
  }, []);

  const enqueueWrite = useCallback((operation: () => Promise<void>) => {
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
  }, []);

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

  const navigateHistory = useCallback((redo: boolean) => {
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
  }, [db, documentRow, enqueueWrite, syncHistoryFlags, triggerSync]);

  // Support Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z when not typing in an input or note editor.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (isEditableEventTarget(event.target)) return;
      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey && !writing && historyState.canUndo) {
        event.preventDefault();
        navigateHistory(false);
      } else if (((key === 'z' && event.shiftKey) || key === 'y') && !writing && historyState.canRedo) {
        event.preventDefault();
        navigateHistory(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [historyState.canRedo, historyState.canUndo, navigateHistory, writing]);

  const handleOpenFind = useCallback(() => {
    const selectedText = extractInitialFindQuery(window.getSelection()?.toString() ?? '');
    const nextQuery = selectedText || findQuery;
    setPanel('closed');
    setFindOpen(true);
    setFindFocusNonce((nonce) => nonce + 1);
    if (selectedText && selectedText !== findQuery) {
      setFindQuery(selectedText);
    }
    if (controller && nextQuery.trim()) {
      controller.find({
        query: nextQuery,
        type: '',
        caseSensitive: findCaseSensitive,
        entireWord: findEntireWord,
      });
    }
  }, [controller, findCaseSensitive, findEntireWord, findQuery]);

  const handleCloseFind = useCallback(() => {
    setFindOpen(false);
    controller?.clearFind();
  }, [controller]);

  const handleFindQueryChange = useCallback(
    (nextQuery: string) => {
      setFindQuery(nextQuery);
      controller?.find({
        query: nextQuery,
        type: '',
        caseSensitive: findCaseSensitive,
        entireWord: findEntireWord,
      });
    },
    [controller, findCaseSensitive, findEntireWord],
  );

  const handleFindStep = useCallback(
    (findPrevious: boolean) => {
      if (!controller || !findQuery.trim()) return;
      controller.find({
        query: findQuery,
        type: 'again',
        findPrevious,
        caseSensitive: findCaseSensitive,
        entireWord: findEntireWord,
      });
    },
    [controller, findCaseSensitive, findEntireWord, findQuery],
  );

  const handleToggleFindCaseSensitive = useCallback(() => {
    const next = !findCaseSensitive;
    setFindCaseSensitive(next);
    if (controller && findQuery.trim()) {
      controller.find({
        query: findQuery,
        type: 'casesensitivitychange',
        caseSensitive: next,
        entireWord: findEntireWord,
      });
    }
  }, [controller, findCaseSensitive, findEntireWord, findQuery]);

  const handleToggleFindEntireWord = useCallback(() => {
    const next = !findEntireWord;
    setFindEntireWord(next);
    if (controller && findQuery.trim()) {
      controller.find({
        query: findQuery,
        type: 'entirewordchange',
        caseSensitive: findCaseSensitive,
        entireWord: next,
      });
    }
  }, [controller, findCaseSensitive, findEntireWord, findQuery]);

  // Intercept Ctrl/Cmd+F, Ctrl/Cmd+G, and F3 for custom PDF find that preserves text styling.
  useEffect(() => {
    if (!controller) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const action = resolveFindShortcut({
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        isFindOpen: findOpen,
      });
      if (!action) return;
      event.preventDefault();
      if (action === 'open') {
        handleOpenFind();
      } else {
        handleFindStep(action === 'previous');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [controller, findOpen, handleFindStep, handleOpenFind]);

  // Support desktop Left/Right arrow keys for previous/next page navigation.
  useEffect(() => {
    if (!controller) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      const activeSelection = window.getSelection();
      const hasTextSelection = Boolean(
        activeSelection && !activeSelection.isCollapsed && activeSelection.toString().trim().length > 0,
      );
      const hasOpenOverlay =
        panel !== 'closed' || Boolean(document.querySelector('[role="dialog"], [role="menu"]'));
      const decision = resolvePageArrowNavigation({
        key: event.key,
        altKey: event.altKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        defaultPrevented: event.defaultPrevented,
        isEditableTarget: isArrowNavigationBlockedTarget(event.target),
        hasOpenOverlay,
        hasTextSelection,
        currentPage: controller.viewer.currentPageNumber,
        totalPages: controller.viewer.pagesCount,
      });
      if (decision.kind !== 'navigate') return;
      event.preventDefault();
      controller.setPage(decision.targetPage);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [controller, panel]);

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

  const { canJumpBack, canJumpForward } = canStepPageHistory(pageHistory);
  const resolvedTitle = documentTitleProp ?? documentRow?.title ?? source.name;
  const documentDetail = useMemo(() => {
    if (source.kind !== 'remote') return source.name;
    try {
      const parsed = new URL(source.originalUrl);
      const hostname = parsed.hostname.replace(/^www\./, '');
      return `${hostname}${parsed.pathname === '/' ? '' : parsed.pathname}`;
    } catch {
      return source.originalUrl;
    }
  }, [source]);

  const handleScrubStateChange = useCallback(
    (active: boolean) => {
      controller?.setScrubbing(active);
    },
    [controller],
  );

  const handleScrubScrollTo = useCallback((scrollTop: number) => {
    if (viewportRef.current) {
      viewportRef.current.scrollTop = scrollTop;
    }
  }, []);

  const pluginHost = useMemo<PdfPluginHostContext>(
    () => ({
      pdfDocument: controller?.document ?? null,
      viewerElement,
      ready: !loading && Boolean(controller),
      registerInternalLinkInterceptor,
      openPdfInAnnotator,
      openExternal,
    }),
    [
      controller,
      loading,
      openExternal,
      openPdfInAnnotator,
      registerInternalLinkInterceptor,
      viewerElement,
    ],
  );

  return (
    <PdfPluginProvider host={pluginHost} plugins={DEFAULT_PDF_PLUGINS}>
      <section className="viewer-shell">
        <div className="pdf-viewport-frame">
          <div
            ref={attachViewportRef}
            className={`pdfjs-viewport${mobileScrubberEnabled ? ' has-mobile-scrubber' : ''}`}
            tabIndex={0}
            aria-label="PDF document"
            aria-busy={loading}
          >
            <div ref={attachPagesRef} className="pdfViewer" />
          </div>

          <MobileScrollScrubber
            container={viewportElement}
            currentPage={view.currentPage}
            totalPages={view.totalPages}
            ready={!loading && Boolean(controller)}
            onScrollTo={handleScrubScrollTo}
            onScrubStateChange={handleScrubStateChange}
            onEnabledChange={setMobileScrubberEnabled}
          />

          {loading && <div className="pdfjs-loading" role="status">Opening PDF...</div>}

          {(loadError || documentError || mutationError) && (
            <div className="viewer-inline-error" role="alert">
              {loadError || documentError || mutationError}
            </div>
          )}

          <SelectionPanel
            color={activeHighlightColor}
            selection={selection}
            highlightColors={colors.data}
            onCreateHighlight={createHighlight}
            onColorChange={setHighlightColor}
            onSelectionClear={() => controller?.clearSelection()}
          />
        </div>

        <PdfFindBar
          open={findOpen}
          focusNonce={findFocusNonce}
          query={findQuery}
          caseSensitive={findCaseSensitive}
          entireWord={findEntireWord}
          snapshot={findSnapshot}
          onQueryChange={handleFindQueryChange}
          onNext={() => handleFindStep(false)}
          onPrevious={() => handleFindStep(true)}
          onToggleCaseSensitive={handleToggleFindCaseSensitive}
          onToggleEntireWord={handleToggleFindEntireWord}
          onClose={handleCloseFind}
        />

        <PdfAnnotatorToolbar
          panel={panel}
          onPanelChange={setPanel}
          onOpenFind={handleOpenFind}
          documentTitle={resolvedTitle}
          documentDetail={documentDetail}
          originalUrl={source.kind === 'remote' ? source.originalUrl : undefined}
          isFullscreen={isFullscreen}
          onToggleFullscreen={onToggleFullscreen}
          onBackToDashboard={onBackToDashboard}
          currentPage={view.currentPage}
          totalPages={view.totalPages}
          zoom={view.zoom}
          canJumpBack={canJumpBack}
          canJumpForward={canJumpForward}
          onJumpBack={() => navigateJumpHistory(-1)}
          onJumpForward={() => navigateJumpHistory(1)}
          onPageChange={goToPage}
          onZoomIn={() => controller?.zoomIn()}
          onZoomOut={() => controller?.zoomOut()}
          onFitWidth={() => controller?.fitWidth()}
          canUndo={!writing && historyState.canUndo}
          canRedo={!writing && historyState.canRedo}
          onUndo={() => navigateHistory(false)}
          onRedo={() => navigateHistory(true)}
          onDownload={download}
          downloading={downloading || loading || !controller || !documentRow || !ready}
          persistenceStatus={persistenceStatus}
          annotations={annotationRows}
          highlightColors={colors.data}
          selectedAnnotationId={selectedId}
          onSelectAnnotation={(row) => {
            setSelectedId(row.id);
            goToPage(row.pageIndex + 1);
          }}
          onLocateAnnotation={(row) => {
            setSelectedId(row.id);
            setPanel('closed');
            goToPage(row.pageIndex + 1);
          }}
          onAnnotationColorChange={(row, color) => editAnnotation(row, { color })}
          onAnnotationCommentChange={(row, comment) => editAnnotation(row, { comment: comment.trim() || null })}
          onDeleteAnnotation={handleDeleteAnnotation}
          outline={outline}
          outlineLoading={outlineLoading}
          outlineError={outlineError}
          onOutlineChange={(items) => {
            setOutline(items);
            setOutlineEdited(true);
          }}
        />

        <AcademicPaperDialog />
      </section>
    </PdfPluginProvider>
  );
}
