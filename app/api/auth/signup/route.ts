import { syncSessionForUserId } from '../../../../core/auth/syncIdentity.ts';
import { getEnv } from '../../../../shell/server/env.ts';
import {
  AuthRequestError,
  errorResponse,
  hashPassword,
  readCredentials,
  sessionResponse,
  userIdForUsername,
} from '../_shared.ts';

export const runtime = 'edge';

export async function POST(request: Request): Promise<Response> {
  try {
    const credentials = await readCredentials(request);
    const userId = await userIdForUsername(credentials.username);
    const passwordHash = await hashPassword(credentials.password);

    try {
      await getEnv().DB.prepare(
        'INSERT INTO users (id, username, password_hash) VALUES (?, ?, ?)',
      )
        .bind(userId, credentials.username, passwordHash)
        .run();
    } catch (error) {
      if (String(error).toLowerCase().includes('unique')) {
        throw new AuthRequestError('Username already exists', 409);
      }
      throw error;
    }

    return await sessionResponse(
      request,
      syncSessionForUserId(userId, credentials.username),
      { status: 201 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
