import { createHash } from 'node:crypto';
import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
} from '@playwright/test';
import { capture, labels, login, open, token } from './helpers';
import { assertIsolated } from '../isolated';
import { hotelDay, moveDay, type ILocale } from '../../src/lib/boarding/dates';
import type { IBooking } from '../../src/lib/boarding/model';
import type { ICopy } from '../../src/lib/boarding/agreement';
import admin from '../../src/lib/firebase/admin';

assertIsolated();
const db = admin.firestore();
const config = db.doc('settings/agreements');
const fixtureOwners = new Set<string>();
const he = 'טקסט בדיקה בלבד · 1',
  en = 'Synthetic test text only · 2';
const version = (locale: ILocale) => (locale === 'he' ? 'he-1' : 'en-2');
const pin = (version: string, text: string) => ({
  version,
  digest: createHash('sha256').update(text, 'utf8').digest('hex'),
});
const active = { he: pin(version('he'), he), en: pin(version('en'), en) };
const doc = (locale: ILocale, name: string) =>
  config.collection(locale).doc(name);

test.beforeEach(async () => {
  for (const locale of ['he', 'en'] as const)
    await doc(locale, version(locale)).set({
      approved: true,
      approvedAt: '2026-01-01T00:00:00.000Z',
      text: locale === 'he' ? he : en,
    });
  await config.set({ required: true, active });
});
test.afterEach(async () => {
  await config.delete();
  for (const locale of ['he', 'en'] as const) {
    await doc(locale, version(locale)).delete();
    await doc(locale, 'next').delete();
  }
  // Leave the staff queue as we found it for later pagination and navigation checks.
  assertIsolated();
  for (const uid of fixtureOwners) {
    const workspace = db.collection('workspace').doc(uid);
    await db.recursiveDelete(workspace);
    expect(
      (await workspace.collection('invitations').limit(1).get()).empty,
    ).toBe(true);
  }
  fixtureOwners.clear();
});

async function auth(request: APIRequestContext, uid: string) {
  const id = await token(uid);
  return (path: string, method = 'GET', data?: unknown) =>
    request.fetch('/api/' + path, {
      method,
      data,
      headers: { Authorization: 'Bearer ' + id },
    });
}
async function dogFor(
  request: APIRequestContext,
  uid: string,
  dogName = 'Olive',
) {
  if (!/^demo-contract-[a-z-]+$/.test(uid))
    throw new Error('Only isolated agreement fixtures may be created');
  fixtureOwners.add(uid);
  const user = await auth(request, uid);
  const { ids } = await (
    await user('dogs/create', 'POST', [
      { dogName, dogGender: 'Female', dogBread: 'Mixed', dogAge: '6' },
    ])
  ).json();
  return {
    user,
    stay: {
      dogIds: ids,
      ownerName: 'Test guest',
      phone: '0500000000',
      startDate: moveDay(hotelDay(), 12),
      endDate: moveDay(hotelDay(), 14),
      status: 'send_for_confirmation',
    },
  };
}

async function center(locator: Locator) {
  await locator.evaluate((element) =>
    element.scrollIntoView({ block: 'center' }),
  );
}

async function checkText(locator: Locator, lang: ILocale, text: string) {
  await expect(locator).toHaveText(text);
  await expect(locator).toHaveAttribute('lang', lang);
  await expect(locator).toHaveAttribute('dir', lang === 'he' ? 'rtl' : 'ltr');
  await center(locator);
}

for (const lang of ['he', 'en'] as const)
  for (const mobile of [true, false]) {
    const variant = lang + '-' + (mobile ? 'mobile' : 'desktop');
    test(
      'the customer and staff reopen the acknowledged version after approval · ' +
        variant,
      async ({ browser, request }) => {
        const uid = 'demo-contract-' + variant;
        const name = 'Olive ' + variant;
        const { user, stay } = await dogFor(request, uid, name);
        const t = labels(lang);
        const alt = lang === 'he' ? 'en' : 'he',
          other = labels(alt);
        const { context, page, failures } = await open(browser, lang, mobile);
        await login(page, lang, uid);
        await page
          .getByRole('navigation')
          .getByRole('link', { name: t('bookings') })
          .click();
        await page
          .getByRole('link', { name: t('newBooking'), exact: true })
          .click();
        await page.getByRole('checkbox', { name: /Olive/ }).check();
        await page.getByLabel(t('startDate')).fill(stay.startDate);
        await page.getByLabel(t('endDate')).fill(stay.endDate);
        await page.getByLabel(t('ownerName')).fill(stay.ownerName);
        await page.getByLabel(t('phone')).fill(stay.phone);
        await page.getByLabel(t('notes')).fill('Immutable original · טקסט');
        const copy = lang === 'he' ? he : en;
        await checkText(page.locator('.agreementText'), lang, copy);
        await capture(page, variant + '-agreement-choice');
        await page
          .getByRole('button', { name: t('submit'), exact: true })
          .click();
        await expect(page.getByText(t('agreementRequired'))).toBeVisible();
        const check = page.getByRole('checkbox', {
          name: new RegExp(t('acknowledge')),
        });
        await check.check();
        await page.getByRole('button', { name: t('language') }).click();
        await expect(page.locator('.agreementText')).toHaveText(
          alt === 'he' ? he : en,
        );
        await expect(
          page.getByRole('checkbox', {
            name: new RegExp(other('acknowledge')),
          }),
        ).not.toBeChecked();
        await expect(page.getByLabel(other('notes'))).toHaveValue(
          'Immutable original · טקסט',
        );
        await page.getByRole('button', { name: other('language') }).click();
        await expect(check).toBeChecked();
        await page
          .getByRole('button', { name: t('submit'), exact: true })
          .click();
        await expect(page.getByText(t('waiting'))).toBeVisible();
        const [saved]: IBooking[] = await (await user('invitation')).json();
        expect(saved.acknowledgement).toMatchObject({
          locale: lang,
          ...active[lang],
          at: expect.stringMatching(/^\d{4}-/),
        });
        const text = 'New synthetic copy';
        await doc(lang, 'next').create({
          approved: true,
          approvedAt: new Date().toISOString(),
          text,
        });
        await config.update({
          active: { ...active, [lang]: pin('next', text) },
        });
        await page.reload();
        await page.getByRole('button', { name: t('viewCopy') }).click();
        await expect(page.locator('.agreementText')).toHaveText(copy);
        await expect(page.getByText(text)).toHaveCount(0);
        await expect(page.locator('.agreementText')).toHaveAttribute(
          'lang',
          lang,
        );
        const path = 'agreements/recorded?id=' + saved.id;
        const otherUser = await auth(request, 'demo-contract-other');
        expect((await otherUser(path)).status()).toBe(404);
        expect((await otherUser(path + '&ownerId=' + uid)).status()).toBe(403);
        const staff = await auth(request, 'demo-desk');
        const verified: ICopy = await (
          await staff(path + '&ownerId=' + uid)
        ).json();
        expect(verified.text).toBe(copy);
        expect((await staff('admin/agreements')).status()).toBe(403);
        expect(
          (
            await staff('admin/invitations/status', 'PATCH', {
              id: saved.id,
              ownerId: uid,
              revision: saved.revision,
              status: 'confirmed',
              acknowledgement: { locale: alt, ...active[alt] },
            })
          ).status(),
        ).toBe(400);
        const adminUser = await auth(request, 'demo-manager');
        const summary = await (await adminUser('admin/agreements')).json();
        expect(summary).toMatchObject({
          required: true,
          active: { [lang]: 'next', [alt]: active[alt].version },
        });
        // Review the original in the opposite UI language after the active pin has moved.
        const desk = await open(browser, alt, mobile);
        await login(desk.page, alt, 'demo-desk');
        await desk.page
          .getByRole('link', { name: other('operations') })
          .click();
        await expect(
          desk.page.getByRole('heading', {
            name: other('dashboard'),
            exact: true,
          }),
        ).toBeVisible();
        await desk.page
          .getByRole('navigation')
          .getByRole('link', { name: other('requests'), exact: true })
          .click();
        await expect(desk.page).toHaveURL('/app/admin/invitations');
        await expect(
          desk.page.getByRole('heading', {
            name: other('requests'),
            level: 1,
            exact: true,
          }),
        ).toBeVisible();
        const row = desk.page
          .locator('article.staffBooking')
          .filter({ hasText: name });
        await row
          .getByRole('button', { name: other('approve'), exact: true })
          .click();
        const dialog = desk.page.getByRole('dialog');
        await dialog.getByRole('button', { name: other('viewCopy') }).click();
        await checkText(dialog.locator('.agreementText'), lang, copy);
        await expect(dialog.getByText(text)).toHaveCount(0);
        const confirm = dialog.getByRole('button', {
          name: other('confirmAction'),
        });
        await expect(confirm).toBeEnabled();
        await expect(dialog).toContainText(version(lang));
        await capture(desk.page, variant + '-agreement-staff');
        await confirm.click();
        await expect(
          row.getByText(other('confirmed'), { exact: true }),
        ).toBeVisible();
        const [approved]: IBooking[] = await (await user('invitation')).json();
        expect(approved).toMatchObject({ status: 'confirmed', revision: 2 });
        expect(approved.acknowledgement).toEqual(saved.acknowledgement);
        await page.reload();
        await expect(page.getByText(t('approvedMessage'))).toBeVisible();
        await page.getByRole('button', { name: t('viewCopy') }).click();
        await checkText(page.locator('.agreementText'), lang, copy);
        await expect(page.locator('main')).not.toContainText(version(lang));
        await capture(page, variant + '-agreement');
        expect(desk.failures).toEqual([]);
        await desk.context.close();
        expect(failures).toEqual([]);
        await context.close();
      },
    );
  }

for (const lang of ['he', 'en'] as const) {
  test(
    'a draft needs a fresh choice after a missing or changed agreement · ' +
      lang,
    async ({ browser, request }) => {
      const uid = 'demo-contract-stale-' + lang;
      const { user, stay } = await dogFor(request, uid);
      const alt = lang === 'he' ? 'en' : 'he';
      await config.update({ active: { [alt]: active[alt] } });
      const { context, page, failures } = await open(browser, lang, true);
      const t = labels(lang);
      await login(page, lang, uid);
      await page.getByRole('link', { name: t('newBooking') }).click();
      const dog = page.getByRole('checkbox', { name: /Olive/ });
      await dog.check();
      await page.getByLabel(t('startDate')).fill(stay.startDate);
      await page.getByLabel(t('endDate')).fill(stay.endDate);
      await page.getByLabel(t('ownerName')).fill(stay.ownerName);
      await page.getByLabel(t('phone')).fill(stay.phone);
      const notes = 'טיוטה · synthetic notes';
      await page.getByLabel(t('notes')).fill(notes);
      const missing = page.getByText(t('noApprovedAgreement'));
      await expect(missing).toBeVisible();
      await expect(page.locator('.agreementText')).toHaveCount(0);
      const submit = page.getByRole('button', {
        name: t('submit'),
        exact: true,
      });
      const save = page.getByRole('button', { name: t('saveDraft') });
      const edit = page.getByRole('button', { name: t('edit') });
      const reload = page.getByRole('button', { name: t('reloadAgreement') });
      const record = async () =>
        (await (await user('invitation')).json())[0] as IBooking;
      await expect(submit).toBeDisabled();
      await save.click();
      await expect(edit).toBeVisible();
      const draft = await record();
      expect(draft).not.toHaveProperty('acknowledgement');
      // Even a valid-looking value left on an old draft must never appear as acceptance.
      const stored = db.doc('workspace/' + uid + '/invitations/' + draft.id);
      await stored.update({
        acknowledgement: {
          locale: alt,
          ...active[alt],
          at: new Date().toISOString(),
        },
      });
      await page.reload();
      await expect(edit).toBeVisible();
      await expect(
        page.getByRole('heading', { name: t('acknowledged') }),
      ).toHaveCount(0);
      await expect(
        page.getByRole('button', { name: t('viewCopy') }),
      ).toHaveCount(0);
      await capture(page, lang + '-mobile-agreement-draft');
      await edit.click();
      await expect(missing).toBeVisible();
      await center(missing);
      await capture(page, lang + '-mobile-agreement-missing');
      await config.update({ active });
      await reload.click();
      const choice = page.getByRole('checkbox', {
        name: new RegExp(t('acknowledge')),
      });
      await choice.check();
      // Even a checked box is discarded when saving instead of submitting.
      await save.click();
      await expect(edit).toBeVisible();
      expect(await record()).not.toHaveProperty('acknowledgement');
      expect((await stored.get()).data()).not.toHaveProperty('acknowledgement');
      await edit.click();
      await expect(choice).not.toBeChecked();
      await choice.check();
      const text =
        lang === 'he' ? 'טקסט בדיקה בלבד · 3' : 'Synthetic test text only · 3';
      await doc(lang, 'next').create({
        approved: true,
        approvedAt: new Date().toISOString(),
        text,
      });
      await config.update({ active: { ...active, [lang]: pin('next', text) } });
      await submit.click();
      const changed = page.getByText(t('agreementChanged'));
      await expect(changed).toBeVisible();
      expect(await record()).toMatchObject({ status: 'draft', revision: 2 });
      expect(await record()).not.toHaveProperty('acknowledgement');
      await center(changed);
      await capture(page, lang + '-mobile-agreement-changed');
      await reload.click();
      await checkText(page.locator('.agreementText'), lang, text);
      await expect(choice).not.toBeChecked();
      await expect(dog).toBeChecked();
      await expect(page.getByLabel(t('phone'))).toHaveValue(stay.phone);
      await expect(page.getByLabel(t('notes'))).toHaveValue(notes);
      await expect(page.getByLabel(t('startDate'))).toHaveValue(stay.startDate);
      await choice.check();
      await submit.click();
      await expect(page.getByText(t('waiting'))).toBeVisible();
      expect((await record()).acknowledgement).toMatchObject({
        locale: lang,
        ...pin('next', text),
      });
      expect(failures).toEqual([]);
      await context.close();
    },
  );

  test(
    'the admin summary links to separate booking terms without editing the pins · ' +
      lang,
    async ({ browser }) => {
      await config.update({ active: { he: active.he } });
      const { context, page, failures } = await open(browser, lang, true);
      const t = labels(lang);
      await login(page, lang, 'demo-manager');
      await page.getByRole('link', { name: t('operations') }).click();
      await page
        .getByRole('link', { name: t('settings'), exact: true })
        .click();
      const panel = page.locator('section').filter({
        has: page.getByRole('heading', { name: t('agreement'), exact: true }),
      });
      await expect(panel.getByText(t('neededToSubmit'))).toBeVisible();
      await expect(panel.locator('dd')).toHaveText([
        active.he.version,
        t('unpublished'),
      ]);
      await expect(
        panel.locator('input, button, textarea, select'),
      ).toHaveCount(0);
      await expect(
        panel.getByRole('link', { name: t('bookingTerms') }),
      ).toHaveAttribute('href', '/app/admin/settings/terms');
      await center(panel);
      await capture(page, lang + '-mobile-agreement-settings');
      expect(failures).toEqual([]);
      await context.close();
    },
  );
}

test('unapproved, missing, altered or stale versions cannot establish consent, including drafts', async ({
  request,
}) => {
  const { user, stay } = await dogFor(request, 'demo-contract-validation');
  const acknowledgement = { ...active.en, locale: 'en' };
  const submit = (body: unknown) => user('invitation/create', 'POST', body);
  const accepted = { ...stay, acknowledgement };
  expect((await request.get('/api/agreements?locale=en')).status()).toBe(401);
  expect((await user('agreements?locale=fr')).status()).toBe(400);
  expect((await user('admin/agreements')).status()).toBe(403);
  expect((await submit(stay)).status()).toBe(409);
  expect((await submit({ ...accepted, status: 'draft' })).status()).toBe(400);
  expect(
    (
      await submit({
        ...stay,
        acknowledgement: { ...acknowledgement, at: new Date().toISOString() },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await submit({
        ...stay,
        acknowledgement: { ...acknowledgement, locale: 'he' },
      })
    ).status(),
  ).toBe(409);
  const { id } = await (await submit({ ...stay, status: 'draft' })).json();
  const draft = { id, revision: 1 };
  const change = { ...draft, status: 'send_for_confirmation' };
  expect(
    (await user('invitation/update-status', 'PATCH', change)).status(),
  ).toBe(409);
  expect(
    (await user('invitation/update', 'PATCH', { ...draft, ...stay })).status(),
  ).toBe(409);
  for (const change of [
    { approved: false },
    { approved: true, text: 'Body changed' },
  ]) {
    await doc('en', version('en')).update(change);
    expect(await (await user('agreements?locale=en')).json()).toEqual({
      required: true,
      copy: null,
    });
    expect((await submit(accepted)).status()).toBe(409);
  }
  await config.set({ required: true, active: { he: active.he } });
  expect(await (await user('agreements?locale=en')).json()).toEqual({
    required: true,
    copy: null,
  });
  expect((await submit(accepted)).status()).toBe(409);
  const proof = { locale: 'he', ...active.he };
  expect(
    (
      await user('invitation/update-status', 'PATCH', {
        ...change,
        acknowledgement: proof,
      })
    ).status(),
  ).toBe(200);
  const [record] = await (await user('invitation')).json();
  expect(record.acknowledgement).toMatchObject(proof);
  await doc('he', version('he')).update({ text: 'tampered' });
  expect((await user('agreements/recorded?id=' + id)).status()).toBe(409);
  await config.set({ required: false, active: {} });
  expect((await submit(stay)).status()).toBe(200);
  expect((await submit(accepted)).status()).toBe(409);
});

test('an orphaned acknowledgement on a draft cannot become evidence on either submission route', async ({
  request,
}) => {
  const uid = 'demo-contract-draft-guard';
  const { user, stay } = await dogFor(request, uid);
  const draft = { ...stay, status: 'draft' };
  for (const required of [true, false]) {
    await config.update({ required });
    for (const route of ['update', 'update-status']) {
      const { id } = await (
        await user('invitation/create', 'POST', draft)
      ).json();
      const ref = db.doc('workspace/' + uid + '/invitations/' + id);
      // Model a stray field on an old record. Only this submission may establish evidence.
      await ref.update({
        acknowledgement: {
          locale: 'he',
          ...active.he,
          at: new Date().toISOString(),
        },
      });
      const read = async () => {
        const bookings: IBooking[] = await (await user('invitation')).json();
        return bookings.find((item) => item.id === id);
      };
      expect(await read()).not.toHaveProperty('acknowledgement');
      expect((await user('agreements/recorded?id=' + id)).status()).toBe(404);
      const submit = (choice = {}) =>
        user('invitation/' + route, 'PATCH', {
          id,
          revision: 1,
          ...(route === 'update' ? stay : { status: stay.status }),
          ...choice,
        });
      const result = await submit();
      if (required) {
        expect(result.status()).toBe(409);
        expect(await result.json()).toEqual({ error: 'agreementRequired' });
        expect(await read()).toMatchObject({ status: 'draft', revision: 1 });
        const acknowledgement = { locale: 'en', ...active.en };
        expect((await submit({ acknowledgement })).status()).toBe(200);
        expect((await read())?.acknowledgement).toMatchObject(acknowledgement);
        const original = await user('agreements/recorded?id=' + id);
        expect(await original.json()).toMatchObject({
          ...acknowledgement,
          text: en,
        });
      } else {
        expect(result.status()).toBe(200);
        expect((await ref.get()).data()).not.toHaveProperty('acknowledgement');
        expect((await user('agreements/recorded?id=' + id)).status()).toBe(404);
      }
      expect(await read()).toMatchObject({ status: stay.status, revision: 2 });
    }
  }
});

test('concurrent draft submissions record only the winning language and version', async ({
  request,
}) => {
  const { user, stay } = await dogFor(request, 'demo-contract-race');
  const created = await user('invitation/create', 'POST', {
    ...stay,
    status: 'draft',
  });
  expect(created.status()).toBe(200);
  const { id } = await created.json();
  const draft = { id, revision: 1 };
  const hebrew = { locale: 'he', ...active.he };
  const english = { locale: 'en', ...active.en };
  const [edit, status] = await Promise.all([
    user('invitation/update', 'PATCH', {
      ...draft,
      ...stay,
      acknowledgement: hebrew,
    }),
    user('invitation/update-status', 'PATCH', {
      ...draft,
      status: stay.status,
      acknowledgement: english,
    }),
  ]);
  expect([edit.status(), status.status()].sort()).toEqual([200, 409]);
  expect(await (edit.ok() ? status : edit).json()).toEqual({
    error: 'conflict',
  });
  const [saved]: IBooking[] = await (await user('invitation')).json();
  expect(saved).toMatchObject({
    id,
    revision: 2,
    status: stay.status,
    acknowledgement: edit.ok() ? hebrew : english,
  });
  expect(saved.history).toHaveLength(2);
  const original = await user('agreements/recorded?id=' + id);
  expect((await original.json()).text).toBe(edit.ok() ? he : en);
});

test('a malformed policy blocks submissions while drafts and read-only access boundaries remain intact', async ({
  request,
}) => {
  const { user, stay } = await dogFor(request, 'demo-contract-policy');
  const manager = await auth(request, 'demo-manager');
  expect(
    (await manager('admin/agreements', 'PATCH', { required: false })).status(),
  ).toBe(405);
  await config.set({ required: 'true', active });
  expect((await user('agreements?locale=he')).status()).toBe(503);
  expect((await user('invitation/create', 'POST', stay)).status()).toBe(503);
  expect(
    (
      await user('invitation/create', 'POST', { ...stay, status: 'draft' })
    ).status(),
  ).toBe(200);
  const [saved] = await (await user('invitation')).json();
  expect(saved.status).toBe('draft');
  expect(saved).not.toHaveProperty('acknowledgement');
});
