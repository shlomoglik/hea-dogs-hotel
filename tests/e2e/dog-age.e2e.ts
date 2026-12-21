import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import admin from '../../src/lib/firebase/admin';
import { hotelDay } from '../../src/lib/boarding/dates';
import { shiftMonth } from '../../src/lib/boarding/calendar';
import {
  capture,
  labels,
  login,
  open,
  selectMixedBreed,
  token,
} from './helpers';

for (const lang of ['he', 'en'] as const) {
  test('sets and reopens structured dog age · ' + lang, async ({ browser }) => {
    const uid = 'demo-structured-age-' + lang;
    const mobile = lang === 'he';
    const t = labels(lang);
    const { context, page, failures } = await open(browser, lang, mobile);
    try {
      await login(page, lang, uid);
      await page.getByRole('link', { name: t('addDog'), exact: true }).click();
      await page.getByLabel(t('dogName')).fill('Demo Puppy');
      await selectMixedBreed(page, lang);
      await page.getByRole('combobox', { name: t('dogGender') }).click();
      await page
        .getByRole('option', { name: t('Female'), exact: true })
        .click();
      const field = page.getByRole('button', { name: t('dogAge') + ':' });
      if (mobile) await field.tap();
      else await field.press('Enter');
      const dialog = page.getByRole('dialog', { name: t('chooseDogAge') });
      const apply = dialog.getByRole('button', { name: t('applyChoice') });
      await expect(dialog).toHaveCSS('direction', mobile ? 'rtl' : 'ltr');
      const mode = async (
        key: 'ageBirthDate' | 'ageBirthMonth' | 'ageEstimate',
      ) => {
        await dialog.getByRole('combobox', { name: t('ageMode') }).click();
        await page.getByRole('option', { name: t(key), exact: true }).click();
      };
      await mode('ageBirthDate');
      await dialog
        .getByLabel(t('ageBirthDate'), { exact: true })
        .fill('9999-12-01');
      await expect(apply).toBeDisabled();
      const birthDate = dialog.getByLabel(t('ageBirthDate'), { exact: true });
      await birthDate.fill('29/02/2024');
      const dateTitle = t('pickDate') + ' · ' + t('ageBirthDate');
      const dateTrigger = dialog.getByRole('button', { name: dateTitle });
      if (mobile) await dateTrigger.tap();
      else await birthDate.press('Alt+ArrowDown');
      const datePicker = page.getByRole('dialog', { name: dateTitle });
      await expect(datePicker).toBeVisible();
      await capture(page, lang + '-dog-birth-date', true);
      await page.keyboard.press('Escape');
      await expect(datePicker).toHaveCount(0);
      await expect(mobile ? dateTrigger : birthDate).toBeFocused();
      await expect(birthDate).toHaveValue('29/02/2024');
      await expect(apply).toBeEnabled();
      await mode('ageBirthMonth');
      const birthMonth = dialog.getByLabel(t('ageBirthMonth'), { exact: true });
      await birthMonth.fill('2024-02');
      const monthTitle = t('pickBirthMonth') + ' · ' + t('ageBirthMonth');
      const monthTrigger = dialog.getByRole('button', { name: monthTitle });
      if (mobile) await monthTrigger.tap();
      else await monthTrigger.press('Enter');
      const monthPicker = page.getByRole('dialog', { name: monthTitle });
      await expect(monthPicker.getByRole('radio')).toHaveCount(12);
      const march = monthPicker.getByRole('radio').nth(2);
      if (mobile) await march.tap();
      else await march.press('Enter');
      await capture(page, lang + '-dog-birth-month', true);
      await monthPicker.getByRole('button', { name: t('applyChoice') }).click();
      await expect(birthMonth).toHaveValue('2024-03');
      await mode('ageBirthDate');
      await expect(birthDate).toHaveValue('29/02/2024');
      await mode('ageBirthMonth');
      await expect(apply).toBeEnabled();
      await mode('ageEstimate');
      await dialog.getByLabel(t('ageMonths')).fill('12');
      await expect(apply).toBeDisabled();
      await dialog.getByLabel(t('ageMonths')).fill('4');
      await capture(page, lang + '-dog-age', true);
      await page.keyboard.press('Escape');
      await expect(field).toBeFocused();
      await expect(field).toContainText(t('chooseDogAge'));
      await field.click();
      await dialog.getByLabel(t('ageMonths')).fill('4');
      await apply.click();
      const create = page.waitForResponse('**/api/dogs/create');
      await page
        .getByRole('button', { name: t('addDog'), exact: true })
        .click();
      const created = await create;
      expect(created.ok()).toBe(true);
      const {
        ids: [id],
      } = await created.json();
      const dog = admin.firestore().doc('workspace/' + uid + '/dogs/' + id);
      const evidence = {
        kind: 'reported',
        version: 1,
        asOf: hotelDay(),
        years: 0,
        months: 4,
      };
      expect((await dog.get()).get('ageEvidence')).toEqual(evidence);
      expect((await dog.get()).get('ageDeclaration')).toBeUndefined();
      const puppy = page.getByRole('link', { name: /Demo Puppy/ });
      await puppy.click();
      await expect(field).toContainText('4');
      await page.clock.setFixedTime(
        new Date(shiftMonth(hotelDay(), 2) + 'T12:00:00Z'),
      );
      await page.reload();
      const expected = lang === 'he' ? 'כ־6 חודשים' : 'About 6 months';
      await expect(field).toHaveText(expected);
      await page.getByLabel(t('dogName')).fill('Demo Renamed Puppy');
      const update = page.waitForResponse('**/api/dogs/update');
      await page.getByRole('button', { name: t('save'), exact: true }).click();
      expect((await update).ok()).toBe(true);
      expect((await dog.get()).get('ageEvidence')).toEqual(evidence);
      await expect(
        page.getByRole('link', { name: /Demo Renamed Puppy/ }),
      ).toContainText(expected);
      expect(failures).toEqual([]);
    } finally {
      await context.close();
    }
  });
}

test('server validates precision, trusted anchors and dog ownership', async ({
  request,
}) => {
  const uid = 'demo-age-api';
  const [owner, stranger] = await Promise.all([
    token(uid),
    token('demo-age-other'),
  ]);
  const dog = {
    dogName: 'Demo',
    dogBread: 'Mixed',
    dogGender: 'Male',
    dogAge: '4',
  };
  const create = (ageDeclaration: unknown, key = randomUUID()) =>
    request.post('/api/dogs/create', {
      headers: { Authorization: 'Bearer ' + owner, 'Idempotency-Key': key },
      data: [{ ...dog, ageDeclaration }],
    });
  for (const invalid of [
    { kind: 'reported', years: 1, months: 1, asOf: '2024-02-29' },
    { kind: 'reported', years: 1, months: 12 },
    { kind: 'birth-date', date: '2023-02-29' },
    { kind: 'birth-date', date: '9999-01-01' },
    { kind: 'birth-month', month: '9999-01' },
    { kind: 'birth-month', month: '2024-02-01' },
  ])
    expect((await create(invalid)).status()).toBe(400);
  for (const declaration of [
    { kind: 'birth-date', date: '2024-02-29' },
    { kind: 'birth-month', month: '2024-02' },
    { kind: 'reported', years: 0, months: 3 },
  ]) {
    const key = randomUUID();
    const saved = await create(declaration, key);
    expect(saved.ok()).toBe(true);
    const result = await saved.json();
    expect(await (await create(declaration, key)).json()).toEqual(result);
    const dogId = result.ids[0];
    const ref = admin.firestore().doc('workspace/' + uid + '/dogs/' + dogId);
    const recorded = {
      ...declaration,
      version: 1,
      ...(declaration.kind === 'reported' ? { asOf: hotelDay() } : {}),
    };
    expect((await ref.get()).get('ageEvidence')).toEqual(recorded);
    const update = (bearer: string, age: string) =>
      request.patch('/api/dogs/update', {
        headers: { Authorization: 'Bearer ' + bearer },
        data: { ...dog, dogAge: age, dogId, revision: 1 },
      });
    expect((await update(stranger, '5')).status()).toBe(404);
    expect((await update(owner, '5')).ok()).toBe(true);
    expect((await ref.get()).get('ageEvidence')).toBeUndefined();
  }
});
