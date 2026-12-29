import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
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
    const loginProof = await bridge.open(loginPrompt, deadline());
    await expect(
      bridge.bind(ownerId, loginProof.handle, loginProof.csrf),
    ).rejects.toThrow();
    await bridge.bind(ownerToken, loginProof.handle, loginProof.csrf);
    await expect(
      bridge.consume(
        otherToken,
        loginPrompt,
        loginProof.handle,
        loginProof.csrf,
      ),
    ).rejects.toThrow();
    expect(
      await bridge.consume(
        ownerToken,
        loginPrompt,
        loginProof.handle,
        loginProof.csrf,
      ),
    ).toEqual({ uid: ownerId });
    await expect(
      bridge.consume(
        ownerToken,
        loginPrompt,
        loginProof.handle,
        loginProof.csrf,
      ),
    ).rejects.toThrow();

    const prompt = makeConsent();
    const consentProof = await bridge.open(prompt, deadline());
    await expect(
      bridge.open({ ...prompt, scopes: ['dogs:read'] }, deadline()),
    ).rejects.toThrow();
    await expect(
      bridge.open(
        { ...makeConsent(), redirect: policy.redirect + '/extra' },
        deadline(),
      ),
    ).rejects.toThrow();
    await expect(
      bridge.open(
        { ...makeConsent(), resource: policy.resource + '/extra' },
        deadline(),
      ),
    ).rejects.toThrow();
    await expect(
      bridge.open({ ...makeConsent(), scopes: ['dogs:create'] }, deadline()),
    ).rejects.toThrow();
    await expect(
      bridge.bind(otherToken, consentProof.handle, consentProof.csrf),
    ).rejects.toThrow();
    await expect(
      bridge.bind(ownerToken, consentProof.handle, loginProof.csrf),
    ).rejects.toThrow();
    const { connectionId } = await bridge.bind(
      ownerToken,
      consentProof.handle,
      consentProof.csrf,
    );
    expect(typeof connectionId).toBe('string');
    await expect(
      bridge.consume(
        ownerToken,
        prompt,
        consentProof.handle,
        consentProof.csrf,
      ),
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
      bridge.consume(
        ownerToken,
        makeConsent(),
        consentProof.handle,
        consentProof.csrf,
      ),
    ).rejects.toThrow();
    const results = await Promise.allSettled([
      bridge.consume(
        ownerToken,
        prompt,
        consentProof.handle,
        consentProof.csrf,
      ),
      bridge.consume(
        ownerToken,
        prompt,
        consentProof.handle,
        consentProof.csrf,
      ),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toEqual([
      {
        status: 'fulfilled',
        value: { uid: ownerId, scopes: ['dogs:read'], connectionId },
      },
    ]);

    const revokedPrompt = makeConsent();
    const revokedProof = await bridge.open(revokedPrompt, deadline());
    const revoked = await bridge.bind(
      ownerToken,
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
      await bridge.consume(
        ownerToken,
        revokedPrompt,
        revokedProof.handle,
        revokedProof.csrf,
      ),
    ).toEqual({ denied: true });
    await expect(
      bridge.consume(
        ownerToken,
        revokedPrompt,
        revokedProof.handle,
        revokedProof.csrf,
      ),
    ).rejects.toThrow();

    const cancelledPrompt = makeConsent();
    const cancelled = await bridge.open(cancelledPrompt, deadline());
    const pending = await bridge.bind(
      ownerToken,
      cancelled.handle,
      cancelled.csrf,
    );
    expect(
      await bridge.consume(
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
    const expired = await bridge.open(expiredPrompt, deadline());
    await bridge.bind(ownerToken, expired.handle, expired.csrf);
    clock += 60_001;
    await expect(
      bridge.consume(ownerToken, expiredPrompt, expired.handle, expired.csrf),
    ).rejects.toThrow();
  } finally {
    await context.close();
  }
});
