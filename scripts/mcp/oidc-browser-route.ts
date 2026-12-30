import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import {
  localOidcBrowserIssuer,
  localOidcInteractions,
} from '../../src/lib/api/localOidcInteraction';
import {
  localMcpClient,
  type McpScope,
} from '../../src/lib/boarding/mcpConnections';
import admin from '../../src/lib/firebase/admin';
import { createHash } from 'node:crypto';
import {
  connectionRecords,
  readConnection,
  requireLocalMcpCustomer,
} from '../../src/lib/api/localMcpConnections';
import { mcpScopeSelection } from '../../src/lib/boarding/mcpConnections';
import { resolveAccess } from '../../src/lib/api/access';
import { firestoreIssuerAdapter } from './oidc-firestore';

const proof = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const input = z.strictObject({
  action: z.enum(['review', 'continue', 'cancel']),
  handle: proof,
  csrf: proof,
});
type Interaction = {
  uid: string;
  prompt: { name: string };
  params: { scope?: string };
};
type Provider = {
  interactionDetails(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<Interaction>;
  interactionResult(
    req: IncomingMessage,
    res: ServerResponse,
    result: object,
    options: { mergeWithLastSubmission: boolean },
  ): Promise<string>;
  Grant: new (value: { accountId: string; clientId: string }) => {
    addResourceScope(resource: string, scope: string): void;
    rejectResourceScope(resource: string, scope: string): void;
    save(): Promise<string>;
  };
};

const approvalSchema = z.strictObject({
  uid: z.string().min(1).max(128),
  connectionId: z.string().regex(/^[a-f0-9]{64}$/),
  scopes: mcpScopeSelection,
});

export function localOidcBrowserGrants(
  options: Parameters<typeof firestoreIssuerAdapter>[0],
) {
  if (!localOidcBrowserIssuer()) throw new Error('Browser issuer is disabled');
  const store = firestoreIssuerAdapter(options);
  const db = admin.firestore();
  const grants = db
    .collection('privateOidcIssuers')
    .doc(options.namespace)
    .collection('browserGrants');
  const ref = (id: string) =>
    grants.doc(createHash('sha256').update(id).digest('hex'));

  async function approved(id: string) {
    const approval = approvalSchema.safeParse((await ref(id).get()).data());
    if (!approval.success) return null;
    const { uid, connectionId, scopes } = approval.data;
    const profile = await admin
      .auth()
      .getUser(uid)
      .catch(() => null);
    if (!profile?.email) return null;
    const access = await resolveAccess(db, uid).catch(() => null);
    if (!access) return null;
    const eligible = await requireLocalMcpCustomer({
      uid,
      email: profile.email,
      name: '',
      ...access,
    }).catch(() => null);
    if (!eligible) return null;
    const record = await readConnection(
      connectionRecords(db, uid).doc(connectionId),
    );
    return record?.state === 'active' &&
      record.expires > Date.now() &&
      scopes.length === record.scopes.length &&
      scopes.every((scope) => record.scopes.includes(scope))
      ? approval.data
      : null;
  }

  return {
    async link(id: string, value: z.input<typeof approvalSchema>) {
      await ref(id).create(approvalSchema.parse(value));
    },
    approved,
    adapter(model: string) {
      const adapter = store(model);
      if (model !== 'Grant') return adapter;
      return {
        ...adapter,
        async find(id: string) {
          const grant = await adapter.find(id);
          const approval = grant ? await approved(id) : null;
          return grant &&
            grant.clientId === localMcpClient &&
            approval?.uid === grant.accountId
            ? grant
            : undefined;
        },
      };
    },
  };
}

export function localOidcBrowserRoute(
  provider: Provider,
  policy: {
    issuer: string;
    resource: string;
    redirect: string;
    scopes: McpScope[];
  },
  linkGrant: (
    id: string,
    approval: { uid: string; connectionId: string; scopes: McpScope[] },
  ) => Promise<void>,
) {
  if (localOidcBrowserIssuer() !== policy.issuer)
    throw new Error('Browser issuer is disabled');
  const app = 'http://127.0.0.1:3300';
  const landing = app + '/app/settings/connections';
  const bridge = localOidcInteractions(admin.firestore(), {
    ...policy,
    client: localMcpClient,
  });
  return async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (req.headers.host !== new URL(policy.issuer).host)
      return res.writeHead(403).end();
    const path = /^\/interaction\/([A-Za-z0-9_-]{16,128})$/.exec(req.url ?? '');
    if (!path) return res.writeHead(404).end();

    if (req.method !== 'GET') {
      if (req.headers.origin !== app) return res.writeHead(403).end();
      res.setHeader('Access-Control-Allow-Origin', app);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
      if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'POST');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Authorization, Content-Type',
        );
        return res.writeHead(204).end();
      }
      if (req.method !== 'POST') return res.writeHead(405).end();
    }
    try {
      const details = await provider.interactionDetails(req, res);
      if (details.uid !== path[1]) return res.writeHead(403).end();
      if (req.method === 'GET') {
        const { handle, csrf } = await bridge.open(details);
        return res
          .writeHead(303, {
            Location:
              landing + '#oidc=' + [details.uid, handle, csrf].join('.'),
          })
          .end();
      }
      const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
      if (!token || req.headers['content-type'] !== 'application/json')
        return res.writeHead(403).end();
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 4096) return res.writeHead(413).end();
        chunks.push(chunk);
      }
      const { action, handle, csrf } = input.parse(
        JSON.parse(Buffer.concat(chunks).toString('utf8')),
      );
      const json = (value: object) =>
        res
          .writeHead(200, { 'Content-Type': 'application/json' })
          .end(JSON.stringify(value));
      if (action === 'review' || action === 'cancel') {
        const bound = await bridge.bind(token, details, handle, csrf);
        if (bound.connectionId && action === 'review') return json(bound);
      }
      const finished = await bridge.consume(
        token,
        details,
        handle,
        csrf,
        action === 'cancel',
      );
      let result: object;
      if ('denied' in finished) result = { error: 'access_denied' };
      else if (!finished.connectionId)
        result = { login: { accountId: finished.uid } };
      else {
        const grant = new provider.Grant({
          accountId: finished.uid,
          clientId: localMcpClient,
        });
        grant.addResourceScope(policy.resource, finished.scopes.join(' '));
        const declined = String(details.params.scope)
          .split(' ')
          .filter((scope) => !finished.scopes.includes(scope as McpScope));
        if (declined.length)
          grant.rejectResourceScope(policy.resource, declined.join(' '));
        const id = await grant.save();
        await linkGrant(id, {
          uid: finished.uid,
          connectionId: finished.connectionId,
          scopes: finished.scopes,
        });
        result = { consent: { grantId: id } };
      }
      const next = new URL(
        await provider.interactionResult(req, res, result, {
          mergeWithLastSubmission: true,
        }),
      );
      if (next.origin !== policy.issuer || !next.pathname.startsWith('/auth/'))
        return res.writeHead(403).end();
      return json({ next: next.href });
    } catch {
      return res.writeHead(403).end();
    }
  };
}
