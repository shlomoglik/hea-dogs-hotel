import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { firestoreIssuerAdapter } from '../../../scripts/mcp/oidc-firestore';
import { assertIsolated } from '../../isolated';

export type IssuerFixture = {
  namespace: string;
  port: number;
  elapsedMs?: number;
  cookieKey: string;
  verifierSecret: string;
  approvals: {
    accountId: string;
    clientId: string;
    resource: string;
    scope: string;
    verifier: string;
    reuseGrant?: number;
  }[];
};

async function main() {
  assertIsolated();
  const [config] = (await once(process, 'message')) as [IssuerFixture];
  const path = resolve(process.env.HEA_TEST_OIDC_PROVIDER ?? '');
  const manifest = JSON.parse(
    await readFile(resolve(dirname(path), '../package.json'), 'utf8'),
  );
  if (manifest.name !== 'oidc-provider' || manifest.version !== '9.16.4')
    throw new Error('Unexpected fixture dependency');
  const { default: Provider, errors } = await import(pathToFileURL(path).href);
  const server = createServer();
  server.listen(config.port, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Expected loopback');
  const issuer = 'http://127.0.0.1:' + address.port;
  const redirectUri = 'http://127.0.0.1:3300/unused-oauth-fixture-callback';
  const adapter = firestoreIssuerAdapter({
    namespace: config.namespace,
    replayError: () => new errors.InvalidGrant(),
    now: () => Date.now() + (config.elapsedMs ?? 0),
  });
  const provider = new Provider(issuer, {
    adapter,
    cookies: { keys: [config.cookieKey] },
    clockTolerance: 0,
    revokeGrantPolicy: () => true,
    clients: [
      ...['hea-test-agent', 'hea-other-agent'].map((client_id) => ({
        client_id,
        redirect_uris: [redirectUri],
        grant_types: ['authorization_code'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      })),
      {
        client_id: 'hea-verifier',
        client_secret: config.verifierSecret,
        grant_types: [],
        response_types: [],
        redirect_uris: [],
        token_endpoint_auth_method: 'client_secret_basic',
      },
    ],
    ttl: { AccessToken: 300, AuthorizationCode: 120, Grant: 600 },
    pkce: { required: () => true },
    features: {
      devInteractions: { enabled: false },
      introspection: {
        enabled: true,
        allowedPolicy: (_ctx: unknown, client: { clientId: string }) =>
          client.clientId === 'hea-verifier',
      },
      revocation: { enabled: true },
      resourceIndicators: {
        enabled: true,
        useGrantedResource: () => false,
        getResourceServerInfo: (_ctx: unknown, resource: string) => {
          if (![issuer + '/mcp', issuer + '/other-mcp'].includes(resource))
            throw new errors.InvalidTarget();
          return {
            audience: resource,
            scope: 'dogs:read',
            accessTokenFormat: 'opaque',
          };
        },
      },
    },
    findAccount: async (_ctx: unknown, id: string) =>
      id.startsWith('demo-persistence-')
        ? { accountId: id, claims: () => ({ sub: id }) }
        : undefined,
  });
  const handle = provider.callback();
  server.on('request', (req, res) => {
    if (req.headers.host !== new URL(issuer).host)
      return res.writeHead(403).end();
    return handle(req, res);
  });
  const fixtures: { code: string; grantId: string }[] = [];
  for (const approval of config.approvals) {
    // Seed test objects through the library only after the parent exercises HEA consent.
    // The worker has no login/consent endpoint and does not take browser credentials.
    const resource = issuer + approval.resource;
    const client = await provider.Client.find(approval.clientId);
    let grantId: string;
    if (approval.reuseGrant !== undefined) {
      grantId = fixtures[approval.reuseGrant].grantId;
    } else {
      const grant = new provider.Grant({
        accountId: approval.accountId,
        clientId: approval.clientId,
      });
      grant.addResourceScope(resource, approval.scope);
      grantId = await grant.save();
    }
    const code = await new provider.AuthorizationCode({
      accountId: approval.accountId,
      client,
      grantId,
      redirectUri,
      resource,
      scope: approval.scope,
      codeChallenge: createHash('sha256')
        .update(approval.verifier)
        .digest('base64url'),
      codeChallengeMethod: 'S256',
    }).save();
    fixtures.push({ code, grantId });
  }
  process.send?.({ issuer, redirectUri, fixtures });
}

void main().catch(() => {
  process.send?.({ failed: true }, () => process.exit(1));
});
