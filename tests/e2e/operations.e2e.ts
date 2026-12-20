import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from '@playwright/test';
import { capture, labels, login, open, token } from './helpers';
import { hotelDay, moveDay } from '../../src/lib/boarding/dates';
import type { IBooking, IStaffDog } from '../../src/lib/boarding/model';

async function authenticated(request: APIRequestContext, uid: string) {
  const id = await token(uid);
  return (path: string, method = 'GET', data?: unknown) =>
    request.fetch('/api/' + path, {
      method,
      data,
      headers: { Authorization: 'Bearer ' + id },
    });
}

async function choose(page: Page, field: Locator, label: string) {
  await field.click();
  await page
    .getByRole('listbox')
    .getByRole('option', { name: label, exact: true })
    .click();
}

const dog = {
  dogName: 'Willow',
  dogBread: 'Mixed',
  dogAge: '5',
  dogGender: 'Female',
  feeding: '08:00 · 2 cups',
  grooming: 'Brush after lunch',
  care: 'Short evening walks',
};

for (const lang of ['he', 'en'] as const) {
  for (const mobile of [true, false]) {
    const variant = lang + (mobile ? '-mobile' : '-desktop');
    test(
      'staff day, care, private notes, searches and check-out · ' + variant,
      async ({ browser, request }) => {
        const t = labels(lang);
        const uid = 'demo-daily-' + variant;
        const guest = await authenticated(request, uid);
        const today = hotelDay();
        const name =
          lang === 'he'
            ? mobile
              ? 'מנגו'
              : 'משמש'
            : mobile
              ? 'Peach'
              : 'Apricot';
        const phone =
          (mobile ? '050000113' : '050000114') + (lang === 'he' ? '4' : '5');
        const { ids } = await (
          await guest('dogs/create', 'POST', [
            { ...dog, dogName: name },
            { ...dog, dogName: 'Ivy' },
          ])
        ).json();
        const start = {
          dogIds: ids,
          ownerName: 'Demo Daily ' + lang,
          phone,
          status: 'send_for_confirmation',
          startDate: today,
          sHour: '08:15',
          endDate: moveDay(today, 1),
          eHour: '14:15',
        };
        const { id } = await (
          await guest('invitation/create', 'POST', start)
        ).json();
        expect(id).toBeTruthy();
        const updated = 'New feeding instructions · ' + lang;
        expect(
          (
            await guest('dogs/update', 'PATCH', {
              ...dog,
              dogName: name,
              dogId: ids[0],
              revision: 1,
              feeding: updated,
            })
          ).status(),
        ).toBe(200);
        const { context, page, failures } = await open(browser, lang, mobile);
        await login(page, lang, 'demo-desk');
        await page.getByRole('link', { name: t('operations') }).click();
        const nav = (
          key: 'daily' | 'people' | 'dashboard' | 'calendar' | 'requests',
        ) =>
          page
            .getByRole('navigation')
            .getByRole('link', { name: t(key), exact: true })
            .click();
        const row = page
          .locator('article.staffBooking')
          .filter({ hasText: name });
        const dialog = page.getByRole('dialog');
        const decide = async (key: 'approve' | 'checkIn' | 'checkOut') => {
          await row.getByRole('button', { name: t(key), exact: true }).click();
          await expect(dialog.getByText(t('detailsChanged'))).toBeVisible();
          await expect(dialog.getByText(updated)).toBeVisible();
          await dialog
            .getByRole('button', { name: t('confirmAction') })
            .click();
          await expect(dialog).toHaveCount(0);
        };
        await expect(row).toBeVisible();
        await expect(
          page.getByRole('link', { name: t('settings'), exact: true }),
        ).toHaveCount(0);
        const before = Number(
          await page.locator('.metric.nights strong').textContent(),
        );
        const current = Number(
          await page.locator('.metric.current strong').textContent(),
        );
        await capture(page, variant + '-dashboard');
        await decide('approve');
        await expect(page.locator('.metric.nights strong')).toHaveText(
          String(before + 2),
        );
        await expect(row).toHaveCount(0);
        await nav('calendar');
        await expect(
          page.locator('.monthGrid [aria-current=date]'),
        ).toHaveAccessibleName(
          new RegExp(t('nights') + ': ' + (before + 2) + '(?:,|$)'),
        );
        await expect(row.getByText('08:15')).toBeVisible();
        await capture(page, variant + '-calendar');
        await page
          .locator('.segmented button')
          .filter({ hasText: t('departures') })
          .click();
        await expect(row).toHaveCount(0);
        if (start.endDate.slice(0, 7) !== today.slice(0, 7))
          await page.getByRole('button', { name: t('next') }).click();
        await page.locator('[data-date="' + start.endDate + '"]').click();
        await expect(row).toBeVisible();
        await page
          .locator('.segmented button')
          .filter({ hasText: t('nights') })
          .click();
        await expect(row).toHaveCount(0);
        await nav('dashboard');
        await page.locator('.metric.arrivals').click();
        await decide('checkIn');
        await expect(page.locator('.metric.current strong')).toHaveText(
          String(current + 2),
        );
        await nav('daily');
        await page.getByLabel(t('search')).fill(name);
        await expect(row.getByText(updated)).toBeVisible();
        for (const value of [dog.feeding, dog.grooming, dog.care])
          await expect(row.getByText(value).first()).toBeVisible();
        await row
          .getByText(t('detailsChanged'))
          .evaluate((el) => el.scrollIntoView({ block: 'start' }));
        await capture(page, variant + '-updated-care');
        const note = 'Staff handover · ' + lang;
        await row.getByLabel(t('privateNote')).fill(note);
        await row.getByRole('button', { name: t('addNote') }).click();
        await expect(row.locator('.staffNote p')).toHaveText(note);
        await page.reload();
        await expect(row.locator('.staffNote p')).toHaveText(note);
        await row
          .getByText(t('snapshot'))
          .evaluate((el) => el.scrollIntoView({ block: 'start' }));
        await capture(page, variant + '-daily');
        const path = 'admin/notes?' + new URLSearchParams({ ownerId: uid, id });
        expect((await request.get('/api/' + path)).status()).toBe(401);
        for (const route of [
          path,
          'admin/users',
          'admin/users/detail?ownerId=' + uid,
          'admin/restrictions',
        ])
          expect((await guest(route)).status()).toBe(403);
        expect(
          (
            await guest('admin/notes/create', 'POST', {
              ownerId: uid,
              id,
              text: 'forged',
            })
          ).status(),
        ).toBe(403);
        expect(
          (
            await guest('admin/invitations/status', 'PATCH', {
              ownerId: uid,
              id,
              status: 'done',
              revision: 3,
            })
          ).status(),
        ).toBe(403);
        await decide('checkOut');
        await expect(row).toHaveCount(0);
        const [booking]: IBooking[] = await (await guest('invitation')).json();
        expect(booking.history.map((change) => change.status)).toEqual([
          'send_for_confirmation',
          'confirmed',
          'checked_in',
          'done',
        ]);
        expect(JSON.stringify(booking)).not.toContain(note);
        expect(booking.dogs[0].feeding).toBe(dog.feeding);
        await nav('people');
        await page
          .getByLabel(t('search'))
          .fill(phone.slice(0, 3) + '-' + phone.slice(3));
        const entry = page.locator('.customerCard').filter({ hasText: name });
        await expect(entry).toHaveCount(1);
        await entry.click();
        await choose(
          page,
          page.getByRole('combobox', { name: t('dog'), exact: true }),
          name,
        );
        await expect(row.getByText(t('done'), { exact: true })).toBeVisible();
        await capture(page, variant + '-profile');
        await nav('requests');
        await page.getByLabel(t('search')).fill(name);
        await expect(row).toHaveCount(1);
        await choose(
          page,
          page.getByRole('combobox', { name: t('dogGender'), exact: true }),
          t('Male'),
        );
        await expect(row).toHaveCount(0);
        await choose(
          page,
          page.getByRole('combobox', { name: t('dogGender'), exact: true }),
          t('Female'),
        );
        await page
          .getByRole('textbox', { name: t('from'), exact: true })
          .fill(start.endDate);
        await expect(row).toHaveCount(1);
        const from = page.getByRole('textbox', {
          name: t('from'),
          exact: true,
        });
        const historical = moveDay(today, -30);
        await from.fill(historical);
        await from.press('Alt+ArrowDown');
        const dates = page.getByRole('dialog', {
          name: t('pickDate') + ' · ' + t('from'),
        });
        await expect(
          dates.getByRole('button', { name: t('applyChoice') }),
        ).toBeEnabled();
        await dates.getByRole('button', { name: t('applyChoice') }).click();
        await expect(from).toHaveValue(historical);
        await from.fill('not a date');
        await expect(
          page.getByText(t('invalidDate'), { exact: true }),
        ).toBeVisible();
        await from.fill(start.endDate);
        await choose(
          page,
          page.getByRole('combobox', { name: t('rangeMode'), exact: true }),
          t('contained'),
        );
        await expect(row).toHaveCount(0);
        await choose(
          page,
          page.getByRole('combobox', { name: t('rangeMode'), exact: true }),
          t('plans'),
        );
        await expect(row).toHaveCount(1);
        await choose(
          page,
          page.getByRole('combobox', { name: t('status'), exact: true }),
          t('confirmed'),
        );
        await expect(row).toHaveCount(0);
        await nav('dashboard');
        await page.getByRole('link', { name: t('reports') }).click();
        await page
          .locator('.segmented button')
          .filter({ hasText: t('done') })
          .click();
        await expect(row).toHaveCount(1);
        await capture(page, variant + '-report');
        await page.goto('/app/admin/settings');
        await expect(page.getByText(t('forbidden'))).toBeVisible();
        expect(failures).toEqual([]);
        await context.close();
      },
    );

    test(
      'admin pins a reversible advisory date on the calendar · ' + variant,
      async ({ browser, request }) => {
        const t = labels(lang);
        const { page, context, failures } = await open(browser, lang, mobile);
        const day = hotelDay();
        const reason = 'Demo review · ' + variant;
        const guest = await authenticated(request, 'demo-advisory-' + variant);
        const { ids } = await (
          await guest('dogs/create', 'POST', [
            { ...dog, dogName: 'Review ' + variant },
          ])
        ).json();
        expect(
          (
            await guest('invitation/create', 'POST', {
              dogIds: ids,
              ownerName: 'Demo',
              phone: '0500000000',
              startDate: day,
              endDate: moveDay(day, 1),
              status: 'send_for_confirmation',
            })
          ).status(),
        ).toBe(200);
        await login(page, lang, 'demo-manager');
        await page.getByRole('link', { name: t('operations') }).click();
        const settings = () =>
          page.getByRole('link', { name: t('settings'), exact: true }).click();
        await settings();
        const mode = page.getByRole('combobox', {
          name: t('restriction'),
          exact: true,
        });
        await expect(mode).toHaveText(t('review'));
        await expect(
          page.getByRole('textbox', { name: t('day'), exact: true }),
        ).toHaveValue(day);
        await page.getByLabel(t('reason')).fill(reason);
        await page.getByRole('button', { name: t('updateRule') }).click();
        await expect(page.locator('.event').getByText(reason)).toBeVisible();
        await capture(page, variant + '-settings');
        await page
          .getByRole('navigation')
          .getByRole('link', { name: t('calendar') })
          .click();
        await expect(page.locator('.monthGrid .flagged')).toHaveAttribute(
          'data-date',
          day,
        );
        await expect(
          page.locator('.flagText').getByText(reason, { exact: true }),
        ).toBeVisible();
        await page
          .getByRole('navigation')
          .getByRole('link', { name: t('dashboard') })
          .click();
        await page.locator('.metric.alerts').click();
        await expect(
          page
            .locator('article.staffBooking')
            .filter({ hasText: 'Review ' + variant }),
        ).toBeVisible();
        await settings();
        if (mobile) {
          const customer = await open(browser, lang, mobile);
          const client = customer.page;
          await login(client, lang, 'demo-advisory-' + variant);
          await client
            .getByRole('navigation')
            .getByRole('link', { name: t('bookings') })
            .click();
          await client
            .getByRole('link', { name: t('newBooking'), exact: true })
            .click();
          const fill = async () => {
            await client.getByRole('checkbox', { name: /Review/ }).check();
            await client.getByLabel(t('startDate')).fill(day);
            await client.getByLabel(t('endDate')).fill(moveDay(day, 1));
          };
          await fill();
          await expect(client.getByText(t('advisory'))).toBeVisible();
          await expect(client.getByText(reason)).toHaveCount(0);
          await choose(page, mode, t('closed'));
          await page.getByRole('button', { name: t('updateRule') }).click();
          await expect(page.locator('.event')).toContainText(t('closed'));
          await client.reload();
          await fill();
          await expect(client.getByText(t('blocked'))).toBeVisible();
          await client
            .getByRole('button', { name: t('submit'), exact: true })
            .click();
          await expect(client.getByText(t('restricted'))).toBeVisible();
          await expect(client.getByText(reason)).toHaveCount(0);
          await client
            .getByText(t('restricted'))
            .evaluate((el) => el.scrollIntoView({ block: 'center' }));
          await capture(client, variant + '-restricted');
          expect(customer.failures).toEqual([]);
          await customer.context.close();
        }
        await choose(page, mode, t('clear'));
        await page.getByRole('button', { name: t('updateRule') }).click();
        await expect(page.getByText(t('noRestrictions'))).toBeVisible();
        await expect(page.getByLabel(t('reason'))).toHaveValue('');
        expect(failures).toEqual([]);
        await context.close();
      },
    );
  }
}

test('staff cursor retains every dog across owners and excludes private drafts', async ({
  request,
}) => {
  const guest = await authenticated(request, 'demo-pagination');
  const staff = await authenticated(request, 'demo-desk');
  const dogs = Array.from({ length: 101 }, (_, i) => ({
    ...dog,
    dogName: 'Page ' + i,
  }));
  const { ids } = await (await guest('dogs/create', 'POST', dogs)).json();
  expect(ids).toHaveLength(101);
  const { id } = await (
    await guest('invitation/create', 'POST', {
      dogIds: ids.slice(0, 1),
      ownerName: 'Page demo',
      phone: '0500000000',
      status: 'draft',
      startDate: hotelDay(),
      endDate: moveDay(hotelDay(), 1),
    })
  ).json();
  expect(id).toBeTruthy();
  expect(
    JSON.stringify(await (await staff('admin/invitations')).json()),
  ).not.toContain(id);
  expect((await staff('admin/dogs?after=missing-owner')).status()).toBe(400);
  const found: string[] = [];
  let path = 'admin/dogs';
  do {
    const page: { items: IStaffDog[]; next: Record<string, string> | null } =
      await (await staff(path)).json();
    expect(page.items.length).toBeLessThanOrEqual(100);
    found.push(
      ...page.items
        .filter((d) => d.ownerId === 'demo-pagination')
        .map((d) => d.id),
    );
    path = page.next ? 'admin/dogs?' + new URLSearchParams(page.next) : '';
  } while (path);
  expect(found.sort()).toEqual(ids.sort());
});
