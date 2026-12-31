# ADR002 - Preserve portable annotation positions and companion PDF export

* **Status:** Accepted (sync/storage boundary later updated by [ADR004](./004-sync-v3-and-fcis-architecture.md))
* **Date:** 2026-10-18 (Updated: 2026-12-30)

## Context

[SRS SR301-SR309](../1-requirements/srs.md) require durable highlight positions that survive viewer upgrades, zoom changes, page rotation, nonzero crop boxes, and `UserUnit` scaling, plus downloading an annotated PDF containing highlights, notes, and edited outlines.

Browser selection rectangles are CSS pixels, PDF.js viewports apply scale/rotation/crop transforms, and PDF annotations use bottom-left PDF user-space `Rect` and `QuadPoints`. Treating any two coordinate systems as interchangeable shifts rendered or exported highlights. Inspection of the retired EmbedPDF normalized-page path confirmed raw unrotated top-left coordinates relative to the visible CropBox/MediaBox intersection without multiplying by `UserUnit`.

Note: [ADR004](./004-sync-v3-and-fcis-architecture.md) updates the synchronization layer to `@mintcd/sync-engine@3.0.0` with FCIS boundaries, while the portable version-1 geometry contract, application-owned annotation source of truth, conflict-aware undo/redo, and `pdf-lib` export architecture remain active.

## Decisions

### Preserve the version-1 portable coordinate contract

- Retain `{ version: 1, kind: "pdf-highlight", pageIndex, rect, segmentRects }` serialized as JSON in `Annotation.position`, independent of both retired EmbedPDF types and PDF.js internal objects.
- Measure rectangles in unrotated top-left PDF page units relative to the visible CropBox/MediaBox intersection (`pageIndex` zero-based). Never persist zoom factors, rotation angles, device pixel ratio, scroll offsets, or DOM client pixels.
- Validate stored positions with pure `normalizePdfPosition()` ([core/domain/records.ts](../../core/domain/records.ts)) before painting overlays or exporting, ignoring invalid records without crashing or rewriting saved rows.

### Convert explicitly at the viewport and export boundaries

- Implement pure conversion helpers in [core/pdf/geometry.ts](../../core/pdf/geometry.ts) (`geometryFromSelectionRects`, `viewportRectToPdfRect`, `pdfRectToViewportRect`, `pdfRectToPageCoordinates`, `positionToViewportRects`) against a minimal `PdfViewportLike` interface.
- Walk only text nodes inside `.textLayer` when reading DOM ranges so cross-page selections never capture ancestor page boxes, and emit one highlight row per selected page.

### Keep application rows as the single annotation source of truth

- Project highlight overlays and the annotation sidebar directly from live synchronized `Annotation` rows (`useLiveQuery`); incoming sync changes update projections without emitting echo mutations.
- Drive bounded session undo/redo (50 batches) through pure [core/pdf/viewerState.ts](../../core/pdf/viewerState.ts) (`planHistoryReplay`, `annotationContentKey`). Before replaying, perform fresh async `readAnnotationById()` reads and compare canonical content ignoring `updatedAt`; if an incoming edit or deletion changed the row, clear stale history and alert the user without overwriting.

### Use `pdf-lib` as a dedicated companion PDF writer

- Pin `pdf-lib` **`1.17.1`** in pure [core/pdf/export.ts](../../core/pdf/export.ts) (`exportAnnotatedPdf(data, rows, outline?)`) to load original bytes and emit standard `/Highlight` annotations (`/Rect`, `/QuadPoints`, `/C`, `/CA = 0.35`, `/Contents`, `/AP` multiply stream, `/F = 4`, `/CreationDate`, `/M`, `/NM = row.id`).
- Replace existing annotations whose `NM` matches any exported row ID across all pages so repeated exports and page moves do not duplicate highlights, while preserving unrelated source annotations.
- Keep editable outlines in reader session state powered by pure [core/pdf/outline.ts](../../core/pdf/outline.ts): omitting `outline` preserves the source tree, passing `[]` deletes `/Outlines`, and passing edited nodes writes nested destinations and URI actions. Return an exact byte copy when neither rows nor outline edits are present.
- Pass a copied `Uint8Array` buffer to PDF.js for local sources so worker transfers never detach the original bytes needed for reopening or export.

## Options Considered

* **Option 1: Version-1 unrotated page coordinates + pure `core/pdf/` geometry/export + `pdf-lib` (Chosen)**
  * *Pros:* Decouples durable annotations from viewer libraries; handles rotation, nonzero crop boxes, and `UserUnit` consistently across screen overlays and exported PDFs; unit-testable in Node against real PDF.js viewports.
  * *Cons:* Requires maintaining a focused geometry and export layer and validating compatibility against real user documents.
* **Option 2: Store PDF.js annotation editor objects or use PDF.js editor storage as a second store**
  * *Pros:* Uses built-in viewer serialization.
  * *Cons:* Couples persisted rows to a viewer-specific format and introduces reconciliation and echo-write bugs against synchronized rows.
* **Option 3: Store CSS rectangles or viewport percentages**
  * *Pros:* Simple overlay positioning at fixed orientation.
  * *Cons:* Breaks portability across page rotation, crop offsets, and standard PDF annotation export.
* **Option 4: Flatten highlights onto page content streams or download untouched source PDFs**
  * *Pros:* Simpler writer or zero export logic.
  * *Cons:* Drops editability/note interoperability in external PDF readers or removes an existing application feature.

## Consequences

* **Positive:** Coordinate math, outline editing, undo conflict checks, and PDF output are strictly pure in `core/pdf/` and verified deterministically in Node ([tests/pdfGeometry.test.ts](../../tests/pdfGeometry.test.ts), [tests/pdfExport.test.ts](../../tests/pdfExport.test.ts), [tests/outline.test.ts](../../tests/outline.test.ts), [tests/viewerState.test.ts](../../tests/viewerState.test.ts)). Repeated exports remain idempotent per highlight ID.
* **Negative / Trade-offs:** Export is a downloaded copy rather than an in-place rewrite of remote or local files; reopening an exported PDF does not auto-import embedded annotations into app rows; no real legacy saved-document corpus was available for before/after visual diffing (tracked in [pdf-viewer-validation.md](../4-testing/pdf-viewer-validation.md)).
* **Implementation:** [core/pdf/geometry.ts](../../core/pdf/geometry.ts), [core/pdf/export.ts](../../core/pdf/export.ts), [core/pdf/outline.ts](../../core/pdf/outline.ts), [core/pdf/viewerState.ts](../../core/pdf/viewerState.ts), [core/domain/records.ts](../../core/domain/records.ts), [shell/browser/download.ts](../../shell/browser/download.ts), [components/PDFViewer.tsx](../../components/PDFViewer.tsx), [components/DocumentOutlineSidebar.tsx](../../components/DocumentOutlineSidebar.tsx); verified by [tests/pdfGeometry.test.ts](../../tests/pdfGeometry.test.ts), [tests/pdfExport.test.ts](../../tests/pdfExport.test.ts), [tests/outline.test.ts](../../tests/outline.test.ts), [tests/viewerState.test.ts](../../tests/viewerState.test.ts), and [tests/browser/app.spec.ts](../../tests/browser/app.spec.ts).
* **Sources:** [PDF.js page viewport API](https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib-PDFPageProxy.html), [pdf-lib PDFDocument API](https://pdf-lib.js.org/docs/api/classes/pdfdocument).
