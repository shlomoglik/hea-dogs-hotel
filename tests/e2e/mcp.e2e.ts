import { createHash, randomUUID } from 'node:crypto';
import { test, expect, type APIRequestContext } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { startEmulator } from '../../scripts/mcp/emulator';
import { client, issuer, scopes } from '../../scripts/mcp/grants';
import type { IAudit } from '../../scripts/mcp/tools';
import { shiftMonth } from '../../src/lib/boarding/calendar';
import { hotelDay, moveDay } from '../../src/lib/boarding/dates';
import { customerSignal, reviewSignal } from '../../src/lib/boarding/signals';
import admin from '../../src/lib/firebase/admin';
import {
  labels,
  open,
  login,
  token,
  seed,
  capture,
  selectMixedBreed,
  enterDogAge,
} from './helpers';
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

const options = (
  permissions: (typeof scopes)[number][] = [
    'bookings:read',
    'dogs:read',
    'drafts:create',
  ],
) => ({
  consent: true,
  issuer,
  clientId: client,
  resource: adapter.resource,
  scopes: permissions,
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
  // A settings-only delegate still has a customer workspace, but cannot
  // continue an existing assistant session or start a new one.
  const manager = await token('demo-manager');
  const setAccess = (revision: number, capabilities: string[]) =>
    request.post('/api/admin/access/change', {
      headers: { Authorization: 'Bearer ' + manager },
      data: { uid, revision, capabilities },
    });
  expect((await setAccess(0, ['termsRead'])).status()).toBe(200);
  expect(await httpStatus(grant)).toBe(401);
  await expect(adapter.authorize(identity, options())).rejects.toThrow(
    'account_unavailable',
  );
  expect((await setAccess(1, ['deskRead'])).status()).toBe(200);
  expect(await httpStatus(grant)).toBe(401);
  adapter.revoke(grant);
  expect((await setAccess(2, [])).status()).toBe(200);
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
        const { sdk, uid, input, dogName, identity } = await fixture(
          request,
          variant,
        );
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
          const editor = await connect(
            await adapter.authorize(identity, options(['drafts:update'])),
          );
          const edit = {
            id: draft.id,
            revision: 1,
            idempotencyKey: 'browser-edit',
            changes: {
              notes: lang === 'he' ? 'טיוטה מעודכנת' : 'Updated draft',
            },
          };
          const updated = await editor.call('update_booking_draft', edit);
          expect(updated).toEqual({ ...draft, revision: 2 });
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
          await page.goto(updated.url);
          await expect(page.getByText(edit.changes.notes)).toBeVisible();
          await expect(
            page.getByRole('button', { name: t('viewCopy') }),
          ).toHaveCount(0);
          await capture(page, variant + '-assisted-draft');
          await page.getByRole('button', { name: t('edit') }).click();
          await expect(page.locator('.agreementText')).toHaveText(text);
          await expect(page.getByLabel(t('notes'))).toHaveValue(
            edit.changes.notes,
          );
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
            revision: 3,
            status: 'send_for_confirmation',
          });
          expect(await sdk.call('create_booking_draft', input)).toEqual(draft);
          expect((await doc.get()).data()).toEqual(submitted);
          expect(await sdk.call('booking_status', { id: draft.id })).toEqual({
            ...draft,
            revision: 3,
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

const createDog = 'create_dog';
const updateDog = 'update_dog';

test('MCP dog writes require separate grants and reject unowned, stale or invalid changes', async ({
  request,
}) => {
  const {
    uid,
    sdk: draftClient,
    identity,
  } = await fixture(request, 'dog-auth');
  const other = await fixture(request, 'dog-other');
  const createGrant = await adapter.authorize(
    identity,
    options(['dogs:create']),
  );
  const creator = await connect(createGrant);
  const updateGrant = await adapter.authorize(
    identity,
    options(['dogs:update']),
  );
  const editor = await connect(updateGrant);
  expect(await creator.names()).toEqual([createDog]);
  expect(await editor.names()).toEqual([updateDog]);
  for (const sdk of [draftClient, editor])
    expect(await sdk.call(createDog, {}, true)).toEqual({ error: 'forbidden' });
  for (const sdk of [draftClient, creator])
    expect(await sdk.call(updateDog, {}, true)).toEqual({ error: 'forbidden' });
  expect(await creator.call('list_my_dogs', {}, true)).toEqual({
    error: 'forbidden',
  });

  const input = {
    idempotencyKey: randomUUID(),
    dogName: 'Demo Puppy',
    dogBread: 'Mixed breed',
    breedSelection: { origin: 'catalog', id: 'mixed' },
    dogGender: 'Female',
    ageDeclaration: { kind: 'reported', years: 0, months: 4 },
  };
  for (const extra of [
    { uid: other.uid },
    { photo: 'fixture' },
    { care: 'unsupported field' },
    { idempotencyKey: 'not-a-uuid' },
    { breedSelection: { origin: 'catalog', id: 'unknown' } },
    { breedSelection: { origin: 'manual' }, dogBread: '1234' },
    { ageDeclaration: { kind: 'birth-date', date: '9999-01-01' } },
    { ageDeclaration: { ...input.ageDeclaration, asOf: '2024-02-29' } },
  ]) {
    expect(await creator.call(createDog, { ...input, ...extra }, true)).toEqual(
      {
        error: 'invalid',
      },
    );
  }
  const intent = {
    dogId: other.input.dogIds[0],
    revision: 1,
    dogName: 'Unauthorised change',
    idempotencyKey: randomUUID(),
  };
  expect(await editor.call(updateDog, intent, true)).toEqual({
    error: 'invalidDog',
  });
  const own = {
    ...intent,
    dogId: (await draftClient.call('list_my_dogs')).dogs[0].id,
  };
  expect(await editor.call(updateDog, { ...own, revision: 0 }, true)).toEqual({
    error: 'conflict',
  });
  for (const extra of [
    { dogBread: 'Missing breed origin' },
    { breedSelection: { origin: 'manual' } },
    { ageEvidence: { kind: 'reported' } },
    { dogAge: '4' },
    { dogName: undefined },
  ]) {
    expect(await editor.call(updateDog, { ...own, ...extra }, true)).toEqual({
      error: 'invalid',
    });
  }
  const write = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: createDog, arguments: input },
  });
  expect(await httpStatus(undefined, undefined, write)).toBe(401);
  expect(await httpStatus('x'.repeat(43), undefined, write)).toBe(401);
  now += 5 * 60 * 1000;
  expect(await httpStatus(createGrant, undefined, write)).toBe(401);
  expect(
    await httpStatus(
      updateGrant,
      undefined,
      JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: updateDog, arguments: own },
      }),
    ),
  ).toBe(401);
  expect(
    (
      await db
        .doc('workspace/' + uid)
        .collection('dogs')
        .get()
    ).size,
  ).toBe(1);
  expect(
    (
      await db
        .doc('workspace/' + uid)
        .collection('dogSaveReceipts')
        .get()
    ).empty,
  ).toBe(true);
  expect(
    log.every(
      (entry) => entry.target !== own.dogId && entry.target !== intent.dogId,
    ),
  ).toBe(true);

  // Model an older server-recorded anchor on a pre-existing dog. A name-only
  // edit must preserve it, even though a fresh declaration would use today.
  const olderAge = {
    kind: 'reported',
    version: 1,
    asOf: moveDay(hotelDay(), -40),
    years: 3,
    months: 0,
  };
  const legacy = db.doc('workspace/' + uid + '/dogs/' + own.dogId);
  await legacy.update({ ageEvidence: olderAge, dogBread: '  Legacy Type  ' });
  const freshEditor = await connect(
    await adapter.authorize(identity, options(['dogs:update'])),
  );
  expect(
    await freshEditor.call(updateDog, {
      ...own,
      dogName: 'Still the same dog',
    }),
  ).toEqual({ id: own.dogId, revision: 2 });
  expect((await legacy.get()).data()).toMatchObject({
    dogBread: '  Legacy Type  ',
    ageEvidence: olderAge,
    care: 'Private care',
    revision: 2,
  });
  const newAge = { kind: 'birth-month', month: '2024-02' };
  const ageEdit = {
    dogId: own.dogId,
    revision: 2,
    idempotencyKey: randomUUID(),
    ageDeclaration: newAge,
  };
  const updated = await freshEditor.call(updateDog, ageEdit);
  expect(updated).toEqual({ id: own.dogId, revision: 3 });
  expect(await freshEditor.call(updateDog, ageEdit)).toEqual(updated);
  expect((await legacy.get()).data()).toMatchObject({
    dogBread: '  Legacy Type  ',
    ageEvidence: { ...newAge, version: 1 },
    revision: 3,
  });
});

for (const lang of ['he', 'en'] as const) {
  test(
    'MCP dog changes reopen in HEA without duplicate writes · ' + lang,
    async ({ browser, request }) => {
      const uid = 'demo-mcp-dog-' + lang;
      owners.add(uid);
      const identity = await verified(uid);
      const grant = await adapter.authorize(
        identity,
        options(['dogs:create', 'dogs:update', 'dogs:profile:read']),
      );
      const sdk = await connect(grant);
      const t = labels(lang);
      const input = {
        idempotencyKey: randomUUID(),
        dogName: 'Demo Puppy',
        dogBread: lang === 'he' ? 'מעורב' : 'Mixed breed',
        breedSelection: { origin: 'catalog', id: 'mixed' },
        dogGender: 'Female',
        ageDeclaration: { kind: 'reported', years: 0, months: 4 },
      };
      const [created, replay] = await Promise.all([
        sdk.call(createDog, input),
        sdk.call(createDog, input),
      ]);
      expect(created).toEqual({ id: expect.any(String), revision: 1 });
      expect(replay).toEqual(created);
      expect(
        await sdk.call(createDog, { ...input, dogName: 'Changed' }, true),
      ).toEqual({
        error: 'conflict',
      });

      const fromMcp = await sdk.call('get_my_dog_profile', {
        dogId: created.id,
      });
      expect(fromMcp).toEqual({
        id: created.id,
        revision: 1,
        dogName: input.dogName,
        dogBread: input.dogBread,
        dogGender: input.dogGender,
        breedSelection: input.breedSelection,
        ageEvidence: { ...input.ageDeclaration, version: 1, asOf: hotelDay() },
        url: 'http://127.0.0.1:3300/app/dogs/' + created.id,
      });
      const headers = { Authorization: 'Bearer ' + identity };
      const list = async () => {
        const result = await request.get('/api/dogs', { headers });
        expect(result.ok()).toBe(true);
        const [dog, ...others] = await result.json();
        expect(others).toEqual([]);
        return dog;
      };
      const initial = await list();
      expect(initial).toMatchObject({
        id: created.id,
        dogName: input.dogName,
        breedSelection: input.breedSelection,
        revision: 1,
        ageEvidence: { ...input.ageDeclaration, version: 1, asOf: hotelDay() },
      });

      const { context, page, failures } = await open(
        browser,
        lang,
        lang === 'he',
      );
      const breed =
        lang === 'he' ? 'טיפוס אחו סינתטי' : 'Synthetic Meadow Type';
      const suggestion = createHash('sha256')
        .update(breed.toLowerCase())
        .digest('hex');
      try {
        await login(page, lang, uid);
        await page
          .getByRole('navigation')
          .getByRole('link', { name: t('dogs') })
          .click();
        await page.getByRole('link', { name: /Demo Puppy/ }).click();
        await expect(page.getByLabel(t('dogName'))).toHaveValue(input.dogName);
        await expect(
          page.getByRole('button', { name: t('dogAge') + ':' }),
        ).toContainText('4');
        const target = {
          dogId: created.id,
          revision: fromMcp.revision,
          idempotencyKey: randomUUID(),
          dogName: 'Demo Meadow',
          dogBread: breed,
          breedSelection: { origin: 'manual' },
        };
        const [changed, repeated] = await Promise.all([
          sdk.call(updateDog, target),
          sdk.call(updateDog, target),
        ]);
        expect(changed).toEqual({ id: created.id, revision: 2 });
        expect(repeated).toEqual(changed);
        expect(
          await sdk.call(updateDog, { ...target, dogName: 'Different' }, true),
        ).toEqual({
          error: 'conflict',
        });
        expect(await list()).toMatchObject({
          revision: 2,
          dogName: target.dogName,
          dogBread: breed,
          breedSelection: target.breedSelection,
          ageEvidence: initial.ageEvidence,
        });
        expect(
          (await db.doc('breedSuggestions/' + suggestion).get()).data(),
        ).toEqual({
          name: breed.toLowerCase(),
          count: 1,
          status: 'pending',
        });
        await page.reload();
        await expect(page.getByLabel(t('dogName'))).toHaveValue(target.dogName);
        await expect(
          page.getByRole('button', { name: t('dogBread') + ' ' + breed }),
        ).toContainText(breed);
        await expect(
          page.getByRole('button', { name: t('dogAge') + ':' }),
        ).toContainText('4');
        await capture(page, lang + '-mcp-dog-profile', true);

        await page.getByLabel(t('dogName')).fill('Demo Meadow HEA');
        const saved = page.waitForResponse('**/api/dogs/update');
        await page
          .getByRole('button', { name: t('save'), exact: true })
          .click();
        expect((await saved).ok()).toBe(true);
        await expect(
          page.getByRole('link', { name: /Demo Meadow HEA/ }),
        ).toBeVisible();
        expect(await sdk.call(updateDog, target)).toEqual(changed);
        expect(await sdk.call(createDog, input)).toEqual(created);
        expect(await list()).toMatchObject({
          revision: 3,
          dogName: 'Demo Meadow HEA',
          dogBread: breed,
          ageEvidence: initial.ageEvidence,
        });

        const dogLog = log.filter(
          (event) => event.action === createDog || event.action === updateDog,
        );
        expect(dogLog.map((event) => event.outcome).sort()).toEqual([
          'conflict',
          'conflict',
          'created',
          'replayed',
          'replayed',
          'replayed',
          'replayed',
          'updated',
        ]);
        expect(
          dogLog.every(
            (event) =>
              event.actor === uid &&
              event.client === client &&
              event.target === null &&
              event.revision === null,
          ),
        ).toBe(true);
        const entries = JSON.stringify(dogLog);
        for (const secret of [
          grant,
          identity,
          created.id,
          input.dogName,
          breed,
          target.idempotencyKey,
        ])
          expect(entries).not.toContain(secret);
        expect(failures).toEqual([]);
      } finally {
        await context.close();
        await db.doc('breedSuggestions/' + suggestion).delete();
      }
    },
  );
}

test('a scoped MCP patch edits only an owned draft and shares the form revision check', async ({
  request,
}) => {
  const a = await fixture(request, 'edit-left');
  const b = await fixture(request, 'edit-right');
  const { id, url } = await a.sdk.call('create_booking_draft', {
    ...a.input,
    sHour: '10:30',
    eHour: '11:45',
  });
  const headers = { Authorization: 'Bearer ' + a.identity };
  const owner = db.doc('workspace/' + a.uid);
  const ref = owner.collection('invitations').doc(id);
  const initial = (await ref.get()).data()!;
  const customerMarker = db.doc(customerSignal(a.uid));
  const staffMarker = db.doc(reviewSignal);
  const originalCustomer = (await customerMarker.get()).data();
  const originalStaff = (await staffMarker.get()).data();
  const job = db
    .collection('managerNotificationJobs')
    .doc(createHash('sha256').update(ref.path).digest('hex'));
  const tool = 'update_booking_draft';
  const grant = await adapter.authorize(a.identity, options(['drafts:update']));
  const editor = await connect(grant);
  const other = await connect(
    await adapter.authorize(b.identity, options(['drafts:update'])),
  );
  expect(await editor.names()).toEqual([tool]);
  const intent = {
    id,
    revision: 1,
    idempotencyKey: 'patch-intent-1',
    changes: { notes: 'Updated local draft note' },
  };
  expect(await a.sdk.call(tool, intent, true)).toEqual({ error: 'forbidden' });
  expect(await other.call(tool, intent, true)).toEqual({ error: 'notFound' });
  expect(await editor.call('booking_status', { id }, true)).toEqual({
    error: 'forbidden',
  });
  for (const changes of [
    {},
    { status: 'confirmed' },
    { status: 'send_for_confirmation' },
    { status: 'cancelled' },
    { ownerId: b.uid },
    { ownerName: 'Not allowed' },
    { acknowledgement: { locale: 'en' } },
  ])
    expect(await editor.call(tool, { ...intent, changes }, true)).toEqual({
      error: 'invalid',
    });
  for (const [changes, error] of [
    [{ endDate: hotelDay() }, 'reversedDates'],
    [{ sHour: '25:00' }, 'invalidTime'],
    [{ dogIds: b.input.dogIds }, 'invalidDog'],
  ] as const)
    expect(await editor.call(tool, { ...intent, changes }, true)).toEqual({
      error,
    });

  await expect(ref.get().then((value) => value.data())).resolves.toEqual(
    initial,
  );
  expect((await owner.collection('draftEditRequests').get()).empty).toBe(true);
  expect((await customerMarker.get()).data()).toEqual(originalCustomer);
  expect((await staffMarker.get()).data()).toEqual(originalStaff);
  expect((await job.get()).exists).toBe(false);
  expect((await ref.collection('bookingEmails').get()).empty).toBe(true);

  const [result, replay] = await Promise.all([
    editor.call(tool, intent),
    editor.call(tool, intent),
  ]);
  expect(result).toEqual({ id, url, revision: 2 });
  expect(replay).toEqual(result);
  expect((await ref.get()).data()).toEqual({
    ...initial,
    notes: intent.changes.notes,
    revision: 2,
  });
  expect((await owner.collection('draftEditRequests').get()).size).toBe(1);
  expect(
    await editor.call(
      tool,
      { ...intent, changes: { notes: 'Different intent' } },
      true,
    ),
  ).toEqual({ error: 'conflict' });
  expect(
    await editor.call(
      tool,
      { ...intent, idempotencyKey: 'different-key' },
      true,
    ),
  ).toEqual({ error: 'conflict' });
  expect((await staffMarker.get()).data()).toEqual(originalStaff);
  expect((await job.get()).exists).toBe(false);
  expect((await ref.collection('bookingEmails').get()).empty).toBe(true);

  const editThroughForm = (revision: number) =>
    request.patch('/api/invitation/update', {
      headers,
      data: {
        id,
        revision,
        ownerName: a.profile.ownerName,
        phone: a.profile.phone,
        identityNumber: a.profile.identityNumber,
        dogIds: a.input.dogIds,
        startDate: a.input.startDate,
        endDate: a.input.endDate,
        status: 'draft',
        sHour: initial.sHour,
        eHour: initial.eHour,
        notes: 'Saved by HEA',
      },
    });
  expect((await editThroughForm(1)).status()).toBe(409);
  expect((await editThroughForm(2)).ok()).toBe(true);
  expect(await editor.call(tool, intent)).toEqual(result);
  expect((await ref.get()).get('notes')).toBe('Saved by HEA');

  const additional = await request.post('/api/dogs/create', {
    headers,
    data: [
      {
        dogName: 'Synthetic second dog',
        dogAge: '3',
        dogGender: 'Male',
        dogBread: 'Mixed',
      },
    ],
  });
  expect(additional.ok()).toBe(true);
  const { ids } = await additional.json();
  const revisedEnd = moveDay(hotelDay(), 16);
  expect(
    await editor.call(tool, {
      ...intent,
      revision: 3,
      idempotencyKey: 'dates-and-dogs-edit',
      changes: { endDate: revisedEnd, eHour: '', dogIds: ids },
    }),
  ).toEqual({ id, url, revision: 4 });
  expect((await ref.get()).data()).toMatchObject({
    startDate: initial.startDate,
    endDate: revisedEnd,
    sHour: initial.sHour,
    eHour: '',
    notes: 'Saved by HEA',
    dogs: [{ id: ids[0], dogName: 'Synthetic second dog' }],
  });

  await ref.update({ archived: true });
  expect(
    await editor.call(
      tool,
      { ...intent, revision: 4, idempotencyKey: 'archived-intent' },
      true,
    ),
  ).toEqual({ error: 'invalidState' });
  await ref.update({ archived: false, status: 'confirmed' });
  const committed = (await ref.get()).data();
  expect(
    await editor.call(
      tool,
      { ...intent, revision: 4, idempotencyKey: 'committed-intent' },
      true,
    ),
  ).toEqual({ error: 'invalidState' });
  expect(await editor.call(tool, intent, true)).toEqual({
    error: 'invalidState',
  });
  expect((await ref.get()).data()).toEqual(committed);
  const body = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: tool, arguments: intent },
  });
  await expect(httpStatus(undefined, undefined, body)).resolves.toBe(401);
  adapter.revoke(grant);
  await expect(httpStatus(grant, undefined, body)).resolves.toBe(401);
  expect(JSON.stringify(log)).not.toContain(intent.changes.notes);
});

test('discover bookings and prepare a draft with regular handoff suggestions', async ({
  request,
  browser,
}) => {
  const owner = await fixture(request, 'discovery-owner');
  const other = await fixture(request, 'discovery-other');
  const records = db
    .collection('workspace')
    .doc(owner.uid)
    .collection('invitations');
  const first = await owner.sdk.call('create_booking_draft', owner.input);
  const second = await owner.sdk.call('create_booking_draft', {
    ...owner.input,
    idempotencyKey: randomUUID(),
  });
  const archived = await owner.sdk.call('create_booking_draft', {
    ...owner.input,
    idempotencyKey: randomUUID(),
  });
  await records.doc(archived.id).update({ archived: true });
  const foreign = await other.sdk.call('create_booking_draft', other.input);
  const grant = await adapter.authorize(
    owner.identity,
    options([
      'bookings:discover',
      'handoffs:read',
      'drafts:create',
      'drafts:update',
    ]),
  );
  const planner = await connect(grant);
  expect(await owner.sdk.call('find_my_bookings', {}, true)).toEqual({
    error: 'forbidden',
  });
  expect(
    await owner.sdk.call('suggest_handoff', { handoff: 'arrival' }, true),
  ).toEqual({ error: 'forbidden' });
  expect(await planner.names()).toEqual([
    'find_my_bookings',
    'suggest_handoff',
    'create_booking_draft',
    'update_booking_draft',
  ]);
  const before = (await records.get()).docs.map((doc) => doc.data());
  const filter = {
    from: owner.input.startDate,
    through: owner.input.startDate,
    status: 'draft',
    limit: 1,
  };
  const page = await planner.call('find_my_bookings', filter);
  const next = await planner.call('find_my_bookings', {
    ...filter,
    after: page.next,
  });
  expect(new Set([page.bookings[0].id, next.bookings[0].id])).toEqual(
    new Set([first.id, second.id]),
  );
  for (const row of [...page.bookings, ...next.bookings]) {
    expect(row).toEqual({
      id: row.id,
      startDate: owner.input.startDate,
      endDate: owner.input.endDate,
      sHour: '',
      eHour: '',
      status: 'draft',
      revision: 1,
      url: 'http://127.0.0.1:3300/app/invitations/' + row.id,
    });
  }
  expect(
    await planner.call('find_my_bookings', { status: 'confirmed' }),
  ).toEqual({ bookings: [], next: null });
  expect(JSON.stringify(await planner.call('find_my_bookings'))).not.toContain(
    foreign.id,
  );
  expect(
    await planner.call('find_my_bookings', { ownerId: other.uid }, true),
  ).toEqual({ error: 'invalid' });
  expect(
    await planner.call('find_my_bookings', { from: '2026-02-30' }, true),
  ).toEqual({ error: 'invalid' });
  expect(await planner.call('find_my_bookings', { limit: 21 }, true)).toEqual({
    error: 'invalid',
  });

  // Reserve month +11 for this suite. Earlier browser suites keep revision
  // records for dated overrides in months +2 through +10.
  const closed = shiftMonth(hotelDay(), 11).slice(0, 7) + '-08';
  const appointment = moveDay(closed, 1);
  const arrival = moveDay(closed, 2);
  const pickup = moveDay(closed, 3);
  const days = db.collection('settings/openingHours/days');
  const regular = {
    kind: 'regular',
    handoff: 'both',
    start: '09:17',
    end: '11:00',
  };
  const rules = [
    { day: closed, windows: [] },
    { day: appointment, windows: [{ ...regular, kind: 'appointment' }] },
    { day: arrival, windows: [regular] },
    { day: pickup, windows: [regular] },
  ];
  const restriction = db.doc('settings/calendar/restrictions/' + pickup);
  let scheduleCreated = false;
  let restrictionCreated = false;
  const { page: ui, context } = await open(browser, 'en', false);
  try {
    const setup = db.batch();
    for (const rule of rules)
      setup.create(days.doc(rule.day), { ...rule, revision: 1 });
    await setup.commit();
    scheduleCreated = true;
    expect(
      await planner.call(
        'suggest_handoff',
        { handoff: 'arrival', date: '2028-02-30' },
        true,
      ),
    ).toEqual({ error: 'invalid' });
    expect(
      await planner.call(
        'suggest_handoff',
        { handoff: 'arrival', date: pickup, opposite: { date: arrival } },
        true,
      ),
    ).toEqual({ error: 'reversedDates' });
    const unconfigured = await planner.call('suggest_handoff', {
      handoff: 'pickup',
      date: moveDay(closed, 20),
    });
    expect(unconfigured).toMatchObject({
      requested: { kind: 'unconfigured' },
      slot: null,
    });
    const arrive = await planner.call('suggest_handoff', {
      handoff: 'arrival',
      date: closed,
    });
    expect(arrive).toMatchObject({
      requested: { kind: 'closed' },
      slot: { date: arrival, time: '09:17' },
      capacityChecked: false,
      timeZone: 'Asia/Jerusalem',
    });
    const collect = await planner.call('suggest_handoff', {
      handoff: 'pickup',
      date: appointment,
      time: '09:30',
      opposite: arrive.slot,
    });
    expect(collect).toMatchObject({
      requested: { timeStatus: 'appointment-required' },
      slot: { date: arrival, time: '09:18' },
      stayRestrictionsChecked: true,
    });
    const pickupSuggestion = await planner.call('suggest_handoff', {
      handoff: 'pickup',
      date: pickup,
      opposite: arrive.slot,
    });
    expect(pickupSuggestion.slot).toEqual({ date: pickup, time: '09:17' });
    await restriction.create({
      day: pickup,
      mode: 'departuresOnly',
      reason: 'Private fixture reason',
      revision: 1,
    });
    restrictionCreated = true;
    expect(
      await planner.call('suggest_handoff', {
        handoff: 'pickup',
        date: pickup,
        opposite: arrive.slot,
      }),
    ).toMatchObject({ slot: null });
    await restriction.delete();
    restrictionCreated = false;
    expect((await records.get()).docs.map((doc) => doc.data())).toEqual(before);

    const t = labels('en');
    await login(ui, 'en', owner.uid);
    await ui.getByRole('link', { name: t('newBooking') }).click();
    await ui.getByLabel(t('startDate')).fill(closed);
    await ui.getByLabel(t('endDate')).fill(pickup);
    await ui.getByRole('button', { name: t('pickArrivalDate') }).click();
    const dialog = ui.getByRole('dialog', { name: t('pickArrivalDate') });
    await dialog
      .getByRole('button', { name: 'Find next regular time' })
      .click();
    await expect(
      dialog.getByText(arrive.slot.time, { exact: true }),
    ).toBeVisible();

    const prepared = await planner.call('create_booking_draft', {
      ...owner.input,
      idempotencyKey: randomUUID(),
      startDate: arrive.slot.date,
      sHour: arrive.slot.time,
      endDate: pickupSuggestion.slot.date,
      eHour: pickupSuggestion.slot.time,
    });
    const updated = await planner.call('update_booking_draft', {
      id: prepared.id,
      revision: 1,
      idempotencyKey: randomUUID(),
      changes: { notes: 'Prepared with HEA hours' },
    });
    expect(updated).toMatchObject({
      id: prepared.id,
      url: prepared.url,
      revision: 2,
    });
    await ui.goto(updated.url);
    await expect(ui.getByText('Prepared with HEA hours')).toBeVisible();
    await capture(ui, 'mcp-booking-discovery-draft');
    expect(
      await planner.call('submit_booking', { id: prepared.id }, true),
    ).toEqual({ error: 'forbidden' });
    expect((await records.doc(prepared.id).get()).data()).toMatchObject({
      status: 'draft',
      revision: 2,
    });
    expect(
      (await records.doc(prepared.id).get()).get('acknowledgement'),
    ).toBeUndefined();
    adapter.revoke(grant);
    expect(await httpStatus(grant)).toBe(401);
    const expiring = await adapter.authorize(
      owner.identity,
      options(['bookings:discover', 'handoffs:read']),
    );
    now += 6 * 60 * 1000;
    expect(await httpStatus(expiring)).toBe(401);
  } finally {
    try {
      const cleanup = db.batch();
      if (restrictionCreated) cleanup.delete(restriction);
      if (scheduleCreated)
        for (const rule of rules) cleanup.delete(days.doc(rule.day));
      await cleanup.commit();
    } finally {
      await context.close();
    }
  }
});

for (const lang of ['he', 'en'] as const) {
  test(
    'agent reads and edits an existing HEA dog profile · ' + lang,
    async ({ browser }) => {
      const uid = 'demo-existing-agent-dog-' + lang;
      const otherUid = 'demo-existing-agent-dog-other-' + lang;
      owners.add(uid);
      const identity = await verified(uid);
      const otherIdentity = await verified(otherUid);
      const grant = await adapter.authorize(
        identity,
        options(['dogs:read', 'dogs:profile:read', 'dogs:update']),
      );
      const workspace = db.collection('workspace').doc(uid);
      const sdk = await connect(grant);
      const namesOnly = await connect(
        await adapter.authorize(identity, options(['dogs:read'])),
      );
      const other = await connect(
        await adapter.authorize(
          otherIdentity,
          options(['dogs:profile:read', 'dogs:update']),
        ),
      );
      const t = labels(lang);
      const { context, page } = await open(browser, lang, lang === 'he');
      try {
        await login(page, lang, uid);
        await page
          .getByRole('link', { name: t('addDog'), exact: true })
          .click();
        await page.getByLabel(t('dogName')).fill('Maple UI');
        await selectMixedBreed(page, lang);
        await page.getByRole('combobox', { name: t('dogGender') }).click();
        await page
          .getByRole('option', { name: t('Female'), exact: true })
          .click();
        await enterDogAge(page, lang, '2');
        await page
          .getByLabel(t('care'), { exact: true })
          .fill('Private care fixture');
        const created = page.waitForResponse('**/api/dogs/create');
        await page
          .getByRole('button', { name: t('addDog'), exact: true })
          .click();
        expect((await created).ok()).toBe(true);

        const listing = await sdk.call('list_my_dogs');
        const [{ id }] = listing.dogs;
        expect(listing).toEqual({ dogs: [{ id, dogName: 'Maple UI' }] });
        const ref = workspace.collection('dogs').doc(id);
        const before = (await ref.get()).data();
        expect(
          await namesOnly.call('get_my_dog_profile', { dogId: id }, true),
        ).toEqual({ error: 'forbidden' });
        expect(
          await other.call('get_my_dog_profile', { dogId: id }, true),
        ).toEqual({ error: 'invalidDog' });
        const profile = await sdk.call('get_my_dog_profile', { dogId: id });
        expect(profile).toEqual({
          id,
          revision: 1,
          dogName: 'Maple UI',
          dogGender: 'Female',
          dogBread: lang === 'he' ? 'מעורב' : 'Mixed breed',
          breedSelection: { origin: 'catalog', id: 'mixed' },
          ageEvidence: {
            version: 1,
            kind: 'reported',
            years: 2,
            months: 0,
            asOf: hotelDay(),
          },
          url: 'http://127.0.0.1:3300/app/dogs/' + id,
        });
        expect((await ref.get()).data()).toEqual(before);
        const edit = {
          dogId: id,
          revision: profile.revision,
          idempotencyKey: randomUUID(),
          dogName: 'Maple edited',
          dogBread: 'Unknown breed',
          breedSelection: { origin: 'catalog', id: 'unknown' },
          ageDeclaration: { kind: 'birth-month', month: '2024-02' },
        };
        expect(await other.call('update_dog', edit, true)).toEqual({
          error: 'invalidDog',
        });
        expect(await namesOnly.call('update_dog', edit, true)).toEqual({
          error: 'forbidden',
        });
        expect((await ref.get()).data()).toEqual(before);
        expect(await sdk.call('update_dog', edit)).toEqual({ id, revision: 2 });
        const after = (await ref.get()).data();
        expect(await sdk.call('update_dog', edit)).toEqual({ id, revision: 2 });
        expect(
          await sdk.call(
            'update_dog',
            { ...edit, idempotencyKey: randomUUID() },
            true,
          ),
        ).toEqual({ error: 'conflict' });
        expect((await ref.get()).data()).toEqual(after);
        expect(
          await sdk.call('get_my_dog_profile', { dogId: id }),
        ).toMatchObject({
          revision: 2,
          dogName: edit.dogName,
          breedSelection: edit.breedSelection,
          ageEvidence: { ...edit.ageDeclaration, version: 1 },
        });
        await page.goto(profile.url);
        await expect(page.getByLabel(t('dogName'))).toHaveValue(edit.dogName);
        await expect(page.locator('textarea[name="care"]')).toHaveValue(
          'Private care fixture',
        );
        await expect(
          page.getByRole('button', { name: t('dogBread') + ' Unknown breed' }),
        ).toBeVisible();
        await page.getByRole('button', { name: t('dogAge') + ':' }).click();
        const age = page.getByRole('dialog', { name: t('chooseDogAge') });
        await expect(
          age.getByLabel(t('ageBirthMonth'), { exact: true }),
        ).toHaveValue('2024-02');
        await page.keyboard.press('Escape');
        await capture(page, lang + '-mcp-existing-dog', true);
        expect(
          log.filter(
            (event) =>
              event.action === 'get_my_dog_profile' && event.outcome === 'read',
          ),
        ).toEqual([
          expect.objectContaining({ actor: uid, target: id, revision: 1 }),
          expect.objectContaining({ actor: uid, target: id, revision: 2 }),
        ]);
        expect(JSON.stringify(log)).not.toContain('Private care fixture');

        // Imported records can have neither structured field.
        const legacy = workspace.collection('dogs').doc('legacy');
        await legacy.create({
          dogName: 'Legacy fixture',
          dogBread: 'Legacy breed',
          dogAge: 'About four',
          dogGender: 'Male',
        });
        const old = await sdk.call('get_my_dog_profile', { dogId: legacy.id });
        expect(old).toMatchObject({
          revision: 0,
          breedSelection: null,
          ageEvidence: null,
        });
        expect(JSON.stringify(old)).not.toContain('About four');
        await sdk.call('update_dog', {
          dogId: legacy.id,
          revision: old.revision,
          dogName: 'Legacy renamed',
          idempotencyKey: randomUUID(),
        });
        expect((await legacy.get()).data()).toMatchObject({
          dogAge: 'About four',
          dogBread: 'Legacy breed',
        });
        expect((await legacy.get()).get('ageEvidence')).toBeUndefined();
        expect((await legacy.get()).get('breedSelection')).toBeUndefined();

        const request = JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: {
            name: 'update_dog',
            arguments: { ...edit, revision: 2, idempotencyKey: randomUUID() },
          },
        });
        adapter.revoke(grant);
        expect(await httpStatus(grant, undefined, request)).toBe(401);
        const expiring = await adapter.authorize(
          identity,
          options(['dogs:profile:read', 'dogs:update']),
        );
        now += 6 * 60 * 1000;
        expect(await httpStatus(expiring, undefined, request)).toBe(401);
        expect((await ref.get()).data()).toEqual(after);
      } finally {
        await context.close();
      }
    },
  );
}
