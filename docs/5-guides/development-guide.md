# Development guide

This guide covers local environment setup, verification commands, the FCIS boundary, and workflows for modifying PDF geometry/export or synchronized schemas. Start with the [linear walkthrough](./linear-walkthrough.md) and [architecture](../2-architecture/1-system-and-data-model.md) if you are new to the codebase.

## 1. Prerequisites and local setup

- **Node.js 24** (recommended; `@mintcd/sync-engine@3.0.0` requires `>=22.18.0`, and Node 24 runs the TypeScript unit suite directly via `node --test`)
- **npm**
- **Chrome or Edge** (used by Playwright configs in [playwright.config.ts](../../playwright.config.ts) and [playwright.sync.config.ts](../../playwright.sync.config.ts))
- **Cloudflare Wrangler access** only when running remote D1 migrations, `SYNC_REMOTE_BINDINGS=true`, or `npm run deploy`

Initialize Git submodules (`components/design-system`, `components/text-editor`), install dependencies (triggering `postinstall` -> `npm run pdfjs:assets`), generate v3 sync artifacts, apply local D1 migrations, and start the dev server:

```sh
git submodule update --init --recursive
npm install --legacy-peer-deps
npm run sync
npm run db:local:migrate
npm run dev
```

Open **`http://localhost:3000`**.

> **Local vs. remote bindings:** Development uses local Cloudflare D1 by default (`remoteBindings: process.env.SYNC_REMOTE_BINDINGS === 'true'` in [vite.config.ts](../../vite.config.ts)). Set `SYNC_REMOTE_BINDINGS=true` only when intentionally developing against the remote `pdf_annotation` D1 database.

### Preparing local D1 migrations

Code generation (`npm run sync`) and `npm run build` never apply SQL to D1. `npm run db:local:migrate` applies both the v3 sync schema and the opaque auth-session tables:

```sh
wrangler d1 execute pdf_annotation --local --file ./migrations/0004_sync_v3_initial.sql
wrangler d1 execute pdf_annotation --local --file ./migrations/0003_auth_sessions.sql
```

Do **not** run historical `migrations/0001_pdf_annotation_sync.sql` against an active database: it is retained for reference only and contains a legacy seed-account `UPSERT`.

## 2. Commands and checks

All scripts are defined in [package.json](../../package.json):

| Command | Underlying action | Purpose |
| --- | --- | --- |
| `npm run dev` | `predev` (`sync:check`, `pdfjs:assets`) then `vinext dev --port 3000 --hostname 0.0.0.0` | Start local development server on port `3000`. |
| `npm run sync` | `sync-engine validate && sync-engine generate sql ... && sync-engine generate client ...` | Validate `sync.config.ts` and regenerate `migrations/0004_sync_v3_initial.sql` and `lib/sync.ts`. |
| `npm run sync:check` | `sync-engine validate` | Validate schema across SQL remote, Ordered KV complete/partial, and D1 checks without writing. |
| `npm run pdfjs:assets` | `node scripts/prepare-pdfjs.mjs` | Copy matching PDF.js worker, CMaps, standard fonts, WASM, ICCs, viewer images, `LICENSE`, and `version.json` to `public/pdfjs/<version>/`. |
| `npm run cf:types` | `wrangler types worker-configuration.d.ts --include-runtime false` | Regenerate Cloudflare runtime binding types after editing `wrangler.jsonc`. |
| `npm run typecheck` | `tsc --noEmit --incremental false` | Run strict (`strict: true`) TypeScript check across app, worker, and tests. |
| `npm run lint` | `eslint .` | Run ESLint rules (including `pdf-annotation/fcis-pure-core` purity enforcement on `core/**`). |
| `npm test` | `node --test tests/*.test.ts` | Run the 39-test Node + Miniflare D1 unit and budget suite. |
| `npm run test:browser` | `pretest:browser` (`pdfjs:assets`) then `playwright test` | Run Chromium viewer, React workspace, and note-editor suites against standalone Vite fixtures (port `4175`, v3 `MemoryInstance` stub). |
| `npm run test:sync` | `playwright test --config playwright.sync.config.ts` | Run real authenticated local-D1 v3 sync integration tests (port `4176`, forced local D1; requires `npm run db:local:migrate`). |
| `npm run build` | `prebuild` (`sync:check`, `pdfjs:assets`, `typecheck`) then `vinext build` | Build production client assets and Cloudflare Worker (`dist/server/wrangler.json`). |
| `npm start` | `vite preview` | Preview the built Worker locally through `@cloudflare/vite-plugin`. |
| `npm run db:local:migrate` | `npm run db:local:sync-migrate` | Apply `0004_sync_v3_initial.sql` and `0003_auth_sessions.sql` to local D1. |
| `npm run db:remote:migrate` | `npm run db:remote:sync-migrate` | Apply `0004_sync_v3_initial.sql` and `0003_auth_sessions.sql` to remote D1. |
| `npm run deploy` | `predeploy` -> `npm run build` -> `wrangler deploy --config dist/server/wrangler.json` | Build and publish the Worker to Cloudflare Workers. |

### Automated test matrix

| Area | Command | Test files |
| --- | --- | --- |
| Version-1 coordinate conversion, hit testing & pinch math | `npm test` | [tests/pdfGeometry.test.ts](../../tests/pdfGeometry.test.ts) |
| `pdf-lib` highlight/outline export & `NM` dedupe | `npm test` | [tests/pdfExport.test.ts](../../tests/pdfExport.test.ts) |
| SSRF outbound URL policy & safe manual redirects | `npm test` | [tests/outboundPolicy.test.ts](../../tests/outboundPolicy.test.ts) |
| Immutable outline tree reducer | `npm test` | [tests/outline.test.ts](../../tests/outline.test.ts) |
| Viewer jump history, undo conflict detection & status | `npm test` | [tests/viewerState.test.ts](../../tests/viewerState.test.ts) |
| Domain records, library search/grouping, relink plans, colors & LaTeX | `npm test` | [tests/domainLibrary.test.ts](../../tests/domainLibrary.test.ts) |
| GitHub path guards, tree-change planners & folder cache replica | `npm test` | [tests/githubDocuments.test.ts](../../tests/githubDocuments.test.ts) |
| Opaque session tokens & fail-closed `authorize.ts` | `npm test` | [tests/serverSession.test.ts](../../tests/serverSession.test.ts) |
| Local sync error classification, session cache & Web-Lock reset | `npm test` | [tests/syncRecovery.test.ts](../../tests/syncRecovery.test.ts) |
| Strict 50-call Free-plan Miniflare D1 budget & deferred FKs | `npm test` | [tests/syncD1Budget.test.ts](../../tests/syncD1Budget.test.ts) |
| PDF.js worker, touch gestures, links & cleanup | `npm run test:browser` | [tests/browser/viewer.spec.ts](../../tests/browser/viewer.spec.ts) |
| React `PDFViewer`, undo conflict guard & download | `npm run test:browser` | [tests/browser/app.spec.ts](../../tests/browser/app.spec.ts) |
| Note-editor dirty-draft conflict guard | `npm run test:browser` | [tests/browser/notes.spec.ts](../../tests/browser/notes.spec.ts) |
| Real local-D1 v3 sync persistence, snapshot bootstrap & isolation | `npm run test:sync` | [tests/integration/sync.spec.ts](../../tests/integration/sync.spec.ts) |

## 3. Enforcing Functional Core / Imperative Shell

[eslint.config.mjs](../../eslint.config.mjs) enforces `pdf-annotation/fcis-pure-core` on `core/**/*.{ts,tsx,mts,cts}`:

- **Forbidden imports in `core/`:** `react`, `react-*`, `next`, `next/*`, `cloudflare:*`, `pdfjs-dist`, `pdfjs-dist/*`, `@/shell/*`, `@/components/*`, `@/lib/sync`.
- **Forbidden globals in `core/`:** `window`, `document`, `navigator`, `localStorage`, `sessionStorage`, `indexedDB`, `caches`, `fetch`, `setTimeout`, `setInterval`, `confirm`, `alert`, `prompt`.

Keep business rules, normalization, validation, geometry math, SSRF policies, GitHub tree planners, outline reducers, and state machines in `core/`; pass timestamps, IDs, and I/O effects from `shell/`, `app/`, and `components/`.

## 4. Workflow: Changing PDF viewer, geometry, or export

Read [PDF viewer, geometry, and export model](../2-architecture/2-pdf-viewer-and-geometry-model.md) and [ADR001](../3-decisions/001-pdfjs-complete-viewer.md) / [ADR002](../3-decisions/002-portable-annotations-and-export.md) before modifying viewer or coordinate code.

1. Keep version-1 stored geometry (`{ version: 1, kind: "pdf-highlight", pageIndex, rect, segmentRects }`) independent of zoom, rotation, CSS pixels, and `UserUnit`.
2. Keep pure geometry, outline, state, and export logic in `core/pdf/` and browser-only PDF.js lifecycle in [shell/pdf/pdfViewerController.ts](../../shell/pdf/pdfViewerController.ts).
3. When upgrading `pdfjs-dist`, check viewer/touch wiring, rerun `npm run pdfjs:assets`, and re-verify both browser suites and physical iOS/Android gesture checklists ([pdf-viewer-validation.md](../4-testing/pdf-viewer-validation.md)).

## 5. Workflow: Changing synced data

Read [Synchronization, authentication, and recovery model](../2-architecture/4-sync-auth-and-recovery.md) and [ADR004](../3-decisions/004-sync-v3-and-fcis-architecture.md) before editing the schema.

1. Edit entities or arrows in [sync.config.ts](../../sync.config.ts) (all arrows in `@mintcd/sync-engine@3.0.0` are total / non-null, and entity references enforce D1 deferred foreign keys).
2. Run `npm run sync` to validate across SQL/KV/D1 projections and regenerate `lib/sync.ts` and `migrations/0004_sync_v3_initial.sql`. For already-deployed D1 databases, author an explicit `ALTER TABLE` SQL migration rather than re-running initial DDL.
3. Update pure record builders/patchers in [core/domain/records.ts](../../core/domain/records.ts) and thin write helpers in [shell/sync/syncWrites.ts](../../shell/sync/syncWrites.ts).
4. Run the full verification suite:
   ```sh
   npm run sync:check
   npm run typecheck
   npm run lint
   npm test
   npm run build
   npm run test:browser
   npm run db:local:migrate
   npm run test:sync
   ```

## 6. Ownership boundaries

| Files | Ownership | Rule |
| --- | --- | --- |
| `lib/sync.ts`, `migrations/0004_sync_v3_initial.sql` | Generated (`npm run sync`) | Regenerate from `sync.config.ts`; review SQL diffs and apply migrations explicitly. |
| `public/pdfjs/<version>/**` | Generated (`npm run pdfjs:assets`) | Copied from installed `pdfjs-dist`; never edit manually. |
| `sync.config.ts`, `authorize.ts`, `app/**`, `components/**`, `core/**`, `shell/**`, `migrations/0003_auth_sessions.sql` | Application-owned | Edit directly; ESLint enforces `core/**` purity. |
| `components/design-system/`, `components/text-editor/` | Git submodules | Maintain in their upstream repositories and update submodule pointers. |
