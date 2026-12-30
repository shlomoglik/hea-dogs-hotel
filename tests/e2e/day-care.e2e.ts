import { expect, test } from '@playwright/test';
import { open, token, capture, login, labels } from './helpers';
import { hotelDay } from '../../src/lib/boarding/dates';

for (const lang of ['he', 'en'] as const)
  for (const mobile of [true, false]) {
    const variant = lang + (mobile ? '-mobile' : '-desktop');
    test(
      'Day care draft, validation and review ' + variant,
      async ({ browser, request }) => {
        const uid = 'demo-day-care-' + variant;
        const name = 'Sunny ' + variant;
        const result = await request.post('/api/dogs/create', {
          headers: { Authorization: 'Bearer ' + (await token(uid)) },
          data: [
            {
              dogName: name,
              dogAge: '3',
              dogGender: 'Female',
              dogBread: 'Mixed',
            },
          ],
        });
        expect(result.ok()).toBeTruthy();
        const { page, context, failures } = await open(browser, lang, mobile);
        const t = labels(lang);
        try {
          await login(page, lang, uid);
          await page.getByRole('link', { name: t('newBooking') }).click();
          await page.getByRole('checkbox', { name: new RegExp(name) }).check();
          await page.getByLabel(t('ownerName')).fill('Demo');
          await page.getByLabel(t('phone')).fill('0500000000');
          await page.getByLabel(t('notes')).fill(name);
          await page.getByRole('radio', { name: t('dayCare') }).press('Space');
          await page.getByLabel(t('startDate')).fill(hotelDay());
          await page.getByLabel(t('sHour')).fill('08:00');
          await page.getByLabel(t('eHour')).fill('08:00');
          const draft = page.getByRole('button', { name: t('saveDraft') });
          await draft.click();
          await expect(
            page.getByRole('alert').filter({ hasText: t('sameDayTimes') }),
          ).toHaveText(t('sameDayTimes'));
          await page
            .getByRole('group', { name: t('service') })
            .evaluate((el) => el.scrollIntoView({ block: 'start' }));
          await capture(page, variant + '-day-care-validation');
          await page.getByLabel(t('eHour')).fill('17:00');
          await draft.click();
          await expect(
            page.getByText(t('dayCare'), { exact: true }),
          ).toBeVisible();
          await capture(page, variant + '-day-care-details');
          await page.getByRole('button', { name: t('edit') }).click();
          await expect(
            page.getByRole('radio', { name: t('dayCare') }),
          ).toBeChecked();
          await expect(page.getByLabel(t('notes'))).toHaveValue(name);
          await page
            .getByRole('button', { name: t('submit'), exact: true })
            .click();
          await expect(page.getByText(t('waiting'))).toBeVisible();
          expect(failures).toEqual([]);
        } finally {
          await context.close();
        }
        const desk = await open(browser, lang, mobile);
        try {
          await login(desk.page, lang, 'demo-desk');
          await desk.page.getByRole('link', { name: t('operations') }).click();
          await desk.page
            .getByRole('navigation')
            .getByRole('link', { name: t('requests'), exact: true })
            .click();
          await desk.page.getByRole('combobox', { name: t('service') }).click();
          await desk.page
            .getByRole('option', { name: t('dayCare'), exact: true })
            .click();
          await desk.page.getByLabel(t('search')).fill(name);
          const card = desk.page
            .locator('article.staffBooking')
            .filter({ hasText: name });
          await expect(
            card.getByText(t('dayCare'), { exact: true }),
          ).toBeVisible();
          await card.scrollIntoViewIfNeeded();
          await capture(desk.page, variant + '-day-care-list');
          for (const key of ['approve', 'checkIn', 'checkOut'] as const) {
            await card
              .getByRole('button', { name: t(key), exact: true })
              .click();
            await desk.page
              .getByRole('dialog')
              .getByRole('button', { name: t('confirmAction') })
              .click();
            await expect(desk.page.getByRole('dialog')).toHaveCount(0);
          }
          await expect(card.locator('.status')).toHaveText(t('done'));
          expect(desk.failures).toEqual([]);
        } finally {
          await desk.context.close();
        }
      },
    );
  }
