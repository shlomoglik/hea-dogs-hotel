import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { dirname, resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import {
  UnauthorizedError,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
} from '@modelcontextprotocol/sdk/client/auth.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import { startEmulator } from '../../scripts/mcp/emulator';
import type { McpScope } from '../../src/lib/boarding/mcpConnections';
import admin from '../../src/lib/firebase/admin';
import { exerciseInspector } from './inspectorOAuth';
import { assertIsolated } from '../isolated';
import { labels, login, open, seed, token } from './helpers';

const proofEnabled = process.env.HEA_LOCAL_MCP_OAUTH_PROOF === '1';
const library = process.env.HEA_TEST_OIDC_PROVIDER;
const inspector = process.env.HEA_TEST_INSPECTOR_OAUTH;
const scopes: McpScope[] = inspector
  ? ['dogs:read', 'bookings:read', 'dogs:create']
  : ['dogs:read', 'bookings:read'];
const clientId = 'hea-sdk-oauth-proof';

async function loopback() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Expected loopback');
  return {
    server,
    origin: 'http://127.0.0.1:' + address.port,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}

test(
  (inspector ? 'Inspector 2.21.0' : 'Official SDK') +
    ' discovers loopback OAuth, uses PKCE and honors HEA consent and revocation',
  async ({ browser, request }) => {
    test.skip(
      !proofEnabled || !library,
      'Requires explicit OAuth proof opt-in and pinned oidc-provider path',
    );
    assertIsolated();
    const manifest = JSON.parse(
      await readFile(resolve(dirname(library!), '..', 'package.json'), 'utf8'),
    );
    expect(manifest.name).toBe('oidc-provider');
    expect(manifest.version).toBe('9.16.4');
    const { default: Provider, errors } = await import(
      pathToFileURL(resolve(library!)).href
    );
    const issuerServer = await loopback();
    const callback = await loopback();
    const redirectUri =
      callback.origin + (inspector ? '/oauth/callback' : '/callback');
    let callbackClosed = false;
    callback.server.on('request', (_req, res) => res.writeHead(204).end());
    const privateInteraction = randomUUID();
    const verifierSecret = randomUUID();
    const verifierAuth =
      'Basic ' +
      Buffer.from('hea-resource:' + verifierSecret).toString('base64');
    const uid = 'demo-oauth-customer';
    const audienceMismatch = issuerServer.origin + '/unrelated-resource';
    let proofConsent: { id: string; token: string } | undefined;
    let provider: InstanceType<typeof Provider>;
    let authentication: string | undefined;
    let sdk: Client | undefined;
    let expiryClock = Date.now();
    const seenProtocols = new Set<string>();
    const adapter = await startEmulator({
      enabled: true,
      now: () => expiryClock,
      audit: () => {},
      observeProtocol: (_method, version) => {
        if (version) seenProtocols.add(version);
      },
      oauthProof: {
        issuer: new URL(issuerServer.origin),
        scopes,
        async verifyAccessToken(accessToken) {
          if (!proofConsent) return null;
          const response = await fetch(
            issuerServer.origin + '/token/introspection',
            {
              method: 'POST',
              headers: { Authorization: verifierAuth },
              body: new URLSearchParams({
                token: accessToken,
                token_type_hint: 'access_token',
              }),
            },
          );
          if (!response.ok) return null;
          const claims = await response.json();
          if (
            claims.active !== true ||
            claims.iss !== issuerServer.origin ||
            claims.client_id !== clientId ||
            claims.token_type !== 'Bearer' ||
            typeof claims.exp !== 'number' ||
            claims.exp <= Math.floor(expiryClock / 1000) ||
            typeof claims.scope !== 'string' ||
            typeof claims.aud !== 'string' ||
            typeof claims.sub !== 'string'
          )
            return null;
          return {
            subject: claims.sub,
            audience: claims.aud,
            scopes: claims.scope.split(' '),
            consentToken: proofConsent.token,
          };
        },
      },
    });

    const account = async (id: string) =>
      id === uid ? { accountId: id, claims: () => ({ sub: id }) } : undefined;
    function providerFor(origin: string) {
      return new Provider(origin, {
        clients: [
          {
            client_id: clientId,
            redirect_uris: [redirectUri],
            grant_types: ['authorization_code'],
            response_types: ['code'],
            token_endpoint_auth_method: 'none',
          },
          {
            client_id: 'hea-resource',
            client_secret: verifierSecret,
            grant_types: [],
            response_types: [],
            redirect_uris: [],
            token_endpoint_auth_method: 'client_secret_basic',
          },
        ],
        cookies: { keys: [randomUUID()] },
        clockTolerance: 0,
        findAccount: (_ctx: unknown, id: string) => account(id),
        pkce: { required: () => true },
        ttl: { AccessToken: 90, AuthorizationCode: 60 },
        features: {
          devInteractions: { enabled: false },
          introspection: {
            enabled: true,
            allowedPolicy: (_ctx: unknown, client: { clientId: string }) =>
              client.clientId === 'hea-resource',
          },
          revocation: { enabled: true },
          resourceIndicators: {
            enabled: true,
            useGrantedResource: () => false,
            getResourceServerInfo: (_ctx: unknown, resource: string) => {
              if (![adapter.resource, audienceMismatch].includes(resource))
                throw new errors.InvalidTarget();
              return {
                scope: scopes.join(' '),
                audience: resource,
                accessTokenFormat: 'opaque',
              };
            },
          },
        },
      });
    }

    try {
      provider = providerFor(issuerServer.origin);
      const handle = provider.callback();
      issuerServer.server.on('request', async (req, res) => {
        if (req.headers.host !== new URL(issuerServer.origin).host)
          return res.writeHead(403).end();
        if (!req.url?.startsWith('/interaction/')) return handle(req, res);
        if (
          req.method !== 'POST' ||
          req.headers['x-hea-fixture-proof'] !== privateInteraction
        )
          return res.writeHead(403).end();
        try {
          assertIsolated();
          const details = await provider.interactionDetails(req, res);
          const consent = proofConsent;
          const response = await request.get('/api/user/mcp-connections', {
            headers: { Authorization: 'Bearer ' + authentication },
          });
          const current =
            response.ok() && consent
              ? (await response.json()).find(
                  (entry: { id: string }) => entry.id === consent.id,
                )
              : null;
          if (
            details.params.resource !== adapter.resource ||
            current?.state !== 'active' ||
            details.params.client_id !== clientId ||
            current.expires <= Date.now()
          ) {
            return await provider.interactionFinished(req, res, {
              error: 'access_denied',
            });
          }
          if (details.prompt.name === 'login') {
            return await provider.interactionFinished(req, res, {
              login: { accountId: uid },
            });
          }
          if (
            details.prompt.name !== 'consent' ||
            details.session?.accountId !== uid
          )
            return res.writeHead(403).end();
          const requested: string[] = String(details.params.scope).split(' ');
          const granted = scopes.filter(
            (scope) =>
              current.scopes.includes(scope) && requested.includes(scope),
          );
          if (!granted.length)
            return await provider.interactionFinished(req, res, {
              error: 'access_denied',
            });
          const grant = new provider.Grant({ accountId: uid, clientId });
          grant.addResourceScope(adapter.resource, granted.join(' '));
          const declined = scopes.filter(
            (scope) => requested.includes(scope) && !granted.includes(scope),
          );
          if (declined.length)
            grant.rejectResourceScope(adapter.resource, declined.join(' '));
          await provider.interactionFinished(req, res, {
            consent: { grantId: await grant.save() },
          });
        } catch {
          if (!res.headersSent) res.writeHead(500);
          res.end();
        }
      });

      await seed(uid);
      await admin.auth().updateUser(uid, { emailVerified: true });
      authentication = await token(uid);
      proofConsent = await adapter.requestConnection(authentication, scopes);
      const authorization = { Authorization: 'Bearer ' + authentication };
      const ui = await open(browser, 'en', false);
      try {
        await login(ui.page, 'en', uid);
        const t = labels('en');
        await ui.page.getByRole('link', { name: t('mcpConnectAgent') }).click();
        await ui.page.getByRole('checkbox', { name: t('mcpReadDogs') }).check();
        if (inspector)
          await ui.page
            .getByRole('checkbox', { name: t('mcpCreateDog') })
            .check();
        await ui.page.getByRole('checkbox', { name: t('mcpConsent') }).check();
        await ui.page.getByRole('button', { name: t('mcpAllow') }).click();
        await expect(
          ui.page.getByRole('heading', { name: t('mcpActive') }),
        ).toBeVisible();
      } finally {
        await ui.context.close();
      }

      async function completeInteraction(initial: URL) {
        // Automate the reference issuer interaction as a test fixture only. HEA
        // consent above is the real browser screen; no customer OAuth UI is added.
        const cookies = new Map<string, string>();
        let next = initial;
        for (
          let hop = 0;
          hop < 12 && next.href.split('?')[0] !== redirectUri;
          hop++
        ) {
          expect(next.origin).toBe(issuerServer.origin);
          const interaction = next.pathname.startsWith('/interaction/');
          const response = await fetch(next, {
            redirect: 'manual',
            method: interaction ? 'POST' : 'GET',
            headers: {
              Cookie: [...cookies.values()].join('; '),
              ...(interaction && { 'x-hea-fixture-proof': privateInteraction }),
            },
          });
          expect([302, 303], 'issuer redirect').toContain(response.status);
          for (const header of response.headers.getSetCookie()) {
            const cookie = header.split(';')[0];
            cookies.set(cookie.split('=')[0], cookie);
          }
          const location = response.headers.get('location');
          if (!location) throw new Error('Missing issuer redirect');
          next = new URL(location, next);
        }
        expect(next.href.split('?')[0]).toBe(redirectUri);
        return next;
      }
      if (inspector) {
        await callback.close();
        callbackClosed = true;
        await exerciseInspector({
          binary: resolve(inspector),
          resource: adapter.resource,
          issuer: issuerServer.origin,
          callback: redirectUri,
          clientId,
          completeInteraction,
          revoke: async () => {
            const response = await request.patch(
              '/api/user/mcp-connections/change',
              {
                headers: authorization,
                data: { action: 'revoke', id: proofConsent!.id },
              },
            );
            expect(response.ok()).toBe(true);
          },
        });
        expect([...seenProtocols]).toEqual(['2025-11-25']);
        return;
      }

      const state = randomUUID();
      let consentPage: URL | undefined;
      let verifier = '';
      let tokens: OAuthTokens | undefined;
      let discovery: OAuthDiscoveryState | undefined;
      const authProvider: OAuthClientProvider = {
        redirectUrl: redirectUri,
        clientMetadata: {
          redirect_uris: [redirectUri],
          token_endpoint_auth_method: 'none',
          scope: scopes.join(' '),
        },
        state: () => state,
        clientInformation: () => ({
          client_id: clientId,
          issuer: issuerServer.origin,
        }),
        tokens: () => tokens,
        saveTokens: (value) => {
          tokens = value;
        },
        saveCodeVerifier: (value) => {
          verifier = value;
        },
        codeVerifier: () => verifier,
        saveDiscoveryState: (value) => {
          discovery = value;
        },
        discoveryState: () => discovery,
        redirectToAuthorization: (url) => {
          consentPage = url;
        },
      };
      const clientInfo = {
        name: 'HEA official SDK OAuth proof',
        version: '1.0.0',
      };
      const firstTransport = new StreamableHTTPClientTransport(
        new URL(adapter.resource),
        { authProvider },
      );
      await expect(
        new Client(clientInfo).connect(firstTransport),
      ).rejects.toBeInstanceOf(UnauthorizedError);
      expect(discovery?.authorizationServerUrl).toBe(issuerServer.origin);
      expect(discovery?.resourceMetadata?.resource).toBe(adapter.resource);
      const metadata = new URL(
        '/.well-known/oauth-protected-resource/mcp',
        adapter.resource,
      );
      expect(
        (
          await fetch(metadata, {
            headers: { Origin: 'https://foreign.invalid' },
          })
        ).status,
      ).toBe(403);
      expect(consentPage?.searchParams.get('scope')?.split(' ').sort()).toEqual(
        [...scopes].sort(),
      );
      expect(consentPage?.searchParams.get('resource')).toBe(adapter.resource);
      expect(consentPage?.searchParams.get('code_challenge_method')).toBe(
        'S256',
      );

      const next = await completeInteraction(consentPage!);
      expect(next.searchParams.get('state')).toBe(state);
      expect(next.searchParams.has('code')).toBe(true);
      const code = next.searchParams.get('code')!;
      const exchange = (extra: Record<string, string>) =>
        fetch(issuerServer.origin + '/token', {
          method: 'POST',
          body: new URLSearchParams({
            grant_type: 'authorization_code',
            client_id: clientId,
            redirect_uri: redirectUri,
            code,
            code_verifier: verifier,
            resource: adapter.resource,
            ...extra,
          }),
        });
      expect(
        (await (await exchange({ code_verifier: 'x'.repeat(43) })).json())
          .error,
      ).toBe('invalid_grant');
      await firstTransport.finishAuth(code);
      expect(tokens?.scope).toBe('dogs:read');
      const accessToken = tokens!.access_token;
      const transport = new StreamableHTTPClientTransport(
        new URL(adapter.resource),
        { authProvider },
      );
      sdk = new Client(clientInfo);
      await sdk.connect(transport);
      expect(transport.protocolVersion).toBe('2025-11-25');
      expect((await sdk.listTools()).tools.map(({ name }) => name)).toEqual([
        'list_my_dogs',
      ]);
      expect(
        (await sdk.callTool({ name: 'list_my_dogs', arguments: {} })).isError,
      ).toBe(false);
      expect(
        (
          await sdk.callTool({
            name: 'booking_status',
            arguments: { id: 'absent' },
          })
        ).isError,
      ).toBe(true);

      const status = async (bearer: string) => {
        const response = await fetch(adapter.resource, {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + bearer,
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
          },
          body: '{}',
        });
        return response.status;
      };
      const fixtureToken = async (
        issuer: InstanceType<typeof Provider>,
        aud: string,
        scope = 'dogs:read',
      ) =>
        new issuer.AccessToken({
          accountId: uid,
          aud,
          scope,
          client: await issuer.Client.find(clientId),
          expiresIn: 60,
        }).save();
      expect(await status(await fixtureToken(provider, audienceMismatch))).toBe(
        401,
      );
      const foreign = await loopback();
      try {
        expect(
          await status(
            await fixtureToken(providerFor(foreign.origin), adapter.resource),
          ),
        ).toBe(401);
      } finally {
        await foreign.close();
      }
      expect(
        await status(
          await fixtureToken(provider, adapter.resource, 'bookings:read'),
        ),
      ).toBe(401);
      expect(await status(proofConsent.token)).toBe(401);
      expect(await status(authentication)).toBe(401);

      expiryClock += 120_000;
      expect(await status(accessToken)).toBe(401);
      expiryClock = Date.now();
      expect((await (await exchange({})).json()).error).toBe('invalid_grant');
      expect(await status(accessToken)).toBe(401);

      const toRevoke = await fixtureToken(provider, adapter.resource);
      expect(await status(toRevoke)).toBe(400); // Authorized transport, invalid JSON-RPC.
      const revoked = await fetch(issuerServer.origin + '/token/revocation', {
        method: 'POST',
        body: new URLSearchParams({ token: toRevoke, client_id: clientId }),
      });
      expect(revoked.status).toBe(200);
      expect(await status(toRevoke)).toBe(401);
      const fresh = await fixtureToken(provider, adapter.resource);
      expect(await status(fresh)).toBe(400);
      expect(
        (
          await request.patch('/api/user/mcp-connections/change', {
            headers: authorization,
            data: { action: 'revoke', id: proofConsent.id },
          })
        ).ok(),
      ).toBe(true);
      expect(await status(fresh)).toBe(401);
    } finally {
      await sdk?.close();
      await adapter.close();
      await issuerServer.close();
      if (!callbackClosed) await callback.close();
      if (inspector)
        await admin
          .firestore()
          .recursiveDelete(admin.firestore().collection('workspace').doc(uid));
      if (authentication) await admin.auth().deleteUser(uid);
    }
  },
);
