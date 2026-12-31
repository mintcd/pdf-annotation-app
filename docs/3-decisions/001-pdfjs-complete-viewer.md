# ADR001 - Use the PDF.js complete viewer

* **Status:** Accepted
* **Date:** 2026-10-18 (Updated: 2026-12-30)

## Context

[SRS SR201-SR212](../1-requirements/srs.md) require responsive mobile pinch-zooming, touch panning, continuous page scrolling, native text selection, internal links, and outlines while keeping the application's React controls, document library, editable outlines, highlights, and sync persistence intact.

The earlier EmbedPDF reader did not provide satisfactory mobile zooming and panning. PDF.js separates its parsing/display APIs from its viewer interaction layer (`PDFViewer`, `PDFLinkService`, `EventBus`, `PDFFindController`, and `TouchManager`). Rendering pages to canvases alone would force the application to reimplement scrolling, zoom gestures, text/annotation layers, and render scheduling.

Delivery note: Automated desktop/emulated browser checks pass; physical iOS Safari and Android Chrome gesture acceptance remains tracked in [pdf-viewer-validation.md](../4-testing/pdf-viewer-validation.md).

## Decisions

### Compose the pinned PDF.js viewer layer inside React

- Pin `pdfjs-dist` **`6.4.299`** and compose `PDFViewer`, `PDFLinkService`, `EventBus`, and `PDFFindController` inside the Imperative Shell adapter [shell/pdf/pdfViewerController.ts](../../shell/pdf/pdfViewerController.ts) while retaining the application's React toolbar, selection panel, annotation sidebar, and outline sidebar in [components/PDFViewer.tsx](../../components/PDFViewer.tsx).
- Treat "complete viewer" as the PDF.js viewer and interaction layer with its supporting services, not the stock generic viewer HTML page.
- Set `annotationMode: AnnotationMode.ENABLE` and `annotationEditorMode: AnnotationEditorType.DISABLE` so embedded annotations display read-only while application rows remain the single editing store ([ADR002](./002-portable-annotations-and-export.md)).

### Reuse upstream touch recognition and native text selection

- Connect the matching upstream `TouchManager` following PDF.js's generic viewer wiring so pinch gestures scale around the touch origin (`0.1`-`10x`, computed via pure `computePinchStep()` in [core/pdf/geometry.ts](../../core/pdf/geometry.ts)) and two-finger drags pan through `viewer.panBy()`.
- Leave ordinary one-finger scrolling to the native scroll container and text selection handles to the PDF.js `.textLayer` and browser selection APIs, removing the retired EmbedPDF stack and custom mobile selection/gesture recognizers.

### Own browser-only lifecycle and same-origin versioned assets

- Dynamically import `pdfjs-dist` and `pdfjs-dist/web/pdf_viewer.mjs` only after mount in the browser so server rendering never touches browser globals or workers.
- Bind every opened document to an `AbortController` that destroys `TouchManager`, disconnects `ResizeObserver`, cancels animation frames, clears viewer/link-service documents, destroys `loadingTask` and `l10n`, and rejects obsolete callbacks on source change or unmount.
- Copy the matching local worker, CMaps, standard fonts, WASM, ICC profiles, viewer images, `LICENSE`, and `version.json` into `public/pdfjs/6.4.299/` via [scripts/prepare-pdfjs.mjs](../../scripts/prepare-pdfjs.mjs) so no runtime CDN worker is required.

## Options Considered

* **Option 1: Compose the pinned PDF.js viewer layer inside the existing React workspace (Chosen)**
  * *Pros:* Reuses upstream layout, render scheduling, text/annotation layers, and `TouchManager` while keeping full React control over toolbars, sidebars, highlights, and sync status.
  * *Cons:* Upgrading `pdfjs-dist` requires checking viewer APIs, touch wiring, viewer CSS, and copied assets together; mobile gesture usability still requires physical-device validation.
* **Option 2: Tune the EmbedPDF gesture configuration**
  * *Pros:* Smaller immediate code diff.
  * *Cons:* Retains the EmbedPDF interaction stack that failed mobile usability expectations.
* **Option 3: Canvas-only PDF.js wrapper**
  * *Pros:* Minimal upstream viewer surface.
  * *Cons:* Forces the application to rebuild scrolling, zoom-around-origin, text layers, link destinations, and canvas lifecycle management.
* **Option 4: Unmodified generic PDF.js viewer in an iframe**
  * *Pros:* Ships stock controls out of the box.
  * *Cons:* Introduces a separate document/control boundary for React sidebars, selection panels, outline authoring, and synchronized highlight overlays.
* **Option 5: Commercial PDF SDK**
  * *Pros:* Vendor-maintained mobile interactions and authoring.
  * *Cons:* Licensing constraints and a proprietary integration boundary; open-source PDF.js was selected.

## Consequences

* **Positive:** PDF.js owns canvas rendering, render budgets (`maxCanvasPixels`), text/annotation layers, and touch gesture classification while the application maintains a focused browser controller in `shell/pdf/` and pure geometry/state logic in `core/pdf/`.
* **Negative / Trade-offs:** PDF.js does not replace application persistence or PDF export ([ADR002](./002-portable-annotations-and-export.md)); adopting PDF.js alone does not constitute physical iOS/Android gesture acceptance until manual device checks are recorded.
* **Implementation:** [shell/pdf/pdfViewerController.ts](../../shell/pdf/pdfViewerController.ts), [core/pdf/geometry.ts](../../core/pdf/geometry.ts), [components/PDFViewer.tsx](../../components/PDFViewer.tsx), [scripts/prepare-pdfjs.mjs](../../scripts/prepare-pdfjs.mjs), [app/layout.tsx](../../app/layout.tsx); verified by [tests/browser/viewer.spec.ts](../../tests/browser/viewer.spec.ts), [tests/browser/app.spec.ts](../../tests/browser/app.spec.ts), and [docs/4-testing/pdf-viewer-validation.md](../4-testing/pdf-viewer-validation.md).
* **Sources:** [PDF.js layers and distribution layout](https://mozilla.github.io/pdf.js/getting_started/), [PDF.js 6.4.299 generic viewer wiring](https://github.com/mozilla/pdf.js/blob/v6.4.299/web/app.js), [PDF.js API docs](https://mozilla.github.io/pdf.js/api/draft/api.js.html).
