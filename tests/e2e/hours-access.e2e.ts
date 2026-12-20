import { randomUUID } from 'node:crypto';
import { test, expect, type APIRequestContext } from '@playwright/test';
import { capture, labels, login, open, token } from './helpers';
import { hotelDay, moveDay } from '../../src/lib/boarding/dates';
import { weekdayForDate, type IHours } from '../../src/lib/boarding/hours';
import admin from '../../src/lib/firebase/admin';
import { customerSignal, reviewSignal } from '../../src/lib/boarding/signals';

const slot = {
  start: '08:13',
  end: '11:27',
  kind: 'regular',
  handoff: 'both',
} as const;
async function access(request: APIRequestContext, uid: string) {
  const bearer = await token(uid);
  return (path: string, method = 'GET', data?: unknown) =>
    request.fetch('/api/' + path, {
      method,
      headers: { Authorization: 'Bearer ' + bearer },
      data,
    });
}

test('only a manager may read or change hours, with per-day revisions and a private audit', async ({
  request,
}) => {
  const day = moveDay(hotelDay(), 116);
  const rule = { day, windows: [slot], revision: 0 };
  for (const uid of ['demo-desk', 'demo-hours-guest']) {
    const call = await access(request, uid);
    expect((await call('admin/hours')).status()).toBe(403);
    expect((await call('admin/hours/update', 'PATCH', rule)).status()).toBe(
      403,
    );
  }
  const manager = await access(request, 'demo-manager');
  const save = (data: unknown) => manager('admin/hours/update', 'PATCH', data);
  const read = async () => {
    const response = await manager('admin/hours');
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toContain('no-store');
    return ((await response.json()) as IHours[]).find((r) => r.day === day);
  };
  expect((await manager('admin/hours', 'POST', rule)).status()).toBe(405);
  for (const input of [
    { ...rule, actorId: 'demo-desk' },
    { ...rule, reason: 'private' },
    { ...rule, day: '2026-02-29' },
    { ...rule, day: '../../calendar' },
    { ...rule, windows: [{ ...slot, end: '03:12' }] },
    { ...rule, windows: [slot, { ...slot, kind: 'appointment' }] },
    { ...rule, day: '2026-03-27', windows: [{ ...slot, start: '02:30' }] },
  ])
    expect((await save(input)).status()).toBe(400);
  expect(await read()).toBeUndefined();
  const edits = await Promise.all([save(rule), save({ ...rule, windows: [] })]);
  expect(edits.map((e) => e.status()).sort()).toEqual([200, 409]);
  const saved = await edits.find((e) => e.ok())!.json();
  expect(saved.revision).toBe(1);
  expect(await read()).toEqual(saved);
  const clear = { day, revision: 1, windows: null };
  expect((await save(clear)).status()).toBe(200);
  expect((await save(rule)).status()).toBe(409);
  expect(await read()).toEqual({ ...clear, revision: 2 });
  const audit = await admin
    .firestore()
    .collection('settings/openingHours/days/' + day + '/audit')
    .orderBy('revision')
    .get();
  expect(audit.docs.map((d) => d.data())).toEqual(
    [saved, { ...clear, revision: 2 }].map((row) => ({
      ...row,
      actorId: 'demo-manager',
      at: expect.any(String),
    })),
  );
});

test('submission and approval use current endpoint hours without changing other booking rules', async ({
  request,
}) => {
  const ownerId = 'demo-hours-boundaries';
  const guest = await access(request, ownerId);
  const staff = await access(request, 'demo-desk');
  const manager = await access(request, 'demo-manager');
  const db = admin.firestore();
  const flags = async () => (await guest('restrictions')).json();
  const before = await flags();
  const startDate = moveDay(hotelDay(), 119);
  const holiday = moveDay(startDate, 1);
  const endDate = moveDay(startDate, 2);
  const weekday = weekdayForDate(startDate);
  const revisions = new Map<string, number>();
  const save = async (day: string, windows: IHours['windows']) => {
    const revision = revisions.get(day) ?? 0;
    const saved = await manager('admin/hours/update', 'PATCH', {
      day,
      revision,
      windows,
    });
    expect(saved.status()).toBe(200);
    revisions.set(day, revision + 1);
  };
  const { ids } = await (
    await guest('dogs/create', 'POST', [
      {
        dogName: 'Demo Basil',
        dogGender: 'Female',
        dogAge: '7',
        dogBread: 'Mixed',
      },
    ])
  ).json();
  const input = {
    startDate,
    endDate,
    ownerName: 'Demo',
    phone: '0500000000',
    dogIds: ids,
    sHour: '08:13',
    eHour: '10:05',
    status: 'send_for_confirmation',
  };
  const submit = (overrides: object = {}) =>
    guest('invitation/create', 'POST', { ...input, ...overrides });
  const approve = (id: string) =>
    staff('admin/invitations/status', 'PATCH', {
      ownerId,
      id,
      revision: 1,
      status: 'confirmed',
    });
  const bookingRef = (id: string) =>
    db.doc('workspace/' + ownerId + '/invitations/' + id);
  const confirmed = await submit();
  expect(confirmed.status()).toBe(200);
  const { id: confirmedId } = await confirmed.json();
  expect((await approve(confirmedId)).status()).toBe(200);
  const original = await bookingRef(confirmedId).get();

  try {
    await save(weekday, []);
    await save(holiday, []);
    const markers = [customerSignal(ownerId), reviewSignal].map((path) =>
      db.doc(path),
    );
    const beforeRejection = await db.getAll(...markers);
    const blocked = await submit({ idempotencyKey: randomUUID() });
    expect(blocked.status()).toBe(409);
    expect(await blocked.json()).toEqual({ error: 'arrivalOutsideHours' });
    expect((await bookingRef(confirmedId).parent.get()).size).toBe(1);
    expect(
      (await db.collection('workspace/' + ownerId + '/bookingRequests').get())
        .empty,
    ).toBe(true);
    expect((await db.getAll(...markers)).map((d) => d.updateTime)).toEqual(
      beforeRejection.map((d) => d.updateTime),
    );

    const draft = await submit({ status: 'draft' });
    expect(draft.status()).toBe(200);
    const { id: draftId } = await draft.json();
    const action = { id: draftId, revision: 1, status: input.status };
    for (const [path, body] of [
      ['invitation/update', { ...input, ...action }],
      ['invitation/update-status', action],
    ] as const) {
      const result = await guest(path, 'PATCH', body);
      expect(result.status()).toBe(409);
      expect(await result.json()).toEqual({ error: 'arrivalOutsideHours' });
    }
    expect((await bookingRef(draftId).get()).data()).toMatchObject({
      revision: 1,
      status: 'draft',
    });
    expect(
      (await bookingRef(draftId).collection('bookingEmails').get()).empty,
    ).toBe(true);

    const damaged = db.doc('settings/openingHours/days/' + startDate);
    await damaged.set({ day: startDate, windows: 'invalid demo fixture' });
    try {
      // A malformed override cannot establish which hours govern the date.
      expect((await submit()).status()).toBe(200);
    } finally {
      await damaged.delete();
    }

    await save(startDate, [slot]);
    const lateArrival = await submit({ sHour: '12:01' });
    expect(lateArrival.status()).toBe(409);
    expect(await lateArrival.json()).toEqual({ error: 'arrivalOutsideHours' });

    // The dated opening overrides the closed weekday. The closed date in the
    // middle of the stay never participates in the handoff check.
    const pending = await submit();
    expect(pending.status()).toBe(200);
    const { id } = await pending.json();
    const ref = bookingRef(id);
    const beforeApproval = (await ref.get()).data();
    const emailBefore = (await ref.collection('bookingEmails').get()).docs.map(
      (doc) => doc.data(),
    );
    const signalsBeforeApproval = await db.getAll(...markers);
    await save(endDate, [{ ...slot, end: '09:30', handoff: 'pickup' }]);
    const wrongRole = await guest('admin/invitations/status', 'PATCH', {
      ownerId,
      id,
      revision: 1,
      status: 'confirmed',
    });
    expect(wrongRole.status()).toBe(403);
    const blockedApproval = await approve(id);
    expect(blockedApproval.status()).toBe(409);
    expect(await blockedApproval.json()).toEqual({
      error: 'pickupOutsideHours',
    });
    expect((await ref.get()).data()).toEqual(beforeApproval);
    expect((await ref.collection('audit').get()).empty).toBe(true);
    expect(
      (await ref.collection('bookingEmails').get()).docs.map((doc) =>
        doc.data(),
      ),
    ).toEqual(emailBefore);
    expect((await db.getAll(...markers)).map((d) => d.updateTime)).toEqual(
      signalsBeforeApproval.map((d) => d.updateTime),
    );
    expect((await bookingRef(confirmedId).get()).data()).toEqual(
      original.data(),
    );

    await save(endDate, [{ ...slot, kind: 'appointment', handoff: 'pickup' }]);
    // An omitted pickup time and an arrival exactly at closing retain the
    // existing behavior. The approval of an appointment window records no coordination.
    for (const patch of [{ eHour: '' }, { sHour: slot.end }]) {
      const preserved = await submit(patch);
      expect(preserved.status()).toBe(200);
      expect((await approve((await preserved.json()).id)).status()).toBe(200);
    }
    expect((await approve(id)).status()).toBe(200);
    expect((await ref.get()).data()).toMatchObject({
      revision: 2,
      status: 'confirmed',
    });
    expect((await ref.get()).data()).not.toHaveProperty('appointment');
    expect(await flags()).toEqual(before);

    // A configured date with no window for this kind of handoff is outside
    // hours, even when its optional time is absent.
    await save(endDate, [{ ...slot, handoff: 'arrival' }]);
    const noPickup = await submit({ eHour: '' });
    expect(noPickup.status()).toBe(409);
    expect(await noPickup.json()).toEqual({ error: 'pickupOutsideHours' });
  } finally {
    for (const day of [...revisions.keys()]) await save(day, null);
  }
});

for (const lang of ['he', 'en'] as const) {
  test(
    'shows a safe hours error during approval from the staff desk · ' + lang,
    async ({ browser, request }) => {
      const ownerId = 'demo-hours-review-' + lang;
      const dogName = 'Demo Hours ' + lang;
      const guest = await access(request, ownerId);
      const manager = await access(request, 'demo-manager');
      const startDate = moveDay(hotelDay(), lang === 'he' ? 125 : 129);
      const endDate = moveDay(startDate, 1);
      const dogs = await guest('dogs/create', 'POST', [
        { dogName, dogAge: '5', dogGender: 'Male', dogBread: 'Mixed' },
      ]);
      expect(dogs.ok()).toBe(true);
      const { ids } = await dogs.json();
      const pending = await guest('invitation/create', 'POST', {
        startDate,
        endDate,
        ownerName: 'Demo',
        phone: '0500000000',
        dogIds: ids,
        sHour: '09:00',
        eHour: '10:00',
        status: 'send_for_confirmation',
      });
      expect(pending.ok()).toBe(true);
      const closed = await manager('admin/hours/update', 'PATCH', {
        day: endDate,
        windows: [],
        revision: 0,
      });
      expect(closed.ok()).toBe(true);

      const { page, context, failures } = await open(
        browser,
        lang,
        lang === 'he',
      );
      const t = labels(lang);
      try {
        await login(page, lang, 'demo-desk');
        await page.getByRole('link', { name: t('operations') }).click();
        await page
          .getByRole('navigation')
          .getByRole('link', { name: t('requests'), exact: true })
          .click();
        await page.getByLabel(t('search')).fill(dogName);
        const row = page
          .locator('article.staffBooking')
          .filter({ hasText: dogName });
        await row
          .getByRole('button', { name: t('approve'), exact: true })
          .click();
        const dialog = page.getByRole('dialog');
        const confirm = dialog.getByRole('button', {
          name: t('confirmAction'),
        });
        await confirm.click();
        await expect(dialog.getByRole('alert')).toHaveText(
          t('pickupOutsideHours'),
        );
        await capture(
          page,
          lang +
            (lang === 'he' ? '-mobile' : '-desktop') +
            '-handoff-hours-error',
          true,
        );
        expect(failures).toEqual([]);
      } finally {
        await context.close();
        expect(
          (
            await manager('admin/hours/update', 'PATCH', {
              day: endDate,
              windows: null,
              revision: 1,
            })
          ).ok(),
        ).toBe(true);
      }
    },
  );
}
