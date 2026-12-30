import { randomBytes, randomUUID } from 'node:crypto';
import { fork, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import {
  auth,
  type OAuthClientProvider,
} from '@modelcontextprotocol/sdk/client/auth.js';
import { expect, test } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import {
  createBrowserIssuer,
  type BrowserIssuerOptions,
} from './fixtures/oidc-browser-issuer';
import { startEmulator } from '../../scripts/mcp/emulator';
import {
  changeLocalConnection,
  connectionRecords,
} from '../../src/lib/api/localMcpConnections';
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

async function stopIssuer(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exit = once(child, 'exit');
  child.kill('SIGKILL');
  await exit;
}

async function startIssuer(options: BrowserIssuerOptions) {
  const child = fork(resolve('tests/e2e/fixtures/oidc-browser-worker.ts'), [], {
    execArgv: ['--import', 'tsx'],
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
  try {
    await new Promise<void>((done, fail) => {
      const deadline = setTimeout(
        () => fail(new Error('Browser issuer worker startup timed out')),
        15_000,
      );
      child.once('exit', () => {
        clearTimeout(deadline);
        fail(new Error('Browser issuer worker exited before ready'));
      });
      child.once('message', (message) => {
        clearTimeout(deadline);
        if ((message as { ready?: boolean }).ready) done();
        else fail(new Error('Browser issuer worker failed initialization'));
      });
      child.send(options);
    });
    return child;
  } catch (error) {
    await stopIssuer(child);
    throw error;
  }
}

const inspector = process.env.HEA_TEST_INSPECTOR_OAUTH;
const inspectorRefresh =
  !!inspector && process.env.HEA_TEST_INSPECTOR_REFRESH === '1';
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
  inspectorRefresh
    ? 'Inspector refresh solicitation is denied before offline consent'
    : (inspector ? 'Inspector 2.21.0' : 'The SDK') +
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
    const issuer = process.env.HEA_LOCAL_OIDC_ISSUER!;
    const app = 'http://127.0.0.1:3300';
    const landing = app + '/app/settings/connections';
    const redirect = inspector
      ? 'http://127.0.0.1:3313/oauth/callback'
      : issuer + '/sdk-callback';
    const namespace = 'local-browser-' + randomUUID();
    const db = admin.firestore();
    const scopes: McpScope[] = ['dogs:read', 'bookings:read'];
    const uid = 'demo-oidc-routed-owner';
    const credentials = await seed(uid);
    await admin.auth().updateUser(uid, { emailVerified: true });
    const issuerRuntime: {
      verifier?: Awaited<ReturnType<typeof createBrowserIssuer>>;
    } = {};
    const mcp = await startEmulator({
      enabled: true,
      audit: () => {},
      oauthProof: {
        issuer: new URL(issuer),
        scopes,
        async verifyAccessToken(bearer) {
          if (!issuerRuntime.verifier) return null;
          const { provider, grants } = issuerRuntime.verifier;
          const access = await provider.AccessToken.find(bearer);
          if (!access?.grantId || access.clientId !== localMcpClient)
            return null;
          const approval = await grants.approved(access.grantId);
          if (!approval || access.accountId !== approval.uid) return null;
          return {
            subject: approval.uid,
            audience: access.aud,
            scopes: access.scope.split(' '),
            connectionId: approval.connectionId,
          };
        },
      },
    });
    const resource = mcp.resource;
    const issuerOptions = {
      issuer,
      redirect,
      resource,
      namespace,
      scopes,
      uid,
      cookieKey: randomUUID(),
      refresh: !inspector || inspectorRefresh,
    };
    const verifierIssuer = await createBrowserIssuer(issuerOptions);
    issuerRuntime.verifier = verifierIssuer;
    let worker: ChildProcess | undefined;
    async function restartIssuer() {
      if (worker) await stopIssuer(worker);
      worker = await startIssuer(issuerOptions);
    }
    const { context, page } = await open(browser, 'en', false);
    let sdk: Client | undefined;
    try {
      await restartIssuer();
      const t = labels('en');
      if (inspector) {
        const inspectorJourney = exerciseInspector({
          binary: resolve(inspector),
          issuer,
          resource,
          callback: redirect,
          clientId: localMcpClient,
          readOnly: true,
          browserDeliversCallback: true,
          ...(inspectorRefresh && {
            async verifyAuthorizationDenial(url) {
              const wanted = (url.searchParams.get('scope') ?? '').split(' ');
              expect(wanted.includes('offline_access')).toBe(true);
              const initial = await context.request.get(url.href, {
                maxRedirects: 0,
              });
              const location = initial.headers().location;
              const prompt = location ? new URL(location, issuer) : null;
              expect(
                prompt?.origin === issuer &&
                  prompt.pathname.startsWith('/interaction/'),
              ).toBe(true);
              const denied = await context.request.get(prompt!.href, {
                maxRedirects: 0,
              });
              expect(denied.status()).toBe(403);
              expect(denied.headers().location).toBeUndefined();
            },
          }),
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
        await inspectorJourney;
        if (!inspectorRefresh) {
          const deniedRefresh = await request.post(issuer + '/token', {
            form: {
              grant_type: 'refresh_token',
              client_id: localMcpClient,
              refresh_token: 'unused-local-probe',
              resource,
            },
          });
          expect(['unsupported_grant_type', 'unauthorized_client']).toContain(
            (await deniedRefresh.json()).error,
          );
        }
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
      const refresh = (
        refreshToken: string,
        changes: Record<string, string> = {},
      ) =>
        exchange({
          grant_type: 'refresh_token',
          client_id: localMcpClient,
          resource,
          refresh_token: refreshToken,
          ...changes,
        }).then((res) => res.json());
      const denyAccess = async (accessToken: string) => {
        expect(
          (
            await request.post(resource, {
              headers: { Authorization: 'Bearer ' + accessToken },
              data: {},
            })
          ).status(),
        ).toBe(401);
      };
      const firstRefresh = tokens?.refresh_token;
      expect(typeof firstRefresh).toBe('string');
      const pid = worker!.pid;
      await restartIssuer();
      expect(worker!.pid).not.toBe(pid);
      expect(
        (
          await refresh(firstRefresh!, {
            client_id: 'hea-unrelated-refresh-client',
          })
        ).error,
      ).toBe('invalid_grant');
      expect(
        (await refresh(firstRefresh!, { resource: resource + '/unregistered' }))
          .error,
      ).toBe('invalid_target');
      const wider = await refresh(firstRefresh!, { scope: 'bookings:read' });
      expect(['invalid_scope', 'invalid_target']).toContain(wider.error);
      expect(wider.access_token === undefined).toBe(true);
      expect(await auth(localClient, options)).toBe('AUTHORIZED');
      expect(tokens?.scope).toBe('dogs:read');
      const afterRefresh = tokens!;
      expect(typeof afterRefresh.refresh_token).toBe('string');
      expect(afterRefresh.refresh_token !== firstRefresh).toBe(true);
      expect(
        (await sdk.callTool({ name: 'list_my_dogs', arguments: {} })).isError,
      ).toBe(false);
      await page.goto(landing);
      await page.getByRole('button', { name: t('mcpRevoke') }).click();
      await expect(
        page.getByRole('heading', { name: t('mcpRevoked') }),
      ).toBeVisible();
      await restartIssuer();
      await denyAccess(afterRefresh.access_token);
      expect((await refresh(afterRefresh.refresh_token!)).error).toBe(
        'invalid_grant',
      );
      await expect(auth(localClient, options)).rejects.toThrow();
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
      async function newTokens() {
        await authorizeAgain();
        await consentRedirect();
        await approve();
        const code = new URL(page.url()).searchParams.get('code');
        expect(!!code).toBe(true);
        expect(
          await auth(localClient, { ...options, authorizationCode: code! }),
        ).toBe('AUTHORIZED');
        expect(typeof tokens?.refresh_token).toBe('string');
        return tokens!;
      }
      const replayFamily = await newTokens();
      expect(await auth(localClient, options)).toBe('AUTHORIZED');
      const replacement = tokens!;
      expect(replacement.refresh_token !== replayFamily.refresh_token).toBe(
        true,
      );
      await restartIssuer();
      expect((await refresh(replayFamily.refresh_token!)).error).toBe(
        'invalid_grant',
      );
      expect((await refresh(replacement.refresh_token!)).error).toBe(
        'invalid_grant',
      );
      await denyAccess(replacement.access_token);
      await page.goto(landing);
      await page.getByRole('button', { name: t('mcpRevoke') }).click();
      await expect(
        page.getByRole('button', { name: t('mcpRevoke') }),
      ).toHaveCount(0);

      const expiryFamily = await newTokens();
      const opaqueModel = await verifierIssuer.provider.AccessToken.find(
        expiryFamily.access_token,
      );
      const approval = await verifierIssuer.grants.approved(
        opaqueModel.grantId,
      );
      expect(approval !== null).toBe(true);
      // Expire the synthetic consent before either token expires or is deleted.
      await connectionRecords(db, uid)
        .doc(approval!.connectionId)
        .update({ expires: Date.now() - 1 });
      await restartIssuer();
      expect((await refresh(expiryFamily.refresh_token!)).error).toBe(
        'invalid_grant',
      );
      await denyAccess(expiryFamily.access_token);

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
      if (worker) await stopIssuer(worker);
      await mcp.close();
      await db.recursiveDelete(
        db.collection('privateOidcIssuers').doc(namespace),
      );
    }
  },
);
