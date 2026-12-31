import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist';
import type { PDFViewer as PdfJsViewer } from 'pdfjs-dist/web/pdf_viewer.mjs';
import { normalizePdfPosition, type PdfAnnotationRecord } from '../../core/domain/records.ts';
import {
  INITIAL_PDF_FIND_SNAPSHOT,
  PDFJS_FIND_STATE,
  mapPdfJsFindState,
  type PdfFindSnapshot,
} from '../../core/pdf/find.ts';
import {
  computePinchStep,
  geometryFromSelectionRects,
  pointInRect,
  positionToViewportRects,
  type PdfOutlineNode,
  type PdfSelectionGeometry,
} from '../../core/pdf/geometry.ts';
import {
  REMOTE_PDF_RANGE_CHUNK_SIZE,
  evaluateScrollRenderGate,
  pickNeighborPageToPreRender,
  resolveViewerRuntimeProfile,
  shouldLockVerticalScrollAxis,
} from '../../core/pdf/scrollPolicy.ts';
import type { PdfSource } from '../../core/pdf/source.ts';

export type PdfTextSelection = { text: string; geometry: PdfSelectionGeometry[] };
export type PdfViewState = { currentPage: number; totalPages: number; zoom: number };
export type PdfFindCommand = {
  readonly query: string;
  readonly type?: '' | 'again' | 'casesensitivitychange' | 'entirewordchange';
  readonly findPrevious?: boolean;
  readonly caseSensitive?: boolean;
  readonly entireWord?: boolean;
};

type ViewerOptions = {
  container: HTMLDivElement;
  viewerElement: HTMLDivElement;
  source: PdfSource;
  signal: AbortSignal;
  initialPage?: number;
  onState: (state: PdfViewState) => void;
  onSelection: (selection: PdfTextSelection | null) => void;
  onSelectAnnotation: (id: string) => void;
  onOutline: (outline: PdfOutlineNode[]) => void;
  onOutlineError: (message: string) => void;
  onNavigate: (fromPage: number, toPage: number) => void;
  onInternalLink?: (destination: unknown, proceed: () => Promise<void>) => Promise<boolean>;
  onFindState?: (snapshot: PdfFindSnapshot) => void;
  onError: (message: string) => void;
};

export type PdfViewerController = {
  viewer: PdfJsViewer;
  document: PDFDocumentProxy;
  goToPage: (page: number) => void;
  setPage: (page: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  fitWidth: () => void;
  setHighlights: (rows: readonly PdfAnnotationRecord[], selectedId: string | null) => void;
  setScrubbing: (active: boolean) => void;
  find: (command: PdfFindCommand) => void;
  clearFind: () => void;
  clearSelection: () => void;
  getData: () => Promise<Uint8Array>;
};

type VisiblePageEntry = {
  readonly id: number;
  readonly view: ReturnType<PdfJsViewer['getPageView']>;
};

type VisiblePagesSnapshot = {
  readonly views?: readonly VisiblePageEntry[];
};

const MIN_PINCH_SPAN_PX = 24;
const PINCH_ZOOM_DEADZONE_PX = 4;

/**
 * Safari/iPadOS touch handler that keeps 1-finger scrolling 100% passive on
 * WebKit's native compositor thread while preventing browser viewport zoom and
 * driving PDF.js zoom/pan during 2-finger gestures.
 */
function attachSafariPassiveTouchPinch(input: {
  readonly container: HTMLDivElement;
  readonly signal: AbortSignal;
  readonly isReady: () => boolean;
  readonly getCurrentScale: () => number;
  readonly onPinchStart: () => void;
  readonly onScale: (scaleFactor: number, origin: [number, number], pan: [number, number]) => void;
  readonly onPan: (dx: number, dy: number) => void;
  readonly onPinchEnd: () => void;
}): { destroy: () => void } {
  const { container, signal } = input;
  let activePinchAC: AbortController | null = null;
  let pinchRemainder = 1;

  const preventGesture = (event: Event) => {
    if (!input.isReady()) return;
    event.preventDefault();
  };

  // Safari-only gesture events fire exclusively for 2-finger gestures and never
  // block 1-finger scrolling.
  container.addEventListener('gesturestart', preventGesture, { passive: false, signal });
  container.addEventListener('gesturechange', preventGesture, { passive: false, signal });
  container.addEventListener('gestureend', preventGesture, { passive: false, signal });

  const stopPinch = () => {
    if (!activePinchAC) return;
    activePinchAC.abort();
    activePinchAC = null;
    pinchRemainder = 1;
    input.onPinchEnd();
  };

  container.addEventListener(
    'touchstart',
    (event: TouchEvent) => {
      if (!input.isReady() || event.touches.length !== 2) return;
      if (activePinchAC) return;

      const [t0, t1] = [event.touches[0], event.touches[1]];
      let prevDistance = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      let prevPanX = (t0.clientX + t1.clientX) / 2;
      let prevPanY = (t0.clientY + t1.clientY) / 2;
      pinchRemainder = 1;
      input.onPinchStart();

      const pinchAC = new AbortController();
      activePinchAC = pinchAC;
      const pinchSignal = AbortSignal.any([signal, pinchAC.signal]);

      container.addEventListener(
        'touchmove',
        (moveEvent: TouchEvent) => {
          if (moveEvent.touches.length !== 2) return;
          moveEvent.preventDefault();

          const [m0, m1] = [moveEvent.touches[0], moveEvent.touches[1]];
          const nextDistance = Math.hypot(m1.clientX - m0.clientX, m1.clientY - m0.clientY);
          const nextPanX = (m0.clientX + m1.clientX) / 2;
          const nextPanY = (m0.clientY + m1.clientY) / 2;
          const dx = nextPanX - prevPanX;
          const dy = nextPanY - prevPanY;
          prevPanX = nextPanX;
          prevPanY = nextPanY;

          if (
            prevDistance < MIN_PINCH_SPAN_PX
            || nextDistance < MIN_PINCH_SPAN_PX
            || Math.abs(nextDistance - prevDistance) <= PINCH_ZOOM_DEADZONE_PX
          ) {
            if (dx || dy) input.onPan(dx, dy);
            return;
          }

          const step = computePinchStep({
            currentScale: input.getCurrentScale(),
            previousDistance: prevDistance,
            distance: nextDistance,
            pinchRemainder,
          });
          prevDistance = nextDistance;
          pinchRemainder = step.nextRemainder;
          input.onScale(step.scaleFactor, [nextPanX, nextPanY], [dx, dy]);
        },
        { passive: false, signal: pinchSignal },
      );

      const handleEnd = (endEvent: TouchEvent) => {
        if (endEvent.touches.length < 2) stopPinch();
      };
      container.addEventListener('touchend', handleEnd, { passive: true, signal: pinchSignal });
      container.addEventListener('touchcancel', handleEnd, { passive: true, signal: pinchSignal });
    },
    { passive: true, signal },
  );

  return {
    destroy: () => {
      activePinchAC?.abort();
      activePinchAC = null;
    },
  };
}

/** Browser-only: the display module must initialize pdfjsLib before the viewer module. */
export async function createPdfViewerController(options: ViewerOptions): Promise<PdfViewerController> {
  const { container, viewerElement } = options;
  const lifecycle = new AbortController();
  const signal = AbortSignal.any([options.signal, lifecycle.signal]);
  const profile = resolveViewerRuntimeProfile({
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
    maxTouchPoints: typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0,
  });

  const pdfjs = await import('pdfjs-dist');
  const {
    EventBus,
    PDFViewer,
    PDFLinkService,
    LinkTarget,
    PDFFindController,
    RenderingStates,
  } = await import('pdfjs-dist/web/pdf_viewer.mjs');
  signal.throwIfAborted();

  container.classList.toggle('is-safari-touch', profile.isSafariTouch);

  const assetBase = `/pdfjs/${pdfjs.version}/`;
  pdfjs.GlobalWorkerOptions.workerSrc = `${assetBase}pdf.worker.min.mjs`;
  const eventBus = new EventBus();
  const linkService = new PDFLinkService({
    eventBus,
    externalLinkTarget: LinkTarget.BLANK,
    externalLinkRel: 'noopener noreferrer',
  });
  const findController = new PDFFindController({ eventBus, linkService, delay: 120 });
  // v6 accepts abortSignal but its published options declaration omits it.
  const viewerOptions = {
    container,
    viewer: viewerElement,
    eventBus,
    linkService,
    findController,
    imageResourcesPath: `${assetBase}images/`,
    removePageBorders: true,
    // Forms are displayed read-only; app annotations have one persistence owner.
    annotationMode: pdfjs.AnnotationMode.ENABLE,
    annotationEditorMode: pdfjs.AnnotationEditorType.DISABLE,
    enableDetailCanvas: profile.enableDetailCanvas,
    maxCanvasPixels: profile.maxCanvasPixels,
    supportsPinchToZoom: true,
    abortSignal: signal,
  };
  const viewer = new PDFViewer(viewerOptions);
  linkService.setViewer(viewer);

  let loadingTask: PDFDocumentLoadingTask | undefined;
  let pdfDocument: PDFDocumentProxy | undefined;
  let highlights: readonly PdfAnnotationRecord[] = [];
  let selectedId: string | null = null;
  let paintFrame = 0;
  let pendingFullPaint = false;
  const pendingPaintPages = new Set<number>();
  let selectionFrame = 0;
  let pinchRemainder = 1;
  let scrubbing = false;
  let scrollRenderDeferred = false;
  let scrollIdleTimer: number | null = null;
  let lastScrollTop = container.scrollTop;
  let lastScrollTimeMs = 0;
  const loadingNeighborPages = new Set<number>();

  const syncAxisLock = () => {
    if (signal.aborted) return;
    const locked = shouldLockVerticalScrollAxis({
      currentScaleValue: viewer.currentScaleValue || '',
      scrollWidth: container.scrollWidth,
      clientWidth: container.clientWidth,
    });
    container.classList.toggle('is-axis-locked-y', locked);
    if (locked && container.scrollLeft !== 0) {
      container.scrollLeft = 0;
    }
  };

  const reportState = () => {
    if (!signal.aborted) {
      options.onState({
        currentPage: viewer.currentPageNumber,
        totalPages: viewer.pagesCount,
        zoom: viewer.currentScale || 1,
      });
    }
  };

  const clearSelection = () => {
    const selection = window.getSelection();
    if (selection?.anchorNode && viewerElement.contains(selection.anchorNode)) {
      selection.removeAllRanges();
    }
    options.onSelection(null);
  };

  const paintPageHighlights = (pageIndex: number) => {
    const page = viewer.getPageView(pageIndex);
    if (!page?.div) return;
    page.div.querySelectorAll('.app-highlight-layer').forEach((element: Element) => element.remove());
    if (!page.pdfPage || !page.div.querySelector('canvas')) return;

    const rows = highlights.filter((row) => row.pageIndex === pageIndex);
    if (rows.length === 0) return;

    const layer = document.createElement('div');
    layer.className = 'app-highlight-layer';
    layer.setAttribute('aria-hidden', 'true');
    for (const row of rows) {
      const position = normalizePdfPosition(row.position);
      if (!position || position.pageIndex !== pageIndex) continue;
      for (const rect of positionToViewportRects(position, page.viewport)) {
        const mark = document.createElement('span');
        mark.className = `app-highlight${selectedId === row.id ? ' is-selected' : ''}`;
        mark.dataset.annotationId = row.id;
        Object.assign(mark.style, {
          left: `${rect.origin.x}px`,
          top: `${rect.origin.y}px`,
          width: `${rect.size.width}px`,
          height: `${rect.size.height}px`,
          backgroundColor: row.color,
        });
        layer.appendChild(mark);
      }
    }
    page.div.append(layer);
  };

  const flushHighlightPaints = () => {
    if (signal.aborted) return;
    if (pendingFullPaint) {
      pendingFullPaint = false;
      pendingPaintPages.clear();
      viewerElement.querySelectorAll('.app-highlight-layer').forEach((element) => element.remove());
      const pageIndices = new Set(highlights.map((row) => row.pageIndex));
      for (const pageIndex of pageIndices) {
        paintPageHighlights(pageIndex);
      }
      return;
    }

    const pagesToPaint = Array.from(pendingPaintPages);
    pendingPaintPages.clear();
    for (const pageIndex of pagesToPaint) {
      paintPageHighlights(pageIndex);
    }
  };

  const scheduleFullPaint = () => {
    pendingFullPaint = true;
    cancelAnimationFrame(paintFrame);
    paintFrame = requestAnimationFrame(flushHighlightPaints);
  };

  const schedulePagePaint = (pageIndex: number) => {
    if (!pendingFullPaint) pendingPaintPages.add(pageIndex);
    cancelAnimationFrame(paintFrame);
    paintFrame = requestAnimationFrame(flushHighlightPaints);
  };

  const syncVisiblePageLoadingStates = (visible: VisiblePagesSnapshot | null | undefined) => {
    const views = visible?.views;
    if (!views) return;
    for (const entry of views) {
      const pageView = entry.view;
      if (!pageView?.div) continue;
      if (pageView.renderingState === RenderingStates.FINISHED) {
        pageView.div.dataset.renderState = 'ready';
      } else {
        pageView.div.dataset.renderState = 'loading';
      }
    }
  };

  // Wrap forceRendering to (1) surface instant CSS loading states on unrendered
  // pages, (2) defer starting new heavy draws during Safari high-velocity flings,
  // and (3) pre-render bidirectional neighbors around the current page once visible
  // pages finish.
  const originalForceRendering = viewer.forceRendering.bind(viewer);
  viewer.forceRendering = (currentlyVisiblePages) => {
    const visible = (currentlyVisiblePages ?? viewer._getVisiblePages()) as VisiblePagesSnapshot;
    syncVisiblePageLoadingStates(visible);

    if (scrubbing || (profile.deferRenderDuringFastScroll && scrollRenderDeferred)) {
      return false;
    }

    if (originalForceRendering(currentlyVisiblePages)) {
      return true;
    }

    if (!pdfDocument || signal.aborted || profile.neighborPreRenderRadius <= 0) {
      return false;
    }

    const visibleViews = visible?.views ?? [];
    if (visibleViews.length === 0) return false;

    const renderedOrActive = new Set<number>(loadingNeighborPages);
    for (let index = 0; index < viewer.pagesCount; index += 1) {
      const pageView = viewer.getPageView(index);
      if (pageView && pageView.renderingState !== RenderingStates.INITIAL) {
        renderedOrActive.add(index + 1);
      }
    }

    const nextNeighbor = pickNeighborPageToPreRender({
      visiblePageNumbers: visibleViews.map((entry) => entry.id),
      totalPages: viewer.pagesCount,
      scrollDown: viewer.scroll?.down ?? true,
      renderedOrActivePages: renderedOrActive,
      radius: profile.neighborPreRenderRadius,
    });
    if (!nextNeighbor) return false;

    const neighborView = viewer.getPageView(nextNeighbor - 1);
    if (!neighborView) return false;

    if (neighborView.pdfPage) {
      return Boolean(viewer.renderingQueue?.renderView(neighborView));
    }

    loadingNeighborPages.add(nextNeighbor);
    const activeDoc = pdfDocument;
    void activeDoc
      .getPage(nextNeighbor)
      .then((pdfPage) => {
        if (signal.aborted) return;
        if (!neighborView.pdfPage) neighborView.setPdfPage(pdfPage);
        viewer.renderingQueue?.renderView(neighborView);
      })
      .catch(() => undefined)
      .finally(() => {
        loadingNeighborPages.delete(nextNeighbor);
      });
    return true;
  };

  if (profile.deferRenderDuringFastScroll) {
    container.addEventListener(
      'scroll',
      () => {
        if (signal.aborted || !pdfDocument) return;
        const now = performance.now();
        const nextTop = container.scrollTop;
        const gate = evaluateScrollRenderGate({
          prevTop: lastScrollTop,
          prevTimeMs: lastScrollTimeMs,
          nextTop,
          nextTimeMs: now,
          thresholdPxPerMs: profile.fastScrollVelocityPxPerMs,
        });
        lastScrollTop = nextTop;
        lastScrollTimeMs = now;

        if (gate.deferRender) {
          scrollRenderDeferred = true;
          if (scrollIdleTimer !== null) window.clearTimeout(scrollIdleTimer);
          scrollIdleTimer = window.setTimeout(() => {
            scrollIdleTimer = null;
            scrollRenderDeferred = false;
            if (!signal.aborted && pdfDocument) viewer.update();
          }, profile.scrollIdleMs);
        } else if (scrollRenderDeferred) {
          scrollRenderDeferred = false;
          if (scrollIdleTimer !== null) {
            window.clearTimeout(scrollIdleTimer);
            scrollIdleTimer = null;
          }
          viewer.update();
        }
      },
      { passive: true, signal },
    );
  }

  const readSelection = () => {
    if (signal.aborted) return;
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) {
      options.onSelection(null);
      return;
    }
    const range = selection.getRangeAt(0);
    if (!viewerElement.contains(range.startContainer) || !viewerElement.contains(range.endContainer)) {
      options.onSelection(null);
      return;
    }
    const text = selection.toString().trim();
    const pages = Array.from(viewerElement.querySelectorAll<HTMLElement>('.page')).flatMap((element) => {
      const pageIndex = Number(element.dataset.pageNumber) - 1;
      const page = viewer.getPageView(pageIndex);
      if (!page?.pdfPage || !element.querySelector('.textLayer')) return [];
      return [{ pageIndex, viewport: page.viewport, bounds: element.getBoundingClientRect() }];
    });
    // A cross-page Range includes ancestor element boxes, which would shade
    // whole pages. Only the selected text-node fragments describe highlights.
    const rects: DOMRect[] = [];
    const walker = document.createTreeWalker(viewerElement, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) =>
        node.parentElement?.closest('.textLayer') && range.intersectsNode(node)
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_REJECT,
    });
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const fragment = document.createRange();
      fragment.selectNodeContents(node);
      if (node === range.startContainer) fragment.setStart(node, range.startOffset);
      if (node === range.endContainer) fragment.setEnd(node, range.endOffset);
      rects.push(...Array.from(fragment.getClientRects()));
    }
    const geometry = geometryFromSelectionRects(rects, pages);
    options.onSelection(text && geometry.length ? { text, geometry } : null);
  };
  document.addEventListener(
    'selectionchange',
    () => {
      cancelAnimationFrame(selectionFrame);
      selectionFrame = requestAnimationFrame(readSelection);
    },
    { signal },
  );

  // On Safari touch (iPadOS/iOS + PWA), keep 1-finger scrolling 100% passive so
  // WebKit's native compositor thread never stalls on the JS main thread. On
  // Chromium / Android / Desktop, retain PDF.js's upstream TouchManager.
  const touchController = profile.usePassiveTouchPinch
    ? attachSafariPassiveTouchPinch({
        container,
        signal,
        isReady: () => Boolean(pdfDocument),
        getCurrentScale: () => viewer.currentScale || 1,
        onPinchStart: () => {
          container.classList.remove('is-axis-locked-y');
          clearSelection();
        },
        onScale: (scaleFactor, origin, pan) => {
          viewer.updateScale({
            scaleFactor,
            origin,
            pan,
            drawingDelay: 250,
          });
        },
        onPan: (dx, dy) => viewer.panBy(dx, dy),
        onPinchEnd: () => {
          syncAxisLock();
          scheduleFullPaint();
        },
      })
    : new pdfjs.TouchManager({
        container,
        signal,
        isPinchingDisabled: () => !pdfDocument,
        onPinchStart: () => {
          container.classList.remove('is-axis-locked-y');
          clearSelection();
        },
        onPinching: (origin: number[], previousDistance: number, distance: number, dx: number, dy: number) => {
          const step = computePinchStep({
            currentScale: viewer.currentScale,
            previousDistance,
            distance,
            pinchRemainder,
          });
          pinchRemainder = step.nextRemainder;
          viewer.updateScale({
            scaleFactor: step.scaleFactor,
            origin,
            pan: [dx, dy],
            drawingDelay: 250,
          });
        },
        onPanning: (dx: number, dy: number) => viewer.panBy(dx, dy),
        onPinchEnd: () => {
          pinchRemainder = 1;
          syncAxisLock();
          scheduleFullPaint();
        },
      });

  container.addEventListener(
    'wheel',
    (event) => {
      if ((!event.ctrlKey && !event.metaKey) || !pdfDocument) return;
      event.preventDefault();
      const delta = event.deltaY * (event.deltaMode === 1 ? 30 : event.deltaMode === 2 ? container.clientHeight : 1);
      viewer.updateScale({
        scaleFactor: Math.exp(-delta / 200),
        origin: [event.clientX, event.clientY],
        drawingDelay: 250,
      });
    },
    { passive: false, signal },
  );
  container.addEventListener(
    'keydown',
    (event) => {
      if (!(event.ctrlKey || event.metaKey) || !['+', '=', '-', '0'].includes(event.key)) return;
      event.preventDefault();
      if (event.key === '0') viewer.currentScaleValue = 'page-width';
      else viewer.updateScale({ steps: event.key === '-' ? -1 : 1 });
    },
    { signal },
  );
  container.addEventListener(
    'click',
    (event) => {
      if (!window.getSelection()?.isCollapsed || (event.target as Element).closest('a, input, button, textarea')) return;
      const pageElement = (event.target as Element).closest<HTMLElement>('.page');
      if (!pageElement) return;
      const pageIndex = Number(pageElement.dataset.pageNumber) - 1;
      const page = viewer.getPageView(pageIndex);
      if (!page?.viewport) return;
      const bounds = pageElement.getBoundingClientRect();
      const x = ((event.clientX - bounds.left) * page.viewport.width) / bounds.width;
      const y = ((event.clientY - bounds.top) * page.viewport.height) / bounds.height;
      for (const row of highlights) {
        if (row.pageIndex !== pageIndex) continue;
        const position = normalizePdfPosition(row.position);
        if (!position) continue;
        if (positionToViewportRects(position, page.viewport).some((rect) => pointInRect(x, y, rect))) {
          options.onSelectAnnotation(row.id);
          return;
        }
      }
    },
    { signal },
  );
  const resizeObserver = new ResizeObserver(() => {
    if (signal.aborted || !pdfDocument) return;
    if (['page-width', 'page-fit', 'auto'].includes(viewer.currentScaleValue)) {
      viewer.currentScaleValue = viewer.currentScaleValue;
    }
    syncAxisLock();
    viewer.update();
    scheduleFullPaint();
  });
  resizeObserver.observe(container);
  let activeFindQuery = '';
  let lastFindStateCode: number = PDFJS_FIND_STATE.FOUND;

  const emitFindSnapshot = (
    stateCode: number,
    matchesCount?: { current?: number; total?: number },
    rawQuery?: string | null,
  ) => {
    if (signal.aborted) return;
    const query = typeof rawQuery === 'string' ? rawQuery : activeFindQuery;
    lastFindStateCode = stateCode;
    options.onFindState?.(
      mapPdfJsFindState({
        stateCode,
        query,
        current: matchesCount?.current ?? 0,
        total: matchesCount?.total ?? 0,
      }),
    );
  };

  eventBus.on(
    'updatefindcontrolstate',
    (event: {
      state: number;
      matchesCount?: { current?: number; total?: number };
      rawQuery?: string | null;
    }) => {
      emitFindSnapshot(event.state, event.matchesCount, event.rawQuery);
    },
    { signal },
  );
  eventBus.on(
    'updatefindmatchescount',
    (event: { matchesCount?: { current?: number; total?: number } }) => {
      const nextState = (event.matchesCount?.total ?? 0) > 0
        ? PDFJS_FIND_STATE.FOUND
        : lastFindStateCode;
      emitFindSnapshot(nextState, event.matchesCount);
    },
    { signal },
  );

  eventBus.on('pagechanging', reportState, { signal });
  eventBus.on('scalechanging', () => {
    reportState();
    syncAxisLock();
    scheduleFullPaint();
  }, { signal });
  eventBus.on('pagerendered', ({ pageNumber, error }: { pageNumber?: number; error?: Error }) => {
    if (typeof pageNumber === 'number' && pageNumber >= 1) {
      const pageView = viewer.getPageView(pageNumber - 1);
      if (pageView?.div) pageView.div.dataset.renderState = 'ready';
      schedulePagePaint(pageNumber - 1);
    } else {
      scheduleFullPaint();
    }
    if (error && !signal.aborted) options.onError(error.message || 'This page could not be rendered.');
  }, { signal });

  // Record PDF internal-link jumps without taking over PDF.js destination handling,
  // while letting registered plugins inspect citation destinations before navigating.
  const goToDestination = linkService.goToDestination.bind(linkService);
  linkService.goToDestination = async (destination) => {
    const proceed = async () => {
      const previousPage = viewer.currentPageNumber;
      await goToDestination(destination);
      if (!signal.aborted) options.onNavigate(previousPage, viewer.currentPageNumber);
    };
    if (options.onInternalLink) {
      try {
        const intercepted = await options.onInternalLink(destination, proceed);
        if (intercepted) return;
      } catch {
        // Fall back to standard PDF.js navigation if a plugin interceptor fails.
      }
    }
    await proceed();
  };
  const goToLinkPage = linkService.goToPage.bind(linkService);
  linkService.goToPage = (page) => {
    const previousPage = viewer.currentPageNumber;
    goToLinkPage(page);
    if (!signal.aborted) options.onNavigate(previousPage, viewer.currentPageNumber);
  };
  let disposed = false;
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    lifecycle.abort();
    touchController.destroy();
    resizeObserver.disconnect();
    cancelAnimationFrame(paintFrame);
    cancelAnimationFrame(selectionFrame);
    if (scrollIdleTimer !== null) {
      window.clearTimeout(scrollIdleTimer);
      scrollIdleTimer = null;
    }
    container.classList.remove('is-safari-touch', 'is-axis-locked-y');
    viewer.setDocument(null);
    linkService.setDocument(null);
    void loadingTask?.destroy().catch(() => undefined);
    void viewer.l10n?.destroy().catch(() => undefined);
  };
  signal.addEventListener('abort', cleanup, { once: true });
  try {
    loadingTask = pdfjs.getDocument({
      ...(options.source.kind === 'local'
        ? { data: new Uint8Array(options.source.buffer.slice(0)) }
        : {
            url: `/api/pdf?url=${encodeURIComponent(options.source.originalUrl)}`,
            disableStream: true,
            disableAutoFetch: true,
            rangeChunkSize: REMOTE_PDF_RANGE_CHUNK_SIZE,
          }),
      cMapUrl: `${assetBase}cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${assetBase}standard_fonts/`,
      wasmUrl: `${assetBase}wasm/`,
      iccUrl: `${assetBase}iccs/`,
    });
    pdfDocument = await loadingTask.promise;
    signal.throwIfAborted();
    const initialized = new Promise<void>((resolve, reject) => {
      eventBus.on('pagesinit', () => {
        viewer.currentScaleValue = 'page-width';
        if (options.initialPage && options.initialPage > 1) {
          const target = Math.min(viewer.pagesCount, Math.max(1, Math.trunc(options.initialPage)));
          viewer.scrollPageIntoView({ pageNumber: target });
        }
        syncAxisLock();
        reportState();
        resolve();
      }, { signal });
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    linkService.setDocument(pdfDocument);
    viewer.setDocument(pdfDocument);
    // The viewer reports first-page initialization failures on pagesPromise,
    // rather than dispatching pagesinit. Forward that rejection to our caller.
    void viewer.pagesPromise.catch((error: unknown) => lifecycle.abort(error));
    await initialized;
    signal.throwIfAborted();
    void loadOutline(pdfDocument)
      .then((outline) => {
        if (!signal.aborted) options.onOutline(outline);
      })
      .catch((error) => {
        if (!signal.aborted) {
          options.onOutlineError(error instanceof Error ? error.message : 'The table of contents could not be loaded.');
        }
      });
    const loadedDocument = pdfDocument;
    return {
      viewer,
      document: loadedDocument,
      goToPage: (page) =>
        viewer.scrollPageIntoView({ pageNumber: Math.min(viewer.pagesCount, Math.max(1, Math.trunc(page))) }),
      setPage: (page) => {
        if (!pdfDocument || viewer.pagesCount < 1) return;
        const target = Math.min(viewer.pagesCount, Math.max(1, Math.trunc(page)));
        viewer.currentPageNumber = target;
      },
      zoomIn: () => viewer.updateScale({ steps: 1 }),
      zoomOut: () => viewer.updateScale({ steps: -1 }),
      fitWidth: () => {
        viewer.currentScaleValue = 'page-width';
        syncAxisLock();
      },
      setHighlights: (rows, nextSelectedId) => {
        highlights = rows;
        selectedId = nextSelectedId;
        scheduleFullPaint();
      },
      setScrubbing: (active) => {
        if (scrubbing === active) return;
        scrubbing = active;
        if (!active && !signal.aborted && pdfDocument) {
          viewer.update();
        }
      },
      find: (command) => {
        if (signal.aborted || !pdfDocument) return;
        activeFindQuery = command.query;
        if (!command.query.trim()) {
          eventBus.dispatch('findbarclose', { source: viewer });
          options.onFindState?.(INITIAL_PDF_FIND_SNAPSHOT);
          return;
        }
        eventBus.dispatch('find', {
          source: viewer,
          type: command.type ?? '',
          query: command.query,
          caseSensitive: Boolean(command.caseSensitive),
          entireWord: Boolean(command.entireWord),
          highlightAll: true,
          findPrevious: Boolean(command.findPrevious),
          matchDiacritics: false,
        });
      },
      clearFind: () => {
        activeFindQuery = '';
        if (signal.aborted) return;
        eventBus.dispatch('findbarclose', { source: viewer });
        options.onFindState?.(INITIAL_PDF_FIND_SNAPSHOT);
      },
      clearSelection,
      getData: () => loadedDocument.getData(),
    };
  } catch (error) {
    cleanup();
    throw error;
  }
}

async function loadOutline(pdfDocument: PDFDocumentProxy): Promise<PdfOutlineNode[]> {
  const outline = await pdfDocument.getOutline();
  const convert = async (items: NonNullable<typeof outline>): Promise<PdfOutlineNode[]> =>
    Promise.all(
      items.map(async (item) => {
        const node: PdfOutlineNode = { title: item.title, children: await convert(item.items) };
        if (item.url && /^https?:\/\//i.test(item.url)) node.uri = item.url;
        let destination = item.dest;
        if (typeof destination === 'string') destination = await pdfDocument.getDestination(destination);
        if (Array.isArray(destination) && destination.length) {
          const ref = destination[0];
          const index = typeof ref === 'number' ? ref : await pdfDocument.getPageIndex(ref);
          if (Number.isInteger(index) && index >= 0 && index < pdfDocument.numPages) node.pageIndex = index;
        }
        return node;
      }),
    );
  return convert(outline ?? []);
}
