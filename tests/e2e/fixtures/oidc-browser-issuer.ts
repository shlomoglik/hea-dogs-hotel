import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  localOidcBrowserGrants,
  localOidcBrowserRoute,
} from '../../../scripts/mcp/oidc-browser-route';
import {
  localMcpClient,
  type McpScope,
} from '../../../src/lib/boarding/mcpConnections';
import { assertIsolated } from '../../isolated';

const otherClient = 'hea-unrelated-refresh-client';
export type BrowserIssuerOptions = {
  issuer: string;
  redirect: string;
  resource: string;
  namespace: string;
  uid: string;
  scopes: McpScope[];
  cookieKey: string;
  refresh: boolean;
};

export async function createBrowserIssuer(options: BrowserIssuerOptions) {
  assertIsolated();
  const {
    issuer,
    redirect,
    resource,
    namespace,
    uid,
    scopes,
    cookieKey,
    refresh,
  } = options;
  const library = process.env.HEA_TEST_OIDC_PROVIDER;
  if (!library) throw new Error('Expected pinned issuer library path');
  const path = resolve(library);
  const manifest = JSON.parse(
    await readFile(resolve(dirname(path), '../package.json'), 'utf8'),
  );
  if (manifest.name !== 'oidc-provider' || manifest.version !== '9.16.4')
    throw new Error('Unexpected local issuer version');
  const { default: Provider, errors } = await import(pathToFileURL(path).href);
  const grants = localOidcBrowserGrants({
    namespace,
    replayError: () => new errors.InvalidGrant(),
  });
  const client = (client_id: string) => ({
    client_id,
    redirect_uris: [redirect],
    grant_types: refresh
      ? ['authorization_code', 'refresh_token']
      : ['authorization_code'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  });
  const provider = new Provider(issuer, {
    adapter: grants.adapter,
    clients: [
      client(localMcpClient),
      ...(refresh ? [client(otherClient)] : []),
    ],
    cookies: { keys: [cookieKey] },
    clockTolerance: 0,
    ttl: {
      AccessToken: 25,
      AuthorizationCode: 60,
      RefreshToken: 60,
      Grant: 100,
    },
    rotateRefreshToken: true,
    revokeGrantPolicy: () => true,
    async issueRefreshToken(
      _ctx: unknown,
      owner: { clientId: string },
      source: { grantId?: string },
    ) {
      if (!refresh || owner.clientId !== localMcpClient || !source.grantId)
        return false;
      const consent = await grants.approved(source.grantId);
      return consent?.scopes.length === 1 && consent.scopes[0] === 'dogs:read';
    },
    pkce: { required: () => true },
    interactions: {
      url: (_ctx: unknown, interaction: { uid: string }) =>
        '/interaction/' + interaction.uid,
    },
    findAccount: async (_ctx: unknown, id: string) =>
      id === uid ? { accountId: id, claims: () => ({ sub: id }) } : undefined,
    features: {
      devInteractions: { enabled: false },
      resourceIndicators: {
        enabled: true,
        useGrantedResource: () => false,
        getResourceServerInfo: (_ctx: unknown, requested: string) => {
          if (requested !== resource) throw new errors.InvalidTarget();
          return {
            scope: scopes.join(' '),
            audience: resource,
            accessTokenFormat: 'opaque',
          };
        },
      },
    },
  });
  return { provider, grants };
}

export async function serveBrowserIssuer(options: BrowserIssuerOptions) {
  const { provider, grants } = await createBrowserIssuer(options);
  const { issuer } = options;
  const route = localOidcBrowserRoute(provider, options, grants.link);
  const providerHandler = provider.callback();
  const server = createServer((req, res) => {
    if (req.headers.host !== new URL(issuer).host)
      return res.writeHead(403).end();
    if (new URL(req.url ?? '/', issuer).pathname === '/sdk-callback')
      return res.end('Assistant callback');
    if (req.url?.startsWith('/interaction/')) return void route(req, res);
    return providerHandler(req, res);
  });
  server.listen(Number(new URL(issuer).port), '127.0.0.1');
  await once(server, 'listening');
  return server;
}
