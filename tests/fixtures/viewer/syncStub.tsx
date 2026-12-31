import { useMemo, useSyncExternalStore, type ReactNode } from 'react';
import {
  createDatabase,
  createQueryBuilder,
  type DatabaseDriver,
  type EntityName,
  type PureSelectBuilder,
  type QueryBuilderOf,
  type SchemaDef,
  type TypedRow,
} from '@mintcd/sync-engine/database';
import { MemoryInstance, executeQuery, matchesWhere, type RecordData } from '@mintcd/sync-engine/query';
import { schema, type AppSchema } from '../../../sync.config.ts';
import type { AnnotationRowValues, DocumentRowValues, HighlightColorRowValues } from '../../../core/domain/records.ts';

type Def = SchemaDef<AppSchema>;
type WriteLog = { readonly kind: string; readonly entity: string; readonly id?: string };

type PersistedState = {
  Document: Record<string, DocumentRowValues>;
  Annotation: Record<string, AnnotationRowValues>;
  HighlightColor: Record<string, HighlightColorRowValues>;
};

const STORAGE_KEY = 'pdf-react-integration-fixture-v3';
const EMPTY_PERSISTED: PersistedState = { Document: {}, Annotation: {}, HighlightColor: {} };

let state: PersistedState = structuredClone(EMPTY_PERSISTED);
let version = 0;
const listeners = new Set<() => void>();
const writes: WriteLog[] = [];
let syncCalls = 0;

function toInstance(s: PersistedState): MemoryInstance {
  const instance = new MemoryInstance({ mode: 'complete' });
  for (const entity of ['Document', 'Annotation', 'HighlightColor'] as const) {
    for (const [id, values] of Object.entries(s[entity])) {
      instance.set(entity, id, { rev: 1, values: values as unknown as RecordData });
    }
  }
  return instance;
}

function publish(next: PersistedState) {
  state = next;
  version += 1;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  listeners.forEach((listener) => listener());
}

const driver: DatabaseDriver = {
  async query(query) {
    return executeQuery(schema, toInstance(state), query);
  },
  async write(operations) {
    const next: PersistedState = structuredClone(state);
    for (const op of operations) {
      const entity = op.entity as keyof PersistedState;
      const bucket = next[entity] as Record<string, Record<string, unknown>>;
      if (op.kind === 'insert') {
        bucket[op.id] = { ...(op.values as Record<string, unknown>) };
        writes.push({ kind: 'insert', entity, id: op.id });
      } else if (op.kind === 'update') {
        const target = op.target;
        const ids = target.kind === 'id'
          ? [target.key]
          : Object.entries(bucket)
              .filter(([, row]) =>
                target.kind === 'all' || matchesWhere(row as RecordData, target.where),
              )
              .map(([id]) => id);
        for (const id of ids) {
          if (bucket[id]) {
            bucket[id] = { ...bucket[id], ...(op.values as Record<string, unknown>) };
            writes.push({ kind: 'update', entity, id });
          }
        }
      } else if (op.kind === 'delete') {
        const target = op.target;
        const ids = target.kind === 'id'
          ? [target.key]
          : Object.entries(bucket)
              .filter(([, row]) =>
                target.kind === 'all' || matchesWhere(row as RecordData, target.where),
              )
              .map(([id]) => id);
        for (const id of ids) {
          delete bucket[id];
          writes.push({ kind: 'delete', entity, id });
        }
      }
    }
    publish(next);
    return { ok: true, txId: `stub-${version}`, guards: [], effects: [] };
  },
};

const database = createDatabase(schema, driver);
const pureQb = createQueryBuilder(schema);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const getVersion = () => version;

const fixtureSession = {
  streamId: 'user:fixture-user',
  authenticated: true,
  userId: 'fixture-user',
  username: 'Fixture',
};

export function SyncProvider({ children }: { readonly children?: ReactNode }) {
  return <>{children}</>;
}

export function AuthSyncProvider({ children }: { readonly children?: ReactNode }) {
  return <>{children}</>;
}

export function useAuthSession() {
  return useMemo(
    () => ({
      session: fixtureSession,
      sessionReady: true,
      verified: true,
      sessionError: undefined,
      refreshSession: async () => fixtureSession,
      logoutSync: async () => undefined,
      resetLocalSync: async () => undefined,
    }),
    [],
  );
}

export function useDatabase() {
  return database;
}

export function useSyncStatus() {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  return useMemo(
    () => ({
      ready: true,
      status: {
        state: 'idle' as const,
        scope: fixtureSession.streamId,
        confirmedSeq: version,
        pendingCount: 0,
        activeStreams: [] as readonly string[],
      },
      sync: async () => {
        syncCalls += 1;
        return undefined;
      },
      subscribe: async () => undefined,
      unsubscribe: async () => undefined,
    }),
    [],
  );
}

export function useSyncEngine() {
  const statusResult = useSyncStatus();
  return useMemo(
    () => ({
      schema,
      engine: undefined,
      ready: true,
      database,
      status: statusResult.status,
      conflicts: [],
      clearConflicts: () => undefined,
      sync: statusResult.sync,
      subscribe: statusResult.subscribe,
      unsubscribe: statusResult.unsubscribe,
    }),
    [statusResult],
  );
}

export function useLiveQuery<E extends EntityName<Def>>(
  build: (qb: QueryBuilderOf<Def>) => PureSelectBuilder<Def, E>,
) {
  const currentVersion = useSyncExternalStore(subscribe, getVersion, getVersion);
  const query = build(pureQb).toQuery();
  const queryKey = JSON.stringify(query);
  return useMemo(() => {
    void currentVersion;
    const result = executeQuery(schema, toInstance(state), query);
    return {
      status: 'ready' as const,
      rows: result.rows as readonly TypedRow<Def, E>[],
      complete: true,
      next: result.next,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentVersion, queryKey]);
}

export function initializeSyncStub(documentKey: string, seedSavedHighlight: boolean) {
  writes.length = 0;
  syncCalls = 0;
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) {
    state = JSON.parse(saved) as PersistedState;
    version += 1;
    return;
  }
  state = structuredClone(EMPTY_PERSISTED);
  if (!seedSavedHighlight) return;

  const now = '2026-10-18T10:00:00.000Z';
  const rect = { origin: { x: 60, y: 75 }, size: { width: 170, height: 18 } };
  state = {
    Document: {
      [documentKey]: {
        sourceKey: documentKey,
        sourceType: 'local',
        sourceUrl: '',
        fileName: 'react-integration.pdf',
        title: 'react-integration.pdf',
        createdAt: now,
        updatedAt: now,
      },
    },
    Annotation: {
      'existing-v1': {
        document: documentKey,
        pageIndex: 0,
        text: 'Existing v1 highlight',
        color: '#87ceeb',
        comment: 'Saved earlier',
        createdAt: now,
        updatedAt: now,
        position: JSON.stringify({
          version: 1,
          kind: 'pdf-highlight',
          pageIndex: 0,
          rect,
          segmentRects: [rect],
        }),
      },
    },
    HighlightColor: {},
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  version += 1;
}

export function stubSnapshot() {
  return structuredClone({
    tables: {
      documents: Object.entries(state.Document).map(([id, values]) => ({ id, ...values })),
      annotations: Object.entries(state.Annotation).map(([id, values]) => ({ id, ...values })),
      highlight_colors: Object.entries(state.HighlightColor).map(([color, values]) => ({ color, ...values })),
    },
    writes,
    syncCalls,
  });
}

/** Publish an incoming-row projection without recording a local table write. */
export function receiveAnnotationPatch(id: string, patch: Partial<AnnotationRowValues>) {
  const existing = state.Annotation[id];
  if (!existing) return;
  publish({
    ...state,
    Annotation: {
      ...state.Annotation,
      [id]: { ...existing, ...patch },
    },
  });
}
