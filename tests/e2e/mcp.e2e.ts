import { createHash } from 'node:crypto';
import { test, expect, type APIRequestContext } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { startEmulator } from '../../scripts/mcp/emulator';
import { client, issuer, scopes } from '../../scripts/mcp/grants';
import type { IAudit } from '../../scripts/mcp/tools';
import { hotelDay, moveDay } from '../../src/lib/boarding/dates';
import admin from '../../src/lib/firebase/admin';
import { labels, open, login, token, seed, capture } from './helpers';
import { assertIsolated } from '../isolated';

assertIsolated();
const db = admin.firestore();
const agreement = db.doc('settings/agreements');
const owners = new Set<string>();
const clients = new Set<Client>();
let adapter: Awaited<ReturnType<typeof startEmulator>>;
let log: IAudit[];
let now: number;

test.beforeEach(async () => {
  log = [];
  now = Date.now();
  adapter = await startEmulator({
    enabled: true,
    audit: (item) => log.push(item),
    now: () => now,
  });
});
test.afterEach(async () => {
  for (const sdk of clients) await sdk.close();
  clients.clear();
  await adapter?.close();
  assertIsolated();
  for (const uid of owners)
    await db.recursiveDelete(db.collection('workspace').doc(uid));
  owners.clear();
});

async function verified(uid: string) {
  await seed(uid);
  await admin.auth().updateUser(uid, { emailVerified: true });
  return token(uid);
}

const options = () => ({
  consent: true,
  issuer,
  clientId: client,
  resource: adapter.resource,
  scopes,
});
async function connect(grant: string) {
  const sdk = new Client({ name: client, version: '1.0.0' });
  clients.add(sdk);
  const transport = new StreamableHTTPClientTransport(
    new URL(adapter.resource),
    {
      requestInit: { headers: { Authorization: 'Bearer ' + grant } },
    },
  );
  await sdk.connect(transport);
  expect(transport.protocolVersion).toBe('2025-11-25');
  return {
    names: async () => (await sdk.listTools()).tools.map((tool) => tool.name),
    call: async (
      name: string,
      input: Record<string, unknown> = {},
      error = false,
    ) => {
      const response = await sdk.callTool({ name, arguments: input });
      expect(response.isError).toBe(error);
      const [{ text }] = response.content as { text: string }[];
      return JSON.parse(text);
    },
  };
}
async function httpStatus(grant?: string, origin?: string, body = '{}') {
  const response = await fetch(adapter.resource, {
    method: 'POST',
    headers: {
      ...(grant ? { Authorization: 'Bearer ' + grant } : {}),
      ...(origin ? { Origin: origin } : {}),
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body,
  });
  await response.text();
  return response.status;
}

test('MCP is opt-in and rejects unverified accounts, cross-resource grants, revoked and expired access', async ({
  request,
}) => {
  await expect(startEmulator()).rejects.toThrow('adapter_disabled');
  const local = process.env.FIRESTORE_EMULATOR_HOST;
  try {
    delete process.env.FIRESTORE_EMULATOR_HOST;
    await expect(startEmulator({ enabled: true })).rejects.toThrow(
      'both local emulators',
    );
  } finally {
    process.env.FIRESTORE_EMULATOR_HOST = local;
  }
  expect((await request.get('/api/mcp')).status()).toBe(404);
  const uid = 'demo-mcp-auth';
  await expect(adapter.authorize(await token(uid), options())).rejects.toThrow(
    'account_unavailable',
  );
  await expect(
    adapter.authorize(await verified('demo-desk'), options()),
  ).rejects.toThrow('account_unavailable');
  const identity = await verified(uid);
  for (const extra of [
    { consent: false },
    { clientId: 'other' },
    { issuer: 'other' },
    { resource: adapter.resource + '/other' },
    { scopes: ['all'] },
    { uid: 'demo-other' },
  ]) {
    await expect(
      adapter.authorize(identity, { ...options(), ...extra }),
    ).rejects.toThrow('invalid_link');
  }
  expect(await httpStatus()).toBe(401);
  expect(await httpStatus(identity)).toBe(401);
  expect(await httpStatus('x'.repeat(43))).toBe(401);
  const grant = await adapter.authorize(identity, {
    ...options(),
    scopes: ['bookings:read'],
  });
  expect(await httpStatus(grant, 'https://untrusted.invalid')).toBe(403);
  expect(await httpStatus(grant, undefined, ' '.repeat(65537))).toBe(413);
  expect((await fetch(adapter.resource)).status).toBe(405);
  const reader = await connect(grant);
  expect(await reader.names()).toEqual(['booking_status']);
  expect(await reader.call('booking_status', { id: 'absent' }, true)).toEqual({
    error: 'notFound',
  });
  expect(await reader.call('list_my_dogs', {}, true)).toEqual({
    error: 'forbidden',
  });
  expect(await reader.call('create_booking_draft', {}, true)).toEqual({
    error: 'forbidden',
  });
  expect(await reader.call('submit_booking', {}, true)).toEqual({
    error: 'forbidden',
  });
  adapter.revoke(grant);
  expect(await httpStatus(grant)).toBe(401);
  const fresh = await adapter.authorize(identity, options());
  now += 5 * 60 * 1000;
  expect(await httpStatus(fresh)).toBe(401);
  const last = await adapter.authorize(identity, options());
  await admin.auth().updateUser(uid, { disabled: true });
  expect(await httpStatus(last)).toBe(401);
  expect(
    log.some((event) => event.outcome === 'denied' && event.actor === null),
  ).toBe(true);
  expect(
    [last, grant, identity, 'submit_booking'].some((value) =>
      JSON.stringify(log).includes(value),
    ),
  ).toBe(false);
});

async function fixture(request: APIRequestContext, variant: string) {
  const uid = 'demo-mcp-' + variant;
  owners.add(uid);
  const identity = await verified(uid);
  const headers = { Authorization: 'Bearer ' + identity };
  const profile = {
    ownerName: 'Fixture Owner',
    phone: '0500000000',
    identityNumber: '000000009',
    revision: 0,
  };
  const dogName = 'Maple ' + variant;
  expect(
    (await request.patch('/api/user/update', { headers, data: profile })).ok(),
  ).toBeTruthy();
  const dogs = await request.post('/api/dogs/create', {
    headers,
    data: [
      {
        dogName,
        dogAge: '4',
        dogGender: 'Female',
        dogBread: 'Mixed',
        care: 'Private care',
      },
    ],
  });
  expect(dogs.ok()).toBeTruthy();
  const { ids } = await dogs.json();
  const grant = await adapter.authorize(identity, options());
  const sdk = await connect(grant);
  const input = {
    dogIds: ids,
    startDate: moveDay(hotelDay(), 12),
    endDate: moveDay(hotelDay(), 14),
    notes: 'Two leads · שתי רצועות',
    idempotencyKey: 'synthetic-retry',
  };
  return { uid, sdk, grant, input, identity, dogName, profile };
}
test('MCP tools share ownership, date checks and atomic draft retries across independent accounts', async ({
  request,
}) => {
  const a = await fixture(request, 'left');
  const b = await fixture(request, 'right');
  const create = 'create_booking_draft';
  const noProfile = await connect(
    await adapter.authorize(await verified('demo-mcp-empty'), options()),
  );
  expect(await noProfile.call(create, a.input, true)).toEqual({
    error: 'invalid',
  });
  expect(await a.sdk.names()).toEqual([
    'booking_status',
    'list_my_dogs',
    create,
  ]);
  for (const { sdk, input, dogName } of [a, b]) {
    expect(await sdk.call('list_my_dogs')).toEqual({
      dogs: [{ id: input.dogIds[0], dogName }],
    });
  }
  for (const extra of [
    { status: 'send_for_confirmation' },
    { ownerId: b.uid },
    { acknowledgement: { locale: 'he' } },
    { identityNumber: '001' },
    { email: 'demo@example.test' },
    { dogIds: [] },
  ]) {
    expect(await a.sdk.call(create, { ...a.input, ...extra }, true)).toEqual({
      error: 'invalid',
    });
  }
  expect(
    await a.sdk.call(create, { ...a.input, endDate: hotelDay() }, true),
  ).toEqual({ error: 'reversedDates' });
  expect(
    await a.sdk.call(create, { ...a.input, dogIds: b.input.dogIds }, true),
  ).toEqual({ error: 'invalidDog' });
  const owner = db.doc('workspace/' + a.uid);
  expect((await owner.collection('invitations').get()).empty).toBe(true);
  expect((await owner.collection('draftRequests').get()).empty).toBe(true);
  const [first, retry] = await Promise.all([
    a.sdk.call(create, a.input),
    a.sdk.call(create, a.input),
  ]);
  expect(first).toEqual({
    id: expect.any(String),
    url: 'http://127.0.0.1:3300/app/invitations/' + first.id,
  });
  expect(retry).toEqual(first);
  const writer = await connect(
    await adapter.authorize(a.identity, {
      ...options(),
      scopes: ['drafts:create'],
    }),
  );
  expect(await writer.names()).toEqual([create]);
  expect(await writer.call(create, a.input)).toEqual(first);
  expect(await writer.call('booking_status', { id: first.id }, true)).toEqual({
    error: 'forbidden',
  });
  expect(
    await a.sdk.call(create, { ...a.input, notes: 'Different intent' }, true),
  ).toEqual({ error: 'conflict' });
  expect(await a.sdk.call('booking_status', { id: first.id })).toEqual({
    ...first,
    status: 'draft',
    revision: 1,
  });
  expect(await b.sdk.call('booking_status', { id: first.id }, true)).toEqual({
    error: 'notFound',
  });
  expect(await b.sdk.call('list_my_dogs', { uid: a.uid }, true)).toEqual({
    error: 'invalid',
  });
  expect((await b.sdk.call(create, b.input)).id).not.toBe(first.id);
  const rows = await owner.collection('invitations').get();
  expect(rows.size).toBe(1);
  expect(rows.docs[0].data()).toMatchObject({
    ownerId: a.uid,
    status: 'draft',
    phone: a.profile.phone,
    notes: a.input.notes,
    identityNumber: a.profile.identityNumber,
  });
  expect(rows.docs[0].get('acknowledgement')).toBeUndefined();
  const receipts = await owner.collection('draftRequests').get();
  expect(receipts.size).toBe(1);
  expect(receipts.docs[0].data()).toEqual({
    bookingId: first.id,
    fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  const receiptUrl =
    'http://127.0.0.1:8180/v1/projects/demo-hea-boarding/databases/(default)/documents/' +
    receipts.docs[0].ref.path;
  for (const identity of [a.identity, b.identity]) {
    for (const method of ['GET', 'DELETE']) {
      const result = await request.fetch(receiptUrl, {
        method,
        headers: { Authorization: 'Bearer ' + identity },
      });
      expect(result.status()).toBe(403);
    }
  }
  const staff = await request.get('/api/admin/invitations', {
    headers: { Authorization: 'Bearer ' + (await token('demo-desk')) },
  });
  expect(staff.ok()).toBeTruthy();
  expect(JSON.stringify(await staff.json()).includes(first.id)).toBe(false);
  const written = log.filter(
    (e) =>
      e.actor === a.uid && e.target === first.id && e.outcome === 'created',
  );
  expect(written).toEqual([
    {
      at: expect.any(String),
      actor: a.uid,
      client,
      action: create,
      target: first.id,
      revision: 1,
      outcome: 'created',
    },
  ]);
  expect(
    log.filter((e) => e.actor === a.uid && e.outcome === 'replayed'),
  ).toHaveLength(2);
  expect(
    [
      a.identity,
      a.grant,
      a.dogName,
      a.input.notes,
      a.profile.phone,
      a.profile.identityNumber,
      a.input.idempotencyKey,
      'Private care',
    ].some((item) => JSON.stringify(log).includes(item)),
  ).toBe(false);
});

for (const lang of ['he', 'en'] as const) {
  for (const mobile of [true, false]) {
    const variant = lang + '-' + (mobile ? 'mobile' : 'desktop');
    test(
      'MCP draft opens in HEA and only the signed-in customer can acknowledge in ' +
        variant,
      async ({ browser, request }) => {
        const { sdk, uid, input, dogName } = await fixture(request, variant);
        const text = lang === 'he' ? 'בדיקה בלבד' : 'Synthetic test only';
        const version = 'test-' + lang;
        const pin = {
          version,
          digest: createHash('sha256').update(text).digest('hex'),
        };
        const copy = agreement.collection(lang).doc(version);
        const { context, page, failures } = await open(browser, lang, mobile);
        const t = labels(lang);
        try {
          await copy.create({
            text,
            approved: true,
            approvedAt: new Date().toISOString(),
          });
          await agreement.create({ required: true, active: { [lang]: pin } });
          const draft = await sdk.call('create_booking_draft', input);
          await login(page, lang, uid);
          await page
            .getByRole('navigation')
            .getByRole('link', { name: t('bookings') })
            .click();
          const link = page.getByRole('link', { name: new RegExp(dogName) });
          await expect(link).toHaveCount(1);
          await expect(link).toHaveAttribute(
            'href',
            new URL(draft.url).pathname,
          );
          await link.click();
          await expect(page).toHaveURL(draft.url);
          await page.goto(draft.url);
          await expect(page.getByText(input.notes)).toBeVisible();
          await expect(
            page.getByRole('button', { name: t('viewCopy') }),
          ).toHaveCount(0);
          await capture(page, variant + '-assisted-draft');
          await page.getByRole('button', { name: t('edit') }).click();
          await expect(page.locator('.agreementText')).toHaveText(text);
          await expect(page.getByLabel(t('notes'))).toHaveValue(input.notes);
          const ack = page.getByRole('checkbox', {
            name: new RegExp(t('acknowledge')),
          });
          await expect(ack).not.toBeChecked();
          const submit = page.getByRole('button', {
            name: t('submit'),
            exact: true,
          });
          await submit.click();
          await expect(page.getByText(t('agreementRequired'))).toBeVisible();
          const doc = db.doc('workspace/' + uid + '/invitations/' + draft.id);
          expect((await doc.get()).get('acknowledgement')).toBeUndefined();
          await ack.check();
          await submit.click();
          await expect(page.getByText(t('waiting'))).toBeVisible();
          const submitted = (await doc.get()).data();
          expect(submitted).toMatchObject({
            ownerId: uid,
            acknowledgement: { locale: lang, ...pin },
            revision: 2,
            status: 'send_for_confirmation',
          });
          expect(await sdk.call('create_booking_draft', input)).toEqual(draft);
          expect((await doc.get()).data()).toEqual(submitted);
          expect(await sdk.call('booking_status', { id: draft.id })).toEqual({
            ...draft,
            revision: 2,
            status: 'send_for_confirmation',
          });
          expect(failures).toEqual([]);
        } finally {
          await context.close();
          await agreement.delete();
          await copy.delete();
        }
      },
    );
  }
}
