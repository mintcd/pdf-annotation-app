# ADR004 - Adopt `@mintcd/sync-engine` v3 categorical sync and Functional Core / Imperative Shell boundaries

* **Status:** Accepted (supersedes the v2 sync runtime and table adapter in [ADR003](./003-vinext-deployment-bootstrap.md) while retaining opaque D1 sessions and retired `410` routes)
* **Date:** 2026-12-30

## Context

[SRS SR401-SR416](../1-requirements/srs.md) require typed local-first reads, durable offline writes, field-level conflict commutativity, atomic multi-entity transactions (deleting a `Document` together with all referencing `Annotation`s, or migrating/merging annotations when a tracked GitHub PDF is renamed or moved), revocable opaque session auth, strict Cloudflare D1 Free-plan 50-call invocation compliance, and clean architectural separation between pure business logic and imperative I/O.

The earlier v2.2.0 + `@mintcd/sync-engine-vinext@1.0.0` integration required locally vendored tarballs, a hand-rolled 288-line `createSyncTables` adapter re-hydrating all tables on every revision, denormalized `number_of_annotations` counters, and non-atomic multi-step deletions and GitHub renames. Meanwhile, pure business rules (SSRF URL filtering in `/api/pdf`, GitHub tree planners in `/api/github/documents`, library search/grouping/relinking in `Dashboard.tsx`, outline tree editing in `DocumentOutlineSidebar.tsx`, and undo/redo conflict detection in `PDFViewer.tsx`) were intertwined with React components and route handlers with no ESLint purity enforcement.

## Decisions

### Pure shared categorical v3 schema (`sync.config.ts`)

- Adopt published `@mintcd/sync-engine@^3.0.0` directly (removing `@mintcd/sync-engine-vinext` and `vendor/*.tgz`) and declare all three entities with total non-null arrows and real internal entity references in [sync.config.ts](../../sync.config.ts) (`framework: 'vinext'`, `binding: 'DB'`, `endpoint: '/api/sync'`, `dbName: 'pdf-annotation'`, `replica: 'partial'`, `snapshotPageSize: 50`):
  - `Document`: `{ sourceKey, sourceType, sourceUrl, fileName, title, createdAt, updatedAt }` (keyed by `sourceKey`)
  - `Annotation`: `{ document: 'Document', pageIndex: Int, text, color, comment, position, createdAt, updatedAt }` (keyed by `annotation_<uuid>`, with D1 deferred composite FK `(scope, document) -> app_Document(scope, id)`)
  - `HighlightColor`: `{ semantics }` (keyed by normalized lowercase `#rrggbb`)
- Represent empty optional strings (`sourceUrl` for local docs, `comment` when absent) as `""` in v3 storage (mapping back to `null` at the domain hydrator boundary in `core/domain/records.ts`) and derive annotation counts live from `Annotation` rows rather than maintaining a conflict-prone denormalized counter on `Document`.
- Generate [migrations/0004_sync_v3_initial.sql](../../migrations/0004_sync_v3_initial.sql) and [lib/sync.ts](../../lib/sync.ts) (`{ SyncProvider, useSyncEngine, useLiveQuery, useDatabase, useSyncStatus }`) locally via `npm run sync` without touching remote D1.

### Atomic multi-entity transactions, reactive live queries, and opaque-session `authorize.ts`

- Execute multi-entity writes inside one `database.transaction(tx => ...)` in [shell/sync/syncWrites.ts](../../shell/sync/syncWrites.ts) (`deleteDocumentAtomically`, `applyGithubDocumentRelinkAtomically`, `createHighlightsAtomically`, `applyAnnotationChangesAtomically`, `upsertHighlightColor`, `seedDefaultHighlightColors`), enforced atomically in D1 by deferred composite foreign keys.
- Use default `field` OCC guards on `.update(...)` so disjoint concurrent edits (`comment` vs. `color`) commute cleanly on rebase while same-field conflicts surface through `useSyncEngine().conflicts`.
- Keep revocable opaque D1 sessions (`pdf_annotation_session` + `auth_sessions` in [migrations/0003_auth_sessions.sql](../../migrations/0003_auth_sessions.sql)) inside async fail-closed [authorize.ts](../../authorize.ts), short-circuiting cross-origin requests (`Origin` / `Sec-Fetch-Site`) BEFORE touching D1 and verifying `operation.scope === session.streamId` and every pushed `tx.meta.scope === operation.scope`.
- Retain an offline recovery selector (`pdf-annotation:last-verified-session`) in [shell/sync/AuthSyncProvider.tsx](../../shell/sync/AuthSyncProvider.tsx) so offline reloads reopen the user's IndexedDB scope seamlessly, and add [components/SyncRecoveryDialog.tsx](../../components/SyncRecoveryDialog.tsx) to separate OCC rebase conflicts and HTTP/network errors from genuine local IndexedDB corruption (which offers verified Web-Lock-guarded **Reset and reload**).

### Functional Core, Imperative Shell (FCIS) enforced mechanically in ESLint

- Organize all pure domain, auth, GitHub, and PDF logic into `core/` (`core/auth/`, `core/domain/`, `core/github/`, `core/pdf/`) with zero React, Next/Vinext, Cloudflare, `pdfjs-dist`, DOM/browser globals, timers, or dialogs.
- Place all thin I/O, PDF.js, Cloudflare D1/env, GitHub HTTP, `localStorage`, and React sync adapters into `shell/` (`shell/browser/`, `shell/pdf/`, `shell/server/`, `shell/sync/`), split monolithic `Dashboard.tsx` into modular components under `components/dashboard/`, and enforce `core/**` purity mechanically with `pdf-annotation/fcis-pure-core` in [eslint.config.mjs](../../eslint.config.mjs) (`npm run lint`) plus strict TypeScript (`"strict": true`).

## Options Considered

* **Option 1: `@mintcd/sync-engine@3.0.0` categorical sync + opaque `auth_sessions` + strict `core/` vs. `shell/` FCIS enforced in ESLint (Chosen)**
  * *Pros:* Removes vendor tarballs and custom full-table hydration glue; gives real D1 deferred FKs for atomic document deletes and GitHub migrations; keeps revocable opaque D1 sessions; eliminates status-flicker re-renders via `<SyncProvider>` Context isolation; makes SSRF policy, GitHub tree planners, outline tree editing, library relinking, and undo conflict detection 100% pure and unit-testable in Node; verifies 50-call Free-plan D1 budgets directly in Miniflare.
  * *Cons:* Requires applying `migrations/0004_sync_v3_initial.sql` on target D1 databases (starting fresh without migrating legacy tables); uses empty strings `""` for optional strings in wire storage.
* **Option 2: Stay on vendored `@mintcd/sync-engine@2.2.0` + `@mintcd/sync-engine-vinext@1.0.0` and refactor only into `core/`/`shell/`**
  * *Pros:* Keeps existing `se_pdf_annotation_*` DDL.
  * *Cons:* Retains vendor tarballs, custom `createSyncTables` hydration, non-atomic multi-entity writes, and diverges from `html-annotation-app`'s v3 stack.
* **Option 3: Switch to unsigned user-ID cookies like `html-annotation-app`**
  * *Pros:* Eliminates one D1 lookup in `authorize.ts`.
  * *Cons:* Regresses security relative to `pdf-annotation-app`'s revocable opaque `auth_sessions` table, which still fits comfortably inside the 50-call D1 budget (`tests/syncD1Budget.test.ts`).

## Consequences

* **Positive:** All pure rules in `core/` are verified by 39 fast Node + Miniflare D1 tests (`npm test`), enforced by `npm run lint` and strict `npm run typecheck`, and proven end-to-end by 27 Playwright viewer tests (`npm run test:browser`) and real local-D1 sync tests (`npm run test:sync`). Multi-entity deletes and GitHub PDF migrations are atomic under D1 deferred foreign keys.
* **Negative / Trade-offs:** Legacy `se_pdf_annotation_*` and v1 tables are not automatically imported into v3 `app_*`/`sync_*` tables; operators must apply `0004_sync_v3_initial.sql` explicitly before deploying v3.
* **Implementation:** [sync.config.ts](../../sync.config.ts), [authorize.ts](../../authorize.ts), [lib/sync.ts](../../lib/sync.ts), [app/api/sync/route.ts](../../app/api/sync/route.ts), [migrations/0004_sync_v3_initial.sql](../../migrations/0004_sync_v3_initial.sql), [eslint.config.mjs](../../eslint.config.mjs), `core/**`, `shell/**`, [components/SyncRecoveryDialog.tsx](../../components/SyncRecoveryDialog.tsx), and `components/dashboard/**`; verified by [tests/syncD1Budget.test.ts](../../tests/syncD1Budget.test.ts), [tests/serverSession.test.ts](../../tests/serverSession.test.ts), [tests/syncRecovery.test.ts](../../tests/syncRecovery.test.ts), [tests/outboundPolicy.test.ts](../../tests/outboundPolicy.test.ts), [tests/outline.test.ts](../../tests/outline.test.ts), [tests/viewerState.test.ts](../../tests/viewerState.test.ts), [tests/domainLibrary.test.ts](../../tests/domainLibrary.test.ts), [tests/githubDocuments.test.ts](../../tests/githubDocuments.test.ts), and [tests/integration/sync.spec.ts](../../tests/integration/sync.spec.ts).
