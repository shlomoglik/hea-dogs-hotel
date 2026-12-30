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
import {
  localHandoffs,
  readLocalHandoff,
  removeLocalHandoff,
  syntheticEmail,
} from '../../src/lib/api/localMcpHandoff';
import { mcpHandoffPath } from '../../src/lib/boarding/mcpHandoff';
import type { DocumentReference } from 'firebase-admin/firestore';
import { keySchema } from '../../src/lib/boarding/model';
import { resolveAccess } from '../../src/lib/api/access';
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
  const handoffs = new Map<
    string,
    {
      ref: DocumentReference;
      email: string;
      expires: number;
      scopes: ILink['scopes'];
    }
  >();
  async function account(uid: string): Promise<IActor> {
    assertIsolated();
    const user = await admin.auth().getUser(uid);
    const { role, capabilities } = await resolveAccess(admin.firestore(), uid);
    if (
      !keySchema.safeParse(uid).success ||
      role !== 'customer' ||
      capabilities.length > 0 ||
      user.disabled ||
      !user.emailVerified ||
      !user.email?.endsWith('@example.test')
    )
      throw new Error('account_unavailable');
    return { uid, role, capabilities, email: user.email, name: '' };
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

  async function startHandoff(address: string, offered: unknown) {
    assertIsolated();
    const db = admin.firestore();
    const records = localHandoffs(db);
    const email = syntheticEmail.parse(address.trim().toLowerCase());
    const requested = mcpScopeSelection.parse(offered);
    const existing = await admin
      .auth()
      .getUserByEmail(email)
      .catch((error) => {
        if (error.code === 'auth/user-not-found') return null;
        throw error;
      });
    const id = randomBytes(24).toString('base64url');
    const ref = records.doc(id);
    const expires = now() + lifetime;
    const token = randomBytes(32).toString('base64url');
    await ref.create({
      email,
      expectedUid: existing?.uid ?? null,
      uid: null,
      expires,
      scopes: requested,
      state: 'open',
    });
    handoffs.set(hash(token), { ref, email, expires, scopes: requested });
    return { url: 'http://127.0.0.1:3300' + mcpHandoffPath + '#' + id, token };
  }

  async function authorizeConnection(
    uid: string,
    email: string,
    ref: DocumentReference,
    expires: number,
    allowed: ILink['scopes'],
  ): Promise<{ actor: IActor; grant: IGrant } | null> {
    if (expires <= now()) return null;
    const actor = await account(uid).catch(() => null);
    if (!actor || actor.email.toLowerCase() !== email.toLowerCase())
      return null;
    const record = await readConnection(ref);
    if (
      record?.state !== 'active' ||
      record.expires !== expires ||
      record.expires <= now() ||
      record.scopes.some((scope) => !allowed.includes(scope))
    )
      return null;
    return {
      actor,
      grant: {
        clientId: client,
        issuer,
        resource,
        consent: true,
        scopes: record.scopes,
        uid: actor.uid,
        email: actor.email,
        expires,
      },
    };
  }

  async function authenticate(
    header?: string,
  ): Promise<{ actor: IActor; grant: IGrant } | null> {
    const token = header?.match(/^Bearer ([A-Za-z0-9_-]{43})$/i)?.[1];
    if (!token) return null;
    const key = hash(token);
    const connection = connections.get(key);
    if (connection) {
      const linked = await authorizeConnection(
        connection.actor.uid,
        connection.actor.email,
        connection.ref,
        connection.expires,
        connection.scopes,
      );
      return connections.get(key) === connection ? linked : null;
    }
    const handoff = handoffs.get(key);
    if (handoff) {
      if (handoff.expires <= now()) return null;
      const record = await readLocalHandoff(handoff.ref);
      if (
        record?.state !== 'claimed' ||
        !record.uid ||
        record.email !== handoff.email ||
        (record.expectedUid && record.expectedUid !== record.uid)
      )
        return null;
      const ref = connectionRecords(admin.firestore(), record.uid).doc(
        handoff.ref.id,
      );
      const linked = await authorizeConnection(
        record.uid,
        handoff.email,
        ref,
        handoff.expires,
        handoff.scopes,
      );
      return handoffs.get(key) === handoff ? linked : null;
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
    startHandoff,
    authenticate,
    async approvedBrowserConnection(uid: string, id: string) {
      if (!/^[a-f0-9]{64}$/.test(id)) return null;
      const actor = await account(uid).catch(() => null);
      if (!actor) return null;
      const ref = connectionRecords(admin.firestore(), uid).doc(id);
      const record = await readConnection(ref);
      if (!record) return null;
      return authorizeConnection(
        uid,
        actor.email,
        ref,
        record.expires,
        record.scopes,
      );
    },
    revoke: (token: string) => active.delete(hash(token)),
    async clear() {
      active.clear();
      const refs = [...connections.values()].map(({ ref }) => ref);
      connections.clear();
      const pending = [...handoffs.values()];
      handoffs.clear();
      await Promise.all([
        ...refs.map((ref) => ref.delete()),
        ...pending.map(({ ref }) => removeLocalHandoff(admin.firestore(), ref)),
      ]);
    },
  };
}
