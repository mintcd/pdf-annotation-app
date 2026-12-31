# PDF viewer, geometry, and export model

The [requirements](../1-requirements/srs.md) (`SR201`-`SR212`, `SR301`-`SR309`) specify a mobile-capable PDF.js reader with portable version-1 annotation coordinates, conflict-aware session undo/redo, editable outlines, and `pdf-lib` export. Under FCIS, all geometry math, outline tree transforms, viewer state machines, LaTeX parsing, and PDF export live in pure `core/pdf/` modules while browser-only PDF.js lifecycle and DOM wiring stay in `shell/pdf/`. Decisions are recorded in [ADR001](../3-decisions/001-pdfjs-complete-viewer.md) and [ADR002](../3-decisions/002-portable-annotations-and-export.md).

## PDF.js composition and lifecycle (`SR201`-`SR212`)

[shell/pdf/pdfViewerController.ts](../../shell/pdf/pdfViewerController.ts) isolates all browser-only PDF.js APIs from SSR and React components:

1. **Browser-only dynamic loading:** `createPdfViewerController()` runs inside a `useEffect` in [components/PDFViewer.tsx](../../components/PDFViewer.tsx), dynamically importing `pdfjs-dist` (`6.4.299`) first (to initialize `pdfjsLib`) and then `pdfjs-dist/web/pdf_viewer.mjs`.
2. **Same-origin versioned assets:** `GlobalWorkerOptions.workerSrc` and `cMapUrl`, `standardFontDataUrl`, `wasmUrl`, `iccUrl`, and `imageResourcesPath` point to `/pdfjs/${pdfjs.version}/`, prepared by [scripts/prepare-pdfjs.mjs](../../scripts/prepare-pdfjs.mjs).
3. **Viewer stack configuration:** Composes `EventBus`, `PDFLinkService` (`externalLinkTarget: LinkTarget.BLANK`, `externalLinkRel: "noopener noreferrer"`), `PDFFindController`, and `PDFViewer` (`annotationMode: ENABLE`, `annotationEditorMode: DISABLE`, `enableDetailCanvas: true`, `maxCanvasPixels: 8 * 1024 * 1024`, `supportsPinchToZoom: true`).
4. **Upstream touch and zoom wiring:** Attaches PDF.js `TouchManager` delegating pinch scale clamping (`0.1`-`10x`) and rounding remainder tracking to pure `computePinchStep()` ([core/pdf/geometry.ts](../../core/pdf/geometry.ts)) and two-finger panning to `viewer.panBy()`, alongside `Ctrl/Cmd+wheel`, keyboard zoom (`+`/`-`/`0`), and `ResizeObserver` fit-width recalculation. One-finger scrolling and text selection remain native.
5. **Deterministic teardown:** Every open call creates a combined `AbortSignal` (`AbortSignal.any([options.signal, lifecycle.signal])`). On source change, unmount, or `pagesPromise` initialization failure, `cleanup()` aborts listeners, destroys `TouchManager`, disconnects `ResizeObserver`, cancels animation frames, detaches `viewer`/`linkService` documents, and destroys `loadingTask` and `l10n`. Local `PdfSource` buffers copy via `buffer.slice(0)` before passing to `pdfjs.getDocument()` so worker transfer never detaches the caller's bytes.

## Version-1 portable coordinate system (`SR302`-`SR303`)

Persisted highlight geometry is stored as JSON in `Annotation.position` and validated by pure `normalizePdfPosition()` ([core/domain/records.ts](../../core/domain/records.ts)):

```ts
type PdfAnnotationPosition = {
  readonly version: 1
  readonly kind: 'pdf-highlight'
  readonly pageIndex: number // zero-based
  readonly rect: { origin: { x: number; y: number }; size: { width: number; height: number } }
  readonly segmentRects: Array<{
    origin: { x: number; y: number }
    size: { width: number; height: number }
  }>
}
```

### Coordinate spaces and transforms

All coordinate math lives purely in [core/pdf/geometry.ts](../../core/pdf/geometry.ts) against the structural `PdfViewportLike` interface:

```mermaid
flowchart LR
    DOM["DOM ClientRects<br/>(.textLayer text nodes)"] -->|"clip to page bounds &<br/>unscale CSS -> viewport"| VP["PDF.js Viewport Space<br/>(scaled, rotated, top-left)"]
    VP -->|"viewport.convertToPdfPoint()<br/>then subtract viewBox origin"| V1["Version-1 Page Coordinates<br/>(unrotated top-left, PDF units)"]
    V1 -->|"serialize JSON"| Store["Annotation.position<br/>(IndexedDB & D1)"]
    Store -->|"normalizePdfPosition()"| V1
    V1 -->|"pdfRectToPageCoordinates()<br/>+ viewport.convertToViewportPoint()"| Overlay["Screen Overlay Spans<br/>(.app-highlight)"]
    V1 -->|"pdfRectToPageCoordinates()<br/>against visiblePageBox()"| Export["core/pdf/export.ts<br/>(bottom-left Rect & QuadPoints)"]
```

Given a visible page `viewBox = [v_0, v_1, v_2, v_3]` (the intersection of `MediaBox` and `CropBox`) and a version-1 rectangle `(x, y, w, h)`:

$$
\text{left} = v_0 + x, \qquad \text{top} = v_3 - y, \qquad \text{bottom} = \text{top} - h, \qquad \text{right} = \text{left} + w
$$

- **Selection capture (`geometryFromSelectionRects`):** `pdfViewerController.ts` walks only `NodeFilter.SHOW_TEXT` nodes inside `.textLayer` intersecting the browser `Range` (avoiding ancestor element boxes across page gaps), clips each client rect to each visible page's `.page` bounds, drops slivers `<= 0.5 px`, unscales CSS layout dimensions to `viewport.width`/`viewport.height`, converts via `viewport.convertToPdfPoint()`, offsets against `[viewBox[0], viewBox[3]]`, deduplicates rects within `0.01` units, and produces one `PdfSelectionGeometry` per page.
- **Overlay projection & hit testing (`positionToViewportRects`, `pointInRect`):** Projects each segment rect (falling back to `[position.rect]`) through `pdfRectToPageCoordinates()` and `viewport.convertToViewportPoint()` on every `pagerendered`, `scalechanging`, resize, or live-query annotation update, and tests click coordinates via pure `pointInRect()`.

## Annotation lifecycle, LaTeX notes, and pure reader state machines (`SR301`, `SR304`-`SR307`)

- **Atomic creation (`SelectionPanel` -> `createHighlightsAtomically`):** [shell/sync/syncWrites.ts](../../shell/sync/syncWrites.ts) inserts one `Annotation` row per selected page (`id: annotation_<uuid>`) and updates `Document.updatedAt` in one `database.transaction(...)`. All workspace mutations chain through a serialized `writeQueue` ref in [components/PDFViewer.tsx](../../components/PDFViewer.tsx).
- **LaTeX note editing (`AnnotationSidebar` + `AnnotationNoteEditor`):** Uses `components/text-editor` with pure `LATEX_MACROS` and `parseLatexToken()` ([core/pdf/latex.ts](../../core/pdf/latex.ts)). `AnnotationCommentEditor` tracks dirty drafts against their original comment so incoming remote edits never get overwritten by stale DOM text on blur.
- **Pure undo/redo & jump-history state machines ([core/pdf/viewerState.ts](../../core/pdf/viewerState.ts)):**
  - `recordPageJump()`, `stepPageHistory()`, and `canStepPageHistory()` manage the bounded 50-entry Back/Forward jump stack purely.
  - `pushUndoBatch()`, `annotationContentKey()`, and `planHistoryReplay()` manage the bounded 50-batch undo/redo stack purely: `PDFViewer` fetches fresh rows via `readAnnotationById()` and passes the map into `planHistoryReplay()`, which compares canonical content ignoring `updatedAt`. Any external change or deletion returns `{ kind: 'conflict', clearedState, message }` instead of overwriting, while clean replays apply inside one atomic `applyAnnotationChangesAtomically()` transaction.
  - `derivePersistenceStatus()` maps error, readiness, sync state, `pendingCount`, and `isOnline` to toolbar status badges.

## Pure outline tree reducer and `pdf-lib` export (`SR207`, `SR308`-`SR309`)

1. **Outline reading & pure authoring ([core/pdf/outline.ts](../../core/pdf/outline.ts)):** `loadOutline()` in [shell/pdf/pdfViewerController.ts](../../shell/pdf/pdfViewerController.ts) resolves named destinations and page refs into a recursive `PdfOutlineNode[]` tree. [components/DocumentOutlineSidebar.tsx](../../components/DocumentOutlineSidebar.tsx) delegates all validation and immutable tree operations (`validateOutlineDraft`, `updateBookmarkTree`, `removeBookmarkAtPath`, `resolveNextSelectedPath`, `countBookmarks`) to pure `core/pdf/outline.ts` in session state (`outlineEdited`). Outlines are not synced to D1.
2. **Export writer ([core/pdf/export.ts](../../core/pdf/export.ts)):** Pure `exportAnnotatedPdf(data, rows, outline?)` uses `pdf-lib` `1.17.1`:
   - Returns `data.slice()` unchanged when `rows.length === 0 && outline === undefined`.
   - Deduplicates input rows by `id`, validates positions against page bounds, and removes pre-existing annotations whose `/NM` equals an exported row ID across all pages while preserving unrelated annotations.
   - Computes `visiblePageBox(page)` as the `MediaBox` / `CropBox` intersection (matching PDF.js) and writes `/Highlight` dictionaries with `/Rect`, `/QuadPoints`, multiply `/AP` streams (`ca: 0.35`), `/F = 4`, `/C`, `/CA`, UTF-16 `/Contents` & `/NM`, `/CreationDate`, `/M`, and optional rebuilt `/Outlines`.
3. **Browser download ([shell/browser/download.ts](../../shell/browser/download.ts)):** `PDFViewer.download()` awaits `writeQueue.current`, reads bytes via `controller.getData()`, dynamically imports `core/pdf/export.ts`, and calls `downloadPdfBytes(data, source.name)` (revoking the object URL after 30 seconds).
