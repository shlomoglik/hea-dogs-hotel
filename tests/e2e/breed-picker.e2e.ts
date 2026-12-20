import { expect, test } from '@playwright/test';
import admin from '../../src/lib/firebase/admin';
import { assertIsolated } from '../isolated';
import { capture, labels, login, open } from './helpers';

assertIsolated();

const words = {
  en: {
    browse: 'Choose a breed from the catalog',
    search: 'Search breeds',
    manual: 'Enter breed manually',
    empty: 'No matching breeds.',
    picked: 'French Bulldog',
    mixed: 'Mixed breed',
    unknown: 'Unknown breed',
  },
  he: {
    browse: 'בחירת גזע מהקטלוג',
    search: 'חיפוש גזע',
    manual: 'הזנת גזע ידנית',
    empty: 'לא נמצאו גזעים תואמים.',
    picked: 'בולדוג צרפתי',
    mixed: 'מעורב',
    unknown: 'גזע לא ידוע',
  },
};

for (const lang of ['he', 'en'] as const) {
  const mobile = lang === 'he';
  const variant = mobile ? 'he-mobile' : 'en-desktop';
  test(
    'uses the offline breed catalog from the customer dog profile · ' + variant,
    async ({ browser }) => {
      const uid = 'demo-breed-picker-' + variant;
      const t = labels(lang);
      const copy = words[lang];
      const other = lang === 'he' ? 'en' : 'he';
      const translated = labels(other);
      const { page, context, failures } = await open(browser, lang, mobile);
      await login(page, lang, uid);
      // A synthetic legacy row needs the old spelling and spacing, which a
      // newly created dog would normalize through the current schema.
      const legacy = '  Demo legacy type  0042  ';
      const existing = admin
        .firestore()
        .doc('workspace/' + uid + '/dogs/legacy');
      await existing.set({
        dogName: 'Demo Birch',
        dogBread: legacy,
        dogAge: '4',
        dogGender: 'Male',
        revision: 0,
      });

      await page.getByRole('link', { name: t('addDog'), exact: true }).click();
      await page.getByLabel(t('dogName')).fill('Demo Fern');
      await page.getByLabel(t('dogAge')).fill('3');
      await page.getByRole('combobox', { name: t('dogGender') }).click();
      await page
        .getByRole('option', { name: t('Female'), exact: true })
        .click();
      const browse = page.getByRole('button', { name: copy.browse });
      const dialog = page.getByRole('dialog', { name: copy.browse });
      const search = dialog.getByRole('textbox', { name: copy.search });
      const breed = page.locator('input[name=dogBread]');
      if (mobile) await browse.tap();
      else await browse.press('Enter');
      await expect(dialog).toHaveCSS('direction', mobile ? 'rtl' : 'ltr');
      await expect(search).toBeFocused();
      await expect(
        dialog.getByRole('button', { name: copy.mixed, exact: true }),
      ).toBeVisible();
      await expect(
        dialog.getByRole('button', { name: copy.unknown, exact: true }),
      ).toBeVisible();
      await search.fill(mobile ? 'Frenchie' : 'פרנצ׳י');
      const picked = dialog.getByRole('button', {
        name: copy.picked,
        exact: true,
      });
      const icon = picked.locator('img');
      await expect(icon).toHaveAttribute('src', '/hea.svg');
      await expect
        .poll(() =>
          icon.evaluate((image: HTMLImageElement) => image.naturalWidth),
        )
        .toBeGreaterThan(0);
      await capture(page, variant + '-breed-catalog', true);
      if (mobile) await picked.tap();
      else {
        await search.press('Tab');
        await expect(picked).toBeFocused();
        await picked.press('Enter');
      }
      await expect(dialog).toBeHidden();
      await expect(breed).toHaveValue(copy.picked);

      await page.getByRole('button', { name: t('language') }).click();
      await expect(page.getByLabel(translated('dogBread'))).toHaveValue(
        copy.picked,
      );
      await expect(page.getByLabel(translated('dogName'))).toHaveValue(
        'Demo Fern',
      );
      await expect(page.getByLabel(translated('dogAge'))).toHaveValue('3');
      await page.getByRole('button', { name: translated('language') }).click();

      const create = page.waitForResponse((response) =>
        response.url().endsWith('/api/dogs/create'),
      );
      await page
        .getByRole('button', { name: t('addDog'), exact: true })
        .click();
      expect((await create).ok()).toBe(true);
      const fern = page.getByRole('link', { name: /Demo Fern/ });
      await expect(fern).toBeVisible();
      await page.reload();
      await fern.click();
      await expect(breed).toHaveValue(copy.picked);
      await browse.click();
      await dialog
        .getByRole('button', { name: copy.unknown, exact: true })
        .click();
      await expect(dialog).toBeHidden();
      await expect(breed).toHaveValue(copy.unknown);
      await browse.click();
      await dialog
        .getByRole('button', { name: copy.mixed, exact: true })
        .click();
      await expect(dialog).toBeHidden();
      await expect(breed).toHaveValue(copy.mixed);
      await browse.click();
      await search.fill('Demo unlisted type 0042');
      await expect(dialog.getByRole('status')).toHaveText(copy.empty);
      await dialog.getByRole('button', { name: copy.manual }).click();
      await expect(breed).toBeFocused();
      await expect(breed).toHaveValue(copy.mixed);
      const custom = 'Demo custom type · דגם';
      await breed.fill(custom);
      const save = page.getByRole('button', { name: t('save'), exact: true });
      await save.click();
      await expect(fern).toBeVisible();
      await page.reload();
      await fern.click();
      await expect(breed).toHaveValue(custom);

      await page.goto('/app/dogs/legacy');
      await expect(breed).toHaveValue(legacy);
      await browse.click();
      await page.keyboard.press('Escape');
      await expect(browse).toBeFocused();
      await expect(breed).toHaveValue(legacy);
      await page.getByLabel(t('dogAge')).fill('5');
      const update = page.waitForResponse((response) =>
        response.url().endsWith('/api/dogs/update'),
      );
      await save.click();
      expect((await update).ok()).toBe(true);
      const birch = page.getByRole('link', { name: /Demo Birch/ });
      await expect(birch).toBeVisible();
      await page.reload();
      await birch.click();
      await expect(breed).toHaveValue(legacy);
      await expect(page.getByLabel(t('dogAge'))).toHaveValue('5');
      expect((await existing.get()).get('dogBread')).toBe(legacy);
      expect(failures).toEqual([]);
      await context.close();
    },
  );
}
