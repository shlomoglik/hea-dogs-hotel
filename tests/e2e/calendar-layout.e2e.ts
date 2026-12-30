import { expect, test } from '@playwright/test';
import { displayDay, hotelDay, moveDay } from '../../src/lib/boarding/dates';
import { shiftMonth } from '../../src/lib/boarding/calendar';
import { capture, labels, login, open, token } from './helpers';

for (const [lang, mobile, dateNumber] of [
  ['he', true, '05'],
  ['he', false, '10'],
  ['en', true, '15'],
  ['en', false, '20'],
] as const) {
  const variant = lang + (mobile ? '-mobile' : '-desktop');
  test(
    'calendar day counts and selected bookings · ' + variant,
    async ({ browser, request }) => {
      const uid = 'demo-calendar-layout-' + variant;
      const name = 'Demo Calendar ' + variant;
      const [guest, manager] = await Promise.all([
        token(uid),
        token('demo-manager'),
      ]);
      const call = (
        auth: string,
        path: string,
        method: string,
        data: unknown,
      ) =>
        request.fetch('/api/' + path, {
          method,
          data,
          headers: { Authorization: 'Bearer ' + auth },
        });
      const dogs = await call(guest, 'dogs/create', 'POST', [
        { dogName: name, dogAge: '5', dogGender: 'Male', dogBread: 'Mixed' },
        {
          dogName: name + ' Two',
          dogAge: '4',
          dogGender: 'Female',
          dogBread: 'Mixed',
        },
      ]);
      expect(dogs.ok()).toBe(true);
      const { ids } = await dogs.json();
      const today = hotelDay();
      const day = shiftMonth(today, 7).slice(0, 7) + '-' + dateNumber;
      const next = moveDay(day, 1);
      async function book(
        startDate: string,
        endDate: string,
        dogIds: string[],
      ) {
        const response = await call(guest, 'invitation/create', 'POST', {
          startDate,
          endDate,
          dogIds,
          ownerName: 'Demo',
          phone: '0500000000',
          sHour: '08:00',
          eHour: '10:00',
          status: 'send_for_confirmation',
        });
        expect(response.ok()).toBe(true);
        const { id } = await response.json();
        expect(
          (
            await call(manager, 'admin/invitations/status', 'PATCH', {
              ownerId: uid,
              id,
              status: 'confirmed',
              revision: 1,
            })
          ).ok(),
        ).toBe(true);
      }
      await book(day, day, ids);
      await book(next, moveDay(next, 1), [ids[0]]);
      const flag = (mode: string, revision: number) =>
        call(manager, 'admin/restrictions/update', 'PATCH', {
          day,
          mode,
          revision,
          reason: 'Synthetic calendar flag',
        });
      expect((await flag('review', 0)).ok()).toBe(true);
      const { page, context, failures } = await open(browser, lang, mobile);
      const t = labels(lang);
      try {
        await login(page, lang, 'demo-desk');
        await page.getByRole('link', { name: t('operations') }).click();
        await page
          .getByRole('navigation')
          .getByRole('link', { name: t('calendar'), exact: true })
          .click();
        const cell = (date: string) =>
          page.locator('[data-date="' + date + '"]');
        for (let month = 0; month < 7; month++)
          await page
            .getByRole('button', { name: t('next'), exact: true })
            .click();
        await expect(cell(day)).toHaveAccessibleName(
          [
            displayDay(day, lang),
            t('forecast'),
            t('pending') + ': 0',
            t('arrivals') + ': 2',
            t('departures') + ': 2',
            t('dayCare') + ': 2',
            t('nights') + ': 0',
            t('review'),
          ].join(', '),
        );
        await expect(cell(day).locator('svg')).toHaveCount(3);
        if (next.slice(0, 7) === day.slice(0, 7)) {
          await expect(cell(next)).toHaveAccessibleName(
            new RegExp(t('nights') + ': 1'),
          );
        }
        await cell(day).press('Enter');
        await expect(cell(day)).toHaveAttribute('aria-pressed', 'true');
        await expect(
          page.locator('.flagText').getByText('Synthetic calendar flag'),
        ).toBeVisible();
        await expect(
          page.getByRole('button', {
            name: t('dayCare') + ' · 2',
            exact: true,
          }),
        ).toBeVisible();
        await expect(
          page.getByRole('button', {
            name: t('departures') + ' · 2',
            exact: true,
          }),
        ).toBeVisible();
        await page
          .getByRole('button', { name: t('arrivals') + ' · 2', exact: true })
          .click();
        await expect(
          page.locator('article.staffBooking').filter({ hasText: name }),
        ).toHaveCount(1);
        const calendar = await page.locator('.month').boundingBox();
        const list = await page.locator('.segmented').boundingBox();
        expect(calendar && list).toBeTruthy();
        if (mobile) expect(list!.y).toBeGreaterThan(calendar!.y);
        else if (lang === 'he')
          expect(calendar!.x).toBeGreaterThan(list!.x + list!.width);
        else expect(list!.x).toBeGreaterThan(calendar!.x + calendar!.width);
        await capture(page, variant + '-compact-calendar', true);
        if (mobile) {
          await page.evaluate(() => window.scrollTo(0, 0));
          await capture(page, variant + '-compact-calendar-month', true);
        }
        await page
          .getByRole('button', { name: t('nights') + ' · 0', exact: true })
          .click();
        await expect(page.getByText(t('emptyGroup'))).toBeVisible();
        await page
          .getByRole('button', { name: t('next'), exact: true })
          .click();
        await expect(cell(day)).toHaveCount(0);
        await page
          .getByRole('button', { name: t('previous'), exact: true })
          .click();
        await expect(cell(day)).toBeVisible();
        const empty = page
          .locator('.monthGrid button:not(.flagged)')
          .filter({ hasNot: page.locator('svg') })
          .first();
        await empty.click();
        await expect(empty).toHaveAttribute('aria-pressed', 'true');
        await expect(
          page.getByRole('button', {
            name: t('pending') + ' · 0',
            exact: true,
          }),
        ).toBeVisible();
        expect(failures).toEqual([]);
      } finally {
        await context.close();
        expect((await flag('clear', 1)).ok()).toBe(true);
      }
    },
  );
}
