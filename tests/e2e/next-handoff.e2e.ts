import { expect, test } from '@playwright/test';
import { capture, labels, login, open, token } from './helpers';
import { dayList, shiftMonth } from '../../src/lib/boarding/calendar';
import { displayDay, hotelDay, moveDay } from '../../src/lib/boarding/dates';
import { handoffText } from '../../src/lib/boarding/handoffCopy';
import { weekdayForDate, type IWindow } from '../../src/lib/boarding/hours';

for (const [lang, mobile, offset] of [
  ['he', true, 9],
  ['en', false, 10],
] as const) {
  test(
    'suggests a regular handoff without changing the draft until applied · ' +
      lang,
    async ({ browser, request }) => {
      const base = shiftMonth(hotelDay(), offset);
      // Use the last Saturday so one of the cases can cross a month boundary.
      const sat = dayList(base)
        .days.filter((day) => weekdayForDate(day) === 'sat')
        .at(-1)!;
      const fri = moveDay(sat, -1);
      const sun = moveDay(sat, 1);
      const mon = moveDay(sat, 2);
      const tue = moveDay(sat, 3);
      const auth = await token('demo-manager');
      const update = (
        day: string,
        windows: IWindow[] | null,
        revision: number,
      ) =>
        request.patch('/api/admin/hours/update', {
          headers: { Authorization: 'Bearer ' + auth },
          data: { day, windows, revision },
        });
      const fixtures: [string, IWindow[]][] = [
        [sat, []],
        [
          sun,
          [
            {
              kind: 'appointment',
              handoff: 'pickup',
              start: '08:00',
              end: '10:00',
            },
          ],
        ],
        [
          tue,
          [
            {
              kind: 'regular',
              handoff: 'pickup',
              start: '09:17',
              end: '11:00',
            },
          ],
        ],
      ];
      const t = labels(lang);
      const { page, context, failures } = await open(browser, lang, mobile);
      try {
        for (const [day, windows] of fixtures)
          expect((await update(day, windows, 0)).ok()).toBe(true);
        await login(page, lang, 'demo-next-handoff-' + lang);
        await page.getByRole('link', { name: t('newBooking') }).click();
        const start = page.getByLabel(t('startDate'));
        const end = page.getByLabel(t('endDate'));
        const endTime = page.getByLabel(t('eHour'));
        await start.fill(fri);
        await end.fill(sat);
        await endTime.fill('07:45');

        const choosePickup = page.getByRole('button', {
          name: t('pickDepartureDate'),
        });
        if (mobile) await choosePickup.tap();
        else await end.press('Alt+ArrowDown');
        const dialog = page.getByRole('dialog', {
          name: t('pickDepartureDate'),
        });
        const find = dialog.getByRole('button', {
          name: handoffText(lang, 'find-next'),
        });
        const apply = dialog.getByRole('button', {
          name: handoffText(lang, 'use-next'),
        });
        await find.click();
        await expect(
          dialog.getByText(displayDay(tue, lang, true), { exact: true }),
        ).toBeVisible();
        await expect(dialog.getByText('09:17', { exact: true })).toBeVisible();
        await expect(
          dialog.getByText(handoffText(lang, 'suggestion-only')),
        ).toBeVisible();
        await expect(end).toHaveValue(sat);
        await expect(endTime).toHaveValue('07:45');
        await capture(page, lang + '-next-handoff', true);
        await dialog.getByRole('button', { name: t('cancel') }).click();
        await expect(end).toHaveValue(sat);

        await choosePickup.click();
        await expect(apply).toHaveCount(0);
        await find.click();
        if (mobile) await apply.tap();
        else await apply.press('Enter');
        await expect(end).toHaveValue(tue);
        await expect(endTime).toHaveValue('09:17');
        await expect(start).toHaveValue(fri);
        await expect(choosePickup).toBeFocused();
        await choosePickup.click();
        await expect(
          dialog.getByText(displayDay(tue, lang, true), { exact: true }),
        ).toBeVisible();
        await dialog.getByRole('button', { name: t('cancel') }).click();

        // Within this range there are no configured arrival windows. A blank
        // day and a pickup-only appointment cannot be offered as regular arrivals.
        await start.fill(mon);
        await page.getByRole('button', { name: t('pickArrivalDate') }).click();
        const arrival = page.getByRole('dialog', {
          name: t('pickArrivalDate'),
        });
        await arrival
          .getByRole('button', { name: handoffText(lang, 'find-next') })
          .click();
        await expect(
          arrival.getByText(handoffText(lang, 'no-next')),
        ).toBeVisible();
        await expect(
          arrival.getByRole('button', { name: handoffText(lang, 'use-next') }),
        ).toHaveCount(0);
        expect(failures).toEqual([]);
      } finally {
        await context.close();
        for (const [day] of fixtures)
          expect((await update(day, null, 1)).ok()).toBe(true);
      }
    },
  );
}
