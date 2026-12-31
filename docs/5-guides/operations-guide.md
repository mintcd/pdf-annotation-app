# Operations and troubleshooting guide

This guide collects operational runbooks for Cloudflare Workers deployment, D1 migrations, PDF loading/export diagnostics, and v3 sync troubleshooting:

1. [Deploy and apply D1 migrations](#deploy-and-apply-d1-migrations)
2. [Debug a PDF that will not open or export](#debug-a-pdf-that-will-not-open-or-export)
3. [Troubleshoot sync, authentication, and local recovery](#troubleshoot-sync-authentication-and-local-recovery)

---

## Deploy and apply D1 migrations

Reference contracts: [SRS SR401-SR416](../1-requirements/srs.md) and [ADR004](../3-decisions/004-sync-v3-and-fcis-architecture.md).

### 1. First-time v3 rollout on remote D1

Before deploying the `@mintcd/sync-engine@3.0.0` Worker to a fresh or existing remote D1 database (`pdf_annotation`):

1. Review [migrations/0004_sync_v3_initial.sql](../../migrations/0004_sync_v3_initial.sql) and [migrations/0003_auth_sessions.sql](../../migrations/0003_auth_sessions.sql).
2. Apply them explicitly to remote D1:
   ```sh
   npm run db:remote:sync-migrate
   ```
   This creates `app_Document`, `app_Annotation`, `app_HighlightColor`, `sync_*`, `__sync_check__`, ensures `users` exists without overwriting password hashes, and creates `auth_sessions`. Do **not** rerun historical `migrations/0001_pdf_annotation_sync.sql` (it contains a seed-account `UPSERT`).
3. Build and deploy:
   ```sh
   npm run deploy
   ```
   (GitHub Actions workflow [.github/workflows/deploy.yml](../../.github/workflows/deploy.yml) runs `npm run deploy` on pushes to `main`/`master` using `CLOUDFLARE_API_TOKEN` and never applies D1 migrations automatically.)

### 2. Optional GitHub storage configuration

Configure Worker environment variables/secrets as needed ([shell/server/env.ts](../../shell/server/env.ts)):

| Variable | Effect |
| --- | --- |
| `GITHUB_DOCUMENTS_TOKEN` | Enables PDF upload, folder creation, rename, move, and delete in `/api/github/documents`; omit for read-only browsing. |
| `GITHUB_DOCUMENTS_OWNER`, `GITHUB_DOCUMENTS_REPO`, `GITHUB_DOCUMENTS_BRANCH`, `GITHUB_DOCUMENTS_CDN_URL` | Override defaults (`mintcd`, `documents`, `main`, `https://cdn.mintcd.dev/`). |
| `GITHUB_DOCUMENTS_ALLOWED_USER_ID` | Restricts `/api/github/documents` access to one normalized account ID. |

---

## Debug a PDF that will not open or export

Reference contracts: [SRS SR201-SR213, SR308-SR309](../1-requirements/srs.md) and [PDF viewer, geometry, and export model](../2-architecture/2-pdf-viewer-and-geometry-model.md).

### 1. Remote PDF proxy failures (`GET /api/pdf?url=...`)

Relevant files: [app/api/pdf/route.ts](../../app/api/pdf/route.ts), [core/pdf/outboundPolicy.ts](../../core/pdf/outboundPolicy.ts), [shell/server/outboundPdfFetch.ts](../../shell/server/outboundPdfFetch.ts).

| Symptom | Likely cause & check |
| --- | --- |
| HTTP `400` `"Private network addresses cannot be fetched."` | Target or a redirect `Location` resolves to `localhost`, `*.local`, `*.internal`, or private IPv4/IPv6 space. |
| HTTP `400` `"The PDF URL redirected too many times."` | Upstream exceeded `MAX_PDF_REDIRECTS = 4` manual hops or returned an empty `Location`. |
| HTTP `404` or `502` `"The PDF host returned ..."` | Upstream host rejected server fetch (auth, hotlink protection, or missing file) or timed out after `30s`. |

### 2. PDF.js worker or asset load failures

Relevant files: [shell/pdf/pdfViewerController.ts](../../shell/pdf/pdfViewerController.ts), [scripts/prepare-pdfjs.mjs](../../scripts/prepare-pdfjs.mjs).

- Check DevTools Network for `/pdfjs/6.4.299/pdf.worker.min.mjs`, `/cmaps/`, `/standard_fonts/`, `/wasm/`, and `/iccs/`.
- Confirm `npm run pdfjs:assets` ran after installing or upgrading `pdfjs-dist` and that `dist/client/pdfjs/6.4.299/version.json` matches the bundled `pdfjs-dist` version.

### 3. Export failures (`Download`)

Relevant files: [core/pdf/export.ts](../../core/pdf/export.ts), [shell/browser/download.ts](../../shell/browser/download.ts), [components/PDFViewer.tsx](../../components/PDFViewer.tsx).

- `exportAnnotatedPdf()` reloads source bytes with `pdf-lib` `1.17.1`. Encrypted or malformed PDFs that `pdf-lib` cannot parse surface an inline error alert in `PDFViewer` without claiming the source file changed.
- Verify local sources were not detached by checking `pdfViewerController` passes `buffer.slice(0)` to `pdfjs.getDocument()`.

---

## Troubleshoot sync, authentication, and local recovery

Reference contracts: [SRS SR401-SR416](../1-requirements/srs.md) and [Synchronization, authentication, and recovery model](../2-architecture/4-sync-auth-and-recovery.md).

### Quick symptom lookup

| Symptom | Where to check | Cause & action |
| --- | --- | --- |
| `GET /api/sync` returns HTTP `405` | Browser address bar | Expected: v3 `/api/sync` only accepts binary `POST` (`application/vnd.sync-engine+bin`). Inspect `POST /api/sync` in DevTools Network. |
| `POST /api/sync` returns HTTP `403` | Cookies, `Origin`, `Sec-Fetch-Site`, `operation.scope` | `authorize.ts` is fail-closed; verify `pdf_annotation_session` exists and is unexpired in D1 `auth_sessions`, `Origin` matches the app origin exactly, and `operation.scope === session.streamId`. Pending local writes stay intact. |
| `POST /api/sync` returns HTTP `500` | Cloudflare Worker logs (`sync-storage-failed`) | Check whether `migrations/0004_sync_v3_initial.sql` and `0003_auth_sessions.sql` were applied to the target D1 database. Deleting IndexedDB never creates missing D1 tables. |
| Retired endpoint returns HTTP `410` | `/api/sync/pull`, `/api/sync/push`, `/api/documents`, `/api/annotations`, `/api/operations` | Expected: legacy 1.1.1 endpoints are permanently retired ([app/api/retired.ts](../../app/api/retired.ts)). Hard-reload stale tabs; `/sw.sync.js` unregisters itself on activation. |
| Conflict dialog appears | `SyncRecoveryDialog` details | Normal OCC conflict (two offline devices edited the same field on the same record); the server value won and rebase updated local state. |
| Local storage error dialog offers **Reset and reload** | IndexedDB `DOMException` (`VersionError`, `DataError`, etc.) | Genuine local IndexedDB corruption. Confirming re-verifies `/api/auth/session` online, clears `defaultBrowserEngineRegistry`, acquires Web Lock `sync-engine:${scope}`, deletes only `pdf-annotation` (preserving `localStorage` GitHub folder cache), and reloads confirmed state from D1. |

### Verify remote D1 v3 sync and auth tables (read-only)

```sh
npx wrangler d1 execute pdf_annotation --remote --command "SELECT name FROM sqlite_master WHERE type='table' AND (name LIKE 'app_%' OR name LIKE 'sync_%' OR name IN ('users', 'auth_sessions')) ORDER BY name;"
```

### Log compaction maintenance

Because `sync_change` grows with every write, schedule a periodic maintenance job calling `new D1RemoteStorage(env.DB, schema).compact(scope, throughSeq)` to prune old change payloads. Any offline device whose `confirmedSeq` falls behind `minRetainedSeq` recovers automatically via paginated snapshot fallback (`resyncRequired: true`, `snapshotPageSize: 50`) and rebases its surviving pending queue.
