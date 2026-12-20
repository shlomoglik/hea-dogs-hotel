import { expect, test, type APIRequestContext } from '@playwright/test';
import admin from '../../src/lib/firebase/admin';
import { dayList, shiftMonth } from '../../src/lib/boarding/calendar';
import { displayDay, hotelDay } from '../../src/lib/boarding/dates';
import { handoffText } from '../../src/lib/boarding/handoffCopy';
import { weekdayForDate, type IWindow } from '../../src/lib/boarding/hours';
import { capture, labels, login, open, token } from './helpers';

const regular = {
  start: '08:00',
  end: '10:00',
  kind: 'regular',
  handoff: 'arrival',
} as const;
const appointment = {
  start: '13:00',
  end: '15:00',
  kind: 'appointment',
  handoff: 'arrival',
} as const;
const pickup = {
  start: '10:00',
  end: '12:00',
  kind: 'regular',
  handoff: 'pickup',
} as const;

async function signedIn(request: APIRequestContext, uid: string) {
  const bearer = await token(uid);
  return (path: string, method = 'GET', data?: unknown) =>
    request.fetch('/api/' + path, {
      method,
      data,
      headers: { Authorization: 'Bearer ' + bearer },
    });
}

test('projects only a bounded month of applicable operational hours', async ({
  request,
}) => {
  const month = shiftMonth(hotelDay(), 8).slice(0, 7);
  const day = month + '-08';
  const weekly = weekdayForDate(day);
  const endpoint = 'handoff-availability?month=' + month + '&handoff=arrival';
  const guest = await signedIn(request, 'demo-handoff-projection');
  const manager = await signedIn(request, 'demo-manager');
  const save = (date: string, windows: IWindow[] | null, revision: number) =>
    manager('admin/hours/update', 'PATCH', { day: date, windows, revision });
  expect((await request.get('/api/' + endpoint)).status()).toBe(401);
  expect((await guest(endpoint, 'PATCH', {})).status()).toBe(405);
  expect(
    (
      await guest('handoff-availability?month=2028-13&handoff=arrival')
    ).status(),
  ).toBe(400);
  expect((await guest(endpoint + '&notes=true')).status()).toBe(400);
  expect((await guest('admin/hours')).status()).toBe(403);
  const weeklyFixture = admin
    .firestore()
    .doc('settings/openingHours/days/' + weekly);
  await weeklyFixture.create({ day: weekly, windows: [], revision: 0 });
  expect((await save(day, [regular, appointment, pickup], 0)).ok()).toBe(true);
  const malformed = admin
    .firestore()
    .doc('settings/openingHours/days/' + month + '-17');
  await malformed.set({ note: 'Synthetic private note' });
  try {
    const response = await guest(endpoint);
    expect(response.ok()).toBe(true);
    expect(response.headers()['cache-control']).toContain('no-store');
    const projection = await response.json();
    expect(Object.keys(projection)).toEqual(dayList(day).days);
    expect(projection[day]).toEqual({
      kind: 'windows',
      windows: [
        { kind: 'regular', start: regular.start, end: regular.end },
        { kind: 'appointment', start: appointment.start, end: appointment.end },
      ],
    });
    expect(projection[month + '-09']).toEqual({ kind: 'unconfigured' });
    expect(projection[month + '-15']).toEqual({ kind: 'closed' });
    expect(projection[month + '-17']).toEqual({
      kind: 'schedule-needs-review',
    });
    const pickups = await guest(endpoint.replace('arrival', 'pickup'));
    expect((await pickups.json())[day]).toEqual({
      kind: 'windows',
      windows: [{ kind: 'regular', start: pickup.start, end: pickup.end }],
    });
    expect(JSON.stringify(projection)).not.toMatch(
      /revision|audit|private|actorId|handoff/,
    );
  } finally {
    await malformed.delete();
    expect((await save(day, null, 1)).ok()).toBe(true);
    await weeklyFixture.delete();
  }
});

for (const [lang, mobile, offset] of [
  ['he', true, 2],
  ['en', false, 3],
] as const) {
  test(
    'customer picks handoffs around an overnight closure · ' + lang,
    async ({ browser, request }) => {
      const uid = 'demo-handoff-picker-' + lang;
      const [guest, manager] = await Promise.all([
        signedIn(request, uid),
        signedIn(request, 'demo-manager'),
      ]);
      const month = shiftMonth(hotelDay(), offset).slice(0, 7);
      const start = month + '-08';
      const closed = month + '-09';
      const end = month + '-10';
      const save = (
        date: string,
        windows: IWindow[] | null,
        revision: number,
      ) =>
        manager('admin/hours/update', 'PATCH', {
          day: date,
          windows,
          revision,
        });
      expect((await save(start, [regular, appointment], 0)).ok()).toBe(true);
      expect((await save(closed, [], 0)).ok()).toBe(true);
      expect((await save(end, [pickup], 0)).ok()).toBe(true);
      expect(
        (
          await guest('dogs/create', 'POST', [
            {
              dogName: 'Demo Handoff',
              dogBread: 'Mixed',
              dogAge: '4',
              dogGender: 'Male',
            },
          ])
        ).ok(),
      ).toBe(true);

      const t = labels(lang);
      const { context, page, failures } = await open(browser, lang, mobile);
      try {
        await login(page, lang, uid);
        await page.getByRole('link', { name: t('newBooking') }).click();
        await page.getByRole('checkbox', { name: /Demo Handoff/ }).check();
        const arrivalDate = page.getByLabel(t('startDate'));
        await arrivalDate.fill(start);
        if (mobile)
          await page.getByRole('button', { name: t('pickArrivalDate') }).tap();
        else await arrivalDate.press('Alt+ArrowDown');
        const calendar = page.getByRole('dialog', {
          name: t('pickArrivalDate'),
        });
        const closedDay = calendar.getByRole('gridcell', {
          name:
            displayDay(closed, lang, true) +
            ' · ' +
            handoffText(lang, 'closed'),
        });
        await expect(closedDay).toBeDisabled();
        await expect(
          calendar.getByRole('gridcell').filter({ hasText: /^10$/ }),
        ).toBeDisabled();
        await expect(
          calendar.getByText(handoffText(lang, 'legend')),
        ).toBeVisible();
        await expect(calendar.getByText(t('appointment'))).toBeVisible();
        await capture(page, lang + '-handoff-calendar', true);
        for (const [label, target] of [
          [lang === 'he' ? 'חודש הבא' : 'Next month', shiftMonth(start, 1)],
          [lang === 'he' ? 'חודש קודם' : 'Previous month', start],
        ] as const) {
          const load = page.waitForResponse((response) =>
            response
              .url()
              .includes('handoff-availability?month=' + target.slice(0, 7)),
          );
          await calendar.getByRole('button', { name: label }).click();
          expect((await load).ok()).toBe(true);
        }
        await expect(closedDay).toBeDisabled();
        await calendar.getByRole('button', { name: t('applyChoice') }).click();
        await expect(arrivalDate).toHaveValue(start);

        const time = page.getByLabel(t('sHour'));
        await time.fill('07:15');
        await page.getByRole('button', { name: t('pickArrivalTime') }).click();
        const clock = page.getByRole('dialog', { name: t('pickArrivalTime') });
        const apply = clock.getByRole('button', { name: t('applyChoice') });
        await expect(
          clock.getByText(handoffText(lang, 'outside-time')),
        ).toBeVisible();
        await expect(apply).toBeDisabled();
        const hour = (text: string) =>
          clock
            .getByRole('listbox')
            .first()
            .getByRole('option')
            .filter({ hasText: new RegExp('^' + text + '$') });
        if (mobile) await hour('13').tap();
        else await hour('13').press('Enter');
        await expect(apply).toBeEnabled();
        await capture(page, lang + '-handoff-clock', true);
        await apply.click();
        await expect(time).toHaveValue('13:15');

        await time.fill('10:00');
        await page.getByRole('button', { name: t('pickArrivalTime') }).click();
        await expect(
          clock.getByText(handoffText(lang, 'boundary-needs-policy')),
        ).toBeVisible();
        await expect(apply).toBeEnabled();
        await clock.getByRole('button', { name: t('clearChoice') }).click();
        await expect(time).toHaveValue('');

        const pickupDate = page.getByLabel(t('endDate'));
        await page
          .getByRole('button', { name: t('pickDepartureDate') })
          .click();
        const departures = page.getByRole('dialog', {
          name: t('pickDepartureDate'),
        });
        await expect(
          departures.getByRole('gridcell').filter({ hasText: /^8$/ }),
        ).toBeDisabled();
        const choice = departures
          .getByRole('gridcell')
          .filter({ hasText: /^10$/ });
        if (mobile) await choice.tap();
        else await choice.press('Enter');
        await departures
          .getByRole('button', { name: t('applyChoice') })
          .click();
        await expect(pickupDate).toHaveValue(end);
        await page.getByLabel(t('ownerName')).fill('Demo Guest');
        await page.getByLabel(t('phone')).fill('0500000000');
        const submitted = page.waitForResponse('**/api/invitation/create');
        await page
          .getByRole('button', { name: t('submit'), exact: true })
          .click();
        const response = await submitted;
        expect(response.ok()).toBe(true);
        await expect(
          page.getByText(t('send_for_confirmation'), { exact: true }).first(),
        ).toBeVisible();
        expect(failures).toEqual([]);
      } finally {
        await context.close();
        for (const date of [start, closed, end])
          expect((await save(date, null, 1)).ok()).toBe(true);
      }
    },
  );
}
