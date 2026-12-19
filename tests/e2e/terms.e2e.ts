import { createHash } from 'node:crypto';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { token } from './helpers';
import { assertIsolated } from '../isolated';
import admin from '../../src/lib/firebase/admin';
import type { ITermsEditor } from '../../src/lib/boarding/terms';
import type { ILocale } from '../../src/lib/boarding/dates';

assertIsolated();
const db = admin.firestore();
const config = db.doc('settings/agreements');
const manager = 'demo-manager';
const publisher = 'demo-publisher';
const guest = 'demo-terms-guest';
const digest = (text: string) =>
  createHash('sha256').update(text).digest('hex');
const audit = config.collection('audit');
let isolated = false;

test.beforeEach(async () => {
  assertIsolated();
  isolated = false;
  expect((await config.get()).exists).toBe(false);
  for (const collection of await config.listCollections())
    expect((await collection.limit(1).get()).empty).toBe(true);
  isolated = true;
});

test.afterEach(async () => {
  assertIsolated();
  if (!isolated) return;
  await db.recursiveDelete(config);
  await db.recursiveDelete(db.collection('workspace').doc(guest));
});

async function session(request: APIRequestContext, uid: string) {
  const headers = { Authorization: 'Bearer ' + (await token(uid)) };
  const call = (path: string, data?: unknown) =>
    request.fetch('/api/' + path, {
      method: data ? 'POST' : 'GET',
      headers,
      data,
    });
  return {
    call,
    change: (data: unknown) => call('admin/agreements/change', data),
    async editor(): Promise<ITermsEditor> {
      const res = await call('admin/agreements/editor');
      expect(res.status()).toBe(200);
      expect(res.headers()['cache-control']).toContain('no-store');
      return res.json();
    },
    async offer(locale: ILocale) {
      return (await call('agreements?locale=' + locale)).json();
    },
  };
}

function save(
  editor: ITermsEditor,
  locale: ILocale,
  version: string,
  text: string,
) {
  return {
    action: 'saveDraft',
    locale,
    version,
    text,
    draftRevision: editor.drafts[locale]?.revision ?? null,
    policyRevision: editor.policyRevision,
  };
}
function activate(editor: ITermsEditor, locale: ILocale) {
  const { version, digest, revision } = editor.drafts[locale]!;
  return {
    action: 'activate',
    locale,
    version,
    digest,
    draftRevision: revision,
    policyRevision: editor.policyRevision,
  };
}
function requireConsent({ policyRevision }: ITermsEditor, required: boolean) {
  return { action: 'setRequired', policyRevision, required };
}

test('private drafts, separate publishing permission and immutable audit are enforced by the server', async ({
  request,
}) => {
  expect((await request.get('/api/admin/agreements/editor')).status()).toBe(
    401,
  );
  expect((await request.post('/api/admin/agreements/change')).status()).toBe(
    401,
  );
  const author = await session(request, manager);
  const release = await session(request, publisher);
  const customer = await session(request, guest);
  const first = await author.editor();
  expect(first).toMatchObject({
    canPublish: false,
    required: false,
    policyRevision: null,
    history: [],
  });
  expect((await release.editor()).canPublish).toBe(true);
  const original = '  Synthetic test only\r\nבדיקה 🐾  ';
  const change = save(first, 'en', 'en-1', original);
  for (const bad of [
    { version: '../pin' },
    { text: ' ' },
    { locale: 'fr' },
    { role: 'admin' },
    { approved: true },
    { required: true },
  ])
    expect((await author.change({ ...change, ...bad })).status()).toBe(400);
  expect((await release.change(requireConsent(first, true))).status()).toBe(
    409,
  );
  expect((await author.change(change)).status()).toBe(200);
  const saved = await release.editor();
  const publish = activate(saved, 'en');
  expect(saved.drafts.en).toMatchObject({
    version: 'en-1',
    text: original,
    digest: digest(original),
  });
  expect((await config.get()).exists).toBe(false);
  // Even the publisher must use the authorized API, including for audit reads.
  const store =
    'http://127.0.0.1:8180/v1/projects/demo-hea-boarding/databases/(default)/documents/settings/agreements/';
  for (const uid of ['', guest, 'demo-desk', manager, publisher]) {
    const headers: Record<string, string> = uid
      ? { Authorization: 'Bearer ' + (await token(uid)) }
      : {};
    for (const path of [
      'drafts/en',
      'audit/' + saved.history[0].id,
      'en/en-1',
    ]) {
      expect((await request.get(store + path, { headers })).status()).toBe(403);
      expect(
        (
          await request.patch(store + path, {
            headers,
            data: { fields: { approved: { booleanValue: true } } },
          })
        ).status(),
      ).toBe(403);
    }
  }
  expect(await customer.offer('en')).toEqual({ required: false, copy: null });
  expect(
    (await customer.call('agreements?locale=en&draft=true')).status(),
  ).toBe(400);
  for (const uid of [guest, 'demo-desk']) {
    const denied = await session(request, uid);
    expect((await denied.call('admin/agreements/editor')).status()).toBe(403);
    for (const body of [change, publish, requireConsent(saved, true)])
      expect((await denied.change(body)).status()).toBe(403);
  }
  expect((await author.change(publish)).status()).toBe(403);
  expect(
    (await release.change({ ...publish, text: 'replacement' })).status(),
  ).toBe(400);
  expect(
    (await release.change({ ...publish, digest: 'a'.repeat(64) })).status(),
  ).toBe(409);
  expect((await audit.get()).size).toBe(1);
  expect((await release.change(publish)).status()).toBe(200);
  const live = await release.editor();
  expect(live.required).toBe(false);
  expect(live.drafts.en).toBeNull();
  expect(await customer.offer('en')).toEqual({
    required: false,
    copy: {
      locale: 'en',
      version: 'en-1',
      text: original,
      digest: digest(original),
    },
  });
  expect((await author.change(requireConsent(live, true))).status()).toBe(403);
  expect((await release.change(requireConsent(live, true))).status()).toBe(200);
  expect(await customer.offer('he')).toEqual({ required: true, copy: null });
  const required = await release.editor();
  expect((await author.change(requireConsent(required, false))).status()).toBe(
    403,
  );
  expect((await release.change(requireConsent(required, false))).status()).toBe(
    200,
  );

  const result = await release.editor();
  const pin = { version: 'en-1', digest: digest(original) };
  expect(result.history.slice().reverse()).toMatchObject([
    {
      action: 'saveDraft',
      actorId: manager,
      locale: 'en',
      before: { draft: null },
      after: { draft: pin },
    },
    {
      action: 'activate',
      actorId: publisher,
      locale: 'en',
      before: { active: {}, draft: pin },
      after: { active: { en: pin }, draft: null, required: false },
    },
    {
      action: 'setRequired',
      actorId: publisher,
      locale: 'both',
      before: { required: false },
      after: { required: true, active: { en: pin } },
    },
    {
      action: 'setRequired',
      actorId: publisher,
      locale: 'both',
      before: { required: true },
      after: { required: false, active: { en: pin } },
    },
  ]);
  for (const entry of result.history) {
    const row = await audit.doc(entry.id).get();
    expect(row.get('at').toDate().toISOString()).toBe(entry.at);
    expect(row.createTime?.isEqual(row.updateTime!)).toBe(true);
    expect(JSON.stringify(entry)).not.toContain('Synthetic');
  }
  expect((await config.get()).data()).toEqual({
    required: false,
    active: { en: pin },
  });
});

test('competing edits and activations cannot replace a saved preview or an older approved version', async ({
  request,
}) => {
  const author = await session(request, manager);
  const release = await session(request, publisher);
  const customer = await session(request, guest);
  const first = await author.editor();
  const race = async (body: unknown) => {
    const results = await Promise.all([
      release.change(body),
      release.change(body),
    ]);
    expect(results.map((r) => r.status()).sort()).toEqual([200, 409]);
  };
  await race(save(first, 'he', 'he-1', 'בדיקה'));
  const saved = await author.editor();
  expect(
    (await author.change(save(saved, 'he', 'he-1', 'בדיקה 1'))).status(),
  ).toBe(200);
  expect((await release.change(activate(saved, 'he'))).status()).toBe(409);
  expect((await config.get()).exists).toBe(false);
  await race(activate(await release.editor(), 'he'));
  const old = config.collection('he').doc('he-1');
  const before = await old.get();
  expect(before.data()).toEqual({
    approved: true,
    approvedAt: expect.stringMatching(/^\d{4}-/),
    text: 'בדיקה 1',
  });
  const current = await author.editor();
  expect(
    (await author.change(save(first, 'he', 'he-2', 'stale'))).status(),
  ).toBe(409);
  expect(
    (await author.change(save(current, 'he', 'he-2', 'בדיקה 2'))).status(),
  ).toBe(200);
  expect((await customer.offer('he')).copy.text).toBe('בדיקה 1');
  const updated = await release.editor();
  await race(requireConsent(updated, true));
  expect((await release.change(activate(updated, 'he'))).status()).toBe(409);
  await race(activate(await release.editor(), 'he'));
  const latest = await release.editor();
  expect(latest.history).toHaveLength(6);
  expect(latest.history[0]).toMatchObject({
    action: 'activate',
    locale: 'he',
    before: { active: { he: { version: 'he-1' } }, required: true },
    after: { active: { he: { version: 'he-2' } }, required: true },
  });
  expect((await customer.offer('he')).copy.text).toBe('בדיקה 2');
  for (const version of ['he-1', 'he-2']) {
    const res = await author.change(save(latest, 'he', version, 'replacement'));
    expect(res.status()).toBe(409);
    expect(await res.json()).toEqual({ error: 'versionInUse' });
  }
  expect((await old.get()).updateTime).toEqual(before.updateTime);
  expect((await audit.get()).size).toBe(6);
});
