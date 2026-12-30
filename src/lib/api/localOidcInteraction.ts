import { createHash, randomBytes } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import { BoardingError, keySchema } from '../boarding/model';
import { localMcpClient, mcpScopeSelection } from '../boarding/mcpConnections';
import { verifyActorToken } from './endpoint';
import {
  connectionRecords,
  localConnectionRecord,
  localMcpConnectionsEnabled,
  requireLocalMcpCustomer,
} from './localMcpConnections';

const capability = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const promptBinding = z.strictObject({
  issuer: z.string().url(),
  interaction: z.string().regex(/^[A-Za-z0-9_-]{16,128}$/),
  client: z.literal(localMcpClient),
  resource: z.string().url(),
  redirect: z.string().url(),
  scopes: mcpScopeSelection,
  challenge: capability,
  state: z.string().min(1).max(512).optional(),
  prompt: z.enum(['login', 'consent']),
  // Consent must come from interactionDetails.session.accountId, after login.
  expectedUid: keySchema.nullable(),
});
const issuerDetails = z.object({
  uid: z.string(),
  exp: z.number().int().positive(),
  prompt: z.object({ name: z.enum(['login', 'consent']) }),
  session: z.object({ accountId: keySchema }).optional(),
  params: z.object({
    client_id: z.literal(localMcpClient),
    redirect_uri: z.string(),
    resource: z.union([z.string(), z.tuple([z.string()])]),
    scope: z.string().min(1).max(512),
    response_type: z.literal('code'),
    code_challenge: capability,
    code_challenge_method: z.literal('S256'),
    state: z.string().min(1).max(512).optional(),
  }),
});
const activeRecord = z.strictObject({
  binding: z.string().length(64),
  csrf: z.string().length(64),
  scopes: mcpScopeSelection,
  prompt: z.enum(['login', 'consent']),
  expectedUid: keySchema.nullable(),
  uid: keySchema.nullable(),
  expires: z.number().int(),
  phase: z.enum(['open', 'bound', 'consumed']),
});
type Binding = z.input<typeof promptBinding>;
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const random = () => randomBytes(32).toString('base64url');
const deny = () => new BoardingError('forbidden', 403);

function loopback(value: string) {
  const url = new URL(value);
  return (
    url.protocol === 'http:' &&
    url.hostname === '127.0.0.1' &&
    !!url.port &&
    !url.username &&
    !url.password &&
    !url.hash &&
    !url.search
  );
}

export function localOidcBrowserIssuer() {
  const issuer = process.env.HEA_LOCAL_OIDC_ISSUER;
  if (
    !localMcpConnectionsEnabled() ||
    process.env.HEA_LOCAL_OIDC_BROWSER !== '1' ||
    !issuer ||
    !URL.canParse(issuer) ||
    !loopback(issuer) ||
    new URL(issuer).origin !== issuer
  )
    return null;
  return issuer;
}

// The loopback issuer supplies its fixed registration and values read from the
// live provider interaction, never client-provided binding details.
export function localOidcInteractions(
  db: Firestore,
  policy: Pick<
    Binding,
    'issuer' | 'resource' | 'client' | 'redirect' | 'scopes'
  >,
  now = Date.now,
) {
  if (
    !localMcpConnectionsEnabled() ||
    process.env.HEA_LOCAL_OIDC_BROWSER !== '1'
  )
    throw new BoardingError('notFound', 404);
  if (
    ![policy.issuer, policy.resource, policy.redirect].every(loopback) ||
    new URL(policy.issuer).origin !== policy.issuer ||
    !mcpScopeSelection.safeParse(policy.scopes).success
  )
    throw deny();
  const records = db.collection('privateOidcBrowserInteractions');
  const document = (handle: string) =>
    records.doc(sha(capability.parse(handle)));

  function fromProvider(details: unknown) {
    const data = issuerDetails.parse(details);
    const { params } = data;
    const expires = data.exp * 1000;
    if (!Number.isSafeInteger(expires) || expires <= now()) throw deny();
    const binding = promptBinding.parse({
      issuer: policy.issuer,
      interaction: data.uid,
      client: params.client_id,
      resource:
        typeof params.resource === 'string'
          ? params.resource
          : params.resource[0],
      redirect: params.redirect_uri,
      scopes: params.scope.split(' '),
      challenge: params.code_challenge,
      state: params.state,
      prompt: data.prompt.name,
      expectedUid:
        data.prompt.name === 'consent' ? data.session?.accountId : null,
    });
    return { binding, expires };
  }

  function fingerprint(input: Binding) {
    const details = promptBinding.parse(input);
    if (
      details.issuer !== policy.issuer ||
      details.resource !== policy.resource ||
      details.client !== policy.client ||
      details.redirect !== policy.redirect ||
      details.scopes.some((scope) => !policy.scopes.includes(scope)) ||
      (details.prompt === 'consent') !== (details.expectedUid !== null)
    )
      throw deny();
    return sha(
      JSON.stringify({ ...details, scopes: [...details.scopes].sort() }),
    );
  }

  async function open(providerDetails: unknown) {
    const { binding: input, expires: deadline } = fromProvider(providerDetails);
    const binding = fingerprint(input);
    const expires = Math.min(deadline, now() + 120_000);
    if (!Number.isSafeInteger(expires) || expires <= now()) throw deny();
    const handle = random();
    const csrf = random();
    // Only one handoff may be minted for a provider interaction and phase.
    const slot = records.doc(
      'slot-' +
        sha(JSON.stringify([input.issuer, input.interaction, input.prompt])),
    );
    await db.runTransaction(async (transaction) => {
      transaction.create(slot, { expires });
      transaction.create(document(handle), {
        binding,
        csrf: sha(csrf),
        expires,
        scopes: input.scopes,
        prompt: input.prompt,
        expectedUid: input.expectedUid,
        uid: null,
        phase: 'open',
      });
    });
    return { handle, csrf };
  }

  async function bind(
    idToken: string,
    details: unknown,
    handle: string,
    csrf: string,
  ) {
    const actor = await verifyActorToken(idToken, 'verifiedCustomer');
    await requireLocalMcpCustomer(actor);
    const binding = fingerprint(fromProvider(details).binding);
    const ref = document(handle);
    return db.runTransaction(async (transaction) => {
      const parsed = activeRecord.safeParse(
        (await transaction.get(ref)).data(),
      );
      if (!parsed.success) throw deny();
      const record = parsed.data;
      if (
        record.binding !== binding ||
        record.csrf !== sha(capability.parse(csrf)) ||
        record.expires <= now() ||
        record.phase !== 'open' ||
        (record.expectedUid && record.expectedUid !== actor.uid)
      )
        throw deny();
      if (record.prompt === 'consent') {
        transaction.create(connectionRecords(db, actor.uid).doc(ref.id), {
          client: localMcpClient,
          expires: record.expires,
          scopes: record.scopes,
          state: 'pending',
        });
      }
      transaction.update(ref, { uid: actor.uid, phase: 'bound' });
      return record.prompt === 'consent' ? { connectionId: ref.id } : {};
    });
  }

  async function consume(
    idToken: string,
    providerDetails: unknown,
    handle: string,
    csrf: string,
    denyConsent = false,
  ) {
    const actor = await verifyActorToken(idToken, 'verifiedCustomer');
    await requireLocalMcpCustomer(actor);
    const { binding: input } = fromProvider(providerDetails);
    const binding = fingerprint(input);
    const ref = document(handle);
    return db.runTransaction(async (transaction) => {
      const parsed = activeRecord.safeParse(
        (await transaction.get(ref)).data(),
      );
      if (!parsed.success) throw deny();
      const record = parsed.data;
      if (
        record.binding !== binding ||
        record.csrf !== sha(capability.parse(csrf)) ||
        record.expires <= now() ||
        record.phase !== 'bound' ||
        record.uid !== actor.uid
      )
        throw deny();
      if (input.prompt === 'login') {
        transaction.update(ref, { phase: 'consumed' });
        return denyConsent ? { denied: true as const } : { uid: actor.uid };
      }
      const approval = localConnectionRecord.safeParse(
        (
          await transaction.get(connectionRecords(db, actor.uid).doc(ref.id))
        ).data(),
      );
      if (!approval.success || approval.data.expires <= now()) throw deny();
      if (denyConsent || approval.data.state === 'revoked') {
        transaction.update(connectionRecords(db, actor.uid).doc(ref.id), {
          state: 'revoked',
        });
        transaction.update(ref, { phase: 'consumed' });
        return { denied: true as const };
      }
      if (
        approval.data.state !== 'active' ||
        approval.data.scopes.some((scope) => !record.scopes.includes(scope))
      )
        throw deny();
      transaction.update(ref, { phase: 'consumed' });
      return {
        uid: actor.uid,
        scopes: approval.data.scopes,
        connectionId: ref.id,
      };
    });
  }

  return { open, bind, consume };
}
