# Software Requirements Specification

Status: Current implementation baseline (`@mintcd/sync-engine@3.0.0` + FCIS architecture, PDF.js `6.4.299`, `pdf-lib` `1.17.1`). Reviewed: 2026-12-30.

PDF Annotation App ("PDF Annotation Studio" / "Annotation Studio" in the UI) is an offline-first PDF reader, document library, and annotation workspace built with React, Vinext, Cloudflare Workers, Cloudflare D1, PDF.js, and `pdf-lib`. This specification defines the observable user and system requirements, verification evidence, and explicit baseline limits.

Related documentation:

- [Use cases](./use-cases.md)
- Architecture: [System & data model](../2-architecture/1-system-and-data-model.md), [PDF viewer & geometry](../2-architecture/2-pdf-viewer-and-geometry-model.md), [PDF proxy & GitHub storage](../2-architecture/3-pdf-proxy-and-github-storage.md), and [Sync, auth & recovery](../2-architecture/4-sync-auth-and-recovery.md)
- Architecture Decision Records: [ADR001](../3-decisions/001-pdfjs-complete-viewer.md)-[ADR004](../3-decisions/004-sync-v3-and-fcis-architecture.md)
- Verification ledgers: [PDF viewer validation](../4-testing/pdf-viewer-validation.md) and [Sync engine validation](../4-testing/sync-engine-validation.md)

## User Requirements

**UR001.** The user can create an account, sign in, sign out with revocable server-backed sessions, and continue working offline on an already initialized device.

**UR002.** The user can open remote PDFs by URL (or from integrated GitHub document storage), organize annotated documents in a searchable library, edit titles and notes, and manage a highlight color legend.

**UR003.** The user can read PDFs comfortably on desktop and mobile with native text selection, smooth touch pinch-zoom and panning, page/zoom controls, jump history, and an editable table of contents.

**UR004.** The user can highlight selected text across lines and pages with portable coordinates, attach LaTeX-capable notes, change colors, delete highlights, and use safe session-scoped undo/redo.

**UR005.** The user can export a downloadable PDF containing the original document content, visible application highlights and notes, and any session outline edits.

**UR006.** Document and annotation edits persist locally offline, synchronize automatically to Cloudflare D1 when online, preserve disjoint concurrent edits, surface conflicts clearly, and offer explicit verified recovery from local IndexedDB corruption without silently discarding data.

## System Requirements

### 1. Document library, accounts, and GitHub storage (`SR101`-`SR109`)

| ID | Requirement | Observable acceptance criterion |
| --- | --- | --- |
| SR101 | Expose session readiness and account state. | The dashboard and document route render session loading, login/signup authentication, or the signed-in workspace according to resolved `AuthSyncProvider` state; live query or sync errors surface visibly rather than appearing as an empty library. |
| SR102 | Present and group the annotated PDF library. | Signed-in users view saved documents composed via pure `composeDocumentSummaries()` and `groupDocumentsBySource()` (`mintcd/documents`, remote origin hostname, or `Local PDFs`), sorted by descending `updatedAt`, with live highlight counts, note previews, and detail drill-down. |
| SR103 | Search across documents, highlights, and notes. | Case-insensitive `filterDocumentSummaries()` (`Ctrl+K` / `Cmd+K`) matches document title, file name, source URL, highlight text, or annotation comment; clearing the query restores the full library. |
| SR104 | Preserve stable document identity across openings. | Remote PDFs derive `sourceKey` as `url-<fnv1a(normalizedUrl)>` (stripping `#fragment` and normalizing GitHub CDN `file` URLs) and open via `/?url=...` and `/api/pdf?url=...`. Local `PdfSource` inputs derive `sourceKey` as `sha256-<first-12-bytes>`. Reopening either resolves the existing `Document` row via `ensurePdfDocument()`. |
| SR105 | Edit document titles and notes from the library. | Users can rename documents, edit or clear annotation comments (`""` in v3 storage, mapped to `null` in UI records), and jump directly from a saved annotation to `/?url=...&annotation=<id>`. |
| SR106 | Manage highlight colors and seed defaults. | When a signed-in replica reports complete empty `HighlightColor` coverage, `useHighlightColors()` seeds four defaults (`#87ceeb` Reference, `#90ee90` Confirmed, `#ff6b6b` Concern, `#d3d3d3` Follow-up) in one atomic transaction. Users can add/edit normalized lowercase `#rrggbb` colors with nonempty trimmed semantics; dashboard deletion refuses to remove the final color. |
| SR107 | Confirm destructive actions and delete documents atomically. | Deleting a document, annotation, or GitHub entry requires explicit confirmation before mutating. Deleting a document executes `deleteDocumentAtomically()` in one `database.transaction(...)` removing all referencing `Annotation` rows and the `Document` row under D1 deferred foreign keys. |
| SR108 | Browse and manage GitHub-hosted PDFs with a local folder cache. | Signed-in users (optionally restricted by `GITHUB_DOCUMENTS_ALLOWED_USER_ID`) can browse configured GitHub folders (`GET /api/github/documents`) cached in `localStorage` (`pdf-annotation:github-documents-replica:v1`). When `GITHUB_DOCUMENTS_TOKEN` is configured, users can upload PDFs (up to `100 MiB`), create folders, rename entries, move files, and delete entries (`POST /api/github/documents`). |
| SR109 | Preserve annotations atomically when GitHub PDFs are renamed or moved. | Renaming or moving a tracked GitHub PDF runs pure `planGithubDocumentRelink()` and executes `applyGithubDocumentRelinkAtomically()` in one `database.transaction(...)` to update in place, merge into an existing target, or migrate to a new `Document` ID while re-parenting all referencing `Annotation` rows. |

### 2. PDF viewer, interaction, and lifecycle (`SR201`-`SR213`)

| ID | Requirement | Observable acceptance criterion |
| --- | --- | --- |
| SR201 | Open both supported source types without uploading local bytes. | A local `PdfSource` opens from a copied `Uint8Array` of its bytes (never detaching the original buffer or uploading it to another device); a remote URL opens through `/api/pdf?url=...`. |
| SR202 | Compose the PDF.js complete viewer layer. | Page layout, rendering queue, text/annotation layers, destinations, and zoom behavior come from pinned `pdfjs-dist` `6.4.299` (`PDFViewer`, `PDFLinkService`, `EventBus`, `PDFFindController`). The app does not maintain a second canvas renderer or custom pinch recognizer. |
| SR203 | Support touch pinch-zoom inside the reader. | Upstream `TouchManager` drives pinch-to-zoom around the gesture origin via pure `computePinchStep()` (`0.1`-`10x`). On physical iOS Safari and Android Chrome, pinching scales the PDF without scaling application chrome and leaves the document readable and navigable. |
| SR204 | Support touch panning and continuous reading. | One-finger scrolling stays native in the viewport container; two-finger panning delegates to `viewer.panBy()`. Panning does not accidentally create highlights or activate links. |
| SR205 | Keep explicit zoom, fullscreen, and layout controls usable. | Zoom in/out, fit width (`page-width`), `Ctrl/Cmd+wheel`, keyboard zoom (`+`/`-`/`0`), panel toggles, device rotation, and fullscreen chrome toggle keep the displayed scale accurate and the document reachable. |
| SR206 | Preserve bounded navigation and jump history. | Page entry clamps to `[1, totalPages]`, internal links and outline targets navigate via `PDFLinkService` / `PDFViewer`, explicit jumps record up to 50 back/forward history entries via pure `recordPageJump()`/`stepPageHistory()`, and external links open safely (`target="_blank"`, `rel="noopener noreferrer"`). |
| SR207 | Support editable document outlines in reader state. | Nested PDF outlines load asynchronously via `pdfDocument.getOutline()` with explicit loading, empty, and error states. Users can add sibling/child outlines, edit, and delete entries using pure `core/pdf/outline.ts`; edits live in session state and export to downloaded PDFs rather than a synced entity. |
| SR208 | Preserve native text selection across lines and pages. | Desktop drag and mobile long-press select text through the PDF.js `.textLayer`. Cross-page `Range` reads walk only text nodes inside `.textLayer` so inter-page gaps and ancestor boxes are excluded; pinching clears selection cleanly. |
| SR209 | Ship a coherent same-origin PDF.js asset bundle. | `scripts/prepare-pdfjs.mjs` copies the matching worker, CMaps, standard fonts, WASM, ICC profiles, viewer images, `LICENSE`, and `version.json` into `public/pdfjs/<version>/`. No runtime CDN worker is required. |
| SR210 | Release viewer-owned resources deterministically. | Changing source or unmounting aborts the lifecycle `AbortController`, destroys `TouchManager`, disconnects `ResizeObserver`, cancels pending animation frames, clears `viewer`/`linkService` documents, destroys `loadingTask` and `l10n`, and prevents obsolete callbacks from updating a newer document. |
| SR211 | Keep server rendering independent of browser APIs. | `PDFViewer` dynamically imports `pdfjs-dist` and `pdfjs-dist/web/pdf_viewer.mjs` only inside a browser `useEffect` after mount; SSR never instantiates a viewer or accesses `window`, `document`, canvas, or workers. |
| SR212 | Bound page rendering to the reader viewport. | PDF.js owns rendering scheduling and canvas pixel caps (`maxCanvasPixels: 8 * 1024 * 1024`, `enableDetailCanvas: true`); the app does not eagerly render full-document bitmaps. |
| SR213 | Guard remote PDF proxy requests against SSRF and invalid redirects. | Pure `validateRemotePdfUrl()` (`core/pdf/outboundPolicy.ts`) enforces `http:`/`https:`, rejects private/local IPv4/IPv6 and `.localhost`/`.local`/`.internal` hosts, and strips credentials; `fetchRemotePdfWithSafeRedirects()` follows at most 4 manual redirects (re-validating every hop) under a 30-second timeout, forwards `Range`, and sets `private, no-store` and `nosniff`. |

### 3. Annotations, portable geometry, notes, and export (`SR301`-`SR309`)

| ID | Requirement | Observable acceptance criterion |
| --- | --- | --- |
| SR301 | Create page-specific highlights atomically from selected text. | Choosing a highlight color executes `createHighlightsAtomically()`, inserting one `Annotation` row per selected page (`annotation_<uuid>`, `document` FK, `pageIndex`, selected text, timestamps, color, `comment: ""`, and serialized version-1 position JSON) and updating `Document.updatedAt` in one transaction. |
| SR302 | Preserve version-1 portable coordinate compatibility. | Stored positions follow `{ version: 1, kind: "pdf-highlight", pageIndex, rect, segmentRects }` in unrotated top-left PDF page units relative to the visible CropBox/MediaBox intersection (without multiplying by `UserUnit` or storing zoom/rotation/CSS pixels). `normalizePdfPosition()` rejects malformed, non-finite, or negative-size payloads without crashing or mutating rows. |
| SR303 | Maintain alignment across zoom, rotation, crop boxes, and `UserUnit`. | Pure `core/pdf/geometry.ts` converts DOM client rectangles and stored positions through PDF.js page viewports across rotations `0/90/180/270`, nonzero crop boxes, `UserUnit`, and CSS scaling. Selecting a sidebar item or `?annotation=<id>` reveals the page and highlights the selected overlay. |
| SR304 | Support color, LaTeX note editing, and deletion. | Users can change highlight color, edit notes with KaTeX math preview (`AnnotationNoteEditor` + pure `core/pdf/latex.ts`), and delete highlights. Dirty blur guards prevent stale DOM text from overwriting incoming remote note updates. |
| SR305 | Provide conflict-aware session undo/redo. | Reader undo/redo keeps up to 50 session-only batches driven by pure `core/pdf/viewerState.ts`. Before replaying, fresh async `readAnnotationById()` reads compare canonical content (`annotationContentKey()`, ignoring `updatedAt`); if another edit changed or deleted the row, stale history clears and an alert preserves the current row. |
| SR306 | Treat application rows as the sole annotation source of truth. | Overlays and sidebars project live local `Annotation` rows via `useLiveQuery`. Incoming sync updates redraw overlays without emitting echo mutations; PDF.js `AnnotationEditorType.DISABLE` prevents competing editor storage, and embedded PDF annotations display without automatic import. |
| SR307 | Report persistence status truthfully. | Toolbar (`derivePersistenceStatus()`) and dashboard (`syncPresentation()`) badges distinguish `loading`/`opening`, `syncing`, `queued` (offline or `pendingCount > 0`), `synced`, and `error`. Rendered overlays or PDF downloads are never presented as remote sync confirmation. |
| SR308 | Export visible annotations and edited outlines into a downloadable PDF. | Pure `exportAnnotatedPdf()` (`core/pdf/export.ts`, `pdf-lib` `1.17.1`) derives PDF user-space `Rect` and `QuadPoints` from the same canonical coordinates, writes standard `/Highlight` annotations with `/C`, `/CA`, `/Contents`, `/AP`, `/F = 4`, dates, and `NM = row.id` (replacing prior matching `NM` entries across pages while retaining unrelated annotations), and writes/clears outlines only when explicitly edited. |
| SR309 | Preserve unchanged bytes and report export failures. | Exporting with zero rows and no outline edits returns an exact copied `Uint8Array` of the source bytes. Writer errors surface in the workspace alert without claiming the original file was modified; download object URLs revoke after 30 seconds. |

### 4. Synchronization, authentication, FCIS boundaries, and recovery (`SR401`-`SR416`)

| ID | Requirement | Observable acceptance criterion |
| --- | --- | --- |
| SR401 | Declare the categorical synchronized schema explicitly. | `sync.config.ts` declares `Document`, `Annotation` (`document: 'Document'` FK), and `HighlightColor` with total non-null arrows (`framework: 'vinext'`, `binding: 'DB'`, `endpoint: '/api/sync'`, `dbName: 'pdf-annotation'`, `replica: 'partial'`, `snapshotPageSize: 50`). |
| SR402 | Validate and generate sync artifacts locally without touching remote D1. | `npm run sync` validates the schema across SQL/KV/D1 projections and generates `migrations/0004_sync_v3_initial.sql` and `lib/sync.ts`; `npm run sync:check` validates without writing. |
| SR403 | Enforce strict Functional Core / Imperative Shell boundaries. | ESLint `pdf-annotation/fcis-pure-core` in `eslint.config.mjs` forbids React, Next/Vinext, Cloudflare, `pdfjs-dist`, browser globals, timers, dialogs, and `shell/`/`components/`/`lib/sync` imports inside `core/**`. |
| SR404 | Persist mutations locally before network delivery. | `database.from(...).[insert/update/delete]` and `database.transaction(...)` persist optimistically in IndexedDB under Kleene $K_3$ without requiring connectivity. |
| SR405 | Preserve disjoint concurrent edits and surface conflicts. | Default `field` OCC guards on `.update()` allow disjoint concurrent field patches (e.g., `comment` and `color`) to commute cleanly on rebase, while competing same-field edits roll back and emit `ConflictEvent`s surfaced by `SyncRecoveryDialog`. |
| SR406 | Isolate live query updates from sync status transitions. | `<SyncProvider>` keeps `status` and `conflicts` outside React Context; `useLiveQuery` refreshes only when matching entities change and deduplicates unchanged row results structurally. |
| SR407 | Partition each account by `scope = "user:{normalizedUserId}"`. | Signed-in accounts mount `<SyncProvider scope={session.streamId} swUrl={false}>` sharing `dbName: "pdf-annotation"` partitioned by `scope`, coordinated via Web Locks and `BroadcastChannel`. Anonymous sessions do not mount `<SyncProvider>`. |
| SR408 | Distinguish verified online session bootstrap from offline recovery. | 2xx `/api/auth/session` updates the cached selector (`pdf-annotation:last-verified-session`); offline state or fetch `TypeError` reopens the cached scope without signing out; non-2xx responses surface `sessionError`. |
| SR409 | Treat cached local identity solely as a recovery selector. | `shell/browser/syncSessionCache.ts` recomputes `streamId` on read, clears on verified sign-out, ignores storage exceptions, and grants zero server access. |
| SR410 | Clean up active engine leases on sign-out and account switches. | Switching accounts or calling `logoutSync()` clears `defaultBrowserEngineRegistry` before revoking the server session or mounting a replacement scope. |
| SR411 | Authenticate sessions with revocable opaque cookies and fail-closed sync authorization. | Login/signup issue a 64-hex-char random `HttpOnly; SameSite=Lax` cookie (`pdf_annotation_session`, `Secure` on HTTPS) storing only its SHA-256 hash and 30-day expiry in D1 `auth_sessions`. `authorize.ts` short-circuits cross-origin requests (`Origin` / `Sec-Fetch-Site`) BEFORE touching D1, verifies `readTrustedSession()`, and enforces `operation.scope === session.streamId` and every pushed `tx.meta.scope === operation.scope`. |
| SR412 | Separate authorization failures from domain conflicts. | Failed sync authorization returns HTTP `403` and leaves pending local transactions durable in IndexedDB. |
| SR413 | Retire legacy writer endpoints and service worker cleanly. | Legacy `/api/sync/pull`, `/api/sync/push`, `/api/documents`, `/api/annotations`, and `/api/operations` return HTTP `410` (`no-store`); `/sw.sync.js` activates solely to call `self.registration.unregister()`. |
| SR414 | Make D1 schema rollout explicit. | `npm run db:local:migrate` and `npm run db:remote:migrate` apply `0004_sync_v3_initial.sql` and `0003_auth_sessions.sql` explicitly (preserving existing `users` and avoiding the historical seed UPSERT in `0001_pdf_annotation_sync.sql`). Local dev defaults to local D1 unless `SYNC_REMOTE_BINDINGS=true`. |
| SR415 | Offer explicit, verified recovery for local IndexedDB corruption. | `SyncRecoveryDialog` surfaces OCC rebase conflicts (**Dismiss**) and sync errors (**Keep working**, **Retry**). Only identified local IndexedDB corruption (`isLocalSyncStorageError()`) adds **Reset and reload**, requiring a verified matching online session, acquiring Web Lock `sync-engine:${scope}`, clearing the registry, deleting only `pdf-annotation`, and preserving the `localStorage` GitHub folder cache. |
| SR416 | Stay inside Cloudflare D1 Free-plan 50-call invocation limits. | `snapshotPageSize: 50` and batched D1 commits are verified in `tests/syncD1Budget.test.ts` under a strict 50-call Miniflare D1 harness across multi-entity inserts, disjoint field patches, atomic GitHub document migration, atomic document cascade delete, `pull`, and `snapshot`. |

## Verification Evidence and Baseline Limits

### Automated test coverage

| Suite & command | Scope & observed status | Test files |
| --- | --- | --- |
| Node + Miniflare D1 unit suite (`npm test` - 39 passing tests) | Version-1 geometry across rotations/crop boxes/`UserUnit`, `pdf-lib` export & `NM` dedupe, SSRF outbound policy & redirect checks, immutable outline tree reducer, viewer jump/undo/conflict state machines, library/relink/highlight-color domain logic, GitHub tree planners & replica cache, opaque session tokens & fail-closed `authorize.ts`, sync recovery/reset, and strict 50-call Miniflare D1 budgets. | [pdfGeometry.test.ts](../../tests/pdfGeometry.test.ts), [pdfExport.test.ts](../../tests/pdfExport.test.ts), [outboundPolicy.test.ts](../../tests/outboundPolicy.test.ts), [outline.test.ts](../../tests/outline.test.ts), [viewerState.test.ts](../../tests/viewerState.test.ts), [domainLibrary.test.ts](../../tests/domainLibrary.test.ts), [githubDocuments.test.ts](../../tests/githubDocuments.test.ts), [serverSession.test.ts](../../tests/serverSession.test.ts), [syncRecovery.test.ts](../../tests/syncRecovery.test.ts), [syncD1Budget.test.ts](../../tests/syncD1Budget.test.ts) |
| Viewer browser suite (`npm run test:browser` - 27 passed, 1 desktop touch skip) | Real PDF.js worker rendering, outline/link navigation, selection/zoom geometry, CDP-emulated mobile pinch/pan/scroll, abort cleanup, React workspace undo/redo/export over v3 `MemoryInstance` stub, and note-editor blur conflict guard. | [viewer.spec.ts](../../tests/browser/viewer.spec.ts), [app.spec.ts](../../tests/browser/app.spec.ts), [notes.spec.ts](../../tests/browser/notes.spec.ts) |
| Real local-D1 sync suite (`npm run test:sync` - passed) | Real `AuthSyncProvider` + `<SyncProvider>`, opaque D1 sessions, native IndexedDB/Web Locks, D1 persistence across reloads, fresh-browser snapshot bootstrap, cross-account `POST /api/sync` `403`, retired `410` routes, and logout token revocation. | [sync.spec.ts](../../tests/integration/sync.spec.ts) |

### Explicit baseline limits

- **Physical mobile gesture acceptance:** Desktop Chromium and Pixel 7 CDP emulation validate layout and event wiring, not real touch feel. Physical iOS Safari and Android Chrome acceptance remains tracked as pending in [pdf-viewer-validation.md](../4-testing/pdf-viewer-validation.md).
- **Offline scope:** Offline editing works within an already-initialized account scope (reopening via the cached local selector). First-visit remote PDF loading requires connectivity because remote PDFs are not cached in a Service Worker Cache Storage layer.
- **Local files & library route:** Local `PdfSource` byte opening is supported at the viewer/controller boundary, while the public route (`/?url=...`) opens URL-backed PDFs (and GitHub-hosted uploads). Local file bytes are never uploaded by sync.
- **Authentication password hashing:** Account passwords use SHA-256 hashes in D1 `users`, while session cookies use 256-bit random opaque tokens stored hashed in `auth_sessions`.
- **Legacy data adoption:** Upgrading to v3 `app_*`/`sync_*` starts fresh without auto-importing legacy `se_pdf_annotation_*` or v1 tables.
- **Out of scope:** OCR for image-only PDFs, automatic import of embedded PDF annotations into app rows, synchronized document outlines, and cross-client transactional undo logs.
