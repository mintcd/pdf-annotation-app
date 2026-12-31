# Sync integration verification

Date: 2026-12-30. Requirements: [SRS SR401-SR416](../1-requirements/srs.md). Decision: [ADR004](../3-decisions/004-sync-v3-and-fcis-architecture.md).

This ledger tracks verification of the `@mintcd/sync-engine@3.0.0` categorical sync integration and Functional Core, Imperative Shell (FCIS) refactor.

## Evidence ledger (observed 2026-12-30)

| Check | Status | Evidence or limitation |
| --- | --- | --- |
| Schema validation & generation | Passed | `npm run sync` / `npm run sync:check` validates `sync.config.ts` (3 entities, 7 remote SQL tables, 10 complete / 12 partial KV stores) and generates `migrations/0004_sync_v3_initial.sql` and `lib/sync.ts`. |
| Strict TypeScript | Passed | `npm run typecheck` (`strict: true`) passes with 0 errors across the entire codebase and test suite. |
| ESLint + FCIS purity | Passed | `npm run lint` passes with 0 errors and 0 warnings, enforcing `pdf-annotation/fcis-pure-core` on `core/**`. |
| Node + Miniflare D1 unit suite | Passed | `npm test` passes all **39 tests** (1.7s) covering opaque `auth_sessions` & fail-closed `authorize.ts`, sync recovery & Web-Lock reset, strict **50-call Free-plan Miniflare D1 budget** (`tests/syncD1Budget.test.ts`: multi-entity inserts, disjoint `comment`/`color` field patches, atomic GitHub document migration under deferred FKs, atomic `Document`+`Annotation` cascade delete, `pull`, `snapshot`), plus all pure `core/` modules (`pdfGeometry`, `pdfExport`, `outboundPolicy`, `outline`, `viewerState`, `domainLibrary`, `githubDocuments`). |
| Local D1 migrations | Passed | `npm run db:local:migrate` applies `migrations/0004_sync_v3_initial.sql` (9 statements) and `migrations/0003_auth_sessions.sql` (3 statements) cleanly against local D1. |
| Production build | Passed | `npm run build` (`vinext build`) builds client, SSR, RSC, and Cloudflare Worker (`dist/server/wrangler.json`) cleanly. |
| Viewer browser regression suite | Passed | `npm run test:browser` passes **27 passed, 1 intentional desktop touch skip** (28.1s) using the v3 `MemoryInstance` sync stub. |
| Real authenticated local-D1 sync | Passed locally | `npm run test:sync` ([tests/integration/sync.spec.ts](../../tests/integration/sync.spec.ts)) passed (6.4s): real `AuthSyncProvider` + `<SyncProvider>`, opaque `pdf_annotation_session` cookie, D1 persistence across same-browser reload, fresh second browser context bootstrapping from D1 via v3 snapshot, fail-closed cross-account `POST /api/sync` `403`, retired `410` routes, logout token revocation, and cross-account isolation. *(Note: inside restricted Windows sandboxes, Playwright's Vite child shutdown can stall after passing; `ok 1` completed in 6.4s.)* |
| Fresh remote deployment | Not performed | Remote D1 migration (`npm run db:remote:sync-migrate`) and Worker publish (`npm run deploy`) remain explicit operational steps; record live checks separately when performed. |
| Physical mobile gestures | Pending | Tracked separately in [pdf-viewer-validation.md](./pdf-viewer-validation.md). |

Update this ledger only with observed commands and results; never count stubbed browser fixtures as real cross-client sync evidence.

## Reproducible local checks

Run from the repository root:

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

Verified on Windows with Node `24.14.0`, `@mintcd/sync-engine@3.0.0`, Vite `8.3.4`, Vinext `1.2.1`, ESLint `9`, Miniflare `5.20261019.2-beta`, and Wrangler `4.113.0`.

## End-to-end sync acceptance procedure

1. **Opaque session auth & fail-closed sync:** Apply `0004_sync_v3_initial.sql` and `0003_auth_sessions.sql`, sign up as Account A, verify `pdf_annotation_session` is set and hashed in `auth_sessions`, and verify cross-origin or cross-account `POST /api/sync` returns HTTP `403`.
2. **Same-browser persistence & multi-device snapshot bootstrap:** Create documents, highlights, and custom highlight colors on Browser 1, confirm sync completes, reload Browser 1, then sign into Account A on a fresh Browser 2 profile and verify all synced records bootstrap from D1.
3. **Disjoint concurrent edits & conflict dialog:** Go offline on two clients, edit `comment` on Client 1 and `color` on Client 2 for the same `Annotation`, reconnect both, and confirm both edits merge cleanly without conflict; then edit the same field offline on both clients and confirm `SyncRecoveryDialog` surfaces the OCC conflict with **Dismiss**.
4. **Atomic document delete & GitHub relink:** Delete a document with annotations (or rename/move a tracked GitHub PDF) and confirm zero orphaned `Annotation` rows remain in D1 (`app_Annotation`).
5. **Offline recovery & logout revocation:** Reload Browser 1 while offline and verify cached selector recovery reopens Account A's IndexedDB scope; reconnect, sign out, confirm the old cookie fails `/api/auth/session`, sign in as Account B, and confirm complete data isolation.
6. **Retired legacy endpoints:** Confirm `/api/sync/pull`, `/api/sync/push`, `/api/documents`, `/api/annotations`, and `/api/operations` return HTTP `410`.
