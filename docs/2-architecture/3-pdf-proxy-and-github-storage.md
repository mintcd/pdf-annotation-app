# PDF proxy and GitHub storage model

The [requirements](../1-requirements/srs.md) (`SR104`, `SR108`-`SR109`, `SR201`, `SR213`) specify stable document identity for remote and local PDFs, an SSRF-guarded same-origin remote PDF proxy, and an authenticated GitHub repository storage integration with local folder caching and atomic annotation re-linking.

## Source identity and document keys (`SR104`, `SR201`)

Pure [core/pdf/source.ts](../../core/pdf/source.ts) defines the discriminated `PdfSource` union, while [shell/pdf/localSource.ts](../../shell/pdf/localSource.ts) handles browser `File` + Web Crypto hashing:

| Source kind | Builder | `documentKey` / `Document.id` | Bytes & sync boundary |
| --- | --- | --- | --- |
| `remote` | Pure `createRemotePdfSource(rawUrl)` ([core/pdf/source.ts](../../core/pdf/source.ts)) | `url-<8-hex-fnv1a(originalUrl)>` | Strips `#fragment`, normalizes GitHub CDN `?file=` URLs via `normalizeGithubCdnUrl()`, derives safe `.pdf` file name, and fetches bytes through `/api/pdf?url=...`. |
| `local` | `createLocalPdfSource(file)` ([shell/pdf/localSource.ts](../../shell/pdf/localSource.ts)) -> `createLocalPdfSourceFromDigest()` | `sha256-<first-12-bytes-hex>` | Reads `file.arrayBuffer()`, hashes via `crypto.subtle.digest('SHA-256', ...)`, keeps bytes strictly local (passing `buffer.slice(0)` to PDF.js). Sync never uploads file bytes. |

When a workspace opens a `PdfSource`, `ensurePdfDocument()` ([shell/sync/syncWrites.ts](../../shell/sync/syncWrites.ts)) queries `Document` by ID/`sourceKey`, runs pure `planDocumentUpsert()` ([core/domain/records.ts](../../core/domain/records.ts)), and executes the resulting insert or minimal field update.

## Remote PDF proxy (`GET /api/pdf`) (`SR213`)

Browser PDF.js fetches remote URLs through same-origin `GET /api/pdf?url=...` ([app/api/pdf/route.ts](../../app/api/pdf/route.ts)), split cleanly between pure outbound URL policy ([core/pdf/outboundPolicy.ts](../../core/pdf/outboundPolicy.ts)) and fetch I/O ([shell/server/outboundPdfFetch.ts](../../shell/server/outboundPdfFetch.ts)):

```mermaid
flowchart TD
    Req["GET /api/pdf?url=... (+ optional Range)"] --> Check1["Pure validateRemotePdfUrl(target)<br/>http/https only · strip credentials · block private/local hosts"]
    Check1 -- Invalid --> Err400["HTTP 400 JSON error"]
    Check1 -- Valid --> Fetch["fetchRemotePdfWithSafeRedirects()<br/>redirect: manual · timeout: 30s"]
    Fetch --> IsRedir{"301/302/303/307/308?"}
    IsRedir -- "Yes (<= 4 hops)" --> CheckHop["Resolve Location & re-run validateRemotePdfUrl()"] --> Fetch
    IsRedir -- "Yes (> 4 hops)" --> Err400
    IsRedir -- No --> Ok{"200 or 206?"}
    Ok -- No --> ErrUp["HTTP 404 or 502 JSON error"]
    Ok -- Yes --> Stream["Stream upstream.body<br/>Forward range/type/etag headers<br/>Cache-Control: private, no-store · nosniff"]
```

### Outbound safety checks ([core/pdf/outboundPolicy.ts](../../core/pdf/outboundPolicy.ts))

- **Protocol & credentials:** Accepts only `http:` and `https:` URLs and clears `username` and `password`.
- **Private & local host blocking:** Rejects `localhost`, `*.localhost`, `*.local`, `*.internal`, IPv4 `0.0.0.0/8`, `10.0.0.0/8`, `127.0.0.0/8`, `169.254.0.0/16`, `172.16.0.0/12`, `192.168.0.0/16`, and IPv6 `::1`, `::`, `fc*`, `fd*`, `fe80:*`, plus IPv4-mapped IPv6 loopback/private literals.
- **Manual redirects & timeout ([shell/server/outboundPdfFetch.ts](../../shell/server/outboundPdfFetch.ts)):** Uses `redirect: 'manual'` (re-validating every `Location` target up to `MAX_PDF_REDIRECTS = 4`) and `AbortSignal.timeout(30_000)`.
- **Streaming headers:** Forwards `Range` upstream and copies `accept-ranges`, `content-length`, `content-range`, `content-type` (defaulting to `application/pdf`), `etag`, and `last-modified`, enforcing `cache-control: private, no-store` and `x-content-type-options: nosniff`.

## GitHub document storage (`SR108`-`SR109`)

The dashboard embeds [GithubStoragePanel.tsx](../../components/dashboard/GithubStoragePanel.tsx) backed by thin route [app/api/github/documents/route.ts](../../app/api/github/documents/route.ts), imperative API client [shell/server/githubApi.ts](../../shell/server/githubApi.ts), and pure planners/validators in [core/github/documents.ts](../../core/github/documents.ts) and [core/github/replica.ts](../../core/github/replica.ts).

### Configuration & access control

| Setting (`shell/server/env.ts`) | Default | Purpose |
| --- | --- | --- |
| `GITHUB_DOCUMENTS_OWNER` | `mintcd` | Target GitHub repository owner. |
| `GITHUB_DOCUMENTS_REPO` | `documents` | Target GitHub repository name. |
| `GITHUB_DOCUMENTS_BRANCH` | `main` | Target Git branch for reads and commits. |
| `GITHUB_DOCUMENTS_CDN_URL` | `https://cdn.mintcd.dev/` | CDN base URL wrapping GitHub blob URLs (`?file=https://github.com/...`). |
| `GITHUB_DOCUMENTS_TOKEN` | unset (read-only) | GitHub API bearer token; required for uploads and tree mutations (`canUpload: boolean`). |
| `GITHUB_DOCUMENTS_ALLOWED_USER_ID` | unset (any signed-in user) | Optional allowlist restricting GitHub storage access to one specific `session.userId`. |

Every `GET` and `POST` request to `/api/github/documents` verifies `readTrustedSession(request, env.DB)` (returning `401` if signed out and `403` if `GITHUB_DOCUMENTS_ALLOWED_USER_ID` mismatches).

### Read, mutation, cache, and atomic relinking paths

1. **Folder listing (`GET /api/github/documents?path=...`):** Normalizes the relative folder path (rejecting `.` and `..`), queries GitHub's Contents API, maps items via pure `githubEntryFromContent()` and `compareGithubEntries()`, and returns `Cache-Control: no-store`.
2. **PDF upload (`POST` `multipart/form-data`):** Validates non-empty `.pdf` files up to `100 MiB`, ensures the destination path does not exist (`409` on conflict), base64-encodes the file, commits via Contents API `PUT`, and returns the new `cdnUrl`.
3. **Tree mutations (`POST` `application/json`):** Supports `create-folder` (`<folder>/.gitkeep`), `rename` (files or entire folder subtrees), `move` (direct-child files verified by pure `assertDirectGithubChild()`), and `delete`. Pure `planGithubRenameTreeChanges()` and `planGithubDeleteTreeChanges()` compute exact blob mutations from the recursive Git tree listing, and `shell/server/githubApi.ts` commits them via GitHub's Git Data API.
4. **Local folder cache ([core/github/replica.ts](../../core/github/replica.ts) & [shell/browser/githubDocumentsReplicaStore.ts](../../shell/browser/githubDocumentsReplicaStore.ts)):** Caches observed folder snapshots in `localStorage` under `pdf-annotation:github-documents-replica:v1` keyed by repo config; any mutation clears cached folders.
5. **Atomic annotation re-linking on rename/move:** When a tracked GitHub PDF is renamed or moved, pure `planGithubDocumentRelink()` ([core/domain/library.ts](../../core/domain/library.ts)) classifies the transition (`update-in-place`, `merge-into-existing`, or `migrate-to-new-id`) and `applyGithubDocumentRelinkAtomically()` ([shell/sync/syncWrites.ts](../../shell/sync/syncWrites.ts)) executes the insert/update, annotation re-parenting, and old-document deletion inside **one atomic `database.transaction(...)`** enforced by D1 deferred composite foreign keys.
