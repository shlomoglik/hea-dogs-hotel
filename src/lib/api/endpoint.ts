import type { NextApiHandler, NextApiRequest } from 'next';
import type { Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import admin from '../firebase/admin';
import { BoardingError, keySchema, type IRole } from '../boarding/model';

export type IActor = { uid: string; email: string; name: string; role: IRole };
type IContext = { db: Firestore; actor: IActor; request: NextApiRequest };
type IAccess = 'signedIn' | 'staff' | 'admin';

function roleFor(uid: string): IRole {
  const has = (ids?: string) => ids?.split(',').some((id) => id.trim() === uid);
  const staging = !!process.env.HEA_RUNTIME_PROJECT;
  if (
    has(staging ? process.env.HEA_STAGING_ADMIN_UIDS : process.env.ADMIN_UIDS)
  )
    return 'admin';
  return has(
    staging ? process.env.HEA_STAGING_STAFF_UIDS : process.env.STAFF_UIDS,
  )
    ? 'staff'
    : 'customer';
}

async function requireActor(
  request: NextApiRequest,
  access: IAccess,
): Promise<IActor> {
  const token = request.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
  if (!token) throw new BoardingError('unauthorized', 401);
  const auth = admin.auth();
  const identity = await auth.verifyIdToken(token, true).catch(() => {
    throw new BoardingError('unauthorized', 401);
  });
  const { uid, email, name } = identity;
  if (!keySchema.safeParse(uid).success)
    throw new BoardingError('unauthorized', 401);
  const role = roleFor(uid);
  if (
    (access === 'admin' && role !== 'admin') ||
    (access === 'staff' && role === 'customer')
  ) {
    throw new BoardingError('forbidden', 403);
  }
  return {
    uid,
    email: email ?? '',
    name: typeof name === 'string' ? name : '',
    role,
  };
}

export function endpoint<Schema extends z.ZodType>(
  method: 'GET' | 'POST' | 'PATCH',
  access: IAccess,
  schema: Schema,
  action: (context: IContext, input: z.output<Schema>) => Promise<unknown>,
): NextApiHandler {
  return async (request, response) => {
    response.setHeader('Cache-Control', 'private, no-store');
    try {
      if (request.method !== method) {
        response.setHeader('Allow', method);
        throw new BoardingError('method', 405);
      }
      const actor = await requireActor(request, access);
      const parsed = schema.safeParse(
        method === 'GET' ? request.query : request.body,
      );
      if (!parsed.success) throw new BoardingError('invalid');
      const result = await action(
        { request, actor, db: admin.firestore() },
        parsed.data,
      );
      response.status(200).json(result);
    } catch (error) {
      // SDK errors can contain record contents and credential details.
      const failure =
        error instanceof BoardingError
          ? error
          : new BoardingError('unavailable', 503);
      response.status(failure.status).json({ error: failure.code });
    }
  };
}
export const empty = z.strictObject({});
