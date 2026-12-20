import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from '@playwright/test';
import { capture, labels, login, open, token } from './helpers';
import { displayDay, type ILocale } from '../../src/lib/boarding/dates';
import type { IHours } from '../../src/lib/boarding/hours';

const path = '/app/admin/settings/hours';
const date = '2028-01-09'; // Sunday, independent of the browser timezone.

async function manager(request: APIRequestContext) {
  const headers = { Authorization: 'Bearer ' + (await token('demo-manager')) };
  async function read() {
    const response = await request.get('/api/admin/hours', { headers });
    expect(response.status()).toBe(200);
    return (await response.json()) as IHours[];
  }
  async function write(data: IHours) {
    const response = await request.patch('/api/admin/hours/update', {
      headers,
      data,
    });
    expect(response.status()).toBe(200);
  }
  for (const rule of await read()) {
    if (['sun', 'sat', date].includes(rule.day) && rule.windows !== null)
      await write({ ...rule, windows: null });
  }
  return { read, write };
}

// Weekly fixtures can affect other booking tests in the shared emulator.
test.afterEach(async ({ request }) => {
  await manager(request);
});

async function navigate(page: Page, lang: ILocale) {
  const t = labels(lang);
  await login(page, lang, 'demo-manager');
  const link = (name: string) => page.getByRole('link', { name, exact: true });
  await link(t('operations')).click();
  await link(t('settings')).click();
  await expect(
    page.getByRole('heading', { name: t('restrictions') }),
  ).toBeVisible();
  const unrelated: string[] = [];
  page.on('request', (r) => {
    if (/\/api\/admin\/(invitations|restrictions)/.test(r.url()))
      unrelated.push(r.url());
  });
  await link(t('openingHours')).click();
  await expect(page).toHaveURL(path);
  await expect(
    page.getByRole('heading', { name: t('weeklyHours') }),
  ).toBeVisible();
  await expect(page.getByText('Asia/Jerusalem')).toBeVisible();
  expect(unrelated).toEqual([]);
}

for (const lang of ['he', 'en'] as const) {
  for (const mobile of [true, false]) {
    const variant = lang + (mobile ? '-mobile' : '-desktop');
    test(
      'manager hours, appointments, closures and dated replacements · ' +
        variant,
      async ({ browser, request }) => {
        const { read } = await manager(request);
        const { context, page, failures } = await open(browser, lang, mobile);
        const t = labels(lang);
        const other = labels(lang === 'he' ? 'en' : 'he');
        await navigate(page, lang);
        const dialog = page.getByRole('dialog');
        const activate = (element: Locator) =>
          mobile ? element.tap() : element.press('Enter');
        const edit = (key: 'sun' | 'sat') =>
          page.getByRole('button', {
            name: t('edit') + ' ' + t(key),
            exact: true,
          });
        const row = (key: 'sun' | 'sat') =>
          page.getByRole('listitem').filter({ has: edit(key) });
        const btn = (name: string) =>
          page.getByRole('button', { name, exact: true });
        const select = (name: string, index = 0) =>
          dialog.getByRole('radio', { name, exact: true }).nth(index);
        const start = (index = 0) =>
          dialog.locator('input').and(dialog.getByLabel(t('hoursStart'))).nth(index);
        const end = (index = 0) => dialog.locator('input').and(dialog.getByLabel(t('hoursEnd'))).nth(index);
        const save = async () => {
          await activate(btn(t('save')));
          await expect(dialog).toHaveCount(0);
        };
        await expect(row('sun')).toContainText(t('notSet'));
        await activate(edit('sun'));
        await expect(dialog).toHaveAccessibleName(t('sun'));
        await start().fill('0813');
        await end().fill('07:12');
        await activate(btn(t('save')));
        await expect(dialog.getByRole('alert')).toHaveText(t('hoursOrder'));
        await expect(end()).toBeFocused();
        await expect(end()).toHaveAccessibleDescription(t('hoursOrder'));
        await capture(page, variant + '-hours-error');
        await end().fill('11:26');
        await end().press('Alt+ArrowDown');
        const clock = page.getByRole('dialog', { name: t('pickTime') + ' · ' + t('hoursEnd') });
        await expect(clock.getByRole('button', { name: t('applyChoice') })).toBeEnabled();
        await clock.getByRole('listbox').nth(1).getByRole('option').nth(27).click();
        await clock.getByRole('button', { name: t('applyChoice') }).click();
        await expect(end()).toHaveValue('11:27');
        await activate(btn(t('addWindow')));
        await expect(start(1)).toBeFocused();
        await start(1).fill('10:45');
        await end(1).fill('16:34');
        if (mobile) await select(t('appointment'), 1).tap();
        else await select(t('regular'), 1).press('ArrowDown');
        await activate(btn(t('save')));
        await expect(dialog.getByRole('alert')).toHaveText(t('hoursOverlap'));
        await expect(start(1)).toBeFocused();
        await start(1).fill('1421');
        await select(t('pickup'), 1).check();
        await activate(dialog.getByRole('button', { name: t('language') }));
        await expect(dialog).toHaveAccessibleName(other('sun'));
        await expect(dialog).toHaveAttribute(
          'dir',
          lang === 'he' ? 'ltr' : 'rtl',
        );
        await expect(select(other('appointment'), 1)).toBeChecked();
        await activate(dialog.getByRole('button', { name: other('language') }));
        await expect(start()).toHaveValue('08:13');
        await expect(start(1)).toHaveValue('14:21');
        await expect(select(t('pickup'), 1)).toBeChecked();
        await expect(select(t('appointment'), 1)).toBeChecked();
        await select(t('appointment'), 1).scrollIntoViewIfNeeded();
        await capture(page, variant + '-hours-editor');
        await save();
        await expect(row('sun')).toContainText(t('regular'));
        await expect(row('sun')).toContainText(t('appointment'));
        await expect(row('sun')).toContainText(t('pickup'));
        await activate(edit('sat'));
        await select(t('hoursClosed')).check();
        await save();
        await page.reload();
        await expect(row('sat')).toContainText(t('hoursClosed'));
        await expect(row('sun')).toContainText('14:21–16:34');
        const chosen = page.getByRole('textbox', { name: t('hoursDate'), exact: true });
        await chosen.fill('');
        await expect(chosen).toHaveAccessibleDescription(t('hoursInvalidDate'));
        await chosen.fill(date);
        await chosen.blur();
        const preview = page
          .locator('[aria-live=polite]')
          .filter({ hasText: displayDay(date, lang, true) });
        await expect(preview).toContainText(t('fromWeek'));
        await expect(preview).toContainText('08:13–11:27');
        await page.evaluate(() => window.scrollTo(0, 0));
        await capture(page, variant + '-hours-week');
        await activate(btn(t('addException')));
        await expect(dialog).toHaveAccessibleName(displayDay(date, lang, true));
        await start().fill('09:32');
        await end().fill('10:19');
        await select(t('arrival')).check();
        await save();
        await page.reload();
        await expect(
          page.getByRole('heading', { name: t('savedExceptions') }),
        ).toBeVisible();
        await chosen.fill(date);
        await chosen.blur();
        await expect(preview).toContainText(t('fromException'));
        await expect(preview).toContainText('09:32–10:19');
        await expect(preview).not.toContainText(t('appointment'));
        await expect(preview).toContainText(t('arrival'));
        await page
          .getByRole('heading', { name: t('hoursExceptions') })
          .evaluate((el) => el.scrollIntoView({ block: 'start' }));
        await capture(page, variant + '-hours-override');
        await activate(btn(t('editException')));
        await select(t('hoursClosed')).check();
        await save();
        await expect(preview).toContainText(t('hoursClosed'));
        await activate(btn(t('edit') + ' ' + displayDay(date, lang, true)));
        await select(t('inheritWeek')).check();
        await save();
        await expect(preview).toContainText(t('fromWeek'));
        await expect(preview).toContainText(t('appointment'));
        if (!mobile) await expect(btn(t('addException'))).toBeFocused();
        await expect(
          page.getByRole('heading', { name: t('savedExceptions') }),
        ).toHaveCount(0);
        await activate(edit('sun'));
        await activate(btn(t('removeWindow') + ' 1'));
        await expect(start()).toBeFocused();
        await expect(start()).toHaveValue('14:21');
        await dialog.press('Escape');
        await expect(dialog).toHaveCount(0);
        if (!mobile) await expect(edit('sun')).toBeFocused();
        expect((await read()).find((r) => r.day === 'sun')?.windows).toEqual([
          { start: '08:13', end: '11:27', handoff: 'both', kind: 'regular' },
          {
            start: '14:21',
            end: '16:34',
            handoff: 'pickup',
            kind: 'appointment',
          },
        ]);
        await activate(edit('sat'));
        await select(t('clearHours')).check();
        await save();
        await expect(row('sat')).toContainText(t('notSet'));
        expect(failures).toEqual([]);
        await context.close();
      },
    );
  }
}

for (const lang of ['he', 'en'] as const) {
  test(
    'manager preserves edits on conflict and checks Jerusalem clock changes · ' +
      lang,
    async ({ browser, request }) => {
      const { read, write } = await manager(request);
      const t = labels(lang);
      const { context, page, failures } = await open(browser, lang, true);
      await navigate(page, lang);
      const dialog = page.getByRole('dialog');
      const button = (name: string) =>
        page.getByRole('button', { name, exact: true });
      const start = dialog.locator('input').and(dialog.getByLabel(t('hoursStart')));
      const end = dialog.locator('input').and(dialog.getByLabel(t('hoursEnd')));
      for (const day of ['sun', 'sat'] as const) {
        await button(t('edit') + ' ' + t(day)).tap();
        await start.fill('0832');
        await end.fill('1147');
        const revision =
          (await read()).find((r) => r.day === day)?.revision ?? 0;
        await write({ day, windows: [], revision });
        // Cover both a background refetch and a tab that never lost focus.
        if (day === 'sat') {
          const refresh = page.waitForResponse((r) =>
            r.url().endsWith('/api/admin/hours'),
          );
          await page.evaluate(() => window.dispatchEvent(new Event('focus')));
          await refresh;
        }
        await button(t('save')).tap();
        await expect(dialog.getByText(t('conflict'))).toBeVisible();
        await expect(start).toHaveValue('08:32');
        await expect(end).toHaveValue('11:47');
        expect((await read()).find((r) => r.day === day)).toEqual({
          day,
          windows: [],
          revision: revision + 1,
        });
        await button(t('reloadHours')).tap();
        await expect(
          dialog.getByRole('radio', { name: t('hoursClosed') }),
        ).toBeChecked();
        await button(t('cancel')).tap();
        const row = page
          .getByRole('listitem')
          .filter({ has: button(t('edit') + ' ' + t(day)) });
        await expect(row).toContainText(t('hoursClosed'));
      }
      await page.getByRole('textbox', { name: t('hoursDate'), exact: true }).fill('2026-03-27');
      await button(t('addException')).tap();
      await start.fill('2560');
      await end.fill('0425');
      await button(t('save')).tap();
      await expect(start).toHaveAccessibleDescription(t('hoursFormat'));
      await start.fill('0215');
      await button(t('save')).tap();
      await expect(start).toHaveAccessibleDescription(t('hoursDST'));
      await expect(start).toBeFocused();
      await button(t('cancel')).tap();
      expect((await read()).some((r) => r.day === '2026-03-27')).toBe(false);
      expect(failures).toEqual([]);
      await context.close();
    },
  );

  test(
    'ordinary staff and customers cannot open manager hours · ' + lang,
    async ({ browser }) => {
      const t = labels(lang);
      for (const uid of ['demo-desk', 'demo-hours-guest']) {
        const { context, page, failures } = await open(browser, lang, true);
        await login(page, lang, uid);
        const calls: string[] = [];
        page.on('request', (r) => {
          if (r.url().includes('/api/admin/hours')) calls.push(r.url());
        });
        await page.goto(path);
        await expect(page.getByText(t('forbidden'))).toBeVisible();
        await expect(
          page.getByRole('heading', { name: t('openingHours') }),
        ).toHaveCount(0);
        expect(calls).toEqual([]);
        expect(failures).toEqual([]);
        await context.close();
      }
    },
  );
}
