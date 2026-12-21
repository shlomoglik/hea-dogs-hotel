import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { capture, labels, open, selectMixedBreed, enterDogAge } from './helpers';
import { hotelDay, moveDay } from '../../src/lib/boarding/dates';

for (const lang of ['he', 'en'] as const) {
  test(
    'sign up, save profile and submit a multi-dog draft in ' + lang,
    async ({ browser }) => {
      const { context, page, failures } = await open(browser, lang, true);
      const t = labels(lang);
      const password = 'Synthetic-' + randomUUID();
      const signup = page.getByRole('button', {
        name: t('signup'),
        exact: true,
      });
      await signup.click();
      await page
        .getByLabel(t('email'))
        .fill('demo-draft-' + lang + '@example.test');
      await page.locator('[name=password]').fill(password);
      await page.locator('[name=repeat]').fill(password);
      await signup.click();
      await page.getByRole('link', { name: t('profile'), exact: true }).click();
      await page.getByLabel(t('ownerName')).fill('Demo Pair');
      await page.getByLabel(t('phone')).fill('0500000000');
      await page.getByLabel(t('identityNumber')).fill('000000007');
      await page.getByRole('button', { name: t('save') }).click();
      await expect(page.getByText(t('saved'))).toBeVisible();
      await page.reload();
      await expect(page.getByLabel(t('identityNumber'))).toHaveValue(
        '000000007',
      );
      await page.getByRole('link', { name: t('home'), exact: true }).click();
      await page.getByRole('link', { name: t('newBooking') }).click();
      await page.getByLabel(t('startDate')).fill(moveDay(hotelDay(), 1));
      await page.getByLabel(t('endDate')).fill(moveDay(hotelDay(), 4));
      for (const name of ['Oak', 'Cedar']) {
        await page
          .getByRole('button', { name: t('addDog'), exact: true })
          .click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel(t('dogName')).fill(name);
        await selectMixedBreed(page, lang);
        await enterDogAge(page, lang, '5');
        const choice = dialog.getByRole('combobox', { name: t('dogGender') });
        await choice.press('Enter');
        await expect(
          page.getByRole('listbox', { name: t('dogGender'), exact: true }),
        ).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(choice).toBeFocused();
        await expect(dialog.getByLabel(t('dogName'))).toHaveValue(name);
        await choice.tap();
        await page.getByRole('option', { name: t('Male'), exact: true }).tap();
        await dialog
          .getByRole('button', { name: t('addDog'), exact: true })
          .click();
        await expect(
          page.getByRole('checkbox', { name: new RegExp(name) }),
        ).toBeChecked();
      }
      await expect(page.getByLabel(t('phone'))).toHaveValue('0500000000');
      await page.getByRole('button', { name: t('saveDraft') }).click();
      await expect(page.getByRole('button', { name: t('edit') })).toBeVisible();
      await page.reload();
      await page.getByRole('button', { name: t('edit') }).click();
      await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(
        2,
      );
      await capture(page, lang + '-mobile-multi-dog');
      await page.getByLabel(t('notes')).fill('Two leads · שתי רצועות');
      await page.getByRole('button', { name: t('submit') }).click();
      await expect(page.getByText(t('waiting'))).toBeVisible();
      await page.reload();
      await expect(page.getByText('Two leads · שתי רצועות')).toBeVisible();
      await expect(page.getByText('Oak', { exact: true })).toBeVisible();
      await expect(page.getByText('Cedar', { exact: true })).toBeVisible();
      expect(failures).toEqual([]);
      await context.close();
    },
  );
}
