import { createHash } from 'node:crypto';
import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from '@playwright/test';
import { capture, labels, login, open, token } from './helpers';
import { assertIsolated } from '../isolated';
import admin from '../../src/lib/firebase/admin';
import type { ITermsEditor } from '../../src/lib/boarding/terms';
import {
  displayTimestamp,
  hotelDay,
  moveDay,
  type ILocale,
} from '../../src/lib/boarding/dates';
import type { IKey } from '../../src/lib/boarding/catalog';
import type { IBooking } from '../../src/lib/boarding/model';

assertIsolated();
const db = admin.firestore();
const config = db.doc('settings/agreements');
const manager = 'demo-editor';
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
  ).toBe(409);
  expect(
    (await author.change(save(saved, 'he', 'he-1', 'בדיקה'))).status(),
  ).toBe(200);
  expect((await audit.get()).size).toBe(1);
  expect(
    (await author.change(save(saved, 'he', 'he-1b', 'בדיקה 1'))).status(),
  ).toBe(200);
  expect((await release.change(activate(saved, 'he'))).status()).toBe(409);
  expect((await config.get()).exists).toBe(false);
  await race(activate(await release.editor(), 'he'));
  const old = config.collection('he').doc('he-1b');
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
    before: { active: { he: { version: 'he-1b' } }, required: true },
    after: { active: { he: { version: 'he-2' } }, required: true },
  });
  expect((await customer.offer('he')).copy.text).toBe('בדיקה 2');
  for (const version of ['he-1', 'he-1b', 'he-2']) {
    const res = await author.change(save(latest, 'he', version, 'replacement'));
    expect(res.status()).toBe(409);
    expect(await res.json()).toEqual({ error: 'versionInUse' });
  }
  expect((await old.get()).updateTime).toEqual(before.updateTime);
  expect((await audit.get()).size).toBe(6);
});

test('a reviewer cannot activate a stale preview even after a focus refresh', async ({
  browser,
  request,
}) => {
  const author = await session(request, manager);
  const release = await session(request, publisher);
  const initial = await author.editor();
  const text = 'Synthetic <em>example</em> & private draft';
  const revised = 'Synthetic revision';
  // Independent languages can reuse a version label without sharing text.
  for (const command of [
    save(initial, 'en', 'v1', text),
    save(initial, 'he', 'v1', 'בדיקה'),
  ])
    expect((await author.change(command)).status()).toBe(200);

  const { page, context, failures } = await open(browser, 'en', false);
  const t = labels('en');
  await login(page, 'en', publisher);
  await page.goto('/app/admin/settings/terms');
  const review = page.getByRole('button', { name: t('reviewTerms') });
  await review.click();
  const dialog = page.getByRole('dialog');
  const copy = dialog.locator('.agreementText');
  await expect(copy).toHaveText(text);
  await expect(copy.locator('em')).toHaveCount(0);
  const edit = save(await author.editor(), 'en', 'v1b', revised);
  expect((await author.change(edit)).status()).toBe(200);

  // The editor refreshes on focus, but confirmation must stay tied to what was reviewed.
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('textarea')).toHaveValue(revised);
  await expect(copy).toHaveText(text);
  const activateButton = dialog.getByRole('button', {
    name: t('activateTerms'),
  });
  await activateButton.click();
  await expect(dialog.getByText(t('conflict'))).toBeVisible();
  await expect(activateButton).toBeDisabled();
  expect((await config.get()).exists).toBe(false);
  await expect(dialog.getByRole('button', { name: t('cancel') })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await review.click();
  await expect(copy).toHaveText(revised);
  await activateButton.click();
  await expect(dialog).toHaveCount(0);
  const one = await release.editor();
  expect(one.active.en?.text).toBe(revised);
  expect(one.drafts.he?.text).toBe('בדיקה');
  expect((await release.change(activate(one, 'he'))).status()).toBe(200);
  const both = await release.editor();
  expect(both.active.en).toEqual(one.active.en);
  expect(both.active.he?.text).toBe('בדיקה');
  expect(both.drafts).toEqual({ he: null, en: null });
  expect(failures).toEqual([]);
  await context.close();
});

async function center(item: Locator) {
  await item.evaluate((el) => el.scrollIntoView({ block: 'center' }));
}

for (const lang of ['he', 'en'] as const) {
  for (const mobile of [false, true]) {
    const variant = lang + (mobile ? '-mobile' : '-desktop');
    test(
      'manager drafts, publisher activates and staff reopen the original checkbox evidence · ' +
        variant,
      async ({ browser, request }) => {
        const t = labels(lang);
        const other = lang === 'en' ? 'he' : 'en';
        const text =
          lang === 'he'
            ? 'טקסט בדיקה בלבד\nשורה שנייה · 1'
            : 'Synthetic test text only\nSecond line · 1';
        const next = text.slice(0, -1) + '2';
        const direction = lang === 'he' ? 'rtl' : 'ltr';
        const button = (root: Page | Locator, key: IKey) =>
          root.getByRole('button', { name: t(key), exact: true });
        const link = (page: Page, key: IKey) =>
          page.getByRole('link', { name: t(key), exact: true });
        const customer = await session(request, guest);
        const { ids } = await (
          await customer.call('dogs/create', [
            {
              dogName: 'Juniper',
              dogAge: '5',
              dogGender: 'Female',
              dogBread: 'Mixed',
            },
          ])
        ).json();
        const stay = await customer.call('invitation/create', {
          dogIds: ids,
          ownerName: 'Demo guest',
          phone: '0500000000',
          startDate: moveDay(hotelDay(), 9),
          endDate: moveDay(hotelDay(), 11),
          status: 'draft',
        });
        expect(stay.status()).toBe(200);
        const record = async (): Promise<IBooking> =>
          (await (await customer.call('invitation')).json())[0];
        const calendar = db.doc('settings/calendar');
        const untouched = (await calendar.get()).updateTime;

        async function settings(uid: string) {
          const session = await open(browser, lang, mobile);
          const { page } = session;
          await login(page, lang, uid);
          if (uid === publisher) await link(page, 'operations').click();
          await link(page, 'settings').click();
          if (uid === publisher)
            await expect(
              page.getByRole('heading', {
                name: t('restrictions'),
                exact: true,
              }),
            ).toBeVisible();
          await link(page, 'bookingTerms').click();
          await expect(page).toHaveURL('/app/admin/settings/terms');
          await expect(page.getByLabel(t('termsText'))).toBeVisible();
          return session;
        }

        const author = await settings(manager);
        const editor = author.page;
        await expect(button(editor, 'requireTerms')).toHaveCount(0);
        await button(editor, 'previewTerms').click();
        await expect(editor.getByText(t('invalidTermsVersion'))).toBeVisible();
        await editor.getByLabel(t('version')).fill('v1');
        await button(editor, 'saveDraft').click();
        await expect(editor.getByText(t('invalidTermsText'))).toBeVisible();
        await editor.getByLabel(t('termsText')).fill(text);
        await button(editor, 'language').click();
        await expect(editor.getByLabel(labels(other)('termsText'))).toHaveValue(
          text,
        );
        await expect(editor.locator('textarea')).toHaveAttribute(
          'dir',
          direction,
        );
        await editor
          .getByRole('button', { name: labels(other)('language'), exact: true })
          .click();
        await expect(editor.locator('html')).toHaveAttribute('lang', lang);
        const tabs = editor.getByRole('group', { name: t('termsLocale') });
        await button(tabs, other === 'he' ? 'hebrew' : 'english').click();
        await expect(editor.locator('textarea')).toHaveValue('');
        await button(tabs, lang === 'he' ? 'hebrew' : 'english').click();
        await expect(editor.locator('textarea')).toHaveValue(text);
        await button(editor, 'previewTerms').click();
        const preview = editor.getByRole('dialog');
        await expect(preview.locator('.agreementText')).toHaveText(text);
        await expect(button(preview, 'activateTerms')).toHaveCount(0);
        await button(preview, 'closeTerms').click();
        const saveButton = button(editor, 'saveDraft');
        if (mobile) await saveButton.tap();
        else await saveButton.click();
        await expect(saveButton).toBeDisabled();
        await expect(
          editor.getByRole('listitem').filter({ hasText: manager }),
        ).toBeVisible();
        await expect(button(editor, 'reviewTerms')).toHaveCount(0);
        // Reopen the saved manager draft independently of any in-memory edits.
        await editor.reload();
        await expect(editor.locator('textarea')).toHaveValue(text);
        await expect(saveButton).toBeDisabled();
        await editor.evaluate(() => window.scrollTo(0, 0));
        await capture(editor, variant + '-terms-draft');
        expect(await customer.offer(lang)).toEqual({
          required: false,
          copy: null,
        });
        expect(author.failures).toEqual([]);
        await author.context.close();

        const reviewer = await settings(publisher);
        const desk = reviewer.page;
        const dialog = desk.getByRole('dialog');
        const review = button(desk, 'reviewTerms');
        const activateButton = button(dialog, 'activateTerms');
        await expect(desk.locator('textarea')).toHaveValue(text);
        await review.click();
        await expect(dialog.locator('.agreementText')).toHaveAttribute(
          'dir',
          direction,
        );
        await expect(dialog.locator('.agreementText')).toHaveText(text);
        await capture(desk, variant + '-terms-activation', true);
        await button(dialog, 'cancel').click();
        expect((await customer.offer(lang)).copy).toBeNull();
        await review.click();
        if (mobile) await activateButton.tap();
        else await activateButton.click();
        await expect(dialog).toHaveCount(0);
        expect((await customer.offer(lang)).required).toBe(false);
        await button(desk, 'requireTerms').click();
        await expect(dialog.getByText(t('missingTerms'))).toBeVisible();
        await capture(desk, variant + '-terms-policy', true);
        await button(dialog, 'requireTerms').click();
        await expect(button(desk, 'optionalTerms')).toBeVisible();
        expect(await customer.offer(other)).toEqual({
          required: true,
          copy: null,
        });

        const owner = await open(browser, lang, mobile);
        const page = owner.page;
        await login(page, lang, guest);
        await link(page, 'bookings').click();
        await page
          .locator('.bookingRow')
          .filter({ hasText: 'Juniper' })
          .click();
        await button(page, 'edit').click();
        const copy = page.locator('.agreementText');
        await expect(copy).toHaveText(text);
        await expect(page.locator('main')).not.toContainText('v1');
        const choice = page.getByRole('checkbox', {
          name: new RegExp(t('acknowledge')),
        });
        await expect(choice).not.toBeChecked();
        await button(page, 'submit').click();
        await expect(page.getByText(t('agreementRequired'))).toBeVisible();
        expect(await record()).not.toHaveProperty('acknowledgement');
        await choice.check();
        await center(choice);
        await capture(page, variant + '-terms-checkbox', true);
        await button(page, 'submit').click();
        await expect(page.getByText(t('waiting'))).toBeVisible();
        const proof = (await record()).acknowledgement!;
        expect(proof).toEqual({
          locale: lang,
          version: 'v1',
          digest: digest(text),
          at: expect.stringMatching(/^\d{4}-/),
        });

        await desk.locator('form').getByLabel(t('version')).fill('v2');
        await desk.getByLabel(t('termsText')).fill(next);
        await button(desk, 'saveDraft').click();
        await review.click();
        await expect(dialog.locator('.agreementText')).toHaveText(next);
        if (mobile) await activateButton.tap();
        else await activateButton.click();
        await expect(dialog).toHaveCount(0);
        expect((await customer.offer(lang)).copy.text).toBe(next);
        expect((await record()).acknowledgement).toEqual(proof);
        expect((await calendar.get()).updateTime).toEqual(untouched);
        const changes = desk.getByRole('list', { name: t('termsHistory') });
        await expect(changes.getByRole('listitem')).toHaveCount(5);
        await expect(changes.getByRole('listitem').first()).toContainText(
          publisher,
        );
        if (mobile) await center(changes);
        else await desk.evaluate(() => window.scrollTo(0, 0));
        await capture(desk, variant + '-terms-history');
        await link(desk, 'requests').click();
        await desk.getByLabel(t('search')).fill('Juniper');
        const row = desk
          .locator('article.staffBooking')
          .filter({ hasText: 'Juniper' });
        await row.getByRole('button', { name: /Juniper/ }).click();
        await button(row, 'viewCopy').click();
        const original = row.locator('.agreementText');
        await expect(original).toHaveText(text);
        await expect(original).toHaveAttribute('lang', lang);
        await expect(row.getByText(next)).toHaveCount(0);
        const evidence = row
          .locator('section')
          .filter({ has: desk.locator('.agreementText') });
        await expect(evidence.locator('time')).toHaveAttribute(
          'datetime',
          proof.at,
        );
        await expect(evidence.locator('time')).toHaveText(
          displayTimestamp(proof.at, lang),
        );
        await center(evidence);
        await capture(desk, variant + '-terms-recorded', true);

        await button(page, 'viewCopy').click();
        await expect(copy).toHaveText(text);
        await expect(page.locator('main')).not.toContainText('v1');
        for (const session of [owner, reviewer]) {
          expect(session.failures).toEqual([]);
          await session.context.close();
        }
      },
    );
  }
}

test('a registered publisher can activate without editing, policy, desk or user administration', async ({
  request,
}) => {
  const uid = 'demo-limited-publisher';
  const delegate = await session(request, uid);
  const owner = await session(request, 'demo-manager');
  const editor = await session(request, manager);
  async function assign(revision: number, capabilities: string[]) {
    expect(
      (
        await owner.call('admin/access/change', { uid, revision, capabilities })
      ).status(),
    ).toBe(200);
  }
  await assign(0, ['termsRead', 'termsPublish']);
  const proposal = save(
    await editor.editor(),
    'en',
    'limited',
    'Synthetic limited copy',
  );
  expect((await delegate.change(proposal)).status()).toBe(403);
  expect((await editor.change(proposal)).status()).toBe(200);
  const state = await delegate.editor();
  expect((await delegate.change(activate(state, 'en'))).status()).toBe(200);
  const current = await delegate.editor();
  expect(current.required).toBe(false);
  expect((await delegate.change(requireConsent(current, true))).status()).toBe(
    403,
  );
  for (const path of [
    'admin/access',
    'admin/check',
    'admin/invitations',
    'admin/users',
    'admin/hours',
  ])
    expect((await delegate.call(path)).status()).toBe(403);
  await assign(1, ['termsRead', 'termsPolicy']);
  expect((await delegate.change(activate(state, 'en'))).status()).toBe(403);
  expect((await delegate.change(requireConsent(current, true))).status()).toBe(
    200,
  );
  await assign(2, []);
  expect((await delegate.call('admin/agreements/editor')).status()).toBe(403);
  expect(
    (
      await delegate.change(requireConsent(await owner.editor(), false))
    ).status(),
  ).toBe(403);
});
