# A linear walkthrough of PDF Annotation App

How does a PDF URL entered on the dashboard (or selected from GitHub storage) turn into a PDF.js reader with portable version-1 highlights, KaTeX notes, conflict-safe undo/redo, editable outlines, `pdf-lib` export, opaque D1 sessions, and local-first Cloudflare D1 synchronization?

The codebase follows **Functional Core, Imperative Shell (FCIS)** - enforced mechanically in [eslint.config.mjs](../../eslint.config.mjs):

- **`core/` (Functional Core):** 100% pure, deterministic functions operating on plain values (zero React, DOM globals, `pdfjs-dist`, `fetch`, IndexedDB, `localStorage`, `cloudflare:workers`, timers, or dialogs).
- **`shell/`, `app/`, `components/`, `lib/sync.ts` (Imperative Shell):** thin adapters executing I/O, PDF.js lifecycle, DOM events, Cloudflare D1 queries, GitHub API calls, and React rendering over the pure core.

This guide traces one concrete user journey linearly through the implemented pipeline:

```mermaid
flowchart LR
    CFG["sync.config.ts<br/>Categorical v3 schema & CLI gen"]
    AUTH["Opaque Auth & Sync Shell<br/>AuthSyncProvider.tsx · lib/sync.ts"]
    DASH["Dashboard & Pure Domain<br/>Dashboard.tsx · core/domain/"]
    SOURCE["Source, SSRF Proxy & GitHub<br/>core/pdf/ · /api/pdf · /api/github/documents"]
    VIEWER["PDF.js Shell & Pure Geometry<br/>shell/pdf/ · core/pdf/geometry.ts"]
    WS["PDF Workspace & Pure State<br/>PDFViewer.tsx · core/pdf/viewerState.ts · outline.ts"]
    EXPORT["Pure PDF Export Writer<br/>core/pdf/export.ts (pdf-lib)"]
    SYNC["POST /api/sync & D1<br/>authorize.ts · D1RemoteStorage"]
    REC["Recovery UI<br/>SyncRecoveryDialog.tsx · core/auth/syncRecovery.ts"]

    CFG --> AUTH --> DASH --> SOURCE --> VIEWER --> WS --> EXPORT
    DASH --> SYNC
    WS --> SYNC
    AUTH --> REC
    SYNC --> REC
```

For behavioral requirements, see the [SRS](../1-requirements/srs.md) and [Use cases](../1-requirements/use-cases.md). For deeper models and trade-offs, see `docs/2-architecture/` and [ADR001](../3-decisions/001-pdfjs-complete-viewer.md)-[ADR004](../3-decisions/004-sync-v3-and-fcis-architecture.md).

## 1. The running example

Suppose user `alice` signs into PDF Annotation Studio and opens:

```text
https://cdn.mintcd.dev/?file=https://github.com/mintcd/documents/blob/main/papers/sync.pdf#page=2
```

1. Pure `createRemotePdfSource()` strips `#page=2`, normalizes the GitHub CDN URL, computes `documentKey = "url-<fnv1a>"`, and derives `name = "sync.pdf"`.
2. `alice` selects a sentence on a rotated page, highlights it in `#90ee90` (`Confirmed`), adds a KaTeX note (`$O(n \log n)$`), adds a custom outline entry, and downloads the annotated PDF.
3. Edits persist locally in IndexedDB under Kleene $K_3$ with default `field` OCC guards and synchronize via binary `POST /api/sync` to Cloudflare D1 (`app_*` / `sync_*`).
4. When `alice` deletes the document (or renames/moves the PDF in GitHub storage), `Document` and all referencing `Annotation` rows update or delete together inside **one atomic `database.transaction(...)`** enforced by D1 deferred composite foreign keys.

## 2. Stage 1 - Categorical v3 schema and CLI generation

Open [sync.config.ts](../../sync.config.ts). It declares three entities with total non-null arrows and a real internal entity reference using `defineSchema` and `defineSyncConfig` from `@mintcd/sync-engine` (`^3.0.0`):

- `Document`: `{ sourceKey, sourceType, sourceUrl, fileName, title, createdAt, updatedAt }`
- `Annotation`: `{ document: 'Document', pageIndex: Int, text, color, comment, position, createdAt, updatedAt }`
- `HighlightColor`: `{ semantics }` (keyed by normalized `#rrggbb`)

Running `npm run sync` validates the schema across SQL remote, Ordered KV complete/partial, and D1 checks, and generates:

- [migrations/0004_sync_v3_initial.sql](../../migrations/0004_sync_v3_initial.sql) (`app_Document`, `app_Annotation`, `app_HighlightColor`, `sync_*`, deferred composite FKs, and `__sync_check__`)
- [lib/sync.ts](../../lib/sync.ts) (`'use client'` exporting schema-bound `{ SyncProvider, useSyncEngine, useLiveQuery, useDatabase, useSyncStatus }`)

Server wrappers stay thin:

- [authorize.ts](../../authorize.ts) exports fail-closed async `authorize: AuthorizeFn`, short-circuiting cross-origin checks via pure `evaluateSyncRequestOrigin()` before querying D1 `auth_sessions` via [shell/server/session.ts](../../shell/server/session.ts) and calling pure `evaluateSyncAuthorization()` ([core/auth/syncServerAuth.ts](../../core/auth/syncServerAuth.ts)).
- [app/api/sync/route.ts](../../app/api/sync/route.ts) wires `D1RemoteStorage` + `handleSyncRequest()` + `authorize`.

**Checkpoints:** `npm run sync:check`, [tests/serverSession.test.ts](../../tests/serverSession.test.ts), and [tests/syncD1Budget.test.ts](../../tests/syncD1Budget.test.ts).

## 3. Stage 2 - Worker entry, opaque sessions, and `AuthSyncProvider`

Cloudflare Worker requests enter [worker/index.ts](../../worker/index.ts) and dispatch to Vinext. Server routes read bindings through `getEnv()` ([shell/server/env.ts](../../shell/server/env.ts)).

[app/page.tsx](../../app/page.tsx) wraps `Dashboard` or `PdfDocumentPage` in [shell/sync/AuthSyncProvider.tsx](../../shell/sync/AuthSyncProvider.tsx) alongside [components/SyncRecoveryDialog.tsx](../../components/SyncRecoveryDialog.tsx):

1. `AuthSyncProvider` checks `navigator.onLine` and fetches `GET /api/auth/session` (`cache: "no-store"`).
2. [app/api/auth/session/route.ts](../../app/api/auth/session/route.ts) calls `readTrustedSession()` ([shell/server/session.ts](../../shell/server/session.ts)), which validates the 64-hex-char `pdf_annotation_session` cookie via pure [core/auth/sessionPolicy.ts](../../core/auth/sessionPolicy.ts), hashes it with SHA-256, joins `auth_sessions` + `users`, and maps `userId -> streamId: "user:<id>"` via pure [core/auth/syncIdentity.ts](../../core/auth/syncIdentity.ts).
3. A verified 2xx response caches the account selector in `localStorage` via [shell/browser/syncSessionCache.ts](../../shell/browser/syncSessionCache.ts). Offline reloads or fetch `TypeError`s reopen the cached scope without signing out.
4. When authenticated, `AuthSyncProvider` mounts `<SyncProvider scope={session.streamId} swUrl={false}>` sharing `dbName: "pdf-annotation"` partitioned by `scope`. Switching accounts or signing out clears `defaultBrowserEngineRegistry`.

**Checkpoints:** [tests/syncRecovery.test.ts](../../tests/syncRecovery.test.ts).

## 4. Stage 3 - Pure domain core, modular dashboard, and GitHub storage

Inside [components/Dashboard.tsx](../../components/Dashboard.tsx) and `components/dashboard/*`:

1. Reactive `useLiveQuery` hooks read `Document`, `Annotation`, and `HighlightColor` ([shell/sync/useHighlightColors.ts](../../shell/sync/useHighlightColors.ts)) directly from IndexedDB without re-rendering on sync status changes.
2. Pure functions in [core/domain/records.ts](../../core/domain/records.ts) and [core/domain/library.ts](../../core/domain/library.ts) hydrate UI types (`documentFromRow`, `annotationFromRow`), compose/search/group the library (`composeDocumentSummaries`, `filterDocumentSummaries`, `groupDocumentsBySource`), and plan atomic deletes (`buildDocumentDeletePlan`) and GitHub document relinking (`planGithubDocumentRelink`).
3. [components/dashboard/GithubStoragePanel.tsx](../../components/dashboard/GithubStoragePanel.tsx) hydrates folder snapshots from [shell/browser/githubDocumentsReplicaStore.ts](../../shell/browser/githubDocumentsReplicaStore.ts) (backed by pure [core/github/replica.ts](../../core/github/replica.ts)) while calling `/api/github/documents` ([app/api/github/documents/route.ts](../../app/api/github/documents/route.ts) -> [shell/server/githubApi.ts](../../shell/server/githubApi.ts) -> pure tree planners in [core/github/documents.ts](../../core/github/documents.ts)).
4. Deleting a document calls `deleteDocumentAtomically()`, and renaming/moving a tracked GitHub PDF calls `applyGithubDocumentRelinkAtomically()` - each committing inside **one atomic `database.transaction(...)`**.

**Checkpoints:** [tests/domainLibrary.test.ts](../../tests/domainLibrary.test.ts) and [tests/githubDocuments.test.ts](../../tests/githubDocuments.test.ts).

## 5. Stage 4 - Source normalization, SSRF-guarded `/api/pdf`, and PDF.js shell

Opening `/?url=...`:

1. [components/PdfDocumentPage.tsx](../../components/PdfDocumentPage.tsx) validates the URL via pure `createRemotePdfSource()` ([core/pdf/source.ts](../../core/pdf/source.ts)), subscribes to the matching `Document` row via `useLiveQuery`, and mounts [components/PDFViewer.tsx](../../components/PDFViewer.tsx).
2. `PDFViewer` runs `ensurePdfDocument()` ([shell/sync/syncWrites.ts](../../shell/sync/syncWrites.ts) -> pure `planDocumentUpsert()`), then launches [shell/pdf/pdfViewerController.ts](../../shell/pdf/pdfViewerController.ts) inside a browser `useEffect` with an `AbortController`.
3. [app/api/pdf/route.ts](../../app/api/pdf/route.ts) delegates URL safety to pure `validateRemotePdfUrl()` ([core/pdf/outboundPolicy.ts](../../core/pdf/outboundPolicy.ts)) and manual redirect streaming to [shell/server/outboundPdfFetch.ts](../../shell/server/outboundPdfFetch.ts).

**Checkpoints:** [tests/outboundPolicy.test.ts](../../tests/outboundPolicy.test.ts) and [tests/browser/viewer.spec.ts](../../tests/browser/viewer.spec.ts).

## 6. Stage 5 - Pure geometry, highlights, notes, undo/redo, outlines, and export

1. Text selection walks `.textLayer` text nodes and calls pure `geometryFromSelectionRects()` ([core/pdf/geometry.ts](../../core/pdf/geometry.ts)). [components/SelectionPanel.tsx](../../components/SelectionPanel.tsx) triggers `createHighlightsAtomically()`, writing multi-page `Annotation` rows + `Document.updatedAt` in one transaction.
2. [components/AnnotationSidebar.tsx](../../components/AnnotationSidebar.tsx) renders inside the centered modal opened from [components/PdfAnnotatorToolbar.tsx](../../components/PdfAnnotatorToolbar.tsx), sorting via pure `sortAnnotationsForModal()` and editing KaTeX notes via [components/AnnotationNoteEditor.tsx](../../components/AnnotationNoteEditor.tsx) + pure [core/pdf/latex.ts](../../core/pdf/latex.ts).
3. Jump history, undo/redo conflict detection (`planHistoryReplay`, `annotationContentKey`), and persistence status derivation run through pure [core/pdf/viewerState.ts](../../core/pdf/viewerState.ts).
4. [components/DocumentOutlineSidebar.tsx](../../components/DocumentOutlineSidebar.tsx) delegates immutable outline tree operations to pure [core/pdf/outline.ts](../../core/pdf/outline.ts), and **Download** runs pure `exportAnnotatedPdf()` ([core/pdf/export.ts](../../core/pdf/export.ts)) -> [shell/browser/download.ts](../../shell/browser/download.ts).

**Checkpoints:** [tests/pdfGeometry.test.ts](../../tests/pdfGeometry.test.ts), [tests/pdfExport.test.ts](../../tests/pdfExport.test.ts), [tests/outline.test.ts](../../tests/outline.test.ts), [tests/viewerState.test.ts](../../tests/viewerState.test.ts), [tests/browser/app.spec.ts](../../tests/browser/app.spec.ts), and [tests/browser/notes.spec.ts](../../tests/browser/notes.spec.ts).

## 7. Stage 6 - Offline field patches, D1 commit, and recovery dialog

While offline, editing a comment emits a `field`-guarded `.update({ comment, updatedAt })` patch; concurrent edits to `color` on another device commute cleanly on `D1RemoteStorage` rebase, while competing same-field edits surface in `useSyncEngine().conflicts`. [components/SyncRecoveryDialog.tsx](../../components/SyncRecoveryDialog.tsx) uses pure [core/auth/syncRecovery.ts](../../core/auth/syncRecovery.ts) to separate conflicts and network/HTTP errors from local IndexedDB corruption, offering verified Web-Lock-guarded reset via [shell/sync/resetSyncReplica.ts](../../shell/sync/resetSyncReplica.ts) only on confirmed local storage corruption.

**Checkpoints:** [tests/syncD1Budget.test.ts](../../tests/syncD1Budget.test.ts) and [tests/integration/sync.spec.ts](../../tests/integration/sync.spec.ts).

## Find the right place for a change

| If you want to change... | Start here |
| --- | --- |
| Synchronized categorical schema, D1 DDL, or client hooks | [sync.config.ts](../../sync.config.ts), [migrations/0004_sync_v3_initial.sql](../../migrations/0004_sync_v3_initial.sql), and [lib/sync.ts](../../lib/sync.ts) |
| Pure domain records, library search/grouping, delete/relink plans, or hex colors | [core/domain/records.ts](../../core/domain/records.ts), [core/domain/library.ts](../../core/domain/library.ts), and [core/domain/highlightColors.ts](../../core/domain/highlightColors.ts) |
| Atomic sync write helpers or default palette seeding | [shell/sync/syncWrites.ts](../../shell/sync/syncWrites.ts) and [shell/sync/useHighlightColors.ts](../../shell/sync/useHighlightColors.ts) |
| Session verification, offline cache selector, `<SyncProvider>`, or recovery dialog | [core/auth/syncIdentity.ts](../../core/auth/syncIdentity.ts), [core/auth/sessionPolicy.ts](../../core/auth/sessionPolicy.ts), [core/auth/syncRecovery.ts](../../core/auth/syncRecovery.ts), [shell/browser/syncSessionCache.ts](../../shell/browser/syncSessionCache.ts), [shell/sync/AuthSyncProvider.tsx](../../shell/sync/AuthSyncProvider.tsx), [shell/sync/resetSyncReplica.ts](../../shell/sync/resetSyncReplica.ts), [components/SyncRecoveryDialog.tsx](../../components/SyncRecoveryDialog.tsx) |
| Sync endpoint authorization, opaque cookies, or auth routes | [core/auth/syncServerAuth.ts](../../core/auth/syncServerAuth.ts), [authorize.ts](../../authorize.ts), [app/api/sync/route.ts](../../app/api/sync/route.ts), [shell/server/session.ts](../../shell/server/session.ts), [app/api/auth/_shared.ts](../../app/api/auth/_shared.ts), [migrations/0003_auth_sessions.sql](../../migrations/0003_auth_sessions.sql) |
| Pure PDF coordinate math, remote source keys, SSRF policy, outlines, viewer state, LaTeX, or export | [core/pdf/geometry.ts](../../core/pdf/geometry.ts), [core/pdf/source.ts](../../core/pdf/source.ts), [core/pdf/outboundPolicy.ts](../../core/pdf/outboundPolicy.ts), [core/pdf/outline.ts](../../core/pdf/outline.ts), [core/pdf/viewerState.ts](../../core/pdf/viewerState.ts), [core/pdf/latex.ts](../../core/pdf/latex.ts), [core/pdf/export.ts](../../core/pdf/export.ts) |
| PDF.js browser controller, worker assets, local file hashing, download, or `/api/pdf` proxy | [shell/pdf/pdfViewerController.ts](../../shell/pdf/pdfViewerController.ts), [shell/pdf/localSource.ts](../../shell/pdf/localSource.ts), [shell/browser/download.ts](../../shell/browser/download.ts), [shell/server/outboundPdfFetch.ts](../../shell/server/outboundPdfFetch.ts), [app/api/pdf/route.ts](../../app/api/pdf/route.ts), [scripts/prepare-pdfjs.mjs](../../scripts/prepare-pdfjs.mjs) |
| PDF workspace UI, floating toggler, selection pill, or modals | [components/PdfDocumentPage.tsx](../../components/PdfDocumentPage.tsx), [components/PDFViewer.tsx](../../components/PDFViewer.tsx), [components/PdfAnnotatorToolbar.tsx](../../components/PdfAnnotatorToolbar.tsx), [components/SelectionPanel.tsx](../../components/SelectionPanel.tsx), [components/AnnotationSidebar.tsx](../../components/AnnotationSidebar.tsx), [components/AnnotationNoteEditor.tsx](../../components/AnnotationNoteEditor.tsx), [components/DocumentOutlineSidebar.tsx](../../components/DocumentOutlineSidebar.tsx) |
| Dashboard library, detail view, settings, or GitHub storage UI/API/planners/cache | [components/Dashboard.tsx](../../components/Dashboard.tsx), [components/dashboard/PdfLibrary.tsx](../../components/dashboard/PdfLibrary.tsx), [components/dashboard/PdfDocumentDetail.tsx](../../components/dashboard/PdfDocumentDetail.tsx), [components/dashboard/DashboardSettingsWindow.tsx](../../components/dashboard/DashboardSettingsWindow.tsx), [components/dashboard/GithubStoragePanel.tsx](../../components/dashboard/GithubStoragePanel.tsx), [core/github/documents.ts](../../core/github/documents.ts), [core/github/replica.ts](../../core/github/replica.ts), [shell/server/githubApi.ts](../../shell/server/githubApi.ts), [shell/browser/githubDocumentsReplicaStore.ts](../../shell/browser/githubDocumentsReplicaStore.ts), [app/api/github/documents/route.ts](../../app/api/github/documents/route.ts) |
| Worker entry, Cloudflare bindings, ESLint FCIS rules, or Vite build | [worker/index.ts](../../worker/index.ts), [shell/server/env.ts](../../shell/server/env.ts), [wrangler.jsonc](../../wrangler.jsonc), [eslint.config.mjs](../../eslint.config.mjs), [vite.config.ts](../../vite.config.ts) |
| Component submodules | [components/design-system/README.md](../../components/design-system/README.md), [components/text-editor/README.md](../../components/text-editor/README.md) |
