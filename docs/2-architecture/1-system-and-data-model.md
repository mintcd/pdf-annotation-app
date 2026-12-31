# System architecture and data model

The [requirements](../1-requirements/srs.md) specify an offline-first PDF reader, document library, GitHub PDF browser, and annotation workspace backed by PDF.js `6.4.299`, `pdf-lib` `1.17.1`, Vinext on Cloudflare Workers, Cloudflare D1, and `@mintcd/sync-engine@3.0.0`. The codebase is organized around **Functional Core, Imperative Shell (FCIS)** - enforced mechanically in [eslint.config.mjs](../../eslint.config.mjs) - with pure logic in `core/` and thin I/O, DOM, React, and platform adapters in `shell/`, `app/`, `components/`, and `lib/sync.ts`.

Deep subsystem models live in [PDF viewer, geometry, and export](./2-pdf-viewer-and-geometry-model.md), [PDF proxy and GitHub storage](./3-pdf-proxy-and-github-storage.md), and [Synchronization, authentication, and recovery](./4-sync-auth-and-recovery.md).

## System topology

```mermaid
flowchart TD
    UI["Dashboard & PDF Workspace UI<br/>app/ · components/ · components/dashboard/"]
    Core["Functional Core (Pure)<br/>core/auth · core/domain · core/github · core/pdf"]
    SyncHooks["Generated v3 Sync Hooks & Shell<br/>lib/sync.ts · shell/sync/"]
    Replica["IndexedDB Replica<br/>dbName: pdf-annotation · scope: user:id"]
    Controller["Browser PDF.js Controller<br/>shell/pdf/pdfViewerController.ts · pdfjs-dist 6.4.299"]
    LocalCache["Browser localStorage<br/>shell/browser/ (session selector · GitHub cache)"]
    Worker["Cloudflare Worker Entry<br/>worker/index.ts · Vinext App Router"]
    SyncAPI["POST /api/sync & Auth Routes<br/>authorize.ts · app/api/sync · app/api/auth/*"]
    PdfProxy["Remote PDF Proxy<br/>GET /api/pdf · shell/server/outboundPdfFetch.ts"]
    GithubAPI["GitHub Storage API<br/>GET/POST /api/github/documents · shell/server/githubApi.ts"]
    D1["Cloudflare D1 (DB)<br/>app_* · sync_* · users · auth_sessions"]
    RemotePDF["Upstream PDF Hosts"]
    GitHub["GitHub REST & Git Data API"]

    UI --> Core
    UI --> SyncHooks --> Replica
    UI --> Controller --> Core
    UI --> LocalCache
    Controller --> PdfProxy --> RemotePDF
    PdfProxy --> Core
    Replica <--> SyncAPI <--> D1
    SyncAPI --> Core
    UI --> GithubAPI --> GitHub
    GithubAPI --> Core
    GithubAPI --> D1
    Worker --> SyncAPI
    Worker --> PdfProxy
    Worker --> GithubAPI
```

## Subsystem ownership

| Boundary | Layer | Responsibility | Primary entry points |
| --- | --- | --- | --- |
| Auth, session & recovery policy | Pure Core | User/stream ID normalization, cookie/header/credential/session validation, fail-closed sync authorization rules, local-vs-server error classification | [core/auth/syncIdentity.ts](../../core/auth/syncIdentity.ts), [core/auth/sessionPolicy.ts](../../core/auth/sessionPolicy.ts), [core/auth/syncServerAuth.ts](../../core/auth/syncServerAuth.ts), [core/auth/syncRecovery.ts](../../core/auth/syncRecovery.ts) |
| Domain records, library & colors | Pure Core | Record hydrators/builders/patchers, document upsert plans, library composition/search/grouping, atomic delete & GitHub relink planners, hex color validation | [core/domain/records.ts](../../core/domain/records.ts), [core/domain/library.ts](../../core/domain/library.ts), [core/domain/highlightColors.ts](../../core/domain/highlightColors.ts) |
| PDF geometry, policy, state & export | Pure Core | Version-1 coordinate conversion, remote source keys, SSRF URL policy, immutable outline tree reducer, jump/undo/conflict state machines, LaTeX parsing, `pdf-lib` export | [core/pdf/geometry.ts](../../core/pdf/geometry.ts), [core/pdf/source.ts](../../core/pdf/source.ts), [core/pdf/outboundPolicy.ts](../../core/pdf/outboundPolicy.ts), [core/pdf/outline.ts](../../core/pdf/outline.ts), [core/pdf/viewerState.ts](../../core/pdf/viewerState.ts), [core/pdf/latex.ts](../../core/pdf/latex.ts), [core/pdf/export.ts](../../core/pdf/export.ts) |
| GitHub path, tree & replica rules | Pure Core | GitHub path/child guards, CDN URL builders, recursive Git tree rename/delete planners, deterministic folder replica merge/normalization | [core/github/documents.ts](../../core/github/documents.ts), [core/github/replica.ts](../../core/github/replica.ts) |
| PDF & browser I/O shells | Imperative Shell | Browser-only PDF.js `6.4.299` controller, local file SHA-256 hashing, `localStorage` caches, Blob download helper | [shell/pdf/pdfViewerController.ts](../../shell/pdf/pdfViewerController.ts), [shell/pdf/localSource.ts](../../shell/pdf/localSource.ts), [shell/browser/githubDocumentsReplicaStore.ts](../../shell/browser/githubDocumentsReplicaStore.ts), [shell/browser/syncSessionCache.ts](../../shell/browser/syncSessionCache.ts), [shell/browser/download.ts](../../shell/browser/download.ts) |
| Sync & auth React shells | Imperative Shell | Shared `sync.config.ts`, generated `lib/sync.ts`, `AuthSyncProvider`, typed atomic writes, palette seeding, Web-Lock IndexedDB reset, online status | [sync.config.ts](../../sync.config.ts), [lib/sync.ts](../../lib/sync.ts), [shell/sync/AuthSyncProvider.tsx](../../shell/sync/AuthSyncProvider.tsx), [shell/sync/syncWrites.ts](../../shell/sync/syncWrites.ts), [shell/sync/useHighlightColors.ts](../../shell/sync/useHighlightColors.ts), [shell/sync/resetSyncReplica.ts](../../shell/sync/resetSyncReplica.ts), [shell/sync/useOnlineStatus.ts](../../shell/sync/useOnlineStatus.ts) |
| Cloudflare server & API shells | Imperative Shell | Worker entry, `getEnv()`, D1 `auth_sessions` & crypto helpers, fail-closed `authorize.ts`, `POST /api/sync`, outbound manual-redirect PDF fetch, GitHub REST/Git Data client, retired `410` routes | [worker/index.ts](../../worker/index.ts), [shell/server/env.ts](../../shell/server/env.ts), [shell/server/session.ts](../../shell/server/session.ts), [shell/server/outboundPdfFetch.ts](../../shell/server/outboundPdfFetch.ts), [shell/server/githubApi.ts](../../shell/server/githubApi.ts), [authorize.ts](../../authorize.ts), [app/api/sync/route.ts](../../app/api/sync/route.ts), [app/api/retired.ts](../../app/api/retired.ts) |
| App shell & UI components | Imperative Shell | Root layout, modular dashboard views, PDF workspace, toolbars/sidebars, KaTeX note editor, global sync recovery dialog | [app/layout.tsx](../../app/layout.tsx), [app/page.tsx](../../app/page.tsx), [components/Dashboard.tsx](../../components/Dashboard.tsx), [components/dashboard/PdfLibrary.tsx](../../components/dashboard/PdfLibrary.tsx), [components/PdfDocumentPage.tsx](../../components/PdfDocumentPage.tsx), [components/PDFViewer.tsx](../../components/PDFViewer.tsx), [components/SyncRecoveryDialog.tsx](../../components/SyncRecoveryDialog.tsx) |

## Cloudflare runtime and routes

[worker/index.ts](../../worker/index.ts) delegates incoming Worker requests to `vinext/server/app-router-entry`. Server modules read Cloudflare bindings and optional GitHub environment variables through `getEnv()` ([shell/server/env.ts](../../shell/server/env.ts)) over `cloudflare:workers`.

### Cloudflare bindings ([wrangler.jsonc](../../wrangler.jsonc))

| Binding | Type | Target / Purpose |
| --- | --- | --- |
| `DB` | D1 | Database `pdf_annotation` (`remote: true` in Wrangler; Vite dev defaults to local unless `SYNC_REMOTE_BINDINGS=true`) - stores `users`, `auth_sessions`, and v3 sync tables (`app_*`, `sync_*`, `__sync_check__`). |
| `CF_VERSION_METADATA` | Version metadata | Worker deployment version binding exposed on `Cloudflare.Env`. |
| `ASSETS` | Static assets | Serves compiled client bundles and `public/pdfjs/6.4.299/` assets from `./dist/client`. |

Optional environment settings on `Env` ([shell/server/env.ts](../../shell/server/env.ts)): `GITHUB_DOCUMENTS_TOKEN`, `GITHUB_DOCUMENTS_OWNER`, `GITHUB_DOCUMENTS_REPO`, `GITHUB_DOCUMENTS_BRANCH`, `GITHUB_DOCUMENTS_CDN_URL`, and `GITHUB_DOCUMENTS_ALLOWED_USER_ID`.

### Page and API routes

| Route | Runtime | Source | Purpose |
| --- | --- | --- | --- |
| `/` | edge | [app/page.tsx](../../app/page.tsx) | Wraps `Dashboard` (at `/`) or `PdfDocumentPage` (at `/?url=...&annotation=...`) in `AuthSyncProvider` and `SyncRecoveryDialog`. |
| `POST /api/sync` | workerd | [app/api/sync/route.ts](../../app/api/sync/route.ts) | Binary v3 sync RPC (`handleSyncRequest` + `D1RemoteStorage` + fail-closed `authorize.ts`). |
| `GET /api/auth/session` | edge | [app/api/auth/session/route.ts](../../app/api/auth/session/route.ts) | Resolves `pdf_annotation_session` against `auth_sessions` + `users` and returns `{ userId, username, streamId, authenticated }` (`no-store`). |
| `POST /api/auth/login`, `/signup`, `/logout` | edge | [app/api/auth/login/route.ts](../../app/api/auth/login/route.ts), [signup/route.ts](../../app/api/auth/signup/route.ts), [logout/route.ts](../../app/api/auth/logout/route.ts) | Same-origin account authentication, opaque session issuance (`pdf_annotation_session`), and session revocation (`no-store`). |
| `GET /api/pdf` | default | [app/api/pdf/route.ts](../../app/api/pdf/route.ts) | SSRF-guarded remote PDF proxy delegating to `core/pdf/outboundPolicy.ts` and `shell/server/outboundPdfFetch.ts`. |
| `GET` / `POST /api/github/documents` | edge | [app/api/github/documents/route.ts](../../app/api/github/documents/route.ts) | Authenticated GitHub folder listing, PDF upload (<= 100 MiB), and folder/file Git-tree mutations (`no-store`). |
| `/api/sync/pull`, `/api/sync/push`, `/api/documents`, `/api/annotations`, `/api/operations` | retired | [app/api/retired.ts](../../app/api/retired.ts) | Retired legacy sync 1.1.1 endpoints returning HTTP `410` (`no-store`). |

## Logical and physical data model

The synchronized categorical schema is authored once in [sync.config.ts](../../sync.config.ts) (`@mintcd/sync-engine@3.0.0`). Every entity record has an engine-managed composite primary key `(scope, id)` and authoritative sequence `_rev`, plus total (non-null) declared arrows. `npm run sync` generates [migrations/0004_sync_v3_initial.sql](../../migrations/0004_sync_v3_initial.sql) (`app_Document`, `app_Annotation`, `app_HighlightColor`, `sync_state`, `sync_auth`, `sync_log`, `sync_change`, deferred composite foreign keys, and `__sync_check__`).

```mermaid
erDiagram
    users ||--o{ auth_sessions : "user_id -> users.id"
    Document ||--o{ Annotation : "document -> Document"
    HighlightColor {
        string id PK
        string semantics
    }
```

### Synchronized entities ([sync.config.ts](../../sync.config.ts))

| Entity (`app_<Entity>`) | Record `id` convention | Arrows (all non-null) | Foreign keys (D1 deferred) |
| --- | --- | --- | --- |
| `Document` | `sourceKey` (`url-<fnv1a>` or `sha256-<hex>`) | `sourceKey: String`, `sourceType: String` (`"remote"` \| `"local"`), `sourceUrl: String` (`""` for local), `fileName: String`, `title: String`, `createdAt: String`, `updatedAt: String` | - |
| `Annotation` | `annotation_<uuid>` | `document: 'Document'`, `pageIndex: Int`, `text: String`, `color: String`, `comment: String` (`""` when empty), `position: String` (serialized v1 JSON), `createdAt: String`, `updatedAt: String` | `(scope, document) -> app_Document(scope, id)` |
| `HighlightColor` | Normalized `#rrggbb` | `semantics: String` (seeds `#87ceeb` Reference, `#90ee90` Confirmed, `#ff6b6b` Concern, `#d3d3d3` Follow-up when empty) | - |

### Authentication tables ([migrations/0003_auth_sessions.sql](../../migrations/0003_auth_sessions.sql))

| Table | Columns | Notes |
| --- | --- | --- |
| `users` | `id TEXT PK`, `username TEXT UNIQUE NOT NULL`, `password_hash TEXT` | `id` is SHA-256 hex of normalized username; `password_hash` is SHA-256 hex of trimmed password. |
| `auth_sessions` | `token_hash TEXT PK`, `user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE`, `expires_at INTEGER NOT NULL` | Indexed by `auth_sessions_by_expiry(expires_at)`. Stores only SHA-256 hashes of the 64-hex-char random cookie token; 30-day TTL. |

### Non-sync storage spaces

| Store | Owner | Namespace / Key format | Lifecycle |
| --- | --- | --- | --- |
| Browser IndexedDB sync replica | `@mintcd/sync-engine@3.0.0` | `dbName: "pdf-annotation"`, partitioned by `scope = "user:<userId>"` | Managed by `<SyncProvider>`; deleted explicitly only via verified `SyncRecoveryDialog` reset. |
| Browser `localStorage` session selector | [shell/browser/syncSessionCache.ts](../../shell/browser/syncSessionCache.ts) | `pdf-annotation:last-verified-session` | Offline recovery selector only (never a server credential); cleared on verified sign-out. |
| Browser `localStorage` GitHub folder cache | [shell/browser/githubDocumentsReplicaStore.ts](../../shell/browser/githubDocumentsReplicaStore.ts) | `pdf-annotation:github-documents-replica:v1` | Stores last observed GitHub folder listings per config; invalidated on GitHub mutations and preserved across sync resets. |
| External GitHub repository | [shell/server/githubApi.ts](../../shell/server/githubApi.ts) | `{owner}/{repo}@{branch}` (default `mintcd/documents@main`) | Optional remote PDF storage browsed via GitHub REST API and opened via `cdnUrl`. |
| Static PDF.js assets | [scripts/prepare-pdfjs.mjs](../../scripts/prepare-pdfjs.mjs) | `public/pdfjs/6.4.299/` | Rebuilt during `postinstall`, `predev`, `prebuild`, and `pretest:browser`; shipped with `ASSETS`. |
| Retired legacy D1 tables & SW | [migrations/0001_pdf_annotation_sync.sql](../../migrations/0001_pdf_annotation_sync.sql), [migrations/0001_sync_pdf_annotation.sql](../../migrations/0001_sync_pdf_annotation.sql), [public/sw.sync.js](../../public/sw.sync.js) | Legacy v1 & v2 `se_pdf_annotation_*` tables; `/sw.sync.js` | Retained untouched without adoption; `/sw.sync.js` unregisters itself upon update. |
