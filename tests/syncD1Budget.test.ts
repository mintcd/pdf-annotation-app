import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { Miniflare } from 'miniflare';
import { createDatabase } from '@mintcd/sync-engine/database';
import { createPendingTransaction } from '@mintcd/sync-engine/mutation';
import { handleSyncRequest, SYNC_CONTENT_TYPE } from '@mintcd/sync-engine/server';
import {
  D1RemoteStorage,
  decodePayload,
  encodePayload,
  type D1DatabaseLike,
} from '@mintcd/sync-engine/storage';
import { authorize } from '../authorize.ts';
import { SESSION_COOKIE, issueSessionCookie } from '../shell/server/session.ts';
import { schema } from '../sync.config.ts';

const FREE_PLAN_D1_CALL_LIMIT = 50;

function createBudgetedD1(db: D1DatabaseLike, limit = FREE_PLAN_D1_CALL_LIMIT) {
  let calls = 0;
  const rawStmts = new WeakMap<object, ReturnType<D1DatabaseLike['prepare']>>();
  const check = (delta: number) => {
    calls += delta;
    if (calls > limit) {
      throw new Error(`Exceeded D1 per-invocation query budget: ${calls} > ${limit}`);
    }
  };

  const wrapStmt = (s: ReturnType<D1DatabaseLike['prepare']>) => {
    const proxy: ReturnType<D1DatabaseLike['prepare']> = {
      bind(...values: unknown[]) {
        return wrapStmt(s.bind(...values));
      },
      first() {
        check(1);
        return s.first();
      },
      all() {
        check(1);
        return s.all();
      },
      run() {
        check(1);
        return s.run();
      },
    };
    rawStmts.set(proxy, s);
    return proxy;
  };

  const wrapped: D1DatabaseLike = {
    prepare(query: string) {
      return wrapStmt(db.prepare(query));
    },
    batch(statements) {
      check(statements.length);
      return db.batch(statements.map((s) => rawStmts.get(s) ?? s));
    },
  };

  return {
    db: wrapped,
    reset() {
      calls = 0;
    },
    count() {
      return calls;
    },
  };
}

async function sendSyncOp(db: D1DatabaseLike, sessionCookiePair: string, operation: unknown) {
  const storage = new D1RemoteStorage(db, schema);
  const req = new Request('https://pdf.example/api/sync', {
    method: 'POST',
    headers: {
      'content-type': SYNC_CONTENT_TYPE,
      cookie: sessionCookiePair,
      origin: 'https://pdf.example',
      'sec-fetch-site': 'same-origin',
    },
    body: encodePayload(operation) as BodyInit,
  });
  const res = await handleSyncRequest(req, storage, authorize, { DB: db as unknown as D1Database }, { path: null });
  assert.equal(res.status, 200, await res.clone().text());
  return decodePayload(new Uint8Array(await res.arrayBuffer()));
}

test('v3 D1 pushes, disjoint field patches, atomic GitHub relink, atomic delete, pull, and snapshot stay within 50 D1 calls', async () => {
  const mf = new Miniflare({
    cf: false,
    telemetry: { enabled: false },
    workers: [
      {
        config: {
          name: 'pdf-v3-d1-budget-test',
          compatibilityDate: '2026-10-01',
          manifest: {
            mainModule: 'index.mjs',
            modules: {
              'index.mjs': {
                type: 'esm',
                contents: "export default { fetch() { return new Response('ok'); } };",
              },
            },
          },
          env: { DB: { type: 'd1', id: 'DB' } },
        },
      },
    ],
  });

  try {
    const rawDb = (await mf.getD1Database('DB')) as unknown as D1DatabaseLike & D1Database;
    for (const migrationFile of [
      'migrations/0004_sync_v3_initial.sql',
      'migrations/0003_auth_sessions.sql',
    ]) {
      const sql = fs
        .readFileSync(path.resolve(migrationFile), 'utf8')
        .replace(/^--.*$/gm, '');
      for (const stmt of sql
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean)) {
        await rawDb.prepare(stmt).run();
      }
    }

    // Seed user + opaque session token
    await rawDb
      .prepare('INSERT INTO users (id, username, password_hash) VALUES (?, ?, ?)')
      .bind('alice', 'alice', 'hash')
      .run();
    const setCookie = await issueSessionCookie(
      new Request('https://pdf.example/api/auth/login'),
      rawDb,
      'alice',
    );
    const cookiePair = setCookie.split(';')[0];
    assert.ok(cookiePair.startsWith(`${SESSION_COOKIE}=`));

    const budgeted = createBudgetedD1(rawDb);
    const scope = 'user:alice';
    const now = '2026-12-30T12:00:00.000Z';
    const pos = JSON.stringify({
      version: 1,
      kind: 'pdf-highlight',
      pageIndex: 0,
      rect: { origin: { x: 10, y: 20 }, size: { width: 50, height: 12 } },
      segmentRects: [],
    });

    // 1. Atomic Document + Annotation + HighlightColor push
    budgeted.reset();
    const tx1 = createPendingTransaction({
      meta: { scope, origin: 'tab-1', originSeq: 1, txId: 'tx-seed' },
      guards: [
        { kind: 'absent', entity: 'Document', id: 'url-11111111' },
        { kind: 'absent', entity: 'Annotation', id: 'ann-1' },
      ],
      effects: [
        {
          kind: 'insert',
          entity: 'Document',
          id: 'url-11111111',
          values: {
            sourceKey: 'url-11111111',
            sourceType: 'remote',
            sourceUrl: 'https://example.com/a.pdf',
            fileName: 'a.pdf',
            title: 'Paper A',
            createdAt: now,
            updatedAt: now,
          },
        },
        {
          kind: 'insert',
          entity: 'Annotation',
          id: 'ann-1',
          values: {
            document: 'url-11111111',
            pageIndex: 0,
            text: 'Categorical sync',
            color: '#87ceeb',
            comment: '',
            position: pos,
            createdAt: now,
            updatedAt: now,
          },
        },
        {
          kind: 'insert',
          entity: 'HighlightColor',
          id: '#87ceeb',
          values: { semantics: 'Reference' },
        },
      ],
    });
    const push1 = (await sendSyncOp(budgeted.db, cookiePair, {
      kind: 'push',
      scope,
      transactions: [tx1],
    })) as { outcomes: { status: string }[] };
    assert.equal(push1.outcomes[0].status, 'accepted', JSON.stringify(push1.outcomes[0]));
    assert.ok(budgeted.count() <= FREE_PLAN_D1_CALL_LIMIT, `push1 used ${budgeted.count()} calls`);

    // 2. Disjoint concurrent field patches (comment vs color) commute cleanly
    budgeted.reset();
    const txComment = createPendingTransaction({
      meta: { scope, origin: 'tab-1', originSeq: 2, txId: 'tx-comment' },
      guards: [{ kind: 'fieldEquals', entity: 'Annotation', id: 'ann-1', arrow: 'comment', value: '' }],
      effects: [{ kind: 'patch', entity: 'Annotation', id: 'ann-1', values: { comment: 'Note from tab 1' } }],
    });
    const txColor = createPendingTransaction({
      meta: { scope, origin: 'tab-2', originSeq: 1, txId: 'tx-color' },
      guards: [{ kind: 'fieldEquals', entity: 'Annotation', id: 'ann-1', arrow: 'color', value: '#87ceeb' }],
      effects: [{ kind: 'patch', entity: 'Annotation', id: 'ann-1', values: { color: '#90ee90' } }],
    });
    assert.equal(
      ((await sendSyncOp(budgeted.db, cookiePair, { kind: 'push', scope, transactions: [txComment] })) as { outcomes: { status: string }[] }).outcomes[0].status,
      'accepted',
    );
    budgeted.reset();
    assert.equal(
      ((await sendSyncOp(budgeted.db, cookiePair, { kind: 'push', scope, transactions: [txColor] })) as { outcomes: { status: string }[] }).outcomes[0].status,
      'accepted',
    );

    const serverDb = createDatabase(schema, new D1RemoteStorage(rawDb, schema).driver(scope));
    const merged = (await serverDb.from('Annotation').select().whereId('ann-1').exec()).rows[0];
    assert.equal(merged.values.comment, 'Note from tab 1');
    assert.equal(merged.values.color, '#90ee90');

    // 3. Atomic document migration (insert new Document + reparent Annotation + delete old Document) under deferred FKs
    budgeted.reset();
    const txMigrate = createPendingTransaction({
      meta: { scope, origin: 'tab-1', originSeq: 3, txId: 'tx-relink' },
      guards: [{ kind: 'absent', entity: 'Document', id: 'url-22222222' }],
      effects: [
        {
          kind: 'insert',
          entity: 'Document',
          id: 'url-22222222',
          values: {
            sourceKey: 'url-22222222',
            sourceType: 'remote',
            sourceUrl: 'https://example.com/b.pdf',
            fileName: 'b.pdf',
            title: 'Paper B',
            createdAt: now,
            updatedAt: now,
          },
        },
        {
          kind: 'patch',
          entity: 'Annotation',
          id: 'ann-1',
          values: { document: 'url-22222222', updatedAt: now },
        },
        { kind: 'delete', entity: 'Document', id: 'url-11111111' },
      ],
    });
    const pushMigrate = (await sendSyncOp(budgeted.db, cookiePair, {
      kind: 'push',
      scope,
      transactions: [txMigrate],
    })) as { outcomes: { status: string }[] };
    assert.equal(pushMigrate.outcomes[0].status, 'accepted', JSON.stringify(pushMigrate.outcomes[0]));
    assert.ok(budgeted.count() <= FREE_PLAN_D1_CALL_LIMIT);

    // 4. Snapshot + pull within budget
    budgeted.reset();
    await sendSyncOp(budgeted.db, cookiePair, {
      kind: 'snapshot',
      scope,
      stream: { id: 's-docs', coverageMode: 'fullEntity', entity: 'Document' },
      limit: 50,
    });
    assert.ok(budgeted.count() <= FREE_PLAN_D1_CALL_LIMIT);

    budgeted.reset();
    await sendSyncOp(budgeted.db, cookiePair, {
      kind: 'pull',
      scope,
      streams: [{ id: 's-docs', coverageMode: 'fullEntity', entity: 'Document' }],
      afterSeq: 0,
    });
    assert.ok(budgeted.count() <= FREE_PLAN_D1_CALL_LIMIT);

    // 5. Atomic Document + Annotation cascade delete under deferred FKs
    budgeted.reset();
    const txDelete = createPendingTransaction({
      meta: { scope, origin: 'tab-1', originSeq: 4, txId: 'tx-delete' },
      guards: [],
      effects: [
        { kind: 'delete', entity: 'Annotation', id: 'ann-1' },
        { kind: 'delete', entity: 'Document', id: 'url-22222222' },
      ],
    });
    const pushDel = (await sendSyncOp(budgeted.db, cookiePair, {
      kind: 'push',
      scope,
      transactions: [txDelete],
    })) as { outcomes: { status: string }[] };
    assert.equal(pushDel.outcomes[0].status, 'accepted');
    assert.ok(budgeted.count() <= FREE_PLAN_D1_CALL_LIMIT);

    assert.equal((await serverDb.from('Document').select().exec()).rows.length, 0);
    assert.equal((await serverDb.from('Annotation').select().exec()).rows.length, 0);
  } finally {
    await mf.dispose();
  }
});
