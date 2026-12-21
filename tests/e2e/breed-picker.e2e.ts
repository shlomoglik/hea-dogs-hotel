import { expect, test } from '@playwright/test';
import admin from '../../src/lib/firebase/admin';
import { assertIsolated } from '../isolated';
import { capture, labels, login, open, token, enterDogAge } from './helpers';

assertIsolated();

for (const lang of ['he', 'en'] as const) {
  const mobile = lang === 'he';
  const variant = mobile ? 'he-mobile' : 'en-desktop';
  test(
    'uses the offline breed catalog from the customer dog profile · ' + variant,
    async ({ browser, request }) => {
      const uid = 'demo-breed-picker-' + variant;
      const t = labels(lang);
      const mixed = lang === 'he' ? 'מעורב' : 'Mixed breed';
      const unknown = lang === 'he' ? 'גזע לא ידוע' : 'Unknown breed';
      const breedName = lang === 'he' ? 'ספניאל שדה' : 'Field Spaniel';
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
        dogAge: '  about four  ',
        dogGender: 'Male',
        revision: 0,
      });

      await page.getByRole('link', { name: t('addDog'), exact: true }).click();
      await page.getByLabel(t('dogName')).fill('Demo Fern');
      await enterDogAge(page, lang, '3');
      await page.getByRole('combobox', { name: t('dogGender') }).click();
      await page
        .getByRole('option', { name: t('Female'), exact: true })
        .click();
      const browse = page.getByRole('button', {
        name: new RegExp('^' + t('dogBread') + ' '),
      });
      const before = await browse.boundingBox();
      const dialog = page.getByRole('dialog', { name: t('chooseBreed') });
      const search = dialog.getByRole('textbox', { name: t('searchBreeds') });
      const breed = page.locator('input[name=dogBread]');
      if (mobile) await browse.tap();
      else await browse.press('Enter');
      await expect(dialog).toHaveCSS('direction', mobile ? 'rtl' : 'ltr');
      await expect(search).toBeFocused();
      await expect(
        dialog.getByRole('button', { name: mixed, exact: true }),
      ).toBeVisible();
      await expect(
        dialog.getByRole('button', { name: unknown, exact: true }),
      ).toBeVisible();
      const external: string[] = [];
      page.on('request', (request) => {
        if (
          /commons\.wikimedia|upload\.wikimedia|creativecommons/.test(
            request.url(),
          )
        )
          external.push(request.url());
      });
      await search.fill(mobile ? 'Field Spaniel' : 'ספניאל שדה');
      const picked = dialog.getByRole('button', {
        name: breedName,
        exact: true,
      });
      const match = dialog.locator('li').filter({
        has: page.getByRole('button', { name: breedName, exact: true }),
      });
      const icon = match.locator('img');
      const imageUrl = new URL((await icon.getAttribute('src'))!, page.url());
      expect(imageUrl.origin).toBe(new URL(page.url()).origin);
      expect(imageUrl.pathname).toMatch(
        /^\/_next\/static\/media\/breed-wd-q29177\./,
      );
      const creditName = t('breedPhotoCredit') + ' · ' + breedName;
      const info = match.getByRole('button', { name: creditName, exact: true });
      const credit = dialog.getByRole('group', { name: creditName });
      const row = await match.boundingBox();
      await expect(credit).toHaveCount(0);
      if (mobile) await info.tap();
      else await info.hover();
      const source = credit.getByRole('link', { name: t('breedPhotoSource') });
      await expect(source).toHaveAttribute(
        'href',
        /^https:\/\/commons\.wikimedia\.org\//,
      );
      const license = credit.getByRole('link', { name: /^CC BY/ });
      await expect(license).toHaveAttribute(
        'href',
        /^https:\/\/creativecommons\.org\/licenses\//,
      );
      await expect(credit).toContainText(t('breedPhotoChanges'));
      expect(await match.boundingBox()).toEqual(row);
      await expect(breed).toHaveValue('');
      await capture(page, variant + '-breed-photo-credit', true);
      if (!mobile) {
        await source.hover();
        await expect(credit).toBeVisible();
        await search.hover();
        await expect(credit).toHaveCount(0);
        await search.press('Tab');
        await picked.press('Tab');
        await expect(info).toBeFocused();
        await expect(credit).toBeVisible();
        await info.press('Tab');
        await expect(source).toBeFocused();
        await source.press('Tab');
        await expect(license).toBeFocused();
        await license.press('Escape');
        await expect(info).toBeFocused();
        await expect(credit).toHaveCount(0);
      } else {
        await search.tap();
        await expect(credit).toHaveCount(0);
      }
      await expect(dialog.getByRole('textbox')).toHaveCount(1);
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
      await expect(breed).toHaveValue(breedName);
      await expect(browse).toBeFocused();
      expect(await browse.boundingBox()).toEqual(before);
      expect(external).toEqual([]);
      await expect(
        page.getByRole('textbox', { name: t('dogBread') }),
      ).toHaveCount(0);

      await page.getByRole('button', { name: t('language') }).click();
      await expect(
        page.getByRole('button', {
          name: translated('dogBread') + ' ' + breedName,
        }),
      ).toBeVisible();
      await expect(breed).toHaveValue(breedName);
      await expect(page.getByLabel(translated('dogName'))).toHaveValue(
        'Demo Fern',
      );
      await expect(
        page.getByRole('button', { name: translated('dogAge') + ':' }),
      ).toContainText('3');
      await page.getByRole('button', { name: translated('language') }).click();

      const create = page.waitForResponse((response) =>
        response.url().endsWith('/api/dogs/create'),
      );
      await page
        .getByRole('button', { name: t('addDog'), exact: true })
        .click();
      const created = await create;
      expect(created.ok()).toBe(true);
      const {
        ids: [id],
      } = await created.json();
      const savedDog = existing.parent.doc(id);
      expect((await savedDog.get()).get('breedSelection')).toEqual({
        origin: 'catalog',
        id: 'breed-wd-q29177',
      });
      const fern = page.getByRole('link', { name: /Demo Fern/ });
      await expect(fern).toBeVisible();
      await page.reload();
      await fern.click();
      await expect(breed).toHaveValue(breedName);
      await browse.click();
      await dialog.getByRole('button', { name: unknown, exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect(breed).toHaveValue(unknown);
      await browse.click();
      await dialog.getByRole('button', { name: mixed, exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect(breed).toHaveValue(mixed);
      await browse.click();
      await search.fill('Demo unsubmitted search');
      await expect(dialog.getByRole('status')).toHaveText(t('noResults'));
      await search.press('Enter');
      await expect(breed).toHaveValue(mixed);
      await dialog.getByRole('button', { name: t('manualBreed') }).click();
      const entry = dialog.getByRole('textbox', { name: t('manualBreedName') });
      await expect(entry).toBeFocused();
      await expect(entry).toHaveValue('');
      const useName = dialog.getByRole('button', { name: t('useBreedName') });
      await useName.click();
      await expect(entry).toHaveAttribute('aria-invalid', 'true');
      await entry.fill('   0042   ');
      await useName.click();
      await expect(entry).toHaveAttribute('aria-invalid', 'true');
      const custom = lang === 'he' ? 'דגם סינתטי' : 'Demo custom type';
      await entry.fill('Demo cancelled manual choice');
      await dialog.getByRole('button', { name: t('cancel') }).click();
      await expect(breed).toHaveValue(mixed);
      await browse.click();
      await dialog.getByRole('button', { name: t('manualBreed') }).click();
      await expect(entry).toHaveValue('');
      await entry.fill(custom);
      await useName.click();
      await expect(dialog).toBeHidden();
      await expect(breed).toHaveValue(custom);
      const save = page.getByRole('button', { name: t('save'), exact: true });
      await save.click();
      await expect(fern).toBeVisible();
      await page.reload();
      await fern.click();
      await expect(breed).toHaveValue(custom);
      expect((await savedDog.get()).get('breedSelection')).toEqual({
        origin: 'manual',
      });
      const suggestions = await request.get('/api/admin/breeds/suggestions', {
        headers: { Authorization: 'Bearer ' + (await token('demo-manager')) },
      });
      expect(suggestions.ok()).toBe(true);
      const { items } = await suggestions.json();
      const normalized = custom.toLowerCase();
      expect(
        items.find(({ name }: { name: string }) => name === normalized),
      ).toEqual({
        name: normalized,
        count: 1,
        status: 'pending',
      });
      for (const name of [
        'demo cancelled manual choice',
        'demo unsubmitted search',
        'field spaniel',
        'ספניאל שדה',
      ])
        expect(items.map((item: { name: string }) => item.name)).not.toContain(
          name,
        );

      await page.goto('/app/dogs/legacy');
      await expect(breed).toHaveValue(legacy);
      await browse.click();
      await page.keyboard.press('Escape');
      await expect(browse).toBeFocused();
      await expect(breed).toHaveValue(legacy);
      await page.getByLabel(t('dogName')).fill('Demo Birch Edited');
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
      await expect(
        page.getByRole('button', { name: t('dogAge') + ':' }),
      ).toContainText('about four');
      expect((await existing.get()).get('dogAge')).toBe('  about four  ');
      expect((await existing.get()).get('dogBread')).toBe(legacy);
      expect((await existing.get()).get('breedSelection')).toBeUndefined();
      expect(failures).toEqual([]);
      await context.close();
    },
  );
}
