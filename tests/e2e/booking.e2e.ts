import { test, expect } from '@playwright/test';
import { capture, labels, login, open, selectMixedBreed, enterDogAge } from './helpers';
import { inspectEmail, verifiedGuest } from './emailPreview';
import { hotelDay, moveDay } from '../../src/lib/boarding/dates';

for (const lang of ['he', 'en'] as const)
  for (const mobile of [false, true]) {
    const variant = lang + '-' + (mobile ? 'mobile' : 'desktop');
    test(
      'request, approve and reopen from root · ' + variant,
      async ({ browser }) => {
        const t = labels(lang);
        const customer = await open(browser, lang, mobile);
        const { page } = customer;
        const uid = 'guest-' + variant;
        const name =
          (lang === 'he' ? 'מוקה' : 'Maple') + (mobile ? ' Mini' : ' Plus');
        await expect(
          page.getByRole('heading', { name: t('welcome') }),
        ).toBeVisible();
        await capture(page, variant + '-signin');
        await verifiedGuest(uid);
        await login(page, lang, uid);
        await capture(page, variant + '-home');
        await page
          .getByRole('link', { name: t('addDog'), exact: true })
          .click();
        await page.getByLabel(t('dogName')).fill(name);
        await selectMixedBreed(page, lang);
        await enterDogAge(page, lang, '4');
        await page.getByRole('combobox', { name: t('dogGender') }).click();
        await page
          .getByRole('option', { name: t('SpayedFemale'), exact: true })
          .click();
        await page.getByLabel(t('feeding')).fill('1 cup · 08:00 / 17:00');
        await page.getByLabel(t('feedingFrequency')).fill('Twice daily');
        await page.getByLabel(t('feedingAmount')).fill('One cup');
        await page.getByLabel(t('treats')).fill('Carrots');
        await page.getByLabel(t('grooming')).fill('Brush after walks');
        await page.getByLabel(t('care')).fill('טיול קצר · Short walks');
        await page
          .getByRole('button', { name: t('addDog'), exact: true })
          .click();
        await expect(
          page.getByRole('link', { name: new RegExp(name) }),
        ).toBeVisible();
        await page
          .getByRole('link', { name: t('bookings'), exact: true })
          .click();
        await page
          .getByRole('link', { name: t('newBooking'), exact: true })
          .click();
        await page.getByRole('checkbox', { name: new RegExp(name) }).check();
        const today = hotelDay();
        await page.getByLabel(t('startDate')).fill(moveDay(today, 1));
        await page.getByLabel(t('endDate')).fill(today);
        await page.getByLabel(t('sHour')).fill('09:30');
        await page.getByLabel(t('eHour')).fill('16:00');
        await page.getByLabel(t('ownerName')).fill('Demo Guest');
        await page.getByLabel(t('phone')).fill('0500000000');
        await page.getByLabel(t('identityNumber')).fill('000000001');
        await page.getByLabel(t('notes')).fill('Bring harness · רתמה');
        await page.getByRole('button', { name: t('submit') }).click();
        await expect(page.getByText(t('reversedDates'))).toBeVisible();
        const other = labels(lang === 'he' ? 'en' : 'he');
        await page.getByRole('button', { name: t('language') }).click();
        await expect(page.getByLabel(other('ownerName'))).toHaveValue(
          'Demo Guest',
        );
        await expect(page.getByLabel(other('startDate'))).toHaveValue(
          moveDay(today, 1),
        );
        await expect(page.getByText(other('reversedDates'))).toBeVisible();
        await expect(
          page.getByRole('checkbox', { name: new RegExp(name) }),
        ).toBeChecked();
        await page.getByRole('button', { name: other('language') }).click();
        await page.getByLabel(t('startDate')).fill(today);
        await page.getByLabel(t('endDate')).fill(moveDay(today, 3));
        // Drop only the first response after Next has committed the request.
        // The second click must return the same booking even after the error.
        let committed: string | undefined;
        if (mobile) {
          await page.route(
            '**/api/invitation/create',
            async (route) => {
              const saved = await route.fetch();
              expect(saved.status()).toBe(200);
              committed = (await saved.json()).id;
              await route.abort('connectionreset');
            },
            { times: 1 },
          );
          await page.getByRole('button', { name: t('submit') }).click();
          await expect(page.getByText(t('unavailable'))).toBeVisible();
          expect(committed).toBeTruthy();
        }
        await page.getByRole('button', { name: t('submit') }).click();
        await expect(page.getByText(t('waiting'))).toBeVisible();
        if (mobile)
          await expect(page).toHaveURL('/app/invitations/' + committed);
        const url = page.url();
        await page.reload();
        await expect(page.getByText(t('waiting'))).toBeVisible();
        await capture(page, variant + '-pending');
        await inspectEmail(page, uid, lang, 'receipt', today);
        const staff = await open(browser, lang, mobile);
        await login(staff.page, lang, 'demo-desk');
        await staff.page.getByRole('link', { name: t('operations') }).click();
        await expect(
          staff.page.getByRole('heading', {
            name: t('dashboard'),
            exact: true,
          }),
        ).toBeVisible();
        await staff.page
          .getByRole('navigation')
          .getByRole('link', { name: t('requests'), exact: true })
          .click();
        // The same booking is also actionable on the dashboard.
        await expect(staff.page).toHaveURL('/app/admin/invitations');
        await expect(
          staff.page.getByRole('heading', {
            name: t('requests'),
            level: 1,
            exact: true,
          }),
        ).toBeVisible();
        const row = staff.page
          .locator('article.staffBooking')
          .filter({ hasText: name });
        await expect(row.getByText(t('send_for_confirmation'))).toBeVisible();
        await row
          .getByRole('button', { name: t('approve'), exact: true })
          .click();
        const dialog = staff.page.getByRole('dialog');
        await expect(dialog.getByText('טיול קצר · Short walks')).toBeVisible();
        await expect(dialog.getByRole('status')).toHaveCount(0);
        await expect(dialog.getByText('Carrots')).toBeVisible();
        await expect(dialog.getByText('Twice daily')).toBeVisible();
        await expect(dialog.getByText('One cup')).toBeVisible();
        await dialog.getByRole('button', { name: t('confirmAction') }).click();
        await expect(
          row.getByText(t('confirmed'), { exact: true }),
        ).toBeVisible();
        await capture(staff.page, variant + '-staff');
        await page.goto('/');
        await page
          .getByRole('link', { name: new RegExp(name + '.*' + t('confirmed')) })
          .click();
        await expect(page).toHaveURL(url);
        await expect(page.getByText(t('approvedMessage'))).toBeVisible();
        await expect(page.getByText('Bring harness · רתמה')).toBeVisible();
        await capture(page, variant + '-approved');
        await inspectEmail(page, uid, lang, 'approval', today);
        await page
          .getByRole('navigation')
          .getByRole('link', { name: t('dogs') })
          .click();
        await page.locator('.dogCard').filter({ hasText: name }).click();
        await expect(
          page.getByRole('heading', { name: t('dogHistory') }),
        ).toBeVisible();
        await page.locator('.bookingRow').filter({ hasText: name }).click();
        await expect(page).toHaveURL(url);
        await expect(page.getByText(t('approvedMessage'))).toBeVisible();
        await page.getByRole('button', { name: t('language') }).click();
        await page.reload();
        await expect(page.getByText(other('approvedMessage'))).toBeVisible();
        await page.getByRole('button', { name: other('signout') }).click();
        await expect(
          page.getByRole('heading', { name: other('welcome') }),
        ).toBeVisible();
        await page.goto(url);
        await expect(
          page.getByRole('heading', { name: other('welcome') }),
        ).toBeVisible();
        await page.goto('/');
        await login(page, lang === 'he' ? 'en' : 'he', 'other-' + variant);
        await page.goto(url);
        await expect(page.getByText(other('notFound'))).toBeVisible();
        await page.goto('/app/admin/invitations');
        await expect(page.getByText(other('forbidden'))).toBeVisible();
        expect(customer.failures).toEqual([]);
        expect(staff.failures).toEqual([]);
        await customer.context.close();
        await staff.context.close();
      },
    );
  }
