import { syncSessionForUserId } from '../../../../core/auth/syncIdentity.ts';
import {
  AuthRequestError,
  errorResponse,
  findUserByUsername,
  hashPassword,
  readCredentials,
  sessionResponse,
} from '../_shared.ts';

export const runtime = 'edge';

export async function POST(request: Request): Promise<Response> {
  try {
    const credentials = await readCredentials(request);
    const user = await findUserByUsername(credentials.username);
    const passwordHash = await hashPassword(credentials.password);

    if (user === null || user.password_hash !== passwordHash) {
      throw new AuthRequestError('Invalid username or password', 401);
    }

    return await sessionResponse(request, syncSessionForUserId(user.id, user.username));
  } catch (error) {
    return errorResponse(error);
  }
}
