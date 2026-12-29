import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import admin from '../../src/lib/firebase/admin';
import {
  connectionRecords,
  readConnection,
} from '../../src/lib/api/localMcpConnections';
import {
  localMcpClient,
  mcpScopes,
  mcpScopeSelection,
} from '../../src/lib/boarding/mcpConnections';
import type { DocumentReference } from 'firebase-admin/firestore';
import { keySchema } from '../../src/lib/boarding/model';
import { roleFor } from '../../src/lib/firebase/target';
import type { IActor } from '../../src/lib/api/endpoint';
import { assertIsolated } from '../../tests/isolated';

export const client = localMcpClient;
export const issuer = 'urn:hea:emulator:issuer';
export const scopes = mcpScopes;
const lifetime = 5 * 60 * 1000;
const link = z.strictObject({
  consent: z.literal(true),
  clientId: z.literal(client),
  issuer: z.literal(issuer),
  resource: z.string(),
  scopes: mcpScopeSelection,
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
  const connections = new Map<
    string,
    {
      ref: DocumentReference;
      actor: IActor;
      scopes: ILink['scopes'];
      expires: number;
    }
  >();
  async function account(uid: string): Promise<IActor> {
    assertIsolated();
    const user = await admin.auth().getUser(uid);
    const role = roleFor(uid, process.env);
    if (
      !keySchema.safeParse(uid).success ||
      !uid.startsWith('demo-') ||
      role !== 'customer' ||
      user.disabled ||
      !user.emailVerified ||
      !user.email?.endsWith('@example.test')
    )
      throw new Error('account_unavailable');
    return { uid, role, email: user.email, name: '' };
  }
  async function verifyIdentity(firebaseIdToken: string) {
    assertIsolated();
    const identity = await admin
      .auth()
      .verifyIdToken(firebaseIdToken, true)
      .catch(() => null);
    if (!identity?.email_verified) throw new Error('account_unavailable');
    const actor = await account(identity.uid);
    if (identity.email !== actor.email) throw new Error('account_unavailable');
    return actor;
  }
  async function authorize(firebaseIdToken: string, input: unknown) {
    const parsed = link.safeParse(input);
    if (!parsed.success || parsed.data.resource !== resource)
      throw new Error('invalid_link');
    const actor = await verifyIdentity(firebaseIdToken);
    const token = randomBytes(32).toString('base64url');
    active.set(hash(token), {
      ...parsed.data,
      uid: actor.uid,
      email: actor.email,
      expires: now() + lifetime,
    });
    return token;
  }
  // Trusted local caller keeps this credential in memory. The browser
  // approves a pending record by its independent ID and never receives it.
  async function requestConnection(firebaseIdToken: string, offered: unknown) {
    const requested = mcpScopeSelection.safeParse(offered);
    if (!requested.success) throw new Error('invalid_link');
    const actor = await verifyIdentity(firebaseIdToken);
    const ref = connectionRecords(admin.firestore(), actor.uid).doc();
    const token = randomBytes(32).toString('base64url');
    const expires = now() + lifetime;
    await ref.create({
      client,
      state: 'pending',
      scopes: requested.data,
      expires,
    });
    connections.set(hash(token), {
      ref,
      actor,
      scopes: requested.data,
      expires,
    });
    return { id: ref.id, token };
  }

  async function authenticate(
    header?: string,
  ): Promise<{ actor: IActor; grant: IGrant } | null> {
    const token = header?.match(/^Bearer ([A-Za-z0-9_-]{43})$/i)?.[1];
    if (!token) return null;
    const key = hash(token);
    const connection = connections.get(key);
    if (connection) {
      if (connection.expires <= now()) return null;
      const actor = await account(connection.actor.uid).catch(() => null);
      if (!actor || actor.email !== connection.actor.email) return null;
      const record = await readConnection(connection.ref);
      if (
        record?.state !== 'active' ||
        record.expires !== connection.expires ||
        record.expires <= now() ||
        connections.get(key) !== connection ||
        record.scopes.some((scope) => !connection.scopes.includes(scope))
      )
        return null;
      return {
        actor,
        grant: {
          clientId: client,
          issuer,
          resource,
          consent: true as const,
          scopes: record.scopes,
          uid: actor.uid,
          email: actor.email,
          expires: record.expires,
        },
      };
    }
    const grant = active.get(key);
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
    requestConnection,
    authenticate,
    revoke: (token: string) => active.delete(hash(token)),
    async clear() {
      active.clear();
      const refs = [...connections.values()].map(({ ref }) => ref);
      connections.clear();
      await Promise.all(refs.map((ref) => ref.delete()));
    },
  };
}
