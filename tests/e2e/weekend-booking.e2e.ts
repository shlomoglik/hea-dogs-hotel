import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import admin from '../../src/lib/firebase/admin';
import { dayList, shiftMonth } from '../../src/lib/boarding/calendar';
import { displayDay, hotelDay, moveDay } from '../../src/lib/boarding/dates';
import { handoffText } from '../../src/lib/boarding/handoffCopy';
import { weekdayForDate } from '../../src/lib/boarding/hours';
import { assertIsolated } from '../isolated';
import { capture, labels, login, open, token } from './helpers';

assertIsolated();

async function withoutFocusRefresh(page: Page) {
  await page.evaluate(() => {
    window.addEventListener(
      'focus',
      (event) => {
        if (event.target === window) event.stopImmediatePropagation();
      },
      true,
    );
  });
}

function observe(page: Page, path: string) {
  const counts = { reads: 0, listens: 0, navigations: 0 };
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (
      url.origin === 'http://127.0.0.1:8180' &&
      url.pathname.endsWith('/Listen/channel')
    )
      counts.listens++;
  });
  page.on('response', (response) => {
    if (
      response.ok() &&
      response.request().method() === 'GET' &&
      new URL(response.url()).pathname === path
    )
      counts.reads++;
  });
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) counts.navigations++;
  });
  return counts;
}

for (const [lang, mobile, offset] of [
  ['en', false, 5],
  ['he', true, 6],
] as const) {
  test(
    'two dogs board across a closed handoff day with live approval and exact consent · ' +
      lang,
    async ({ browser, request }) => {
      test.setTimeout(90000);
      const t = labels(lang);
      const db = admin.firestore();
      const uid = 'demo-weekend-' + lang;
      const names = ['Demo Weekend Cedar ' + lang, 'Demo Weekend Fig ' + lang];
      const [owner, manager] = await Promise.all([
        token(uid),
        token('demo-manager'),
      ]);
      const post = (
        path: string,
        bearer: string,
        data: unknown,
        method = 'POST',
      ) =>
        request.fetch('/api/' + path, {
          method,
          data,
          headers: { Authorization: 'Bearer ' + bearer },
        });
      const first = shiftMonth(hotelDay(), offset);
      const fri = dayList(first)
        .days.slice(7, 14)
        .find((date) => weekdayForDate(date) === 'fri')!;
      const sat = moveDay(fri, 1);
      const sun = moveDay(fri, 2);
      const schedules = [
        [
          fri,
          [
            {
              start: '08:00',
              end: '10:00',
              kind: 'regular',
              handoff: 'arrival',
            },
          ],
        ],
        [sat, []],
        [
          sun,
          [
            {
              start: '09:00',
              end: '11:00',
              kind: 'regular',
              handoff: 'pickup',
            },
          ],
        ],
      ] as const;
      const version = 'demo-weekend-' + lang;
      const text =
        lang === 'he'
          ? 'תנאי בדיקה סינתטיים בלבד לשני כלבים.'
          : 'Synthetic weekend agreement for two dogs only.';
      const digest = createHash('sha256').update(text).digest('hex');
      const agreement = db.doc('settings/agreements');
      const copy = agreement.collection(lang).doc(version);
      const previous = await agreement.get();
      const scheduled = new Map<string, number>();

      const customer = await open(browser, lang, mobile);
      const staff = await open(browser, lang, mobile);
      const page = customer.page;
      const desk = staff.page;
      const summary = await staff.context.newPage();
      summary.on('pageerror', (error) => staff.failures.push(error.name));
      if (!mobile)
        await Promise.all(
          [page, desk, summary].map((tab) =>
            tab.setViewportSize({ width: 1280, height: 800 }),
          ),
        );
      try {
        await copy.create({
          approved: true,
          approvedAt: new Date().toISOString(),
          text,
        });
        await agreement.set({
          required: true,
          active: { [lang]: { version, digest } },
        });
        for (const [day, windows] of schedules) {
          const save = await post(
            'admin/hours/update',
            manager,
            { day, windows, revision: 0 },
            'PATCH',
          );
          expect(save.ok()).toBe(true);
          scheduled.set(day, 1);
        }
        const dogs = await post(
          'dogs/create',
          owner,
          names.map((dogName) => ({
            dogName,
            dogGender: 'Male',
            dogAge: '4',
            dogBread: 'Mixed',
          })),
        );
        expect(dogs.ok()).toBe(true);
        const { ids } = await dogs.json();
        await Promise.all([
          login(page, lang, uid),
          login(desk, lang, 'demo-manager'),
        ]);
        await Promise.all([
          withoutFocusRefresh(desk),
          withoutFocusRefresh(page),
        ]);
        const review = observe(desk, '/api/admin/invitations');
        await desk.getByRole('link', { name: t('operations') }).click();
        await desk
          .getByRole('navigation')
          .getByRole('link', { name: t('requests'), exact: true })
          .click();
        await expect.poll(() => review.listens).toBeGreaterThan(0);
        const row = (tab: Page) =>
          tab
            .locator('article.staffBooking')
            .filter({ hasText: names[0] })
            .filter({ hasText: names[1] });
        const search = desk.getByLabel(t('search'));
        await search.fill(names[0]);
        await expect(row(desk)).toHaveCount(0);

        await page
          .getByRole('link', { name: t('newBooking'), exact: true })
          .click();
        for (const name of names)
          await page.getByRole('checkbox', { name: new RegExp(name) }).check();
        await page.getByLabel(t('startDate')).fill(fri);
        await page.getByLabel(t('endDate')).fill(sun);
        await page.getByLabel(t('sHour')).fill('08:30');
        await page.getByLabel(t('eHour')).fill('09:30');
        await page.getByLabel(t('ownerName')).fill('Demo Weekend Guest');
        await page.getByLabel(t('phone')).fill('0500000000');
        const closedName =
          displayDay(sat, lang, true) + ' · ' + handoffText(lang, 'closed');
        for (const key of ['pickArrivalDate', 'pickDepartureDate'] as const) {
          await page.getByRole('button', { name: t(key) }).click();
          const calendar = page.getByRole('dialog', { name: t(key) });
          await expect(
            calendar.getByRole('gridcell', { name: closedName }),
          ).toBeDisabled();
          if (key === 'pickArrivalDate')
            await capture(page, lang + '-weekend-closed', true);
          await calendar
            .getByRole('button', { name: t('applyChoice') })
            .click();
        }
        await expect(page.locator('.agreementText')).toHaveText(text);
        await page
          .getByRole('checkbox', { name: new RegExp(t('acknowledge')) })
          .check();
        const submit = page.getByRole('button', {
          name: t('submit'),
          exact: true,
        });
        const submitRequest = async () => {
          const result = page.waitForResponse('**/api/invitation/create');
          await submit.click();
          return result;
        };
        await page.getByLabel(t('endDate')).fill(sat);
        const rejected = await submitRequest();
        expect(rejected.status()).toBe(409);
        expect(await rejected.json()).toEqual({ error: 'pickupOutsideHours' });
        await expect(row(desk)).toHaveCount(0);
        expect(
          (
            await db
              .collection('workspace')
              .doc(uid)
              .collection('invitations')
              .get()
          ).empty,
        ).toBe(true);
        await page.getByLabel(t('endDate')).fill(sun);
        const queueBefore = { ...review };
        const accepted = await submitRequest();
        expect(accepted.ok()).toBe(true);
        const { id } = await accepted.json();
        await expect(page).toHaveURL('/app/invitations/' + id);
        await expect(page.getByText(t('waiting'))).toBeVisible();
        await expect(row(desk)).toHaveCount(1);
        await expect(row(desk).locator('.status')).toHaveText(
          t('send_for_confirmation'),
        );
        expect(review.navigations).toBe(queueBefore.navigations);
        expect(review.reads).toBeGreaterThan(queueBefore.reads);
        const booking = db.doc('workspace/' + uid + '/invitations/' + id);
        const pending = await booking.get();
        const proof = pending.get('acknowledgement');
        expect(proof).toEqual({
          locale: lang,
          version,
          digest,
          at: expect.stringMatching(/^\d{4}-/),
        });
        expect(
          pending.get('dogs').map((dog: { id: string }) => dog.id),
        ).toEqual(ids);

        await summary.goto('/app/admin/calendar');
        const cell = (date: string) =>
          summary.locator('[data-date="' + date + '"]');
        for (let n = 0; n < offset; n++)
          await summary
            .getByRole('button', { name: t('next'), exact: true })
            .click();
        for (const day of [fri, sat, sun]) {
          await expect(cell(day)).toHaveAccessibleName(
            [
              displayDay(day, lang),
              t('forecast'),
              t('pending') + ': 1',
              t('arrivals') + ': 0',
              t('departures') + ': 0',
              t('dayCare') + ': 0',
              t('nights') + ': 0',
            ].join(', '),
          );
          await expect(cell(day).locator('svg')).toHaveCount(1);
          await cell(day).click();
          await expect(row(summary)).toHaveCount(1);
        }
        await capture(desk, lang + '-weekend-pending', true);

        const detail = observe(page, '/api/invitation');
        const url = page.url();
        await row(desk)
          .getByRole('button', { name: t('approve'), exact: true })
          .click();
        const approval = desk.getByRole('dialog');
        await approval
          .getByRole('button', { name: t('confirmAction') })
          .click();
        await expect(
          page.getByRole('heading', { name: t('approvedMessage') }),
        ).toBeVisible();
        await expect(page).toHaveURL(url);
        expect(detail.navigations).toBe(0);
        expect(detail.reads).toBeGreaterThan(0);
        const approved = await booking.get();
        expect(approved.get('status')).toBe('confirmed');
        expect(approved.get('acknowledgement')).toEqual(proof);
        await page.getByRole('button', { name: t('viewCopy') }).click();
        await expect(page.locator('.agreementText')).toHaveText(text);
        await expect(page.locator('.agreementText')).toHaveAttribute(
          'lang',
          lang,
        );
        await capture(page, lang + '-weekend-approved-agreement', true);

        // A committed approval in the other staff tab updates the selected month.
        const filters = ['arrivals', 'departures', 'nights'] as const;
        for (const [day, arrivals, departures, nights] of [
          [fri, 2, 0, 2],
          [sat, 0, 0, 2],
          [sun, 0, 2, 0],
        ] as const) {
          const counts = [arrivals, departures, nights];
          const badges = filters.flatMap((key, index) =>
            counts[index] ? [t(key) + ': ' + counts[index]] : [],
          );
          await expect(cell(day)).toHaveAccessibleName(
            [
              displayDay(day, lang),
              t('forecast'),
              t('pending') + ': 0',
              t('arrivals') + ': ' + arrivals,
              t('departures') + ': ' + departures,
              t('dayCare') + ': 0',
              t('nights') + ': ' + nights,
            ].join(', '),
          );
          await expect(cell(day).locator('svg')).toHaveCount(badges.length);
          await cell(day).click();
          for (const [index, key] of filters.entries()) {
            const count = counts[index];
            const name = t(key) + (' · ' + count);
            const filter = summary.getByRole('button', { name, exact: true });
            await expect(filter).toBeVisible();
            if (count) {
              await filter.click();
              await expect(row(summary)).toHaveCount(1);
              await expect(row(summary).locator('.status')).toHaveText(
                t('confirmed'),
              );
            }
          }
        }
        await capture(summary, lang + '-weekend-calendar', true);
        expect(customer.failures).toEqual([]);
        expect(staff.failures).toEqual([]);
      } finally {
        await Promise.all([customer.context.close(), staff.context.close()]);
        for (const [day, revision] of scheduled)
          expect(
            (
              await post(
                'admin/hours/update',
                manager,
                { day, windows: null, revision },
                'PATCH',
              )
            ).ok(),
          ).toBe(true);
        if (previous.exists) await agreement.set(previous.data()!);
        else await agreement.delete();
        await copy.delete();
        await db.recursiveDelete(db.collection('workspace').doc(uid));
      }
    },
  );
}
