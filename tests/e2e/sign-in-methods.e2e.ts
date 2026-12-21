import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from '@playwright/test';
import { hotelDay, moveDay, type ILocale } from '../../src/lib/boarding/dates';
import admin from '../../src/lib/firebase/admin';
import { assertIsolated } from '../isolated';
import { capture, labels, open, seed, token } from './helpers';

assertIsolated();
const accounts = admin.auth();

async function emailLink(
  request: APIRequestContext,
  email: string,
  intent = false,
) {
  const response = await request.get(
    'http://127.0.0.1:9099/emulator/v1/projects/demo-hea-boarding/oobCodes',
  );
  expect(response.ok()).toBe(true);
  const { oobCodes } = await response.json();
  const item = (oobCodes as { email: string; oobLink: string }[]).find(
    (entry) =>
      entry.email === email &&
      new URL(entry.oobLink).searchParams
        .get('continueUrl')
        ?.includes('?link=') === intent,
  );
  if (!item) throw new Error('Expected a synthetic sign-in link');
  expect(new URL(item.oobLink).origin).toBe('http://127.0.0.1:9099');
  return item.oobLink;
}

async function requestEmail(page: Page, lang: ILocale, email: string) {
  const t = labels(lang);
  await page
    .getByRole('button', { name: t('useEmailLink'), exact: true })
    .click();
  await page.getByLabel(t('email')).fill(email);
  await page
    .getByRole('button', { name: t('sendEmailLink'), exact: true })
    .click();
  await expect(page.getByText(t('emailLinkSent'))).toBeVisible();
}

async function completeEmail(
  page: Page,
  lang: ILocale,
  url: string,
  email: string,
) {
  await page.goto(url);
  await page.getByLabel(labels(lang)('email')).fill(email);
  await page
    .getByRole('button', { name: labels(lang)('confirmAction'), exact: true })
    .click();
}

async function googlePopup(page: Page, lang: ILocale) {
  const popup = page.waitForEvent('popup');
  await page
    .getByRole('button', { name: labels(lang)('continueGoogle') })
    .click();
  const chooser = await popup;
  await chooser.waitForURL('http://127.0.0.1:9099/emulator/auth/handler?**');
  return chooser;
}

async function google(
  page: Page,
  lang: ILocale,
  email: string,
  reused: boolean,
) {
  const chooser = await googlePopup(page, lang);
  if (reused) {
    await chooser
      .locator('.js-reuse-account')
      .filter({ hasText: email })
      .click();
  } else {
    await chooser.locator('#add-account-button').click();
    await chooser.locator('#email-input').fill(email);
    await chooser
      .locator('#display-name-input')
      .fill('Synthetic Google Account');
    await chooser.locator('#sign-in').click();
  }
}

function session(page: Page) {
  return page
    .waitForRequest(
      (item) =>
        new URL(item.url()).pathname === '/api/user' && item.method() === 'GET',
    )
    .then(async (item) => ({
      Authorization: (await item.allHeaders()).authorization,
    }));
}

async function signOut(page: Page, lang: ILocale) {
  const visible = page
    .getByRole('button', { name: labels(lang)('signout'), exact: true })
    .filter({ visible: true });
  await visible.click();
  await expect(
    page.getByRole('button', { name: labels(lang)('continueGoogle') }),
  ).toBeVisible();
}

async function saveWorkspace(
  request: APIRequestContext,
  headers: Record<string, string>,
) {
  const saved = await request.patch('/api/user/update', {
    headers,
    data: { ownerName: 'Demo Edited Name', phone: '0500000000', revision: 0 },
  });
  expect(saved.ok()).toBe(true);
  const dog = await request.post('/api/dogs/create', {
    headers,
    data: [
      {
        dogName: 'Demo Maple',
        dogAge: '4',
        dogGender: 'Female',
        dogBread: 'Mixed',
      },
    ],
  });
  expect(dog.ok()).toBe(true);
  const { ids } = await dog.json();
  const booking = await request.post('/api/invitation/create', {
    headers,
    data: {
      dogIds: ids,
      startDate: moveDay(hotelDay(), 5),
      endDate: moveDay(hotelDay(), 7),
      notes: 'Synthetic stay',
      status: 'draft',
    },
  });
  expect(booking.ok()).toBe(true);
  return (await booking.json()).id as string;
}

for (const lang of ['he', 'en'] as const) {
  test(
    'Google and email link preserve one HEA workspace in both orders · ' + lang,
    async ({ browser, request }) => {
      const t = labels(lang);
      const email = 'demo-sign-in-' + lang + '@example.test';
      const { page, context, failures } = await open(
        browser,
        lang,
        lang === 'he',
      );
      async function passwordless() {
        await requestEmail(page, lang, email);
        const url = await emailLink(request, email);
        await completeEmail(page, lang, url, email);
      }
      async function expectSignedIn() {
        await expect(
          page.getByRole('heading', { name: t('home'), exact: true }),
        ).toBeVisible();
      }
      try {
        await capture(page, lang + '-sign-in-methods', true);
        const original = session(page);
        if (lang === 'he') await passwordless();
        else await google(page, lang, email, false);
        await expectSignedIn();
        const booking = await saveWorkspace(request, await original);
        const canonical = (await accounts.getUserByEmail(email)).uid;
        const profile = admin.firestore().doc('workspace/' + canonical);
        const pixels = Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0l8AAAAASUVORK5CYII=',
          'base64',
        );
        // The avatar is stored independently of Auth provider metadata.
        await profile
          .collection('privateImages')
          .doc('avatar')
          .set({ bytes: pixels });
        const saved = (await profile.get()).data();

        if (lang === 'en') {
          await page
            .getByRole('navigation')
            .getByRole('link', { name: t('profile') })
            .click();
          const settings = page.getByRole('button', {
            name: t('linkAccountEmail'),
          });
          await expect(page.getByText(t('googleLinked'))).toBeVisible();
          await settings.click();
          await expect(page.getByText(t('emailLinkSent'))).toBeVisible();
          const accountLink = await emailLink(request, email, true);
          await completeEmail(
            page,
            lang,
            accountLink,
            'demo-wrong@example.test',
          );
          await expect(page.getByText(t('emailLinkInvalid'))).toBeVisible();
          await page.getByLabel(t('email')).fill(email);
          await page
            .getByRole('button', { name: t('confirmAction'), exact: true })
            .click();
          await expect(
            page.getByText(t('emailCredentialLinked')),
          ).toBeVisible();
        }
        await signOut(page, lang);
        const second = session(page);
        if (lang === 'he') await google(page, lang, email, false);
        else await passwordless();
        await expectSignedIn();

        const headers = await second;
        expect(
          (await request.get('/api/admin/check', { headers })).status(),
        ).toBe(403);
        expect((await accounts.getUserByEmail(email)).uid).toBe(canonical);
        expect(
          (await accounts.listUsers()).users.filter(
            (user) => user.email === email,
          ),
        ).toHaveLength(1);
        expect((await profile.get()).data()).toEqual(saved);
        expect(
          (await profile.collection('privateImages').doc('avatar').get()).get(
            'bytes',
          ),
        ).toEqual(pixels);
        expect((await profile.collection('dogs').get()).size).toBe(1);
        expect((await profile.collection('invitations').get()).size).toBe(1);
        await page.goto('/app/invitations/' + booking);
        await expect(page.getByText('Synthetic stay')).toBeVisible();
        await page
          .getByRole('navigation')
          .getByRole('link', { name: t('dogs') })
          .click();
        await expect(
          page.getByRole('link', { name: /Demo Maple/ }),
        ).toBeVisible();
        await page
          .getByRole('navigation')
          .getByRole('link', { name: t('profile') })
          .click();
        await expect(page.getByLabel(t('ownerName'))).toHaveValue(
          'Demo Edited Name',
        );
        await expect(page.getByText(t('googleLinked'))).toBeVisible();
        await expect(page.getByText(t('emailCredentialLinked'))).toBeVisible();
        await capture(page, lang + '-linked-sign-in-methods', true);

        await signOut(page, lang);
        if (lang === 'he') await passwordless();
        else await google(page, lang, email, true);
        await expectSignedIn();
        expect((await accounts.getUserByEmail(email)).uid).toBe(canonical);
        expect(failures).toEqual([]);
      } finally {
        await context.close();
      }
    },
  );
}

test('verified staff UID survives both methods and a wrong account cannot consume its link', async ({
  browser,
  request,
}) => {
  const uid = 'demo-manager';
  const { email } = await seed(uid);
  await accounts.updateUser(uid, { emailVerified: true });
  const { page, context } = await open(browser, 'en', false);
  const other = await open(browser, 'en', false);
  const t = labels('en');
  const stranger = 'demo-link-stranger@example.test';
  try {
    const first = session(page);
    await google(page, 'en', email, false);
    expect(
      (
        await request.get('/api/admin/check', { headers: await first })
      ).status(),
    ).toBe(200);
    expect((await accounts.getUserByEmail(email)).uid).toBe(uid);
    await signOut(page, 'en');
    await requestEmail(page, 'en', email);
    const staffLink = await emailLink(request, email);
    await google(other.page, 'en', stranger, false);
    await expect(
      other.page.getByRole('heading', { name: t('home'), exact: true }),
    ).toBeVisible();
    await completeEmail(other.page, 'en', staffLink, email);
    await expect(
      other.page.getByText(t('emailLinkWrongSession')),
    ).toBeVisible();

    const second = session(page);
    await completeEmail(page, 'en', staffLink, email);
    expect(
      (
        await request.get('/api/admin/check', { headers: await second })
      ).status(),
    ).toBe(200);
    expect((await accounts.getUserByEmail(email)).uid).toBe(uid);
  } finally {
    await context.close();
    await other.context.close();
  }
});

test('unverified Google collision leaves the original provider and UID intact', async ({
  browser,
}) => {
  const uid = 'demo-google-collision';
  const { email } = await seed(uid);
  await accounts.updateUser(uid, { emailVerified: true });
  const { page, context } = await open(browser, 'en', false);
  const t = labels('en');
  try {
    const chooser = await googlePopup(page, 'en');
    await chooser.locator('#add-account-button').waitFor();
    await chooser.evaluate((address) => {
      const synthetic = JSON.stringify({
        sub: 'demo-unverified-google',
        email: address,
        email_verified: false,
      });
      const widget = window as unknown as {
        finishWithUser(value: string, email: string): void;
      };
      widget.finishWithUser(encodeURIComponent(synthetic), address);
    }, email);
    await expect(page.getByText(t('providerRecovery'))).toBeVisible();
    const profile = await accounts.getUserByEmail(email);
    expect(profile.uid).toBe(uid);
    expect(profile.providerData.map(({ providerId }) => providerId)).toEqual([
      'password',
    ]);
    const headers = { Authorization: 'Bearer ' + (await token(uid)) };
    expect((await page.request.get('/api/user', { headers })).ok()).toBe(true);
  } finally {
    await context.close();
  }
});
