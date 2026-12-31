# PDF Annotation App

Offline-first PDF reader, document library, and annotation workspace ("PDF Annotation Studio") built with React, Vinext, Cloudflare Workers, Cloudflare D1, PDF.js `6.4.299`, `pdf-lib` `1.17.1`, and `@mintcd/sync-engine@3.0.0`. Open remote or GitHub-hosted PDFs, highlight passages with portable version-1 coordinates, attach KaTeX-rendered notes, edit outlines, export annotated PDFs, and synchronize per account to Cloudflare D1.

## Highlights

- **Functional Core, Imperative Shell (FCIS):** Pure domain records, library search/grouping, GitHub tree planners, PDF coordinate math, SSRF outbound policy, outline tree reducers, viewer state machines, `pdf-lib` export, and auth/recovery rules live in `core/` (mechanically enforced in [eslint.config.mjs](./eslint.config.mjs)), separated from thin I/O and React adapters in `shell/`, `app/`, and `components/`.
- **Categorical local-first sync (`@mintcd/sync-engine@3.0.0`):** Shared [sync.config.ts](./sync.config.ts) generates Cloudflare D1 DDL with deferred composite foreign keys (`migrations/0004_sync_v3_initial.sql`, enabling atomic `Document` + `Annotation` deletion and atomic GitHub document migration) and SSR-safe reactive hooks (`lib/sync.ts`).
- **PDF.js complete viewer (`6.4.299`) & portable v1 geometry:** Composes `PDFViewer`, `PDFLinkService`, `EventBus`, `PDFFindController`, and upstream `TouchManager` with same-origin versioned assets (`public/pdfjs/6.4.299/`), persisting unrotated top-left page coordinates independent of zoom, rotation, crop-box offsets, and `UserUnit`.
- **Revocable opaque D1 sessions & SSRF-guarded PDF proxy:** Authenticates accounts via SHA-256-hashed `pdf_annotation_session` cookies in `auth_sessions` with fail-closed same-origin and exact-scope authorization in [authorize.ts](./authorize.ts), and proxies remote PDFs through `/api/pdf` with private-network blocking and bounded manual redirects.
- **Integrated GitHub document storage & explicit sync recovery:** Browses, uploads, creates folders, renames, moves, and deletes PDFs via `/api/github/documents` with a `localStorage` folder cache and atomic annotation re-linking, while [SyncRecoveryDialog.tsx](./components/SyncRecoveryDialog.tsx) surfaces OCC conflicts and verified IndexedDB recovery without silently discarding unsynced edits.

## Prerequisites & quick start

Requires **Node.js 22+** (`>=22.18.0` for `sync-engine` CLI; verified locally on Node 24) and Chrome/Edge for Playwright suites. Local development defaults to local Cloudflare D1 (`SYNC_REMOTE_BINDINGS=true` opts into remote D1 configured in [wrangler.jsonc](./wrangler.jsonc)).

### 1. Clone submodules, install, and generate sync artifacts

```sh
git submodule update --init --recursive
npm install --legacy-peer-deps
npm run sync
```

(`postinstall` runs `npm run pdfjs:assets` automatically.)

### 2. Apply D1 migrations explicitly

Code generation (`npm run sync`) and `npm run build` never apply SQL. Apply both the v3 sync schema and the `users`/`auth_sessions` migration to local D1 before starting:

```sh
npm run db:local:migrate
```

*(For remote rollout, run `npm run db:remote:sync-migrate` before `npm run deploy`. Do not rerun historical `migrations/0001_pdf_annotation_sync.sql`, which contains a legacy seed-account UPSERT.)*

### 3. Run the development server

```sh
npm run dev
```

Open **`http://localhost:3000`**.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Validate sync schema, prepare PDF.js assets, and start Vinext dev server on `http://localhost:3000` |
| `npm run sync` | Validate `sync.config.ts` and regenerate `migrations/0004_sync_v3_initial.sql` & `lib/sync.ts` |
| `npm run sync:check` | Validate `sync.config.ts` across SQL/IndexedDB/D1 without writing |
| `npm run pdfjs:assets` | Copy matching PDF.js worker, CMaps, fonts, WASM, ICCs, viewer images, and `LICENSE` to `public/pdfjs/<version>/` |
| `npm run cf:types` | Refresh `worker-configuration.d.ts` from `wrangler.jsonc` |
| `npm test` | Run automated Node + Miniflare D1 test suite (`tests/*.test.ts` - 39 tests) |
| `npm run test:browser` | Run Chromium viewer, React workspace, and note-editor Playwright suites (`playwright.config.ts`) |
| `npm run test:sync` | Run real authenticated local-D1 v3 sync Playwright suite (`playwright.sync.config.ts`) |
| `npm run typecheck` | Run strict `tsc --noEmit --incremental false` |
| `npm run lint` | Run ESLint checks including `core/**` FCIS purity enforcement |
| `npm run build` | Validate schema, prepare PDF.js assets, typecheck, and build client + Worker |
| `npm start` | Preview the built Cloudflare Worker locally (`vite preview`) |
| `npm run db:local:migrate` | Apply `0004_sync_v3_initial.sql` and `0003_auth_sessions.sql` to local D1 |
| `npm run db:remote:migrate` | Apply `0004_sync_v3_initial.sql` and `0003_auth_sessions.sql` to remote D1 |
| `npm run deploy` | Build and deploy to Cloudflare Workers (`wrangler deploy --config dist/server/wrangler.json`) |

## Project shape & Cloudflare bindings

| Path | Responsibility |
| --- | --- |
| `sync.config.ts`, `authorize.ts`, `lib/sync.ts` | Shared categorical v3 sync schema, fail-closed async `AuthorizeFn`, and generated React/Vinext sync hooks |
| `core/` | Pure Functional Core: auth/session/sync-auth/recovery (`core/auth/`), records/library/highlight colors (`core/domain/`), GitHub path/tree/replica planners (`core/github/`), PDF geometry/source/SSRF policy/outline/viewer state/LaTeX/export (`core/pdf/`) |
| `shell/` | Imperative Shell adapters: PDF.js controller & local file hashing (`shell/pdf/`), Cloudflare env/D1 sessions/outbound PDF fetch/GitHub API (`shell/server/`), `AuthSyncProvider`/typed atomic writes/palette hook/reset (`shell/sync/`), `localStorage` & download helpers (`shell/browser/`) |
| `app/` | Vinext App Router page (`/` dashboard and `/?url=...` reader), `POST /api/sync`, opaque `/api/auth/*`, `/api/pdf`, `/api/github/documents`, and retired `410` routes |
| `components/` | Modular `Dashboard` (`components/dashboard/*`), `PdfDocumentPage`, `PDFViewer`, `SyncRecoveryDialog`, toolbars/sidebars, KaTeX `AnnotationNoteEditor`, and submodules (`design-system`, `text-editor`) |
| `worker/index.ts`, `wrangler.jsonc` | Cloudflare Worker entry exposing `DB` (D1), `CF_VERSION_METADATA`, and `ASSETS` |
| `migrations/`, `scripts/` | Explicit D1 SQL migrations (`0004_sync_v3_initial.sql`, `0003_auth_sessions.sql`) and `scripts/prepare-pdfjs.mjs` |
| `tests/` | Node + Miniflare D1 unit/budget tests (`tests/*.test.ts`), Playwright viewer fixtures (`tests/browser/`), and real local-D1 sync integration tests (`tests/integration/sync.spec.ts`) |

## Documentation

- [Documentation index](./docs/README.md)
- [Linear code walkthrough](./docs/5-guides/linear-walkthrough.md)
- [Development guide](./docs/5-guides/development-guide.md) & [Operations and troubleshooting guide](./docs/5-guides/operations-guide.md)
- [Architecture models](./docs/2-architecture/1-system-and-data-model.md) ([PDF viewer, geometry & export](./docs/2-architecture/2-pdf-viewer-and-geometry-model.md), [PDF proxy & GitHub storage](./docs/2-architecture/3-pdf-proxy-and-github-storage.md), [sync, auth & recovery](./docs/2-architecture/4-sync-auth-and-recovery.md))
- [Software Requirements Specification](./docs/1-requirements/srs.md) & [Use Cases](./docs/1-requirements/use-cases.md)
- [Verification ledgers](./docs/4-testing/sync-engine-validation.md) ([sync integration](./docs/4-testing/sync-engine-validation.md), [PDF viewer & mobile acceptance](./docs/4-testing/pdf-viewer-validation.md))
- [Architecture Decision Records (`ADR001`-`ADR004`)](./docs/README.md#start-here)

Physical-device mobile gesture acceptance is tracked separately from automated checks in [pdf-viewer-validation.md](./docs/4-testing/pdf-viewer-validation.md).
