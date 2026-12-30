import { expect, test } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { startEmulator } from '../../scripts/mcp/emulator';
import { client } from '../../scripts/mcp/grants';
import { localMcpClient } from '../../src/lib/boarding/mcpConnections';
import admin from '../../src/lib/firebase/admin';
import { assertIsolated } from '../isolated';
import { capture, labels, login, open, seed, token } from './helpers';

assertIsolated();
const route = '/api/user/mcp-connections';
const auth = (identity: string) => ({ Authorization: 'Bearer ' + identity });

async function verified(uid: string) {
  await seed(uid);
  await admin.auth().updateUser(uid, { emailVerified: true });
  return token(uid);
}

async function status(resource: string, token: string) {
  const response = await fetch(resource, {
    method: 'POST',
    headers: {
      ...auth(token),
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: '{}',
  });
  await response.text();
  return response.status;
}

function sdkFor(resource: string, grant: string) {
  const sdk = new Client({ name: client, version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(resource), {
    requestInit: { headers: auth(grant) },
  });
  return { sdk, transport };
}

for (const [lang, mobile] of [
  ['he', true],
  ['en', false],
] as const) {
  test(
    'owner explicitly allows and revokes an independent MCP client · ' + lang,
    async ({ browser, request }) => {
      test.skip(
        process.env.HEA_LOCAL_MCP_CONNECTIONS !== '1',
        'Requires the dedicated MCP emulator run',
      );
      const uid = 'demo-mcp-connection-' + lang;
      const stranger = 'demo-mcp-connection-other-' + lang;
      const identity = await verified(uid);
      const other = await verified(stranger);
      const staff = await verified('demo-desk');
      const adapter = await startEmulator({ enabled: true, audit: () => {} });
      const { context, page } = await open(browser, lang, mobile);
      const t = labels(lang);
      const db = admin.firestore();
      const owner = db.collection('workspace').doc(uid);
      const otherOwner = db.collection('workspace').doc(stranger);
      try {
        await expect(
          adapter.requestConnection(staff, ['bookings:read']),
        ).rejects.toThrow('account_unavailable');
        const pending = await adapter.requestConnection(identity, [
          'bookings:read',
          'drafts:create',
          'bookings:discover',
          'handoffs:read',
          'dogs:profile:read',
        ]);
        const otherPending = await adapter.requestConnection(other, [
          'dogs:read',
        ]);
        const ref = owner.collection('localMcpConnections').doc(pending.id);
        const original = (await ref.get()).data();
        expect(original).toEqual({
          client: localMcpClient,
          state: 'pending',
          scopes: [
            'bookings:read',
            'drafts:create',
            'bookings:discover',
            'handoffs:read',
            'dogs:profile:read',
          ],
          expires: expect.any(Number),
        });
        expect(await status(adapter.resource, pending.token)).toBe(401);

        expect((await request.get(route)).status()).toBe(401);
        expect(
          (await request.get(route, { headers: auth(staff) })).status(),
        ).toBe(403);
        const isolated = await request.get(route, { headers: auth(other) });
        expect(await isolated.json()).toEqual([
          {
            id: otherPending.id,
            client: localMcpClient,
            state: 'pending',
            scopes: ['dogs:read'],
            expires: expect.any(Number),
          },
        ]);
        const change = (identity: string, data: unknown) =>
          request.patch(route + '/change', { headers: auth(identity), data });
        const approval = {
          action: 'allow',
          consent: true,
          id: pending.id,
          scopes: ['bookings:read'],
        };
        expect((await change(other, approval)).status()).toBe(404);
        expect(
          (await change(other, { action: 'revoke', id: pending.id })).status(),
        ).toBe(404);
        expect((await change(staff, approval)).status()).toBe(403);
        expect(
          (await change(identity, { ...approval, consent: false })).status(),
        ).toBe(400);
        expect(
          (await change(identity, { ...approval, scopes: [] })).status(),
        ).toBe(400);
        expect(
          (
            await change(identity, { ...approval, scopes: ['dogs:update'] })
          ).status(),
        ).toBe(403);
        expect(
          (
            await change(identity, { ...approval, scopes: ['bookings:submit'] })
          ).status(),
        ).toBe(400);
        expect((await ref.get()).data()).toEqual(original);

        await login(page, lang, uid);
        if (!mobile) await page.goto('/app');
        const connect = page.getByRole('link', { name: t('mcpConnectAgent') });
        await expect(connect).toHaveCount(1);
        await expect(connect).toBeInViewport();
        await capture(page, 'mcp-dashboard-cta-' + lang);
        await connect.click();
        await expect(
          page.getByRole('heading', { name: t('mcpGuide') }),
        ).toBeVisible();
        await expect(page.getByText(t('mcpGuideStart'))).toBeVisible();
        expect((await ref.get()).data()).toEqual(original);
        expect(await status(adapter.resource, pending.token)).toBe(401);
        await expect(
          page.getByRole('heading', { name: t('mcpConnections') }),
        ).toBeVisible();
        await expect(
          page.getByText(localMcpClient, { exact: true }),
        ).toHaveCount(1);
        await expect(
          page.getByRole('checkbox', { name: t('mcpReadDogs') }),
        ).toHaveCount(0);
        for (const scope of [
          'mcpDiscoverBookings',
          'mcpSuggestHandoffs',
          'mcpReadDogProfile',
        ] as const)
          await expect(
            page.getByRole('checkbox', { name: t(scope) }),
          ).not.toBeChecked();
        const allow = page.getByRole('button', { name: t('mcpAllow') });
        await expect(allow).toBeDisabled();
        const read = page.getByRole('checkbox', { name: t('mcpReadBookings') });
        await read.check();
        await expect(allow).toBeDisabled();
        const consent = page.getByRole('checkbox', { name: t('mcpConsent') });
        await consent.check();
        const write = page.getByRole('checkbox', { name: t('mcpCreateDraft') });
        await write.check();
        await expect(consent).not.toBeChecked();
        await write.uncheck();
        await consent.check();
        await capture(page, 'mcp-connection-' + lang + '-consent');
        await allow.click();
        await expect(
          page.getByRole('heading', { name: t('mcpActive') }),
        ).toBeVisible();
        expect((await ref.get()).data()).toEqual({
          ...original,
          state: 'active',
          scopes: ['bookings:read'],
        });
        const listed = await request.get(route, { headers: auth(identity) });
        expect(await listed.json()).toEqual([
          {
            id: pending.id,
            ...original,
            state: 'active',
            scopes: ['bookings:read'],
          },
        ]);
        expect(
          (
            await change(identity, { ...approval, scopes: ['drafts:create'] })
          ).status(),
        ).toBe(409);

        const { sdk, transport } = sdkFor(adapter.resource, pending.token);
        try {
          await sdk.connect(transport);
          expect((await sdk.listTools()).tools.map(({ name }) => name)).toEqual(
            ['booking_status'],
          );
          for (const name of [
            'create_booking_draft',
            'submit_booking',
            'acknowledge_agreement',
          ])
            expect((await sdk.callTool({ name, arguments: {} })).isError).toBe(
              true,
            );
          expect((await owner.collection('invitations').get()).empty).toBe(
            true,
          );
          await page.reload();
          await expect(
            page.getByRole('heading', { name: t('mcpActive') }),
          ).toBeVisible();
          await page.getByRole('button', { name: t('mcpRevoke') }).click();
          await expect(
            page.getByRole('heading', { name: t('mcpRevoked') }),
          ).toBeVisible();
          await expect(sdk.listTools()).rejects.toThrow();
          expect(await status(adapter.resource, pending.token)).toBe(401);
          expect((await change(identity, approval)).status()).toBe(409);
          expect((await owner.collection('invitations').get()).empty).toBe(
            true,
          );
          await capture(page, 'mcp-connection-' + lang + '-revoked');
        } finally {
          await sdk.close();
        }
      } finally {
        await context.close();
        await adapter.close();
        assertIsolated();
        await db.recursiveDelete(owner);
        await db.recursiveDelete(otherOwner);
      }
    },
  );
}

test('expired MCP requests cannot be approved and an expired grant loses access', async ({
  request,
}) => {
  test.skip(
    process.env.HEA_LOCAL_MCP_CONNECTIONS !== '1',
    'Requires the dedicated MCP emulator run',
  );
  const uid = 'demo-mcp-connection-expiry';
  const identity = await verified(uid);
  const db = admin.firestore();
  const owner = db.collection('workspace').doc(uid);
  let now = Date.now() - 6 * 60 * 1000;
  const adapter = await startEmulator({
    enabled: true,
    now: () => now,
    audit: () => {},
  });
  const approve = (id: string) =>
    request.patch(route + '/change', {
      headers: auth(identity),
      data: {
        id,
        action: 'allow',
        consent: true,
        scopes: ['dogs:read'],
      },
    });
  try {
    const expired = await adapter.requestConnection(identity, ['dogs:read']);
    expect((await approve(expired.id)).status()).toBe(409);
    expect(
      (await owner.collection('localMcpConnections').doc(expired.id).get()).get(
        'state',
      ),
    ).toBe('pending');
    const listing = await request.get(route, { headers: auth(identity) });
    expect(await listing.json()).toMatchObject([
      { id: expired.id, state: 'expired' },
    ]);
    now = Date.now();
    const current = await adapter.requestConnection(identity, ['dogs:read']);
    expect((await approve(current.id)).ok()).toBe(true);
    const { sdk, transport } = sdkFor(adapter.resource, current.token);
    try {
      await sdk.connect(transport);
      expect((await sdk.listTools()).tools.map(({ name }) => name)).toEqual([
        'list_my_dogs',
      ]);
      now += 5 * 60 * 1000;
      await expect(sdk.listTools()).rejects.toThrow();
      expect(await status(adapter.resource, current.token)).toBe(401);
      expect((await owner.collection('invitations').get()).empty).toBe(true);
    } finally {
      await sdk.close();
    }
  } finally {
    await adapter.close();
    await db.recursiveDelete(owner);
  }
});

test('dashboard connection entry respects the emulator flag and customer role', async ({
  browser,
  request,
}) => {
  const enabled = process.env.HEA_LOCAL_MCP_CONNECTIONS === '1';
  const t = labels('en');
  const { context, page } = await open(browser, 'en', false);
  try {
    await login(page, 'en', enabled ? 'demo-desk' : 'demo-mcp-dashboard-off');
    for (const route of ['/', '/app']) {
      await page.goto(route);
      await expect(
        page.getByRole('heading', { name: t('home') }),
      ).toBeVisible();
      await expect(
        page.getByRole('link', { name: t('mcpConnectAgent') }),
      ).toHaveCount(0);
    }
    if (enabled) {
      await page.goto('/app/settings/connections');
      await expect(
        page.getByRole('alert').filter({ hasText: t('forbidden') }),
      ).toBeVisible();
      await expect(
        page.getByRole('heading', { name: t('mcpGuide') }),
      ).toHaveCount(0);
    } else {
      for (const path of [
        '/app/settings/connect',
        '/app/settings/connections',
        '/api/user/mcp-connections',
      ]) {
        expect((await request.get(path)).status()).toBe(404);
      }
      expect(
        (await request.patch('/api/user/mcp-connections/change')).status(),
      ).toBe(404);
      expect(
        (await request.post('/api/user/mcp-connections/handoff')).status(),
      ).toBe(404);
    }
  } finally {
    await context.close();
  }
});
