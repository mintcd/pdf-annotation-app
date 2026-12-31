# PDF viewer verification and mobile acceptance

Date: 2026-12-30 (original viewer release: 2026-10-18). Requirements: [SRS SR201-SR213, SR301-SR309](../1-requirements/srs.md). Decisions: [ADR001](../3-decisions/001-pdfjs-complete-viewer.md), [ADR002](../3-decisions/002-portable-annotations-and-export.md), [ADR004](../3-decisions/004-sync-v3-and-fcis-architecture.md).

Implementation status and observed verification are recorded separately. Adopting PDF.js does not establish physical-device touch gesture quality until iOS Safari and Android Chrome checks pass.

## Recorded production deployment (earlier viewer release)

An earlier viewer release deployed on 2026-10-18 to [pdf-annotation.dangminh2208.workers.dev](https://pdf-annotation.dangminh2208.workers.dev) (Worker version `4483759f-c720-450f-b478-dcbfd72e6478`, previous `31f30e61-6ab9-4d41-bb0c-2ecdfec4c44b`) with live HTTP smoke checks and PDF.js `6.4.299` asset digest verification. That release predates the 2026-12-30 FCIS and `@mintcd/sync-engine@3.0.0` refactor tracked in [sync-engine-validation.md](./sync-engine-validation.md).

## Automated and browser checks

Run from the repository root:

```sh
npm run sync:check
npm run typecheck
npm run lint
npm test
npm run build
npm run test:browser
```

### Evidence ledger (updated 2026-12-30)

| Check | Status | Evidence or limitation |
| --- | --- | --- |
| Strict TypeScript | Passed | `npm run typecheck` (`strict: true`) passes across `core/`, `shell/`, `app/`, `components/`, and `tests/`. |
| ESLint + FCIS purity | Passed | `npm run lint` passes with 0 errors and 0 warnings, enforcing `pdf-annotation/fcis-pure-core` on `core/**` and React 19 hook rules. |
| Production build & assets | Passed | `npm run build` passes; `dist/client/pdfjs/6.4.299/` contains the matching worker, CMaps, standard fonts, WASM, ICC profiles, viewer images, `LICENSE`, and `version.json`. |
| Coordinate, SSRF, outline & viewer-state unit suite | Passed | `npm test` passes all 39 tests including [pdfGeometry.test.ts](../../tests/pdfGeometry.test.ts) (rotations `0/90/180/270`, offset crop boxes, `UserUnit` `1/3`, CSS scaling, hit testing, pinch bounds), [outboundPolicy.test.ts](../../tests/outboundPolicy.test.ts), [outline.test.ts](../../tests/outline.test.ts), and [viewerState.test.ts](../../tests/viewerState.test.ts). |
| Existing saved-document corpus | Pending | Constructed version-1 fixtures pass; no actual legacy saved-document corpus was available for before/after visual comparison. |
| PDF export | Passed (automated) | [tests/pdfExport.test.ts](../../tests/pdfExport.test.ts) reads exported PDFs back via PDF.js and verifies highlights, colors, notes, dates, print-intent pixel rendering on a rotated/cropped `UserUnit=2` page, `NM` replacement across page moves, unchanged-byte preservation, and nested/Unicode/cleared outlines. Independent third-party PDF reader acceptance remains pending. |
| Controller browser integration | Passed | [tests/browser/viewer.spec.ts](../../tests/browser/viewer.spec.ts) passes across desktop and Pixel 7 mobile emulation (real PDF.js worker, local/proxied sources, outline/link navigation, zoom alignment, CDP-simulated pinch/two-finger pan/one-finger scroll, abort cleanup/reopen). |
| React workspace integration | Passed | [tests/browser/app.spec.ts](../../tests/browser/app.spec.ts) passes 8 executions (4 cases x 2 projects) exercising real `PDFViewer`, sidebars, highlight creation/editing, undo/redo, incoming-edit conflict protection, outline authoring, and downloaded-PDF readback over the v3 `MemoryInstance` sync stub. |
| Annotation note editor | Passed | [tests/browser/notes.spec.ts](../../tests/browser/notes.spec.ts) passes across both projects verifying incoming prop changes, blur persistence, and dirty-draft conflict protection. |
| Physical iOS Safari | Pending | Requires a physical iOS device; follow the procedure below. |
| Physical Android Chrome | Pending | Requires a physical Android device; follow the procedure below. |

Update this ledger only with observed runs and preserve material environment limitations.

## Test fixture scope notes

- `npm run test:browser` ran on 2026-12-30 with **27 passed, 1 intentional desktop touch skip (28.1s)** against standalone Vite fixtures (`tests/fixtures/viewer/`, port `4175`) using the v3 `MemoryInstance`-backed stub ([syncStub.tsx](../../tests/fixtures/viewer/syncStub.tsx)).
- Inspection of the retired EmbedPDF normalized-page path supports storing raw unrotated top-left coordinates relative to the visible CropBox/MediaBox intersection without multiplying by `UserUnit`.

## Physical-device acceptance procedure

Test the built application over a device-accessible origin on both physical iOS Safari and physical Android Chrome using: (a) a multi-page text PDF with internal links, a nested outline, and existing highlights; (b) a large multi-page PDF; and (c) a PDF with `90/180/270`-degree pages and an offset crop box. Record the PDF.js version, app revision, device model, OS/browser version, and auth state.

1. **Source loading (`SR201`):** Open a remote URL through the dashboard and exercise local bytes via a device-accessible `PdfSource` fixture. Confirm pages and saved annotations load with no worker/network errors.
2. **Continuous reading (`SR204`):** At fit width, scroll across pages with one finger. Confirm smooth document scrolling with no accidental highlight actions or link activations.
3. **Pinch zoom (`SR203`):** Pinch around text near the center and near page edges to ~200%-300% across several zoom-in/zoom-out cycles. Confirm target content stays reachable, chrome does not scale unexpectedly, and text sharpens.
4. **High-zoom panning (`SR204`):** Pan to both horizontal edges and continue vertically starting over text, blank space, and a highlight. Confirm no stuck gestures or accidental selection actions.
5. **Explicit controls & rotation (`SR205`):** Exercise zoom buttons, fit width, sidebar toggles, portrait/landscape rotation, and fullscreen chrome toggle. Confirm fit width recalculates and controls remain usable.
6. **Selection & geometry (`SR208`, `SR301`-`SR303`):** Long-press to select a word, extend across lines, and highlight after zooming and on rotated/cropped pages. Confirm overlay alignment and that subsequent pan/pinch does not create highlights.
7. **Navigation & outlines (`SR206`-`SR207`, `SR303`):** Follow outline entries and internal links, use jump Back/Forward, select sidebar items, open an `?annotation=<id>` deep link, and add/edit/delete outline entries.
8. **Editing & persistence (`SR304`-`SR307`):** Change color, edit a note, delete a highlight, reload to verify agreement, and test second-client propagation when signed in (recording remote sync separately from local persistence).
9. **Export (`SR308`-`SR309`):** Download the PDF and inspect it in an independent viewer to confirm content, highlights, colors, notes, and edited outlines render cleanly.
10. **Lifecycle & cancellation (`SR210`):** Switch documents mid-load, close/reopen, and retry after a failed remote URL to confirm clean state isolation.

For any failure, record starting scale/page, gesture, expected vs. observed result, reproduction rate, and a screen recording if available.
