import { env } from 'cloudflare:workers';
import { handleSyncRequest } from '@mintcd/sync-engine/server';
import { D1RemoteStorage, type D1DatabaseLike } from '@mintcd/sync-engine/storage';
import { authorize } from '../../../authorize.ts';
import { schema } from '../../../sync.config.ts';

export async function POST(request: Request): Promise<Response> {
  try {
    const db = (env as unknown as { DB: D1DatabaseLike }).DB;
    const storage = new D1RemoteStorage(db, schema);
    return await handleSyncRequest(request, storage, authorize, env, {
      path: null,
    });
  } catch (error) {
    console.error(
      {
        event: 'sync-storage-failed',
        cause: error instanceof Error ? error.message : String(error),
      },
      error,
    );
    return Response.json(
      { error: 'Sync storage failed.' },
      { status: 500, headers: { 'cache-control': 'no-store' } },
    );
  }
}
