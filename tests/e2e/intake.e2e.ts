import { expect, test } from '@playwright/test';
import { labels, login, open, token } from './helpers';
import { assertIsolated } from '../isolated';
import { hotelDay, moveDay } from '../../src/lib/boarding/dates';
import admin from '../../src/lib/firebase/admin';

assertIsolated();

for (const lang of ['he', 'en'] as const) {
  test(
    'current intake, dog care snapshot and optional fields round-trip in ' +
      lang,
    async ({ request, browser }) => {
      const uid = 'demo-intake-' + lang;
      const signIn = await token(uid);
      const api = (path: string, method = 'GET', data?: unknown) =>
        request.fetch('/api/' + path, {
          method,
          data,
          headers: { Authorization: 'Bearer ' + signIn },
        });
      const owner = admin.firestore().doc('workspace/' + uid);
      const { context, page, failures } = await open(
        browser,
        lang,
        lang === 'he',
      );
      const t = labels(lang);
      const contact = {
        ownerName: 'Demo Guest',
        identityNumber: '000003000',
        phone: '0500000011',
      };
      const dog = {
        dogName: 'Citrus',
        dogBread: 'Mixed',
        dogAge: 'about 4',
        dogGender: 'NeuteredMale',
        dogPhysicalDescription: 'Brown mark · כתם',
        feeding: 'Food from home',
        grooming: 'Short brush',
        care: '  תזכורת\nOriginal care  ',
      };
      const email = uid + '@example.test';
      try {
        expect(
          (
            await api('user/update', 'PATCH', { ...contact, revision: 0 })
          ).status(),
        ).toBe(200);
        for (const key of ['dogName', 'dogBread', 'dogAge', 'dogGender']) {
          expect(
            (
              await api('dogs/create', 'POST', [{ ...dog, [key]: '' }])
            ).status(),
            key,
          ).toBe(400);
        }
        const { ids } = await (await api('dogs/create', 'POST', [dog])).json();
        expect(ids).toHaveLength(1);
        const dates = {
          startDate: moveDay(hotelDay(), 21),
          endDate: moveDay(hotelDay(), 24),
          sHour: '08:12',
          eHour: '09:24',
        };
        const requestContact = {
          ...contact,
          ownerName: 'Contact for stay',
          phone: '0500000012',
        };
        const booking = {
          ...dates,
          ...requestContact,
          notes: '  Original notes · הערה\nSecond line  ',
          dogIds: ids,
          status: 'draft',
        };
        for (const invalid of [
          { ownerName: '' },
          { phone: '' },
          { email },
          { dogIds: [] },
          { status: 'confirmed' },
          { behavior: 'unmapped' },
        ]) {
          expect(
            (
              await api('invitation/create', 'POST', { ...booking, ...invalid })
            ).status(),
          ).toBe(400);
        }
        const { id } = await (
          await api('invitation/create', 'POST', booking)
        ).json();
        const detail = owner.collection('invitations').doc(id);
        const expected = {
          ...dates,
          ...requestContact,
          email,
          notes: booking.notes,
          ownerId: uid,
          dogs: [expect.objectContaining({ ...dog, id: ids[0] })],
        };
        expect((await detail.get()).data()).toMatchObject({
          ...expected,
          status: 'draft',
        });
        await login(page, lang, uid);
        await page
          .getByRole('navigation')
          .getByRole('link', { name: t('bookings') })
          .click();
        await page.getByRole('link', { name: /Citrus/ }).click();
        await expect(page).toHaveURL('/app/invitations/' + id);
        for (const value of [
          dog.dogName,
          dog.dogBread,
          dog.dogAge,
          t('NeuteredMale'),
          dog.dogPhysicalDescription,
          dog.feeding,
          dog.grooming,
          dog.care.trim(),
        ]) {
          await expect(page.locator('article.care')).toContainText(value);
        }
        await page.getByRole('button', { name: t('edit') }).click();
        for (const key of ['ownerName', 'phone', 'identityNumber'] as const) {
          await expect(page.getByLabel(t(key))).toHaveValue(
            requestContact[key],
          );
        }
        await expect(page.getByLabel(t('email'))).toHaveValue(email);
        await expect(page.getByLabel(t('email'))).not.toBeEditable();
        await expect(page.getByLabel(t('notes'))).toHaveValue(booking.notes);
        await expect(page.getByLabel(t('notes'))).not.toHaveAttribute(
          'required',
          '',
        );
        await expect(page.getByLabel(t('identityNumber'))).not.toHaveAttribute(
          'required',
          '',
        );
        await page
          .getByRole('button', { name: t('submit'), exact: true })
          .click();
        await expect(page.getByText(t('waiting'))).toBeVisible();
        await page.reload();
        await expect(page.getByText(t('waiting'))).toBeVisible();
        const sent = {
          ...expected,
          status: 'send_for_confirmation',
          revision: 2,
        };
        expect((await detail.get()).data()).toMatchObject(sent);
        expect(
          (
            await api('dogs/update', 'PATCH', {
              ...dog,
              dogId: ids[0],
              revision: 1,
              care: 'Updated care',
            })
          ).status(),
        ).toBe(200);
        const [stay] = await (await api('invitation')).json();
        expect(stay).toMatchObject(sent);
        expect(stay.acknowledgement).toBeUndefined();
        expect((await (await api('dogs')).json())[0]).toMatchObject({
          ...dog,
          care: 'Updated care',
        });
        expect((await (await api('user')).json()).profile).toMatchObject({
          ...contact,
          email,
        });
        // Document current behavior, independently of the blank form requirements.
        const minimum = {
          ownerName: contact.ownerName,
          phone: contact.phone,
          startDate: dates.startDate,
          endDate: dates.endDate,
          dogIds: ids,
          status: 'send_for_confirmation',
        };
        const result = await api('invitation/create', 'POST', minimum);
        expect(result.status()).toBe(200);
        const blank = (
          await owner
            .collection('invitations')
            .doc((await result.json()).id)
            .get()
        ).data();
        expect(blank).toMatchObject({
          notes: '',
          identityNumber: '',
          sHour: '',
          eHour: '',
          email,
        });
        expect(blank?.acknowledgement).toBeUndefined();
        expect(failures).toEqual([]);
      } finally {
        await context.close();
        assertIsolated();
        await admin.firestore().recursiveDelete(owner);
      }
    },
  );
}
