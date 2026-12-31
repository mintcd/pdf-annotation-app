# PDF Annotation App Documentation

PDF Annotation App ("PDF Annotation Studio" / "Annotation Studio" in the UI) is an offline-first PDF reader, document library, and annotation workspace built with React, Vinext, Cloudflare Workers, Cloudflare D1, PDF.js `6.4.299`, `pdf-lib` `1.17.1`, and `@mintcd/sync-engine@3.0.0`.

## Start here

- **[Linear code walkthrough](./5-guides/linear-walkthrough.md):** Traces one annotated PDF linearly through the Functional Core (`core/`) and Imperative Shell (`shell/`, `app/`, `components/`) - from `sync.config.ts` through opaque D1 sessions, `/api/pdf`, PDF.js `pdfViewerController`, version-1 geometry, `pdf-lib` export, atomic D1 transactions, and recovery - plus a *"Find the right place for a change"* map.
- **[Development guide](./5-guides/development-guide.md):** Local setup (Node 22+, Git submodules, local D1 migrations), ESLint FCIS purity guardrails, commands, test matrix (`npm test`, `test:browser`, `test:sync`), and change workflows.
- **[Operations and troubleshooting guide](./5-guides/operations-guide.md):** Runbooks for remote D1 migration and Cloudflare deployment, debugging PDF load/export issues, and troubleshooting sync auth, OCC conflicts, or local IndexedDB recovery.
- **Architecture models:**
  - [System architecture and data model](./2-architecture/1-system-and-data-model.md) - FCIS topology, subsystem ownership, Vinext routes, Cloudflare bindings (`DB`, `CF_VERSION_METADATA`, `ASSETS`), v3 categorical schema (`Document`, `Annotation`, `HighlightColor`), `users`/`auth_sessions` tables, and browser/GitHub storage spaces.
  - [PDF viewer, geometry, and export model](./2-architecture/2-pdf-viewer-and-geometry-model.md) - PDF.js `6.4.299` composition, `TouchManager` gestures, lifecycle cleanup, pure version-1 coordinate transforms, LaTeX notes, pure undo/redo & jump-history state machines, pure outline tree reducer, and `pdf-lib` export.
  - [PDF proxy and GitHub storage model](./2-architecture/3-pdf-proxy-and-github-storage.md) - remote/local `PdfSource` keys, pure SSRF outbound policy + `/api/pdf` proxy, pure GitHub tree planners + `/api/github/documents`, `localStorage` folder cache, and atomic annotation re-linking on rename/move.
  - [Synchronization, authentication, and recovery model](./2-architecture/4-sync-auth-and-recovery.md) - `@mintcd/sync-engine@3.0.0` categorical sync, reactive `lib/sync.ts` hooks, atomic transactions with deferred composite FKs, `AuthSyncProvider` offline recovery selector, revocable opaque `auth_sessions` + fail-closed `authorize.ts`, D1 50-call Free-plan budget, and `SyncRecoveryDialog`.
- **Requirements & use cases:** [SRS](./1-requirements/srs.md) and [Use Cases](./1-requirements/use-cases.md).
- **Architecture Decision Records (ADRs):**
  - [ADR001 - Use the PDF.js complete viewer](./3-decisions/001-pdfjs-complete-viewer.md)
  - [ADR002 - Preserve portable annotation positions and companion PDF export](./3-decisions/002-portable-annotations-and-export.md)
  - [ADR003 - Use Vinext sync with a D1 snapshot after each deployment](./3-decisions/003-vinext-deployment-bootstrap.md) *(Superseded by ADR004)*
  - [ADR004 - Adopt `@mintcd/sync-engine` v3 categorical sync and Functional Core / Imperative Shell boundaries](./3-decisions/004-sync-v3-and-fcis-architecture.md)
  - [ADR template](./3-decisions/template.md)
- **Testing & verification ledgers:**
  - [Sync integration verification](./4-testing/sync-engine-validation.md) - automated evidence ledger (Node, Miniflare D1 50-call budget, real local-D1 Playwright) and verification commands.
  - [PDF viewer verification and mobile acceptance](./4-testing/pdf-viewer-validation.md) - viewer evidence ledger and physical iOS Safari / Android Chrome gesture checklist.

## Overview

Each signed-in browser authenticates with a revocable opaque session cookie (`pdf_annotation_session` hashed in D1 `auth_sessions`) and maintains an account-scoped IndexedDB sync replica (`scope = "user:<userId>"` inside shared `dbName: "pdf-annotation"`) via `@mintcd/sync-engine@3.0.0` under Web Locks and `BroadcastChannel`. Offline reloads reopen the cached verified account scope seamlessly, edits commit locally under Kleene $K_3$ with field-level OCC guards, and multi-entity writes (such as deleting a `Document` plus its `Annotation`s or migrating a renamed GitHub PDF) commit atomically under D1 deferred composite foreign keys. Remote PDFs stream through `/api/pdf` into a browser-only PDF.js `6.4.299` controller that projects version-1 highlights and exports annotated PDFs via `pdf-lib` `1.17.1`.

Component submodules maintain their own documentation: [design-system](../components/design-system/README.md) and [text-editor](../components/text-editor/README.md).
