import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import admin from '../../src/lib/firebase/admin';
import { keySchema } from '../../src/lib/boarding/model';
import { resolveAccess } from '../../src/lib/api/access';
import type { IActor } from '../../src/lib/api/endpoint';
import { assertIsolated } from '../../tests/isolated';

export const client = 'hea-loopback-test';
export const issuer = 'urn:hea:emulator:issuer';
export const scopes = [
  'bookings:read',
  'dogs:read',
  'drafts:create',
  'dogs:create',
  'dogs:update',
] as const;
const link = z.strictObject({
  consent: z.literal(true),
  clientId: z.literal(client),
  issuer: z.literal(issuer),
  resource: z.string(),
  scopes: z.array(z.enum(scopes)).min(1),
});
type ILink = z.output<typeof link>;
export type IGrant = ILink & { uid: string; expires: number; email: string };
const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');

// Test double for the trusted account-link service. Never exposed over HTTP.
// Only the HEA side handles a Firebase token. The MCP server accepts a distinct,
// short-lived opaque access grant bound to this instance and the fixture client.
export function syntheticLinker(
  resource: string,
  now: () => number = Date.now,
) {
  assertIsolated();
  const active = new Map<string, IGrant>();
  async function account(uid: string): Promise<IActor> {
    assertIsolated();
    const user = await admin.auth().getUser(uid);
    const { role, capabilities } = await resolveAccess(admin.firestore(), uid);
    if (
      !keySchema.safeParse(uid).success ||
      !uid.startsWith('demo-') ||
      role !== 'customer' ||
      capabilities.length > 0 ||
      user.disabled ||
      !user.emailVerified ||
      !user.email?.endsWith('@example.test')
    )
      throw new Error('account_unavailable');
    return { uid, role, capabilities, email: user.email, name: '' };
  }
  async function authorize(firebaseIdToken: string, input: unknown) {
    assertIsolated();
    const parsed = link.safeParse(input);
    if (!parsed.success || parsed.data.resource !== resource)
      throw new Error('invalid_link');
    const identity = await admin
      .auth()
      .verifyIdToken(firebaseIdToken, true)
      .catch(() => null);
    if (!identity?.email_verified) throw new Error('account_unavailable');
    const actor = await account(identity.uid);
    if (identity.email !== actor.email) throw new Error('account_unavailable');
    const token = randomBytes(32).toString('base64url');
    active.set(hash(token), {
      ...parsed.data,
      uid: actor.uid,
      email: actor.email,
      expires: now() + 5 * 60 * 1000,
    });
    return token;
  }
  async function authenticate(header?: string) {
    const token = header?.match(/^Bearer ([A-Za-z0-9_-]{43})$/i)?.[1];
    if (!token) return null;
    const key = hash(token),
      grant = active.get(key);
    if (
      !grant ||
      grant.expires <= now() ||
      grant.resource !== resource ||
      grant.issuer !== issuer ||
      grant.clientId !== client
    )
      return null;
    const actor = await account(grant.uid).catch(() => null);
    if (
      !actor ||
      actor.email !== grant.email ||
      active.get(key) !== grant ||
      grant.expires <= now()
    )
      return null;
    return { actor, grant };
  }
  return {
    authorize,
    authenticate,
    revoke: (token: string) => active.delete(hash(token)),
    clear: () => active.clear(),
  };
}
