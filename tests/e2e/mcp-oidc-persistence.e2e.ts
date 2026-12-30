import { fork, type ChildProcess } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { firestoreIssuerAdapter } from '../../scripts/mcp/oidc-firestore';
import { startEmulator } from '../../scripts/mcp/emulator';
import admin from '../../src/lib/firebase/admin';
import { assertIsolated } from '../isolated';
import type { IssuerFixture } from './fixtures/oidc-persistence-worker';
import { labels, login, open, seed, token } from './helpers';

const secret = () => randomBytes(32).toString('base64url');

async function stop(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGKILL');
  await exited;
}

async function launch(config: IssuerFixture) {
  const child = fork(
    resolve('tests/e2e/fixtures/oidc-persistence-worker.ts'),
    [],
    {
      execArgv: ['--import', 'tsx'],
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    },
  );
  try {
    const result = await new Promise<{
      issuer: string;
      redirectUri: string;
      fixtures: { code: string; grantId: string }[];
    }>((done, fail) => {
      const deadline = setTimeout(
        () => fail(new Error('Issuer worker timed out')),
        15_000,
      );
      child.once('exit', () => {
        clearTimeout(deadline);
        fail(new Error('Issuer worker exited before ready'));
      });
      child.once('message', (message) => {
        clearTimeout(deadline);
        if ('issuer' in (message as { issuer?: string }))
          done(message as never);
        else fail(new Error('Issuer worker failed initialization'));
      });
      child.send(config);
    });
    return { ...result, child };
  } catch (error) {
    await stop(child);
    throw error;
  }
}

test('Firestore-backed issuer survives process restarts and rejects stale or foreign access', async ({
  browser,
}) => {
  test.skip(
    process.env.HEA_LOCAL_OIDC_PERSISTENCE !== '1',
    'Requires explicit persistence opt-in',
  );
  test.setTimeout(90_000);
  assertIsolated();
  const namespace = 'local-persistence-' + randomUUID();
  const foreignNamespace = namespace + '-other';
  const uid = 'demo-persistence-owner';
  const other = 'demo-persistence-other';
  const connection = await startEmulator({ enabled: true, audit: () => {} });
  const config: IssuerFixture = {
    namespace,
    port: 0,
    cookieKey: secret(),
    verifierSecret: secret(),
    approvals: [],
  };
  let current: Awaited<ReturnType<typeof launch>> | undefined;
  const persistence = firestoreIssuerAdapter({
    namespace,
    replayError: () => new Error('Replay'),
  });
  const root = admin.firestore().collection('privateOidcIssuers');
  try {
    for (const accountId of [uid, other]) {
      await seed(accountId);
      await admin.auth().updateUser(accountId, { emailVerified: true });
      const session = await token(accountId);
      await connection.requestConnection(session, [
        'dogs:read',
        'bookings:read',
      ]);
      const { page, context } = await open(browser, 'en', false);
      try {
        await login(page, 'en', accountId);
        const t = labels('en');
        await page.getByRole('link', { name: t('mcpConnectAgent') }).click();
        await page.getByRole('checkbox', { name: t('mcpReadDogs') }).check();
        await page.getByRole('checkbox', { name: t('mcpConsent') }).check();
        await page.getByRole('button', { name: t('mcpAllow') }).click();
        await expect(
          page.getByRole('heading', { name: t('mcpActive') }),
        ).toBeVisible();
        const consent = await fetch(
          'http://127.0.0.1:3300/api/user/mcp-connections',
          {
            headers: { Authorization: 'Bearer ' + session },
          },
        );
        expect(consent.ok).toBe(true);
        const [own] = (await consent.json()).filter(
          (entry: { state: string }) => entry.state === 'active',
        );
        expect(own.scopes).toEqual(['dogs:read']);
        config.approvals.push({
          accountId,
          clientId: accountId === uid ? 'hea-test-agent' : 'hea-other-agent',
          resource: accountId === uid ? '/mcp' : '/other-mcp',
          scope: own.scopes.join(' '),
          verifier: secret(),
        });
      } finally {
        await context.close();
      }
    }
    const [ownerApproval, otherApproval] = config.approvals;
    const spareVerifier = secret();
    config.approvals.push({
      ...ownerApproval,
      verifier: spareVerifier,
      reuseGrant: 0,
    });
    const resourceProbe = { ...ownerApproval, verifier: secret() };
    config.approvals.push(resourceProbe);
    current = await launch(config);
    const [ownerCode, otherCode, spareCode, resourceCode] = current.fixtures;
    config.port = Number(new URL(current.issuer).port);
    const { issuer, redirectUri } = current;
    const firstPid = current.child.pid;
    config.approvals = [];

    async function restart(target = config) {
      await stop(current!.child);
      current = await launch(target);
      expect(current.issuer).toBe(issuer);
    }
    const endpoint = (
      path: string,
      fields: Record<string, string>,
      authorization?: string,
    ) =>
      fetch(issuer + path, {
        method: 'POST',
        ...(authorization ? { headers: { Authorization: authorization } } : {}),
        body: new URLSearchParams(fields),
      });
    const exchange = (
      code: string,
      approval: typeof ownerApproval,
      overrides = {},
    ) =>
      endpoint('/token', {
        grant_type: 'authorization_code',
        client_id: approval.clientId,
        code,
        code_verifier: approval.verifier,
        redirect_uri: redirectUri,
        resource: issuer + approval.resource,
        ...overrides,
      }).then((response) => response.json());
    const introspect = async (bearer: string) =>
      endpoint(
        '/token/introspection',
        {
          token: bearer,
        },
        'Basic ' +
          Buffer.from('hea-verifier:' + config.verifierSecret).toString(
            'base64',
          ),
      ).then((response) => response.json());

    await restart();
    expect(current.child.pid).not.toBe(firstPid);
    expect(
      (
        await exchange(resourceCode.code, resourceProbe, {
          resource: issuer + '/other-mcp',
        })
      ).error,
    ).toBe('invalid_target');
    expect(
      (
        await exchange(ownerCode.code, ownerApproval, {
          client_id: otherApproval.clientId,
        })
      ).error,
    ).toBe('invalid_grant');
    const issued = await exchange(ownerCode.code, ownerApproval);
    const second = await exchange(otherCode.code, otherApproval);
    expect(typeof issued.access_token).toBe('string');
    expect(typeof second.access_token).toBe('string');
    expect(await introspect(issued.access_token)).toMatchObject({
      active: true,
      sub: uid,
      client_id: ownerApproval.clientId,
      aud: issuer + '/mcp',
      scope: 'dogs:read',
    });
    expect(await introspect(second.access_token)).toMatchObject({
      active: true,
      sub: other,
      client_id: otherApproval.clientId,
      aud: issuer + '/other-mcp',
      scope: 'dogs:read',
    });

    await restart({ ...config, namespace: foreignNamespace });
    expect((await introspect(issued.access_token)).active).toBe(false);
    // Advance the adapter clock while leaving the documents in Firestore.
    // The issuer still uses wall-clock time, so this exercises storage expiry.
    await restart({ ...config, elapsedMs: 301_000 });
    expect((await introspect(issued.access_token)).active).toBe(false);
    await restart();
    expect((await introspect(issued.access_token)).active).toBe(true);
    expect((await exchange(ownerCode.code, ownerApproval)).error).toBe(
      'invalid_grant',
    );
    expect((await introspect(issued.access_token)).active).toBe(false);
    expect(await persistence('Grant').find(ownerCode.grantId)).toBeUndefined();
    await expect(
      persistence('Grant').upsert(ownerCode.grantId, {}, 60),
    ).rejects.toThrow('Replay');
    expect(
      (
        await exchange(spareCode.code, {
          ...ownerApproval,
          verifier: spareVerifier,
        })
      ).error,
    ).toBe('invalid_grant');
    expect((await introspect(second.access_token)).active).toBe(true);
    expect(
      (
        await endpoint('/token/revocation', {
          token: second.access_token,
          client_id: otherApproval.clientId,
        })
      ).ok,
    ).toBe(true);
    await restart();
    expect((await introspect(second.access_token)).active).toBe(false);

    const replay = persistence('ReplayDetection');
    const attempts = await Promise.allSettled([
      replay.upsert('nonce', {}, 60),
      replay.upsert('nonce', {}, 60),
    ]);
    expect(attempts.map(({ status }) => status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    const code = persistence('AuthorizationCode');
    await code.upsert('race', {}, 60);
    const consumptions = await Promise.allSettled([
      code.consume('race'),
      code.consume('race'),
    ]);
    expect(consumptions.map(({ status }) => status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    await code.upsert('race', {}, 60);
    expect(typeof (await code.find('race'))?.consumed).toBe('number');

    const refresh = persistence('RefreshToken');
    const grant = persistence('Grant');
    const access = persistence('AccessToken');
    const grantId = 'refresh-race-family';
    await grant.upsert(grantId, {}, 60);
    await refresh.upsert('refresh-race', { grantId }, 60);
    await access.upsert('previous-access', { grantId }, 60);
    const rotations = await Promise.allSettled([
      refresh.consume('refresh-race'),
      refresh.consume('refresh-race'),
    ]);
    expect(rotations.map(({ status }) => status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(await grant.find(grantId)).toBeUndefined();
    expect(await access.find('previous-access')).toBeUndefined();
    await expect(
      refresh.upsert('late-rotation', { grantId }, 60),
    ).rejects.toThrow('Replay');

    let clock = Date.now();
    const controlled = firestoreIssuerAdapter({
      namespace,
      replayError: () => new Error('Replay'),
      now: () => clock,
    });
    await controlled('Session').upsert('session-key', { uid: 'uid-index' }, 2);
    expect(await controlled('Session').findByUid('uid-index')).toBeDefined();
    clock += 3_000;
    expect(await controlled('Session').findByUid('uid-index')).toBeUndefined();
    expect(await controlled('Session').find('session-key')).toBeUndefined();
    const documents = await root.doc(namespace).collection('records').get();
    expect(documents.docs.some((doc) => doc.get('uidKey'))).toBe(true);
    const storedPath = documents.docs[0].ref.path;
    const userToken = await token(uid);
    const direct =
      'http://127.0.0.1:8180/v1/projects/demo-hea-boarding/databases/(default)/documents/' +
      storedPath;
    for (const method of ['GET', 'PATCH'])
      expect(
        (
          await fetch(direct, {
            method,
            headers: {
              Authorization: 'Bearer ' + userToken,
              'Content-Type': 'application/json',
            },
            ...(method === 'PATCH'
              ? { body: JSON.stringify({ fields: {} }) }
              : {}),
          })
        ).status,
      ).toBe(403);
  } finally {
    if (current) await stop(current.child);
    await connection.close();
    await admin.firestore().recursiveDelete(root.doc(namespace));
    await admin.firestore().recursiveDelete(root.doc(foreignNamespace));
  }
});
