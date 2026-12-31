# Use Cases

These use cases trace the primary user and system workflows across the browser tab, PDF.js worker, IndexedDB (`pdf-annotation`), Cloudflare Worker routes, Cloudflare D1 (`app_*`, `sync_*`, `users`, `auth_sessions`), and optional GitHub document storage. For detailed requirements, see the [SRS](./srs.md).

## UC001 - Session bootstrap and offline recovery

When the app loads, `AuthSyncProvider` verifies the opaque `pdf_annotation_session` cookie with `GET /api/auth/session` (`no-store`) when online, caches the verified account selector in `localStorage`, and mounts `<SyncProvider scope="user:<id>" swUrl={false}>`. When offline (or on a fetch `TypeError`), `AuthSyncProvider` keeps the cached identity active so `<SyncProvider>` reopens that user's IndexedDB scope seamlessly.

```mermaid
sequenceDiagram
    participant Browser as Browser Tab (AuthSyncProvider)
    participant Local as localStorage / IndexedDB
    participant Auth as GET /api/auth/session
    participant D1 as Cloudflare D1 (auth_sessions)

    alt Online
        Browser->>Auth: Fetch session (𝚌𝚊𝚌𝚑𝚎: 𝚗𝚘-𝚜𝚝𝚘𝚛𝚎)
        Auth->>D1: Hash cookie & join 𝚊𝚞𝚝𝚑_𝚜𝚎𝚜𝚜𝚒𝚘𝚗𝚜 + 𝚞𝚜𝚎𝚛𝚜
        D1-->>Auth: Verified account
        Auth-->>Browser: 200 { authenticated, userId, username, streamId }
        Browser->>Local: Cache last verified selector
        Browser->>Local: Mount 𝚂𝚢𝚗𝚌𝙿𝚛𝚘𝚟𝚒𝚍𝚎𝚛 (𝚜𝚌𝚘𝚙𝚎: 𝚞𝚜𝚎𝚛:𝚒𝚍)
    else Offline or fetch TypeError
        Browser->>Local: Read cached selector
        Browser->>Local: Mount 𝚂𝚢𝚗𝚌𝙿𝚛𝚘𝚟𝚒𝚍𝚎𝚛 offline on retained scope
    end
```

## UC002 - Open a remote or local PDF in the PDF.js viewer

From the dashboard (or directly via `/?url=...&annotation=<id>`), the user opens a remote PDF URL. `PdfDocumentPage` normalizes the URL via pure `createRemotePdfSource()` (`url-<fnv1a>`), `PDFViewer` calls `ensurePdfDocument()` against the local v3 `Database`, and `createPdfViewerController()` (`shell/pdf/`) dynamically loads PDF.js `6.4.299` in the browser, fetching remote bytes through the SSRF-guarded `/api/pdf?url=...` proxy (or copying local bytes without detaching the buffer) and attaching `TouchManager`, `ResizeObserver`, and same-origin assets from `/pdfjs/6.4.299/`.

```mermaid
sequenceDiagram
    participant User
    participant Viewer as PDFViewer / PdfDocumentPage
    participant Controller as shell/pdf/pdfViewerController
    participant Proxy as GET /api/pdf?url=...
    participant Upstream as Remote PDF Host

    User->>Viewer: Open PDF URL (or local PdfSource)
    Viewer->>Viewer: 𝚌𝚛𝚎𝚊𝚝𝚎𝚁𝚎𝚖𝚘𝚝𝚎𝙿𝚍𝚏𝚂𝚘𝚞𝚛𝚌𝚎 + 𝚎𝚗𝚜𝚞𝚛𝚎𝙿𝚍𝚏𝙳𝚘𝚌𝚞𝚖𝚎𝚗𝚝
    Viewer->>Controller: 𝚌𝚛𝚎𝚊𝚝𝚎𝙿𝚍𝚏𝚅𝚒𝚎𝚠𝚎𝚛𝙲𝚘𝚗𝚝𝚛𝚘𝚕𝚕𝚎𝚛 (AbortSignal)
    Controller->>Proxy: Fetch /api/pdf?url=... (supports Range)
    Proxy->>Proxy: Pure 𝚟𝚊𝚕𝚒𝚍𝚊𝚝𝚎𝚁𝚎𝚖𝚘𝚝𝚎𝙿𝚍𝚏𝚄𝚛𝚕 & <= 4 manual redirects
    Proxy->>Upstream: GET PDF stream (30s timeout)
    Upstream-->>Proxy: 200 / 206 PDF bytes
    Proxy-->>Controller: Streamed PDF (private, no-store, nosniff)
    Controller->>Controller: Render visible pages, textLayer & load outline
    Controller-->>Viewer: 𝚘𝚗𝚂𝚝𝚊𝚝𝚎 + 𝚘𝚗𝙾𝚞𝚝𝚕𝚒𝚗𝚎 + paint highlight overlays
```

## UC003 - Select text, create highlights atomically, edit notes, and undo safely

When the user selects text in the PDF.js `.textLayer`, `pdfViewerController` walks only text nodes inside `.textLayer` and delegates clipping/conversion to pure `geometryFromSelectionRects()` (`core/pdf/geometry.ts`). Choosing a color in `SelectionPanel` runs `createHighlightsAtomically()`, inserting one `Annotation` row per selected page and updating `Document.updatedAt` inside one `database.transaction(...)`. Undo/redo delegates conflict detection to pure `planHistoryReplay()` (`core/pdf/viewerState.ts`) over fresh async reads so incoming synced edits are never overwritten.

```mermaid
sequenceDiagram
    participant User
    participant Controller as pdfViewerController
    participant Viewer as PDFViewer / SelectionPanel
    participant IDB as IndexedDB (useDatabase / useLiveQuery)
    participant Sync as SyncEngine (POST /api/sync)

    User->>Controller: Drag or long-press text in .textLayer
    Controller->>Controller: Walk text nodes & pure 𝚐𝚎𝚘𝚖𝚎𝚝𝚛𝚢𝙵𝚛𝚘𝚖𝚂𝚎𝚕𝚎𝚌𝚝𝚒𝚘𝚗𝚁𝚎𝚌𝚝𝚜
    Controller-->>Viewer: 𝚘𝚗𝚂𝚎𝚕𝚎𝚌𝚝𝚒𝚘𝚗({ text, geometry })
    User->>Viewer: Pick color & click Highlight
    Viewer->>IDB: 𝚌𝚛𝚎𝚊𝚝𝚎𝙷𝚒𝚐𝚑𝚕𝚒𝚐𝚑𝚝𝚜𝙰𝚝𝚘𝚖𝚒𝚌𝚊𝚕𝚕𝚢 (single tx)
    IDB-->>Viewer: Reactive 𝚞𝚜𝚎𝙻𝚒𝚟𝚎𝚀𝚞𝚎𝚛𝚢 updates overlays
    Viewer->>Sync: Coalesced background sync
```

## UC004 - Edit offline, delete atomically, and synchronize with D1

While offline, mutations persist locally in IndexedDB under Kleene $K_3$ with default `field` OCC guards on `.update()` so disjoint concurrent edits (`comment` vs. `color`) commute cleanly on rebase. Deleting a `Document` together with all referencing `Annotation`s runs inside one atomic `database.transaction(...)` enforced by D1 deferred composite foreign keys. When online, `SyncEngine` sends binary RPC (`application/vnd.sync-engine+bin`) to `POST /api/sync`, where fail-closed `authorize.ts` verifies same-origin headers, opaque `auth_sessions` lookup, and exact scope ownership before `D1RemoteStorage` commits.

```mermaid
sequenceDiagram
    participant Tab as Browser Tab (useLiveQuery / useDatabase)
    participant IDB as IndexedDB (pdf-annotation)
    participant SyncAPI as POST /api/sync (authorize.ts)
    participant D1 as Cloudflare D1 (D1RemoteStorage)

    Tab->>IDB: Guarded local write / atomic transaction (offline)
    IDB-->>Tab: LiveQuery updates optimistically
    Note over Tab,IDB: Online / reconnect / visibility change
    Tab->>IDB: Acquire Web Lock (𝚜𝚢𝚗𝚌-𝚎𝚗𝚐𝚒𝚗𝚎:𝚞𝚜𝚎𝚛:𝚒𝚍)
    Tab->>SyncAPI: POST /api/sync (binary codec + opaque cookie)
    SyncAPI->>SyncAPI: Origin check -> D1 𝚊𝚞𝚝𝚑_𝚜𝚎𝚜𝚜𝚒𝚘𝚗𝚜 -> scope check
    SyncAPI->>D1: 𝚌𝚘𝚖𝚖𝚒𝚝𝙱𝚊𝚝𝚌𝚑 (CAS + deferred FKs) & 𝚙𝚞𝚕𝚕𝙳𝚎𝚕𝚝𝚊𝚜
    D1-->>SyncAPI: Push outcomes + stream deltas
    SyncAPI-->>Tab: Binary SyncResponse
    Tab->>IDB: Atomic 𝚛𝚎𝚋𝚊𝚜𝚎() & BroadcastChannel notify
    Tab->>IDB: Re-read affected entity LiveQueries
```

## UC005 - Author outlines, export an annotated PDF, and manage GitHub storage

Inside the reader, `DocumentOutlineSidebar` delegates immutable outline tree edits to pure `core/pdf/outline.ts` in session state; clicking **Download** runs pure `exportAnnotatedPdf()` (`core/pdf/export.ts`, `pdf-lib` `1.17.1`) and triggers `downloadPdfBytes()`. On the dashboard, GitHub folder listings hydrate from `localStorage` (`shell/browser/githubDocumentsReplicaStore.ts`) while refreshing via `/api/github/documents`; renaming or moving a tracked GitHub PDF runs pure `planGithubDocumentRelink()` and executes `applyGithubDocumentRelinkAtomically()` in one atomic transaction under D1 deferred foreign keys.

```mermaid
sequenceDiagram
    participant User
    participant Dashboard as Dashboard / PDFViewer
    participant Core as core/pdf/export · core/domain/library
    participant API as /api/github/documents
    participant IDB as IndexedDB (db.transaction)

    alt Export annotated PDF
        User->>Dashboard: Edit outline & click Download
        Dashboard->>Core: 𝚎𝚡𝚙𝚘𝚛𝚝𝙰𝚗𝚗𝚘𝚝𝚊𝚝𝚎𝚍𝙿𝚍𝚏(bytes, rows, outline?)
        Core-->>Dashboard: Annotated PDF Uint8Array
        Dashboard-->>User: Download Blob URL (revoke after 30s)
    else Rename or move tracked GitHub PDF
        User->>Dashboard: Rename / move PDF in GitHub panel
        Dashboard->>API: POST JSON action (Git Data API tree commit)
        API-->>Dashboard: { path, commitSha }
        Dashboard->>Core: 𝚙𝚕𝚊𝚗𝙶𝚒𝚝𝚑𝚞𝚋𝙳𝚘𝚌𝚞𝚖𝚎𝚗𝚝𝚁𝚎𝚕𝚒𝚗𝚔
        Dashboard->>IDB: 𝚊𝚙𝚙𝚕𝚢𝙶𝚒𝚝𝚑𝚞𝚋𝙳𝚘𝚌𝚞𝚖𝚎𝚗𝚝𝚁𝚎𝚕𝚒𝚗𝚔𝙰𝚝𝚘𝚖𝚒𝚌𝚊𝚕𝚕𝚢 (single tx)
    end
```

## UC006 - Surface conflicts and recover from local IndexedDB corruption

`SyncRecoveryDialog` delegates error classification to pure `core/auth/syncRecovery.ts` (`isLocalSyncStorageError()`, `formatSyncError()`):

- OCC rebase conflicts show **Dismiss** with conflict details.
- Server, auth, or network errors show **Keep working** and **Retry**.
- Genuine local IndexedDB corruption adds **Reset and reload**, which re-verifies `/api/auth/session` online, acquires Web Lock `sync-engine:${scope}`, clears `defaultBrowserEngineRegistry`, deletes only `pdf-annotation` (preserving the `localStorage` GitHub folder cache), and reloads confirmed state from D1.

```mermaid
sequenceDiagram
    participant User
    participant Dialog as SyncRecoveryDialog
    participant Auth as GET /api/auth/session
    participant Reset as shell/sync/resetSyncReplica
    participant IDB as IndexedDB (pdf-annotation)

    IDB-->>Dialog: Local storage error (𝚅𝚎𝚛𝚜𝚒𝚘𝚗𝙴𝚛𝚛𝚘𝚛 / 𝙳𝚊𝚝𝚊𝙴𝚛𝚛𝚘𝚛)
    Dialog-->>User: Offer Keep working, Retry, Reset and reload
    User->>Dialog: Confirm Reset and reload
    Dialog->>Auth: Re-verify online session
    Auth-->>Dialog: 200 verified matching account
    Dialog->>Reset: Acquire Web Lock & clear 𝙱𝚛𝚘𝚠𝚜𝚎𝚛𝙴𝚗𝚐𝚒𝚗𝚎𝚁𝚎𝚐𝚒𝚜𝚝𝚛𝚢
    Reset->>IDB: Delete 𝚙𝚍𝚏-𝚊𝚗𝚗𝚘𝚝𝚊𝚝𝚒𝚘𝚗 only (keep GitHub cache)
    Dialog->>Dialog: Reload window to bootstrap from D1
```
