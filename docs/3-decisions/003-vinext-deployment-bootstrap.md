# ADR003 - Use Vinext sync with a D1 snapshot after each deployment

* **Status:** Superseded by [ADR004](./004-sync-v3-and-fcis-architecture.md)
* **Date:** 2026-10-18 (Superseded: 2026-12-30)

## Context

Earlier in the project, the application migrated from `@mintcd/sync-engine@1.1.1` to locally tarballed `@mintcd/sync-engine@2.2.0` + `@mintcd/sync-engine-vinext@1.0.0`, replacing unsigned user-ID cookies with revocable opaque D1 sessions (`auth_sessions`) and introducing a per-deployment D1 snapshot rollover tied to `CF_VERSION_METADATA.id`.

While revocable opaque sessions (`migrations/0003_auth_sessions.sql`) and retired legacy `410` routes remain active, the v2.2.0 record/CRUD adapter (`createSyncTables` full-collection hydration, non-atomic multi-entity writes, vendor tarballs, and no relational foreign keys) has been superseded by `@mintcd/sync-engine@3.0.0` categorical sync and strict FCIS boundaries in [ADR004](./004-sync-v3-and-fcis-architecture.md).

## Decisions (Historical)

- Pinned local tarballs (`@mintcd/sync-engine@2.2.0` and `@mintcd/sync-engine-vinext@1.0.0`), generated CRUD collections (`se_pdf_annotation_*`), and used `CF_VERSION_METADATA.id` as a `deploymentVersion` rollover key with a pending-work barrier.
- Introduced revocable opaque D1 sessions (`pdf_annotation_session` + `auth_sessions` in [migrations/0003_auth_sessions.sql](../../migrations/0003_auth_sessions.sql)), fail-closed same-origin sync authorization, retired HTTP `410` endpoints ([app/api/retired.ts](../../app/api/retired.ts)), and self-unregistering [public/sw.sync.js](../../public/sw.sync.js). *(Retained and carried forward in [ADR004](./004-sync-v3-and-fcis-architecture.md).)*

## Options Considered

* **Option 1: Locally tarballed v2.2.0 + Vinext 1.0.0 with per-deployment snapshot rollover (Chosen at the time; later superseded by v3)**
  * *Pros:* Eliminated legacy 1.1.1 protocol and unsigned cookies.
  * *Cons:* Required vendor tarballs, a custom 288-line `createSyncTables` full-collection hydration adapter, denormalized annotation counters, and non-atomic document deletions/GitHub migrations.
* **Option 2: Retain legacy 1.1.1 routes and unsigned user-ID cookies**
  * *Pros:* No store reset.
  * *Cons:* Retained insecure identity headers and incompatible legacy tables.

## Consequences

* **Carried forward into ADR004:** Opaque D1 sessions (`auth_sessions`), retired `410` routes, and `/sw.sync.js` retirement remain intact.
* **Replaced by ADR004:** Vendor v2 tarballs, `se_pdf_annotation_*` tables, `sync-engine.config.ts`, `lib/syncTables.ts`, and deployment-version rollover barriers are replaced by `@mintcd/sync-engine@3.0.0` (`sync.config.ts`, `lib/sync.ts`, `migrations/0004_sync_v3_initial.sql`, deferred composite FKs, reactive `useLiveQuery`, and `SyncRecoveryDialog`).
