import { expect, test } from '@playwright/test';
import { capture, labels, login, open, token } from './helpers';
import { hotelDay, moveDay } from '../../src/lib/boarding/dates';

for (const lang of ['he', 'en'] as const)
  for (const mobile of [false, true]) {
    const variant = lang + '-' + (mobile ? 'mobile' : 'desktop');
    test(
      'booking date and time fields from home in ' + variant,
      async ({ browser, request }) => {
        const uid = 'demo-booking-dates-' + variant;
        const bearer = await token(uid);
        const dog = await request.post('/api/dogs/create', {
          headers: { Authorization: 'Bearer ' + bearer },
          data: [
            {
              dogName: 'Sage',
              dogGender: 'SpayedFemale',
              dogAge: '4',
              dogBread: 'Mixed',
            },
          ],
        });
        expect(dog.ok()).toBe(true);
        const { context, page, failures } = await open(browser, lang, mobile);
        const t = labels(lang);
        await login(page, lang, uid);
        await page
          .getByRole('link', { name: t('newBooking'), exact: true })
          .click();
        await page.getByRole('checkbox', { name: /Sage/ }).check();
        const today = hotelDay();
        const start = moveDay(today, 12),
          end = moveDay(today, 14);
        await page.getByLabel(t('startDate')).fill(start);
        await page.getByLabel(t('sHour')).fill('08:17');
        // A reference day or the clock's first option must not become input.
        const departure = page.getByLabel(t('endDate'));
        const leaving = page.getByLabel(t('eHour'));
        const departureDialog = page.getByRole('dialog', {
          name: t('pickDepartureDate'),
        });
        const clockDialog = page.getByRole('dialog', {
          name: t('pickDepartureTime'),
        });
        await departure.press('Alt+ArrowDown');
        await expect(
          departureDialog.getByRole('button', { name: t('applyChoice') }),
        ).toBeDisabled();
        await expect(
          departureDialog.getByRole('gridcell', { selected: true }),
        ).toHaveCount(0);
        await page.keyboard.press('Enter');
        await departureDialog
          .getByRole('button', { name: t('applyChoice') })
          .click();
        await expect(departure).toHaveValue(start);
        await expect(departure).toBeFocused();
        const formError = page.locator('form').getByRole('alert');
        const draft = page.getByRole('button', {
          name: t('saveDraft'),
          exact: true,
        });
        if (mobile) await page.setViewportSize({ width: 320, height: 568 });
        await draft.click();
        await expect(departure).toBeFocused();
        await page.getByRole('radio', { name: t('dayCare') }).press('Space');
        await expect(departure).toHaveCount(0);
        await draft.click();
        await expect(leaving).toBeFocused();
        await expect(formError).toHaveText(t('sameDayTimes'));
        await expect(formError).toBeInViewport({ ratio: 1 });
        if (mobile) {
          await capture(page, variant + '-compact-error');
          await page.setViewportSize({ width: 568, height: 320 });
        }
        await leaving.press('Alt+ArrowDown');
        await expect(
          clockDialog.getByRole('button', { name: t('applyChoice') }),
        ).toBeDisabled();
        await expect(clockDialog.getByRole('option').first()).toBeInViewport({
          ratio: 1,
        });
        await clockDialog
          .getByRole('listbox')
          .first()
          .getByRole('option')
          .nth(9)
          .click();
        await clockDialog.getByRole('button', { name: t('cancel') }).click();
        await expect(leaving).toBeFocused();
        await expect(leaving).toHaveValue('');
        if (mobile) await page.setViewportSize({ width: 390, height: 844 });
        await page.getByRole('radio', { name: t('boarding') }).check();
        await departure.fill(end);
        await page.getByLabel(t('eHour')).fill('09:42');
        await page.getByRole('heading', { name: t('stayDates') }).click();
        await page
          .getByLabel(t('sHour'))
          .evaluate((e) => e.scrollIntoView({ block: 'center' }));
        await capture(page, variant + '-booking-controls');
        const startInput = page.getByLabel(t('startDate'));

        const width = await page.evaluate(
          () => document.documentElement.clientWidth,
        );

        const time = page.getByLabel(t('sHour'));
        const notes = 'Keep original text · הערת בדיקה';
        await page.getByLabel(t('ownerName')).fill('Demo Guest');
        await page.getByLabel(t('phone')).fill('0500000000');
        await page.getByLabel(t('notes')).fill(notes);
        await startInput.fill('31/02/2032');
        await draft.click();
        await expect(startInput).toBeFocused();
        await expect(startInput).toHaveAccessibleDescription(
          t('invalidDate') + ' ' + t('dayFormat'),
        );
        await expect(formError).toHaveText(t('invalidDate'));
        await expect(startInput).toHaveValue('31/02/2032');
        await expect(startInput).toHaveAttribute('aria-invalid', 'true');
        await startInput.fill(start.split('-').reverse().join('/'));
        await expect(startInput).toHaveAttribute('aria-invalid', 'false');
        await startInput.fill(start);
        await startInput.evaluate((e) => e.scrollIntoView({ block: 'center' }));
        const before = await startInput.boundingBox();
        await startInput.press('Alt+ArrowDown');
        const calendar = page.getByRole('dialog', {
          name: t('pickArrivalDate'),
        });
        const selectedDay = calendar.getByRole('gridcell', { selected: true });
        await expect(selectedDay).toBeFocused();
        await capture(page, variant + '-calendar-choice', true);
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Enter');
        await page.keyboard.press('Escape');
        await expect(calendar).toHaveCount(0);
        await expect(startInput).toBeFocused();
        await expect(startInput).toHaveValue(start);
        expect(await startInput.boundingBox()).toEqual(before);
        expect(
          await page.evaluate(() => document.documentElement.clientWidth),
        ).toBe(width);
        const calendarButton = page.getByRole('button', {
          name: t('pickArrivalDate'),
        });
        if (mobile) await calendarButton.tap();
        else await calendarButton.click();
        const nextStart = moveDay(start, start.endsWith('-01') ? 1 : -1);
        const choice = calendar.getByRole('gridcell').filter({
          hasText: new RegExp('^' + Number(nextStart.slice(-2)) + '$'),
        });
        if (mobile) await choice.tap();
        else await choice.click();
        await calendar.getByRole('button', { name: t('applyChoice') }).click();
        await expect(startInput).toHaveValue(nextStart);
        await expect(calendarButton).toBeFocused();
        const clockButton = page.getByRole('button', {
          name: t('pickArrivalTime'),
        });
        await clockButton.click();
        const clock = page.getByRole('dialog', { name: t('pickArrivalTime') });
        const hours = clock.getByRole('listbox').first();
        const minutes = clock.getByRole('listbox').last();
        await expect(hours).toHaveAccessibleName(
          lang === 'he' ? /שעות/ : /hours/i,
        );
        await expect(minutes).toHaveAccessibleName(
          lang === 'he' ? /דקות/ : /minutes/i,
        );
        await expect(hours.getByRole('option')).toHaveCount(24);
        await expect(minutes.getByRole('option')).toHaveCount(60);
        await capture(page, variant + '-clock-choice', true);
        if (mobile) {
          await page.setViewportSize({ width: 568, height: 320 });
          for (const list of [hours, minutes])
            await expect(
              list.getByRole('option', { selected: true }),
            ).toBeInViewport({ ratio: 1 });
          await capture(page, variant + '-landscape-clock');
          await page.setViewportSize({ width: 390, height: 844 });
          await minutes.getByRole('option').filter({ hasText: /^18$/ }).tap();
        } else {
          await expect(
            hours.getByRole('option', { selected: true }),
          ).toBeFocused();
          await page.keyboard.press('Tab');
          await expect(
            minutes.getByRole('option', { selected: true }),
          ).toBeFocused();
          await page.keyboard.press('ArrowDown');
          await page.keyboard.press('Enter');
        }
        await clock.getByRole('button', { name: t('applyChoice') }).click();
        await expect(page.getByLabel(t('sHour'))).toHaveValue('08:18');
        await clockButton.click();
        await clock.getByRole('button', { name: t('clearChoice') }).click();
        await expect(page.getByLabel(t('sHour'))).toHaveValue('');

        await expect(clockButton).toBeFocused();
        await time.fill('08:');
        await draft.click();
        await expect(time).toBeFocused();
        await expect(formError).toHaveText(t('invalidTime'));
        await time.evaluate((e) => e.scrollIntoView({ block: 'center' }));
        await capture(page, variant + '-booking-time-error');
        const alt = lang === 'he' ? 'en' : 'he';
        const other = labels(alt);
        await page.getByRole('button', { name: t('language') }).click();
        await expect(page.locator('html')).toHaveAttribute(
          'dir',
          alt === 'he' ? 'rtl' : 'ltr',
        );
        await expect(formError).toHaveText(other('invalidTime'));
        await expect(page.getByLabel(other('sHour'))).toHaveValue('08:');
        await expect(page.getByLabel(other('startDate'))).toHaveValue(
          nextStart,
        );
        await expect(page.getByLabel(other('endDate'))).toHaveValue(end);
        await expect(page.getByLabel(other('eHour'))).toHaveValue('09:42');
        await expect(page.getByLabel(other('notes'))).toHaveValue(notes);
        await expect(page.getByLabel(other('phone'))).toHaveValue('0500000000');
        await expect(page.getByLabel(other('ownerName'))).toHaveValue(
          'Demo Guest',
        );
        await expect(
          page.getByRole('checkbox', { name: /Sage/ }),
        ).toBeChecked();
        await page.getByRole('button', { name: other('language') }).click();
        await time.fill('8:17');
        await expect(formError).toHaveCount(0);
        await startInput.fill(nextStart.split('-').reverse().join('/'));
        await draft.click();
        await expect(
          page.getByRole('button', { name: t('edit') }),
        ).toBeVisible();
        await page.reload();
        await page.getByRole('button', { name: t('edit') }).click();
        await expect(startInput).toHaveValue(nextStart);
        await expect(time).toHaveValue('08:17');
        await expect(page.getByLabel(t('endDate'))).toHaveValue(end);
        await expect(page.getByLabel(t('eHour'))).toHaveValue('09:42');
        await expect(page.getByLabel(t('notes'))).toHaveValue(notes);
        await expect(page.getByLabel(t('phone'))).toHaveValue('0500000000');
        await expect(
          page.getByRole('checkbox', { name: /Sage/ }),
        ).toBeChecked();
        await time.evaluate((e) => e.scrollIntoView({ block: 'center' }));
        await capture(page, variant + '-booking-draft-reopened');
        expect(failures).toEqual([]);
        await context.close();
      },
    );
  }
