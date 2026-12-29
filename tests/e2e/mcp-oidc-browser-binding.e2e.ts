import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  auth,
  type OAuthClientProvider,
} from '@modelcontextprotocol/sdk/client/auth.js';
import { expect, test } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import {
  localOidcBrowserGrants,
  localOidcBrowserRoute,
} from '../../scripts/mcp/oidc-browser-route';
import { startEmulator } from '../../scripts/mcp/emulator';
import { changeLocalConnection } from '../../src/lib/api/localMcpConnections';
import { localOidcInteractions } from '../../src/lib/api/localOidcInteraction';
import {
  localMcpClient,
  type McpScope,
} from '../../src/lib/boarding/mcpConnections';
import admin from '../../src/lib/firebase/admin';
import { verifyActorToken } from '../../src/lib/api/endpoint';
import { assertIsolated } from '../isolated';
import { labels, login, open, seed, token } from './helpers';
import { exerciseInspector } from './inspectorOAuth';

const inspector = process.env.HEA_TEST_INSPECTOR_OAUTH;
test('OAuth interaction binding requires its browser proof, verified customer and live HEA consent', async ({
  browser,
}) => {
  test.skip(
    process.env.HEA_LOCAL_OIDC_BROWSER !== '1',
    'Requires explicit local browser binding opt-in',
  );
  assertIsolated();
  const db = admin.firestore();
  const ownerId = 'demo-oidc-browser-owner';
  const otherId = 'demo-oidc-browser-other';
  const scopes: McpScope[] = ['dogs:read', 'bookings:read'];
  const policy = {
    issuer: 'http://127.0.0.1:3109',
    resource: 'http://127.0.0.1:3110/mcp',
    client: localMcpClient as typeof localMcpClient,
    redirect: 'http://127.0.0.1:3111/callback',
    scopes,
  };
  let clock = Date.now();
  const bridge = localOidcInteractions(db, policy, () => clock);
  const deadline = () => clock + 60_000;
  const makeConsent = () => ({
    ...policy,
    interaction: randomUUID(),
    prompt: 'consent' as const,
    expectedUid: ownerId,
  });
  type Prompt = Omit<
    ReturnType<typeof makeConsent>,
    'prompt' | 'expectedUid'
  > & {
    prompt: 'login' | 'consent';
    expectedUid: string | null;
  };
  const challenge = randomBytes(32).toString('base64url');
  const providerDetails = (prompt: Prompt, end = deadline()) => ({
    uid: prompt.interaction,
    exp: Math.floor(end / 1000),
    prompt: { name: prompt.prompt },
    session: prompt.expectedUid ? { accountId: prompt.expectedUid } : undefined,
    params: {
      client_id: prompt.client,
      redirect_uri: prompt.redirect,
      resource: prompt.resource,
      scope: prompt.scopes.join(' '),
      response_type: 'code',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state: 'local-bootstrap',
    },
  });
  const begin = (prompt: Prompt, end: number) =>
    bridge.open(providerDetails(prompt, end));
  const finish = (
    token: string,
    prompt: Prompt,
    handle: string,
    csrf: string,
    decline?: boolean,
  ) => bridge.consume(token, providerDetails(prompt), handle, csrf, decline);
  const verifiedToken = async (uid: string) => {
    await seed(uid);
    await admin.auth().updateUser(uid, { emailVerified: true });
    return token(uid);
  };
  const ownerToken = await verifiedToken(ownerId);
  const otherToken = await verifiedToken(otherId);
  const owner = await verifyActorToken(ownerToken, 'verifiedCustomer');
  const { page, context } = await open(browser, 'en', false);
  try {
    const loginPrompt = {
      ...policy,
      interaction: randomUUID(),
      prompt: 'login' as const,
      expectedUid: null,
    };
    const loginDetails = providerDetails(loginPrompt);
    await expect(
      bridge.open({
        ...loginDetails,
        params: { ...loginDetails.params, code_challenge_method: 'plain' },
      }),
    ).rejects.toThrow();
    const loginProof = await begin(loginPrompt, deadline());
    await expect(
      bridge.bind(
        ownerId,
        providerDetails(loginPrompt),
        loginProof.handle,
        loginProof.csrf,
      ),
    ).rejects.toThrow();
    await bridge.bind(
      ownerToken,
      providerDetails(loginPrompt),
      loginProof.handle,
      loginProof.csrf,
    );
    await expect(
      finish(otherToken, loginPrompt, loginProof.handle, loginProof.csrf),
    ).rejects.toThrow();
    expect(
      await finish(ownerToken, loginPrompt, loginProof.handle, loginProof.csrf),
    ).toEqual({ uid: ownerId });
    await expect(
      finish(ownerToken, loginPrompt, loginProof.handle, loginProof.csrf),
    ).rejects.toThrow();

    const prompt = makeConsent();
    const consentProof = await begin(prompt, deadline());
    await expect(
      begin({ ...prompt, scopes: ['dogs:read'] }, deadline()),
    ).rejects.toThrow();
    await expect(
      begin(
        { ...makeConsent(), redirect: policy.redirect + '/extra' },
        deadline(),
      ),
    ).rejects.toThrow();
    await expect(
      begin(
        { ...makeConsent(), resource: policy.resource + '/extra' },
        deadline(),
      ),
    ).rejects.toThrow();
    await expect(
      begin({ ...makeConsent(), scopes: ['dogs:create'] }, deadline()),
    ).rejects.toThrow();
    await expect(
      bridge.bind(
        otherToken,
        providerDetails(prompt),
        consentProof.handle,
        consentProof.csrf,
      ),
    ).rejects.toThrow();
    await expect(
      bridge.bind(
        ownerToken,
        providerDetails(prompt),
        consentProof.handle,
        loginProof.csrf,
      ),
    ).rejects.toThrow();
    const { connectionId } = await bridge.bind(
      ownerToken,
      providerDetails(prompt),
      consentProof.handle,
      consentProof.csrf,
    );
    expect(typeof connectionId).toBe('string');
    await expect(
      finish(ownerToken, prompt, consentProof.handle, consentProof.csrf),
    ).rejects.toThrow();
    const t = labels('en');
    await login(page, 'en', ownerId);
    await page.getByRole('link', { name: t('mcpConnectAgent') }).click();
    await page.getByRole('checkbox', { name: t('mcpReadDogs') }).check();
    await page.getByRole('checkbox', { name: t('mcpConsent') }).check();
    await page.getByRole('button', { name: t('mcpAllow') }).click();
    await expect(
      page.getByRole('heading', { name: t('mcpActive') }),
    ).toBeVisible();
    await expect(
      finish(ownerToken, makeConsent(), consentProof.handle, consentProof.csrf),
    ).rejects.toThrow();
    const consentDetails = providerDetails(prompt);
    await expect(
      bridge.consume(
        ownerToken,
        {
          ...consentDetails,
          params: {
            ...consentDetails.params,
            code_challenge: randomBytes(32).toString('base64url'),
          },
        },
        consentProof.handle,
        consentProof.csrf,
      ),
    ).rejects.toThrow();
    const results = await Promise.allSettled([
      finish(ownerToken, prompt, consentProof.handle, consentProof.csrf),
      finish(ownerToken, prompt, consentProof.handle, consentProof.csrf),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toEqual([
      {
        status: 'fulfilled',
        value: { uid: ownerId, scopes: ['dogs:read'], connectionId },
      },
    ]);

    const revokedPrompt = makeConsent();
    const revokedProof = await begin(revokedPrompt, deadline());
    const revoked = await bridge.bind(
      ownerToken,
      providerDetails(revokedPrompt),
      revokedProof.handle,
      revokedProof.csrf,
    );
    await changeLocalConnection(
      { actor: owner, db },
      {
        action: 'allow',
        id: revoked.connectionId!,
        scopes: ['dogs:read'],
        consent: true,
      },
    );
    await changeLocalConnection(
      { actor: owner, db },
      { action: 'revoke', id: revoked.connectionId! },
    );
    expect(
      await finish(
        ownerToken,
        revokedPrompt,
        revokedProof.handle,
        revokedProof.csrf,
      ),
    ).toEqual({ denied: true });
    await expect(
      finish(ownerToken, revokedPrompt, revokedProof.handle, revokedProof.csrf),
    ).rejects.toThrow();

    const cancelledPrompt = makeConsent();
    const cancelled = await begin(cancelledPrompt, deadline());
    const pending = await bridge.bind(
      ownerToken,
      providerDetails(cancelledPrompt),
      cancelled.handle,
      cancelled.csrf,
    );
    expect(
      await finish(
        ownerToken,
        cancelledPrompt,
        cancelled.handle,
        cancelled.csrf,
        true,
      ),
    ).toEqual({ denied: true });
    await expect(
      changeLocalConnection(
        { actor: owner, db },
        {
          action: 'allow',
          id: pending.connectionId!,
          scopes: ['dogs:read'],
          consent: true,
        },
      ),
    ).rejects.toThrow();

    const expiredPrompt = makeConsent();
    const expired = await begin(expiredPrompt, deadline());
    await bridge.bind(
      ownerToken,
      providerDetails(expiredPrompt),
      expired.handle,
      expired.csrf,
    );
    clock += 60_001;
    await expect(
      finish(ownerToken, expiredPrompt, expired.handle, expired.csrf),
    ).rejects.toThrow();
  } finally {
    await context.close();
  }
});

test(
  (inspector ? 'Inspector 2.21.0' : 'The SDK') +
    ' drives real issuer redirects, HEA sign-in and consent, PKCE exchange and scoped MCP',
  async ({ browser, request }) => {
    const library = process.env.HEA_TEST_OIDC_PROVIDER;
    test.skip(
      process.env.HEA_LOCAL_OIDC_BROWSER !== '1' ||
        process.env.HEA_LOCAL_OIDC_PERSISTENCE !== '1' ||
        !library,
      'Requires the pinned local issuer and persistence opt-in',
    );
    test.setTimeout(90_000);
    assertIsolated();
    const path = resolve(library!);
    const manifest = JSON.parse(
      await readFile(resolve(dirname(path), '../package.json'), 'utf8'),
    );
    expect(manifest.name).toBe('oidc-provider');
    expect(manifest.version).toBe('9.16.4');
    const { default: Provider, errors } = await import(
      pathToFileURL(path).href
    );
    const issuer = process.env.HEA_LOCAL_OIDC_ISSUER!;
    const app = 'http://127.0.0.1:3300';
    const landing = app + '/app/settings/connections';
    const redirect = inspector
      ? 'http://127.0.0.1:3313/oauth/callback'
      : issuer + '/sdk-callback';
    const namespace = 'local-browser-' + randomUUID();
    const db = admin.firestore();
    const scopes: McpScope[] = ['dogs:read', 'bookings:read'];
    const grants = localOidcBrowserGrants({
      namespace,
      replayError: () => new errors.InvalidGrant(),
    });
    const uid = 'demo-oidc-routed-owner';
    const credentials = await seed(uid);
    await admin.auth().updateUser(uid, { emailVerified: true });
    const runtime: { provider?: InstanceType<typeof Provider> } = {};
    const mcp = await startEmulator({
      enabled: true,
      audit: () => {},
      oauthProof: {
        issuer: new URL(issuer),
        scopes,
        async verifyAccessToken(bearer) {
          const token = await runtime.provider?.AccessToken.find(bearer);
          if (!token?.grantId || token.clientId !== localMcpClient) return null;
          const approval = await grants.approved(token.grantId);
          if (!approval || token.accountId !== approval.uid) return null;
          return {
            subject: approval.uid,
            audience: token.aud,
            scopes: token.scope.split(' '),
            connectionId: approval.connectionId,
          };
        },
      },
    });
    const resource = mcp.resource;
    const provider = new Provider(issuer, {
      adapter: grants.adapter,
      clients: [
        {
          client_id: localMcpClient,
          redirect_uris: [redirect],
          grant_types: ['authorization_code'],
          response_types: ['code'],
          token_endpoint_auth_method: 'none',
        },
      ],
      cookies: { keys: [randomUUID()] },
      clockTolerance: 0,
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
    runtime.provider = provider;
    const route = localOidcBrowserRoute(
      provider,
      { issuer, redirect, resource, scopes },
      grants.link,
    );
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
    const { context, page } = await open(browser, 'en', false);
    let sdk: Client | undefined;
    try {
      const t = labels('en');
      if (inspector) {
        await exerciseInspector({
          binary: resolve(inspector),
          issuer,
          resource,
          callback: redirect,
          clientId: localMcpClient,
          readOnly: true,
          browserDeliversCallback: true,
          async completeInteraction(url) {
            await page.goto(url.href);
            expect(new URL(page.url()).pathname).toBe(
              '/app/settings/connections',
            );
            await page.getByLabel(t('email')).fill(credentials.email);
            await page.getByLabel(t('password')).fill(credentials.password);
            await page
              .getByRole('button', { name: t('signin'), exact: true })
              .click();
            const review = page.getByRole('button', {
              name: t('mcpReviewHandoff'),
            });
            const consentLanding = page.waitForResponse(
              (response) =>
                response.url() === landing &&
                response.request().isNavigationRequest(),
            );
            await review.click();
            await consentLanding;
            await review.click();
            await page
              .getByRole('checkbox', { name: t('mcpReadDogs') })
              .check();
            await expect(
              page.getByRole('checkbox', { name: t('mcpReadBookings') }),
            ).not.toBeChecked();
            await page.getByRole('checkbox', { name: t('mcpConsent') }).check();
            await page.getByRole('button', { name: t('mcpAllow') }).click();
            await page.waitForURL(
              (target) => target.origin + target.pathname === redirect,
            );
            return new URL(page.url());
          },
          async revoke() {
            await page.goto(landing);
            await page.getByRole('button', { name: t('mcpRevoke') }).click();
            await expect(
              page.getByRole('heading', { name: t('mcpRevoked') }),
            ).toBeVisible();
          },
        });
        return;
      }
      let authorization: URL | undefined;
      let verifier = '';
      let tokens: OAuthTokens | undefined;
      const state = randomUUID();
      const localClient: OAuthClientProvider = {
        redirectUrl: redirect,
        clientMetadata: {
          redirect_uris: [redirect],
          token_endpoint_auth_method: 'none',
        },
        clientInformation: () => ({ client_id: localMcpClient, issuer }),
        state: () => state,
        tokens: () => tokens,
        saveTokens: (value) => {
          tokens = value;
        },
        redirectToAuthorization: (url) => {
          authorization = url;
        },
        saveCodeVerifier: (value) => {
          verifier = value;
        },
        codeVerifier: () => verifier,
      };
      const options = { serverUrl: resource, scope: scopes.join(' ') };
      expect(await auth(localClient, options)).toBe('REDIRECT');
      expect(authorization?.searchParams.get('code_challenge_method')).toBe(
        'S256',
      );
      const wrongClient = new URL(authorization!.href);
      wrongClient.searchParams.set('client_id', 'unregistered');
      expect(
        (await request.get(wrongClient.href, { maxRedirects: 0 })).status(),
      ).toBe(400);
      await page.goto(authorization!.href);
      const target = new URL(page.url());
      expect(target.origin + target.pathname).toBe(landing);
      expect(target.search).toBe('');
      const interaction = target.hash.split('.')[0].slice('#oidc='.length);
      expect(!!interaction).toBe(true);
      expect(
        (
          await request.get(issuer + '/interaction/' + interaction, {
            maxRedirects: 0,
          })
        ).status(),
      ).toBe(403);
      expect(
        (
          await context.request.post(issuer + '/interaction/' + interaction, {
            headers: { Origin: 'http://127.0.0.1:9999' },
            data: {},
          })
        ).status(),
      ).toBe(403);
      await page.getByLabel(t('email')).fill(credentials.email);
      await page.getByLabel(t('password')).fill(credentials.password);
      await page
        .getByRole('button', { name: t('signin'), exact: true })
        .click();
      const review = page.getByRole('button', { name: t('mcpReviewHandoff') });
      await expect(review).toBeVisible();
      const consentRedirect = async () => {
        const next = page.waitForResponse(
          (res) =>
            res.url().startsWith(issuer + '/interaction/') &&
            res.request().method() === 'GET' &&
            res.status() === 303,
        );
        await review.click();
        return new URL((await next).headers().location);
      };
      const approve = async () => {
        await review.click();
        await page.getByRole('checkbox', { name: t('mcpReadDogs') }).check();
        await expect(
          page.getByRole('checkbox', { name: t('mcpReadBookings') }),
        ).not.toBeChecked();
        await page.getByRole('checkbox', { name: t('mcpConsent') }).check();
        await page.getByRole('button', { name: t('mcpAllow') }).click();
        await page.waitForURL((url) => url.origin + url.pathname === redirect);
      };
      const consentTarget = await consentRedirect();
      const [consentInteraction, handle, csrf] = consentTarget.hash
        .slice('#oidc='.length)
        .split('.');
      const otherUid = 'demo-oidc-routed-other';
      await seed(otherUid);
      await admin.auth().updateUser(otherUid, { emailVerified: true });
      const otherToken = await token(otherUid);
      expect(
        (
          await context.request.post(
            issuer + '/interaction/' + consentInteraction,
            {
              headers: { Origin: app, Authorization: 'Bearer ' + otherToken },
              data: { action: 'review', handle, csrf },
            },
          )
        ).status(),
      ).toBe(403);
      await approve();
      const callback = new URL(page.url());
      expect(callback.searchParams.get('state') === state).toBe(true);
      const code = callback.searchParams.get('code');
      expect(!!code).toBe(true);
      const codeFields = {
        grant_type: 'authorization_code',
        client_id: localMcpClient,
        redirect_uri: redirect,
        code: code!,
        resource,
        code_verifier: verifier,
      };
      const exchange = (fields: Record<string, string>) =>
        request.post(issuer + '/token', { form: fields });
      expect(
        (
          await (
            await exchange({ ...codeFields, code_verifier: 'x'.repeat(43) })
          ).json()
        ).error,
      ).toBe('invalid_grant');
      expect(
        await auth(localClient, { ...options, authorizationCode: code! }),
      ).toBe('AUTHORIZED');
      expect(tokens?.scope).toBe('dogs:read');
      const transport = new StreamableHTTPClientTransport(new URL(resource), {
        authProvider: localClient,
      });
      sdk = new Client({
        name: 'HEA local OAuth browser proof',
        version: '1.0.0',
      });
      await sdk.connect(transport);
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
      expect((await admin.auth().getUserByEmail(credentials.email)).uid).toBe(
        uid,
      );
      await page.goto(landing);
      await page.getByRole('button', { name: t('mcpRevoke') }).click();
      await expect(
        page.getByRole('heading', { name: t('mcpRevoked') }),
      ).toBeVisible();
      expect(
        (
          await request.post(resource, {
            headers: { Authorization: 'Bearer ' + tokens!.access_token },
            data: {},
          })
        ).status(),
      ).toBe(401);
      expect((await (await exchange(codeFields)).json()).error).toBe(
        'invalid_grant',
      );

      const authorizeAgain = async () => {
        expect(
          await auth({ ...localClient, tokens: () => undefined }, options),
        ).toBe('REDIRECT');
        authorization!.searchParams.set('prompt', 'login');
        await page.goto(authorization!.href);
      };
      await authorizeAgain();
      await consentRedirect();
      await approve();
      const unredeemed = new URL(page.url()).searchParams.get('code');
      expect(!!unredeemed).toBe(true);
      await page.goto(landing);
      await page.getByRole('button', { name: t('mcpRevoke') }).click();
      await expect(
        page.getByRole('button', { name: t('mcpRevoke') }),
      ).toHaveCount(0);
      expect(
        (
          await (
            await exchange({
              ...codeFields,
              code: unredeemed!,
              code_verifier: verifier,
            })
          ).json()
        ).error,
      ).toBe('invalid_grant');

      await authorizeAgain();
      await page.getByRole('button', { name: t('mcpDecline') }).click();
      await page.waitForURL((url) => url.origin + url.pathname === redirect);
      const denied = new URL(page.url());
      expect(denied.searchParams.get('error')).toBe('access_denied');
      expect(denied.searchParams.has('code')).toBe(false);
    } finally {
      await sdk?.close();
      await context.close();
      await new Promise<void>((done) => server.close(() => done()));
      await mcp.close();
      await db.recursiveDelete(
        db.collection('privateOidcIssuers').doc(namespace),
      );
    }
  },
);
