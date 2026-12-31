import { getEnv } from '../../../../shell/server/env.ts';
import { readTrustedSession } from '../../../../shell/server/session.ts';
import { errorResponse } from '../_shared.ts';

export const runtime = 'edge';

export async function GET(request: Request): Promise<Response> {
  try {
    const session = await readTrustedSession(request, getEnv().DB);
    return Response.json(session, {
      headers: { 'cache-control': 'no-store' },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
