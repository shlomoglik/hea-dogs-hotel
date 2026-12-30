import {
  test,
  expect,
  type APIRequestContext,
  type Page,
} from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { randomUUID } from 'node:crypto';
import admin from '../../src/lib/firebase/admin';
import { startEmulator } from '../../scripts/mcp/emulator';
import { client } from '../../scripts/mcp/grants';
import { assertIsolated } from '../isolated';
import { capture, labels, open, seed, token } from './helpers';

assertIsolated();
const auth = admin.auth();
const db = admin.firestore();
const handoffs = db.collection('localMcpHandoffs');
const endpoint = '/api/user/mcp-connections/handoff';
const idFrom = (url: string) => new URL(url).hash.slice(1);
type Lang = 'en' | 'he';

async function emailSignIn(
  page: Page,
  request: APIRequestContext,
  lang: Lang,
  email: string,
) {
  const t = labels(lang);
  const mailbox = async () => {
    const result = await request.get(
      'http://127.0.0.1:9099/emulator/v1/projects/demo-hea-boarding/oobCodes',
    );
    expect(result.ok()).toBe(true);
    return (await result.json()).oobCodes as {
      email: string;
      oobLink: string;
    }[];
  };
  const previous = new Set((await mailbox()).map((item) => item.oobLink));
  await page.getByLabel(t('email')).fill(email);
  await page
    .getByRole('button', { name: t('sendEmailLink'), exact: true })
    .click();
  await expect(page.getByText(t('emailLinkSent'))).toBeVisible();
  const delivery = (await mailbox()).find(
    (item) => item.email === email && !previous.has(item.oobLink),
  );
  if (!delivery || new URL(delivery.oobLink).origin !== 'http://127.0.0.1:9099')
    throw new Error('Expected the private synthetic Firebase mailbox action');
  await page.goto(delivery.oobLink);
  await page.getByLabel(t('email')).fill(email);
  const session = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/user' && response.ok(),
  );
  await page
    .getByRole('button', { name: t('confirmAction'), exact: true })
    .click();
  return (await (await session).request().allHeaders()).authorization;
}

function change(
  request: APIRequestContext,
  id: string,
  action: 'claim' | 'decline',
  authorization?: string,
) {
  return request.post(endpoint, {
    headers: authorization ? { authorization } : {},
    data: { id, action },
  });
}

async function deniedAtTransport(resource: string, grant: string) {
  const result = await fetch(resource, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + grant,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: '{}',
  });
  await result.text();
  expect(result.status).toBe(401);
}

for (const lang of ['he', 'en'] as const) {
  test(
    'agent hands off first-time registration, mailbox verification and consent · ' +
      lang,
    async ({ browser, request }) => {
      test.skip(
        process.env.HEA_LOCAL_MCP_CONNECTIONS !== '1',
        'Requires the dedicated MCP emulator run',
      );
      const address = 'demo-first-mcp-' + lang + '@example.test';
      const outsider = 'demo-handoff-outsider-' + lang;
      await seed(outsider);
      const unverified = 'Bearer ' + (await token(outsider));
      await auth.updateUser(outsider, { emailVerified: true });
      const wrong = 'Bearer ' + (await token(outsider));
      const t = labels(lang);
      const adapter = await startEmulator({ enabled: true, audit: () => {} });
      const { context, page } = await open(browser, lang, lang === 'he');
      let uid: string | undefined;
      try {
        await expect(auth.getUserByEmail(address)).rejects.toMatchObject({
          code: 'auth/user-not-found',
        });
        const offered = await adapter.startHandoff(address, [
          'dogs:create',
          'dogs:read',
          'drafts:create',
        ]);
        const id = idFrom(offered.url);
        expect(new URL(offered.url).origin).toBe('http://127.0.0.1:3300');
        expect(new URL(offered.url).search).toBe('');
        expect(offered.url).not.toContain(offered.token);
        await expect(auth.getUserByEmail(address)).rejects.toMatchObject({
          code: 'auth/user-not-found',
        });
        const ref = handoffs.doc(id);
        const original = (await ref.get()).data();
        expect(original).toMatchObject({
          uid: null,
          expectedUid: null,
          state: 'open',
        });
        await deniedAtTransport(adapter.resource, offered.token);
        expect((await change(request, id, 'claim')).status()).toBe(401);
        // The first token was minted before mailbox verification of the outsider.
        expect((await change(request, id, 'claim', unverified)).status()).toBe(
          403,
        );
        expect((await change(request, id, 'claim', wrong)).status()).toBe(404);
        expect((await change(request, id, 'decline', wrong)).status()).toBe(
          404,
        );
        expect((await ref.get()).data()).toEqual(original);

        await page.goto(offered.url);
        await expect(page.getByText(t('mcpVerifyHandoff'))).toBeVisible();
        await capture(page, 'mcp-handoff-' + lang + '-sign-in');
        const identity = await emailSignIn(page, request, lang, address);
        const account = await auth.getUserByEmail(address);
        uid = account.uid;
        expect(account.emailVerified).toBe(true);
        const owner = db.collection('workspace').doc(uid);
        expect((await owner.get()).exists).toBe(false);
        await expect(
          page.getByRole('heading', { name: t('mcpHandoff') }),
        ).toBeVisible();
        expect(new URL(page.url()).hash).toBe('');
        expect(
          (await owner.collection('localMcpConnections').get()).empty,
        ).toBe(true);
        await deniedAtTransport(adapter.resource, offered.token);

        await page.getByRole('button', { name: t('mcpReviewHandoff') }).click();
        await expect(
          page.getByRole('heading', { name: t('mcpPending') }),
        ).toBeVisible();
        expect((await ref.get()).data()).toMatchObject({
          uid,
          state: 'claimed',
        });
        expect((await change(request, id, 'claim', identity)).status()).toBe(
          409,
        );
        expect((await change(request, id, 'decline', identity)).status()).toBe(
          409,
        );
        expect((await owner.collection('localMcpConnections').get()).size).toBe(
          1,
        );
        await deniedAtTransport(adapter.resource, offered.token);

        await page.getByRole('checkbox', { name: t('mcpCreateDog') }).check();
        await page.getByRole('checkbox', { name: t('mcpReadDogs') }).check();
        await page.getByRole('checkbox', { name: t('mcpConsent') }).check();
        await capture(page, 'mcp-handoff-' + lang + '-consent');
        await page.getByRole('button', { name: t('mcpAllow') }).click();
        await expect(
          page.getByRole('heading', { name: t('mcpActive') }),
        ).toBeVisible();

        await page
          .getByRole('navigation')
          .getByRole('link', { name: t('profile') })
          .click();
        await page.getByLabel(t('ownerName')).fill('First-time fixture');
        await page.getByLabel(t('phone')).fill('0500000000');
        await page.getByLabel(t('identityNumber')).fill('000000007');
        await page
          .getByRole('button', { name: t('save'), exact: true })
          .click();
        await expect(page.getByText(t('saved'), { exact: true })).toBeVisible();
        expect((await owner.get()).data()).toMatchObject({
          email: address,
          revision: 1,
        });

        const sdk = new Client({ name: client, version: '1.0.0' });
        try {
          await sdk.connect(
            new StreamableHTTPClientTransport(new URL(adapter.resource), {
              requestInit: {
                headers: { Authorization: 'Bearer ' + offered.token },
              },
            }),
          );
          expect((await sdk.listTools()).tools.map(({ name }) => name)).toEqual(
            ['list_my_dogs', 'create_dog'],
          );
          const created = await sdk.callTool({
            name: 'create_dog',
            arguments: {
              dogName: 'Handoff Maple',
              dogGender: 'Female',
              dogBread: 'Mixed breed',
              breedSelection: { origin: 'catalog', id: 'mixed' },
              ageDeclaration: { kind: 'birth-date', date: '2021-02-01' },
              idempotencyKey: randomUUID(),
            },
          });
          expect(created.isError).toBe(false);
          expect((await owner.collection('dogs').get()).size).toBe(1);
          for (const tool of [
            'create_booking_draft',
            'submit_booking',
            'acknowledge_agreement',
          ])
            expect(
              (await sdk.callTool({ name: tool, arguments: {} })).isError,
            ).toBe(true);
          expect((await owner.collection('invitations').get()).empty).toBe(
            true,
          );
        } finally {
          await sdk.close();
        }

        await page
          .getByRole('navigation')
          .getByRole('link', { name: t('dogs') })
          .click();
        await expect(
          page.getByText('Handoff Maple', { exact: true }),
        ).toBeVisible();
        await capture(page, 'mcp-handoff-' + lang + '-owned-dog');

        const decline = await adapter.startHandoff(address, ['dogs:read']);
        expect(
          (await handoffs.doc(idFrom(decline.url)).get()).data(),
        ).toMatchObject({ expectedUid: uid, state: 'open' });
        await page.getByRole('button', { name: t('signout') }).click();
        await expect(
          page.getByRole('button', { name: t('signin'), exact: true }),
        ).toBeVisible();
        await page.goto(decline.url);
        const returned = await emailSignIn(page, request, lang, address);
        await expect(
          page.getByRole('heading', { name: t('mcpHandoff') }),
        ).toBeVisible();
        expect((await auth.getUserByEmail(address)).uid).toBe(uid);
        expect((await owner.get()).get('revision')).toBe(1);
        await page.getByRole('button', { name: t('mcpDecline') }).click();
        await expect(
          page.getByRole('heading', { name: t('home'), exact: true }),
        ).toBeVisible();
        expect(
          (
            await change(request, idFrom(decline.url), 'claim', returned)
          ).status(),
        ).toBe(409);
        expect((await owner.collection('localMcpConnections').get()).size).toBe(
          1,
        );
        await deniedAtTransport(adapter.resource, decline.token);
      } finally {
        await context.close();
        await adapter.close();
        if (uid) {
          await db.recursiveDelete(db.collection('workspace').doc(uid));
          await auth.deleteUser(uid);
        }
      }
    },
  );
}

test('expired handoffs and unverified intended accounts cannot stage a grant', async ({
  request,
}) => {
  test.skip(
    process.env.HEA_LOCAL_MCP_CONNECTIONS !== '1',
    'Requires the dedicated MCP emulator run',
  );
  const uid = 'demo-handoff-expiry';
  const { email } = await seed(uid);
  const unverified = 'Bearer ' + (await token(uid));
  const now = Date.now();
  let clock = now;
  const adapter = await startEmulator({
    enabled: true,
    now: () => clock,
    audit: () => {},
  });
  try {
    const unverifiedHandoff = await adapter.startHandoff(email, ['dogs:read']);
    const id = idFrom(unverifiedHandoff.url);
    expect((await change(request, id, 'claim', unverified)).status()).toBe(403);
    const records = db
      .collection('workspace')
      .doc(uid)
      .collection('localMcpConnections');
    expect((await records.get()).empty).toBe(true);
    await deniedAtTransport(adapter.resource, unverifiedHandoff.token);
    await auth.updateUser(uid, { emailVerified: true });
    const verified = 'Bearer ' + (await token(uid));
    // A separate session verified the mailbox. The original token still
    // carries email_verified=false and cannot manage the new connection.
    const stale = { authorization: unverified };
    const base = '/api/user/mcp-connections';
    const claim = await change(request, id, 'claim', unverified);
    const list = await request.get(base, { headers: stale });
    const approve = await request.patch(base + '/change', {
      headers: stale,
      data: { action: 'allow', id, scopes: ['dogs:read'], consent: true },
    });
    expect([claim.status(), list.status(), approve.status()]).toEqual([
      403, 403, 403,
    ]);
    expect((await records.get()).empty).toBe(true);
    await deniedAtTransport(adapter.resource, unverifiedHandoff.token);
    const attempts = await Promise.all([
      change(request, id, 'claim', verified),
      change(request, id, 'claim', verified),
    ]);
    expect(attempts.map((response) => response.status()).sort()).toEqual([
      200, 409,
    ]);
    expect((await records.get()).size).toBe(1);
    const pending = await records.doc(id).get();
    expect(pending.get('state')).toBe('pending');
    for (const data of [
      { action: 'allow', consent: true, scopes: ['dogs:read'], id },
      { action: 'revoke', id },
    ]) {
      const response = await request.patch(base + '/change', {
        headers: stale,
        data,
      });
      expect(response.status()).toBe(403);
    }
    expect((await records.doc(id).get()).data()).toEqual(pending.data());
    await deniedAtTransport(adapter.resource, unverifiedHandoff.token);
    clock = now - 6 * 60 * 1000;
    const expired = await adapter.startHandoff(email, ['dogs:read']);
    expect(
      (await change(request, idFrom(expired.url), 'claim', verified)).status(),
    ).toBe(409);
    expect((await records.doc(idFrom(expired.url)).get()).exists).toBe(false);
    await deniedAtTransport(adapter.resource, expired.token);
  } finally {
    await adapter.close();
    await auth.deleteUser(uid);
  }
});
