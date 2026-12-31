# Synchronization, authentication, and recovery model

The [requirements](../1-requirements/srs.md) (`SR401`-`SR416`) define how edits persist durably offline in IndexedDB, synchronize with a per-user Cloudflare D1 authority, enforce revocable opaque session authentication, stay inside Cloudflare D1 Free-plan 50-call budgets, and recover safely from local IndexedDB corruption. Decisions are recorded in [ADR004](../3-decisions/004-sync-v3-and-fcis-architecture.md).

## Schema-driven generation boundary (`SR401`-`SR403`)

PDF Annotation App uses `@mintcd/sync-engine@3.0.0` directly (with no separate framework wrapper package):

```mermaid
flowchart LR
    Config["sync.config.ts<br/>defineSchema + defineSyncConfig<br/>dbName: pdf-annotation · replica: partial"] --> CLI["npm run sync<br/>sync-engine validate & generate"]
    CLI --> SQL["migrations/0004_sync_v3_initial.sql<br/>app_* · sync_* · deferred FKs"]
    CLI --> Client["lib/sync.ts ('use client')<br/>SyncProvider · useLiveQuery · useDatabase · useSyncStatus"]
    AppAuth["authorize.ts -> core/auth/syncServerAuth.ts<br/>+ shell/server/session.ts (auth_sessions)"] --> Endpoint["app/api/sync/route.ts<br/>handleSyncRequest + D1RemoteStorage"]
    Config --> Endpoint
```

- `npm run sync:check` runs `sync-engine validate` across SQL remote, Ordered KV complete/partial, and D1 compiler plans without writing or touching remote D1.
- `npm run sync` validates and regenerates `migrations/0004_sync_v3_initial.sql` and `lib/sync.ts`. SQL migrations are always applied explicitly via Wrangler (`npm run db:local:migrate` / `npm run db:remote:migrate`).

## Local-first persistence, live queries, and atomic transactions (`SR404`-`SR407`)

1. **Unified typed `database.from(...)` API:** Browser writes ([shell/sync/syncWrites.ts](../../shell/sync/syncWrites.ts) over `useDatabase()`) use the schema-bound `Database` builder derived from `sync.config.ts`.
2. **Precondition-guarded optimistic writes & field commutativity:** Local mutations persist immediately in IndexedDB under Kleene $K_3$ validation. `.update(...)` defaults to `field` (`fieldEquals`) OCC guards so disjoint concurrent edits (for example, `comment` vs. `color` on the same `Annotation`) commute cleanly on rebase while competing same-field edits roll back and emit `ConflictEvent`s.
3. **Atomic multi-entity transactions:**
   - Creating multi-page highlights (`createHighlightsAtomically`), deleting a `Document` plus all referencing `Annotation`s (`deleteDocumentAtomically`), migrating/merging a renamed or moved GitHub PDF (`applyGithubDocumentRelinkAtomically`), replaying undo/redo batches (`applyAnnotationChangesAtomically`), and replacing highlight color keys (`upsertHighlightColor`) each execute inside **one atomic `database.transaction(tx => ...)`**, enforced in D1 by deferred composite foreign keys (`(scope, document) -> app_Document(scope, id)`).
4. **Reactive `useLiveQuery` with re-render isolation:** Components subscribe directly to scoped queries (e.g., `useLiveQuery(q => q.from("Annotation").select().where("document", "=", docId))`). Because `<SyncProvider>` keeps `status` and `conflicts` outside React Context, query and write components never re-render when sync status flickers `idle -> syncing -> idle`, and `replica: 'partial'` auto-subscribes covering streams on demand.
5. **In-tab Web-Lock & BroadcastChannel coordination:** `<SyncProvider scope={session.streamId} swUrl={false}>` coordinates multi-tab sync over `dbName: "pdf-annotation"` via `navigator.locks` and `BroadcastChannel`, triggering coalesced background sync on writes, reconnects, and visibility changes.

## Account identity, opaque sessions, and fail-closed authorization (`SR408`-`SR413`)

### Opaque session cookie and D1 `auth_sessions` ([shell/server/session.ts](../../shell/server/session.ts))

1. **Login / signup (`app/api/auth/login/route.ts`, `signup/route.ts`):** Verify same-origin headers (`isSameOriginHeaders()`), validate credentials via pure `validateCredentialsPayload()` ([core/auth/sessionPolicy.ts](../../core/auth/sessionPolicy.ts)) against D1 `users`, generate 32 random bytes (`64` lowercase hex chars), store `(sha256(token), user_id, now + 30d)` in `auth_sessions`, and set `pdf_annotation_session=<token>; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000` (plus `; Secure` on HTTPS) with `Cache-Control: no-store`.
2. **Session lookup (`readTrustedSession`):** Extracts and validates `/^[a-f0-9]{64}$/` via pure `readSessionTokenFromCookieHeader()`, hashes with SHA-256, joins `auth_sessions` + `users` where `expires_at > now`, and maps through `syncSessionForUserId()` ([core/auth/syncIdentity.ts](../../core/auth/syncIdentity.ts)) to `{ userId, username, streamId: "user:<id>", authenticated }`. Legacy user-ID cookies and headers are ignored.
3. **Offline recovery selector ([shell/sync/AuthSyncProvider.tsx](../../shell/sync/AuthSyncProvider.tsx) & [shell/browser/syncSessionCache.ts](../../shell/browser/syncSessionCache.ts)):**

```mermaid
stateDiagram-v2
    [*] --> Checking: App mount / window online
    Checking --> OnlineVerified: 2xx /api/auth/session
    Checking --> OfflineCached: !navigator.onLine or fetch TypeError
    Checking --> SessionError: Non-2xx HTTP or parse error

    OnlineVerified --> MountSync: authenticated (cache selector + mount SyncProvider)
    OnlineVerified --> SignedOut: !authenticated (clear cache + clear registry)
    OfflineCached --> MountSync: cached user exists (reopen scope offline)
    OfflineCached --> SignedOut: no cached user
    SessionError --> ErrorState: Surface sessionError (never auto-logout)
```

- `logoutSync()` clears `defaultBrowserEngineRegistry` and removes `pdf-annotation:last-verified-session` before `POST /api/auth/logout` deletes the hashed token from `auth_sessions`.

### Fail-closed `authorize.ts`

Every `POST /api/sync` request passes through [authorize.ts](../../authorize.ts) -> pure `evaluateSyncRequestOrigin()` & `evaluateSyncAuthorization()` ([core/auth/syncServerAuth.ts](../../core/auth/syncServerAuth.ts)). Only an explicit `true` permits the request (returning HTTP `403` otherwise):

| Check | Behavior on failure |
| --- | --- |
| Exact same-origin `Origin` header (`originHeader === new URL(request.url).origin`) and `Sec-Fetch-Site !== "cross-site"` | Denied (`403`) **before** querying D1 |
| Valid authenticated `pdf_annotation_session` token resolved from D1 `auth_sessions` + `users` | Denied (`403` at `handleSyncRequest`; `401` in pure decision) |
| `operation.scope === session.streamId`, and for `push`, every `tx.meta.scope === operation.scope` | Denied (`403`) |

Authorization failures keep pending local transactions intact in IndexedDB.

### Retired legacy surface (`SR413`)

- `/api/sync/pull`, `/api/sync/push`, `/api/documents`, `/api/annotations`, and `/api/operations` return HTTP `410` (`no-store`) via [app/api/retired.ts](../../app/api/retired.ts).
- [public/sw.sync.js](../../public/sw.sync.js) skips waiting on install and calls `self.registration.unregister()` on activate so legacy operation-queue workers retire automatically.

## Cloudflare D1 50-call Free-plan budget (`SR416`)

`D1RemoteStorage.commitBatch()` bundles writes, `lastSeq` CAS checks, and deferred FK validation into batched `D1Database.batch([...])` calls, and `sync.config.ts` sets `snapshotPageSize: 50`. [tests/syncD1Budget.test.ts](../../tests/syncD1Budget.test.ts) verifies atomic multi-entity inserts, disjoint field patches, atomic GitHub document migration, atomic document cascade delete, `pull`, and `snapshot` under a strict 50-call Miniflare D1 harness (including the `auth_sessions` lookup!).

Schedule periodic `D1RemoteStorage.compact(scope, throughSeq)` calls in production to bound `sync_change` growth; lagging offline clients recover automatically via `resyncRequired: true` paginated snapshot bootstrap.

## Explicit local recovery and conflict visibility (`SR415`)

Pure [core/auth/syncRecovery.ts](../../core/auth/syncRecovery.ts) (`isLocalSyncStorageError`, `formatSyncError`), [shell/sync/resetSyncReplica.ts](../../shell/sync/resetSyncReplica.ts), and [components/SyncRecoveryDialog.tsx](../../components/SyncRecoveryDialog.tsx) separate IndexedDB corruption from server errors and OCC conflicts:

- **Rebase conflicts (`useSyncEngine().conflicts`):** Shown with **Dismiss** and conflict details - never offering local deletion.
- **Server, auth, or network errors (`SyncHttpError`, `TypeError`):** Shown with **Keep working**, **Retry**, and sanitized diagnostics - never offering local deletion.
- **Local IndexedDB corruption (`VersionError`, `NotFoundError`, `InvalidStateError`, `UnknownError`, `DataError`, `ConstraintError` without HTTP status):** Adds **Reset and reload** with explicit data-loss warning and pending count. Confirming re-verifies `/api/auth/session` online, acquires Web Lock `sync-engine:${scope}`, clears `defaultBrowserEngineRegistry`, deletes only `pdf-annotation` (preserving the `localStorage` GitHub folder cache), and reloads confirmed state from D1.
