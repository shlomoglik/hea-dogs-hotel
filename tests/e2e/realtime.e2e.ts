import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from '@playwright/test';
import { capture, labels, login, open, token } from './helpers';
import { assertIsolated } from '../isolated';
import { hotelDay, moveDay } from '../../src/lib/boarding/dates';
import { reviewSignal } from '../../src/lib/boarding/signals';
import admin from '../../src/lib/firebase/admin';

assertIsolated();

async function fixture(request: APIRequestContext, uid: string, name: string) {
  const headers = { Authorization: 'Bearer ' + (await token(uid)) };
  const post = async (path: string, data: unknown) => {
    const response = await request.post('/api/' + path, { headers, data });
    expect(response.status()).toBe(200);
    return response.json();
  };
  const { ids } = await post('dogs/create', [
    { dogName: name, dogGender: 'Female', dogAge: '4', dogBread: 'Mixed' },
  ]);
  const today = hotelDay();
  return (status: 'draft' | 'send_for_confirmation') =>
    post('invitation/create', {
      ownerName: 'Demo Guest',
      phone: '0500000000',
      dogIds: ids,
      startDate: moveDay(today, 1),
      endDate: moveDay(today, 3),
      status,
    });
}

function observe(page: Page, path: string) {
  const counts = { reads: 0, listens: 0, navigations: 0 };
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (
      url.origin === 'http://127.0.0.1:8180' &&
      url.pathname.endsWith('/Listen/channel')
    )
      counts.listens++;
  });
  page.on('response', (r) => {
    if (
      new URL(r.url()).pathname === path &&
      r.request().method() === 'GET' &&
      r.ok()
    )
      counts.reads++;
  });
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) counts.navigations++;
  });
  return counts;
}

// Block the app's existing window-focus refresh, without intercepting any
// Firebase message or API response. Element focus and clicks still work.
async function blockFocus(page: Page) {
  await page.evaluate(() =>
    window.addEventListener(
      'focus',
      (event) => {
        if (event.target === window) event.stopImmediatePropagation();
      },
      true,
    ),
  );
}

for (const lang of ['he', 'en'] as const) {
  test(
    'already-open sessions deliver draft submission and approval exactly once without focus or navigation · ' +
      lang,
    async ({ browser, request }) => {
      const t = labels(lang);
      const uid = 'demo-live-' + lang;
      const name = 'Comet ' + lang;
      const create = await fixture(request, uid, name);
      const customer = await open(browser, lang, lang === 'he');
      const manager = await open(browser, lang, lang === 'en');
      const desk = manager.page;
      const detail = customer.page;
      const list = await customer.context.newPage();
      list.on('pageerror', (e) => customer.failures.push(e.name));
      try {
        await Promise.all([
          login(detail, lang, uid),
          login(desk, lang, 'demo-manager'),
        ]);
        await Promise.all([blockFocus(detail), blockFocus(desk)]);
        const review = observe(desk, '/api/admin/invitations');
        await desk.getByRole('link', { name: t('operations') }).click();
        await expect(desk.locator('.metric.pending')).toHaveAttribute(
          'aria-pressed',
          'true',
        );
        await desk
          .getByRole('navigation')
          .getByRole('link', { name: t('requests'), exact: true })
          .click();
        await expect(desk).toHaveURL('/app/admin/invitations');
        const search = desk.getByLabel(t('search'));
        await search.fill(name);
        const filter = desk.getByRole('combobox', {
          name: t('status'),
          exact: true,
        });
        await filter.click();
        await desk
          .getByRole('listbox')
          .getByRole('option', {
            name: t('send_for_confirmation'),
            exact: true,
          })
          .click();
        const row = desk
          .locator('article.staffBooking')
          .filter({ hasText: name });
        await expect.poll(() => review.listens).toBeGreaterThan(0);
        await expect.poll(() => review.reads).toBeGreaterThanOrEqual(2);
        const queue = admin.firestore().doc(reviewSignal);
        const before = (await queue.get()).updateTime;
        const { id } = await create('draft');
        await detail
          .getByRole('navigation')
          .getByRole('link', { name: t('bookings'), exact: true })
          .click();
        await detail.getByRole('link', { name: new RegExp(name) }).click();
        await expect(detail).toHaveURL('/app/invitations/' + id);
        const edit = detail.getByRole('button', {
          name: t('edit'),
          exact: true,
        });
        await expect(edit).toBeVisible();
        // A second open tab shares the same customer session and watches the list.
        const customerList = observe(list, '/api/invitation');
        await list.goto('/app/invitations');
        await blockFocus(list);
        const item = list.locator('a.bookingRow').filter({ hasText: name });
        await expect(item.locator('.status')).toHaveText(t('draft'));
        await expect.poll(() => customerList.reads).toBeGreaterThanOrEqual(2);
        await expect.poll(() => customerList.listens).toBeGreaterThan(0);

        const pageReads = observe(detail, '/api/invitation');
        const navigation = [review.navigations, customerList.navigations];
        const queueReads = review.reads;
        await edit.click();
        await detail.getByLabel(t('notes')).fill('Synthetic stay · בדיקה');
        await detail
          .getByRole('button', { name: t('saveDraft'), exact: true })
          .click();
        await expect(edit).toBeVisible();
        await expect(detail.getByText('Synthetic stay · בדיקה')).toBeVisible();
        expect((await queue.get()).updateTime).toEqual(before);
        await expect(row).toHaveCount(0);
        expect(review.reads).toBe(queueReads);

        await edit.click();
        await detail
          .getByRole('button', { name: t('submit'), exact: true })
          .click();
        await expect(detail.getByText(t('waiting'))).toBeVisible();
        await expect(item.locator('.status')).toHaveText(
          t('send_for_confirmation'),
        );
        await expect(row).toHaveCount(1);
        await expect(row.locator('.status')).toHaveText(
          t('send_for_confirmation'),
        );
        expect(review.reads).toBeGreaterThan(queueReads);
        await expect(search).toHaveValue(name);
        await expect(filter).toHaveText(t('send_for_confirmation'));
        const staffSize = lang === 'he' ? 'desktop' : 'mobile';
        const ownerSize = lang === 'he' ? 'mobile' : 'desktop';
        await search.blur();
        await desk.evaluate(() => window.scrollTo(0, 0));
        await capture(desk, lang + '-' + staffSize + '-live-review');
        await row
          .getByRole('button', { name: t('approve'), exact: true })
          .click();
        const dialog = desk.getByRole('dialog');
        await expect(dialog.getByText('Synthetic stay · בדיקה')).toBeVisible();
        const pendingReads = [pageReads.reads, customerList.reads];
        await dialog.getByRole('button', { name: t('confirmAction') }).click();
        await expect(row).toHaveCount(0);
        await expect(
          detail.getByRole('heading', { name: t('approvedMessage') }),
        ).toBeVisible();
        await expect(detail.getByText(t('waiting'))).toHaveCount(0);
        await expect(item).toHaveCount(1);
        await expect(item.locator('.status')).toHaveText(t('confirmed'));
        expect(pageReads.reads).toBeGreaterThan(pendingReads[0]);
        expect(customerList.reads).toBeGreaterThan(pendingReads[1]);
        expect(pageReads.navigations).toBe(0);
        expect([review.navigations, customerList.navigations]).toEqual(
          navigation,
        );
        await Promise.all([
          capture(detail, lang + '-' + ownerSize + '-live-approved'),
          capture(list, lang + '-' + ownerSize + '-live-list'),
        ]);
        expect([...customer.failures, ...manager.failures]).toEqual([]);
      } finally {
        await Promise.all([customer.context.close(), manager.context.close()]);
      }
    },
  );
}

test('a missed queue change and approval reconcile without duplicates or updates to other accounts', async ({
  browser,
  request,
}) => {
  const t = labels('en');
  const uid = 'demo-live-reconnect';
  const otherUid = 'demo-live-neighbor';
  const name = 'Nova reconnect';
  const create = await fixture(request, uid, name);
  const [customer, other, staff] = await Promise.all([
    open(browser, 'en', false),
    open(browser, 'en', false),
    open(browser, 'en', true),
  ]);
  const { page } = customer;
  const desk = staff.page;
  const neighbor = other.page;
  async function connection(target: Page, online: boolean) {
    await target.context().setOffline(!online);
    await expect
      .poll(() => target.evaluate(() => navigator.onLine))
      .toBe(online);
  }
  try {
    await Promise.all([
      login(page, 'en', uid),
      login(neighbor, 'en', otherUid),
      login(desk, 'en', 'demo-desk'),
    ]);
    await Promise.all([page, desk, neighbor].map(blockFocus));
    const review = observe(desk, '/api/admin/invitations');
    const mine = observe(page, '/api/invitation');
    const unrelated = observe(neighbor, '/api/invitation');
    await Promise.all([
      desk.getByRole('link', { name: t('operations') }).click(),
      ...[page, neighbor].map((p) =>
        p
          .getByRole('navigation')
          .getByRole('link', { name: t('bookings'), exact: true })
          .click(),
      ),
    ]);
    for (const session of [mine, unrelated, review]) {
      await expect.poll(() => session.reads).toBeGreaterThanOrEqual(2);
      await expect.poll(() => session.listens).toBeGreaterThan(0);
    }
    const baseline = unrelated.reads;
    const row = desk.locator('.staffBooking').filter({ hasText: name });
    const item = page.locator('.bookingRow').filter({ hasText: name });
    const pending = desk.locator('.metric.pending strong');
    const count = Number(await pending.textContent());
    await connection(desk, false);
    await create('send_for_confirmation');
    await expect(item.locator('.status')).toHaveText(
      t('send_for_confirmation'),
    );
    await expect(row).toHaveCount(0);
    await connection(desk, true);
    await expect(row).toHaveCount(1);
    await expect(pending).toHaveText(String(count + 1));
    // Even when the marker hasn't changed, a reconnect must reconcile from the API.
    const reads = review.reads;
    await connection(desk, false);
    await connection(desk, true);
    await expect.poll(() => review.reads).toBeGreaterThan(reads);
    await expect(row).toHaveCount(1);
    await expect(pending).toHaveText(String(count + 1));

    await connection(page, false);
    await row.getByRole('button', { name: t('approve'), exact: true }).click();
    await desk
      .getByRole('dialog')
      .getByRole('button', { name: t('confirmAction') })
      .click();
    await expect(row).toHaveCount(0);
    await expect(pending).toHaveText(String(count));
    await expect(item.locator('.status')).toHaveText(
      t('send_for_confirmation'),
    );
    await connection(page, true);
    await expect(item.locator('.status')).toHaveText(t('confirmed'));
    await expect(item).toHaveCount(1);
    await expect(neighbor.locator('.bookingRow')).toHaveCount(0);
    expect(unrelated.reads).toBe(baseline);

    // Same browser, different account. The signed-out listener must stay gone.
    await page.getByRole('button', { name: t('signout') }).click();
    await expect(
      page.getByRole('heading', { name: t('welcome') }),
    ).toBeVisible();
    const afterLogout = mine.reads;
    await create('send_for_confirmation');
    await expect(row).toHaveCount(1);
    expect(mine.reads).toBe(afterLogout);
    await login(page, 'en', 'demo-live-switch');
    await page
      .getByRole('navigation')
      .getByRole('link', { name: t('bookings'), exact: true })
      .click();
    await expect(page.getByText(t('noStays'))).toBeVisible();
    await expect(item).toHaveCount(0);
    expect(unrelated.reads).toBe(baseline);
    expect([
      ...customer.failures,
      ...other.failures,
      ...staff.failures,
    ]).toEqual([]);
  } finally {
    await Promise.all(
      [customer, other, staff].map((session) => session.context.close()),
    );
  }
});
