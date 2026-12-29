import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { auth } from '@modelcontextprotocol/sdk/client/auth.js';
import { expect, test } from '@playwright/test';
import { firestoreIssuerAdapter } from '../../scripts/mcp/oidc-firestore';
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

test('the SDK authorization request opens a persisted issuer interaction and redirects the browser to HEA', async ({
  browser,
  request,
}) => {
  const library = process.env.HEA_TEST_OIDC_PROVIDER;
  test.skip(
    process.env.HEA_LOCAL_OIDC_BROWSER !== '1' ||
      process.env.HEA_LOCAL_OIDC_PERSISTENCE !== '1' ||
      !library,
    'Requires the pinned local issuer and persistence opt-in',
  );
  assertIsolated();
  const path = resolve(library!);
  const manifest = JSON.parse(
    await readFile(resolve(dirname(path), '../package.json'), 'utf8'),
  );
  expect(manifest.name).toBe('oidc-provider');
  expect(manifest.version).toBe('9.16.4');
  const { default: Provider, errors } = await import(pathToFileURL(path).href);
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Expected loopback');
  const issuer = 'http://127.0.0.1:' + address.port;
  const app = 'http://127.0.0.1:3300';
  const landing = app + '/app/settings/connections';
  const redirect = issuer + '/unimplemented-callback';
  const resource = issuer + '/mcp';
  const metadataPath = '/.well-known/oauth-protected-resource/mcp';
  const namespace = 'local-browser-' + randomUUID();
  const db = admin.firestore();
  const bridge = localOidcInteractions(db, {
    issuer,
    client: localMcpClient,
    redirect,
    resource,
    scopes: ['dogs:read'],
  });
  const provider = new Provider(issuer, {
    adapter: firestoreIssuerAdapter({
      namespace,
      replayError: () => new errors.InvalidGrant(),
    }),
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
    pkce: { required: () => true },
    interactions: {
      url: (_ctx: unknown, interaction: { uid: string }) =>
        '/interaction/' + interaction.uid,
    },
    features: {
      devInteractions: { enabled: false },
      resourceIndicators: {
        enabled: true,
        getResourceServerInfo: (_ctx: unknown, requested: string) => {
          if (requested !== resource) throw new errors.InvalidTarget();
          return {
            scope: 'dogs:read',
            audience: resource,
            accessTokenFormat: 'opaque',
          };
        },
      },
    },
  });
  const providerHandler = provider.callback();
  let bootstraps = 0;
  let interactionPath = '';
  server.on('request', async (req, res) => {
    if (req.headers.host !== new URL(issuer).host)
      return res.writeHead(403).end();
    if (req.method === 'GET' && req.url === metadataPath) {
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          resource,
          authorization_servers: [issuer],
          scopes_supported: ['dogs:read'],
        }),
      );
    }
    if (req.method !== 'GET' || !req.url?.startsWith('/interaction/'))
      return providerHandler(req, res);
    try {
      const details = await provider.interactionDetails(req, res);
      if (req.url !== '/interaction/' + details.uid)
        return res.writeHead(403).end();
      const { handle, csrf } = await bridge.open(details);
      bootstraps++;
      interactionPath = req.url;
      return res
        .writeHead(303, {
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          Location: landing + '#' + handle + '.' + csrf,
        })
        .end();
    } catch {
      return res.writeHead(403).end();
    }
  });
  const context = await browser.newContext();
  try {
    let authorization: URL | undefined;
    let verifier = '';
    const result = await auth(
      {
        redirectUrl: redirect,
        clientMetadata: {
          redirect_uris: [redirect],
          token_endpoint_auth_method: 'none',
        },
        clientInformation: () => ({ client_id: localMcpClient, issuer }),
        state: () => randomUUID(),
        tokens: () => undefined,
        saveTokens: () => {
          throw new Error('This phase must not issue tokens');
        },
        redirectToAuthorization: (url) => {
          authorization = url;
        },
        saveCodeVerifier: (value) => {
          verifier = value;
        },
        codeVerifier: () => verifier,
      },
      {
        serverUrl: resource,
        resourceMetadataUrl: new URL(issuer + metadataPath),
        scope: 'dogs:read',
      },
    );
    expect(result).toBe('REDIRECT');
    expect(authorization?.searchParams.get('code_challenge_method')).toBe(
      'S256',
    );
    const page = await context.newPage();
    await page.goto(authorization!.href);
    const target = new URL(page.url());
    expect(target.origin + target.pathname).toBe(landing);
    expect(/^#[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/.test(target.hash)).toBe(
      true,
    );
    expect(target.search).toBe('');
    expect(bootstraps).toBe(1);
    expect(
      (
        await request.get(issuer + interactionPath, { maxRedirects: 0 })
      ).status(),
    ).toBe(403);
    expect(bootstraps).toBe(1);
  } finally {
    await context.close();
    await new Promise<void>((done) => server.close(() => done()));
    await db.recursiveDelete(
      db.collection('privateOidcIssuers').doc(namespace),
    );
  }
});
