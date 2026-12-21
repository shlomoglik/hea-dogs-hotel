import { expect, type Page, type Browser } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { assertIsolated } from '../isolated';
import { catalog, type IKey } from '../../src/lib/boarding/catalog';
import type { ILocale } from '../../src/lib/boarding/dates';
import admin from '../../src/lib/firebase/admin';

assertIsolated();
const password = 'demo-only-' + randomUUID();
const passwords = new Map<string, string>();
export async function seed(uid: string) {
  const email = uid + '@example.test';
  if (!passwords.has(uid)) {
    const auth = admin.auth();
    try {
      await auth.createUser({ uid, email, password });
    } catch (error) {
      if ((error as { code?: string }).code !== 'auth/uid-already-exists')
        throw error;
      await auth.updateUser(uid, { password });
    }
    passwords.set(uid, password);
  }
  return { email, password };
}
export async function token(uid: string): Promise<string> {
  const response = await fetch(
    'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-local-only',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...(await seed(uid)), returnSecureToken: true }),
    },
  );
  expect(response.ok).toBeTruthy();
  const result = await response.json();
  return result.idToken;
}
export async function open(browser: Browser, lang: ILocale, mobile: boolean) {
  const context = await browser.newContext({
    locale: lang === 'he' ? 'he-IL' : 'en-GB',
    timezoneId: 'America/Los_Angeles',
    viewport: mobile
      ? { width: 390, height: 844 }
      : { width: 1360, height: 920 },
    isMobile: mobile,
    hasTouch: mobile,
  });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return ['127.0.0.1', 'localhost'].includes(url.hostname)
      ? route.continue()
      : route.abort();
  });
  const page = await context.newPage();
  const failures: string[] = [];
  page.on('pageerror', (error) => failures.push(error.name));
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
  await expect(page.locator('html')).toHaveAttribute(
    'dir',
    lang === 'he' ? 'rtl' : 'ltr',
  );
  return { context, page, failures };
}
export const labels = (lang: ILocale) => (key: IKey) => catalog[key][lang];
export async function login(page: Page, lang: ILocale, uid: string) {
  const t = labels(lang);
  const credentials = await seed(uid);
  await page.getByLabel(t('email')).fill(credentials.email);
  await page.getByLabel(t('password')).fill(credentials.password);
  await page.getByRole('button', { name: t('signin'), exact: true }).click();
  await expect(
    page.getByRole('heading', { name: t('home'), exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('status')).toHaveCount(0);
}
export async function capture(page: Page, name: string, viewportOnly = false) {
  await expect(page.getByRole('status')).toHaveCount(0);
  await expect(page.locator('.MuiSnackbar-root')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  await mkdir('.local/screenshots', { recursive: true });
  await page.screenshot({
    path: '.local/screenshots/' + name + '.png',
    fullPage: !viewportOnly && (page.viewportSize()?.width ?? 0) > 900,
    animations: 'disabled',
  });
}

export async function selectMixedBreed(page: Page, lang: ILocale) {
  const t = labels(lang);
  await page.getByRole('button', { name: t('dogBread') + ' ' + t('select'), exact: true }).click();
  await page
    .getByRole('dialog', { name: t('chooseBreed') })
    .getByRole('button', { name: lang === 'he' ? 'מעורב' : 'Mixed breed', exact: true })
    .click();
}

export async function enterDogAge(page: Page, lang: ILocale, years: string) {
  const t = labels(lang);
  await page.getByRole('button', { name: t('dogAge') + ':', exact: false }).click();
  const dialog = page.getByRole('dialog', { name: t('chooseDogAge') });
  await dialog.getByLabel(t('ageYears')).fill(years);
  await dialog.getByRole('button', { name: t('applyChoice') }).click();
}
