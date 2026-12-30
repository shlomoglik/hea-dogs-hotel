import { expect, test } from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';
import admin from '../../src/lib/firebase/admin';
import { hotelDay, moveDay } from '../../src/lib/boarding/dates';
import { simulateManagerNotification } from '../../src/lib/api/managerNotifications';
import { labels, login, open, token, capture } from './helpers';

test('only committed submissions reach the opted-in manager fake inbox', async ({
  request,
  browser,
}) => {
  const uid = 'demo-notification-customer';
  const managerId = 'demo-manager';
  const staffId = 'demo-desk';
  const [owner, manager, staff, otherManager] = await Promise.all(
    [uid, managerId, staffId, 'demo-publisher'].map(token),
  );
  const db = admin.firestore();
  const preference = 'admin/notifications/preference';
  const api = (auth: string, path: string, method = 'GET', data?: unknown) =>
    request.fetch('/api/' + path, {
      method,
      data,
      headers: auth ? { Authorization: 'Bearer ' + auth } : {},
    });
  const oldPrefs = db.collection('managerNotificationPreferences');
  const fixtures = [uid, managerId, staffId].map((uid) => oldPrefs.doc(uid));
  const before = await db.getAll(...fixtures);
  const jobIds = new Set<string>();
  const jobFor = (id: string) => {
    const path = 'workspace/' + uid + '/invitations/' + id;
    const idForJob = createHash('sha256').update(path).digest('hex');
    jobIds.add(idForJob);
    return {
      booking: db.doc(path),
      job: db.collection('managerNotificationJobs').doc(idForJob),
    };
  };

  try {
    expect(
      (await api(owner, preference, 'PATCH', { enabled: true })).status(),
    ).toBe(403);
    expect(
      (await api(staff, preference, 'PATCH', { enabled: true })).status(),
    ).toBe(403);
    expect(
      (
        await api(manager, preference, 'PATCH', { enabled: true, uid })
      ).status(),
    ).toBe(400);
    expect(
      (await api(manager, preference, 'PATCH', { enabled: true })).ok(),
    ).toBe(true);
    // Synthetic stale preferences must never confer role or delivery access.
    await Promise.all([
      fixtures[0].set({ enabled: true }),
      fixtures[2].set({ enabled: true }),
    ]);
    const dogs = await api(owner, 'dogs/create', 'POST', [
      {
        dogName: 'Demo Notification Dog',
        dogGender: 'Male',
        dogAge: '4',
        dogBread: 'Mixed',
      },
    ]);
    expect(dogs.ok()).toBe(true);
    const { ids } = await dogs.json();
    const stay = {
      ownerName: 'Demo Private Guest',
      phone: '0500000000',
      dogIds: ids,
      startDate: moveDay(hotelDay(), 72),
      endDate: moveDay(hotelDay(), 73),
    };
    const draft = await api(owner, 'invitation/create', 'POST', {
      ...stay,
      status: 'draft',
    });
    expect(draft.ok()).toBe(true);
    const { id: draftId } = await draft.json();
    const { job: draftJob } = jobFor(draftId);
    expect((await draftJob.get()).exists).toBe(false);
    expect(
      (
        await api(owner, 'invitation/update-status', 'PATCH', {
          id: draftId,
          revision: 0,
          status: 'send_for_confirmation',
        })
      ).status(),
    ).toBe(409);
    expect((await draftJob.get()).exists).toBe(false);

    const submit = {
      ...stay,
      status: 'send_for_confirmation',
      idempotencyKey: randomUUID(),
    };
    const response = await api(owner, 'invitation/create', 'POST', submit);
    expect(response.ok()).toBe(true);
    const { id } = await response.json();
    expect(
      await (await api(owner, 'invitation/create', 'POST', submit)).json(),
    ).toEqual({ id });
    const { job, booking } = jobFor(id);
    const original = (await booking.get()).data();
    expect(original?.status).toBe('send_for_confirmation');
    expect((await job.get()).get('state')).toBe('pending');

    await expect(
      simulateManagerNotification(job, () => {
        throw new Error('Synthetic transport rejection');
      }),
    ).rejects.toThrow('Synthetic transport rejection');
    expect((await job.get()).get('state')).toBe('pending');
    expect((await job.collection('simulatedInbox').get()).empty).toBe(true);
    expect((await booking.get()).data()).toEqual(original);

    await Promise.all([
      simulateManagerNotification(job),
      simulateManagerNotification(job),
    ]);
    await simulateManagerNotification(job);
    const audit = (await job.get()).get('audit');
    expect(Object.keys(audit).sort()).toEqual(['at', 'count']);
    expect(audit.count).toBe(1);
    const inbox = await job.collection('simulatedInbox').get();
    expect(inbox.docs.map((doc) => doc.id)).toEqual([managerId]);
    const message = inbox.docs[0].data();
    expect(message).toEqual({
      kind: 'booking-submitted',
      path: '/app/admin/settings/booking-notification?id=' + job.id,
    });

    const target = 'admin/notifications/booking?id=' + job.id;
    for (const [bearer, expected] of [
      ['', 401],
      [owner, 403],
      [staff, 403],
      [otherManager, 404],
    ] as const)
      expect((await api(bearer, target)).status()).toBe(expected);
    const resolved = await api(manager, target);
    expect(resolved.ok()).toBe(true);
    expect(await resolved.json()).toMatchObject({
      id,
      status: 'send_for_confirmation',
      revision: 1,
    });
    expect(
      (await api(manager, target, 'PATCH', { status: 'confirmed' })).status(),
    ).toBe(405);

    const t = labels('he');
    const { context, page, failures } = await open(browser, 'he', true);
    try {
      await login(page, 'he', managerId);
      await page.goto(message.path);
      await expect(
        page.getByRole('heading', { name: 'Demo Notification Dog' }),
      ).toBeVisible();
      await expect(
        page.getByText(t('send_for_confirmation'), { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: t('approve'), exact: true }),
      ).toHaveCount(0);
      await capture(page, 'he-mobile-manager-notification-link', true);
      expect(failures).toEqual([]);
    } finally {
      await context.close();
    }
    expect((await booking.get()).data()).toEqual(original);

    const revokedSubmission = await api(owner, 'invitation/create', 'POST', {
      ...submit,
      idempotencyKey: randomUUID(),
    });
    expect(revokedSubmission.ok()).toBe(true);
    const { job: revokedJob } = jobFor((await revokedSubmission.json()).id);
    const priorManagers = process.env.ADMIN_UIDS;
    try {
      // Keep the saved opt-in but remove the role from the synthetic worker.
      process.env.ADMIN_UIDS = 'demo-publisher';
      expect((await oldPrefs.doc(managerId).get()).get('enabled')).toBe(true);
      await simulateManagerNotification(revokedJob);
      expect((await revokedJob.get()).get('audit.count')).toBe(0);
      expect((await revokedJob.collection('simulatedInbox').get()).empty).toBe(
        true,
      );
    } finally {
      if (priorManagers === undefined) delete process.env.ADMIN_UIDS;
      else process.env.ADMIN_UIDS = priorManagers;
    }

    expect(
      (await api(manager, preference, 'PATCH', { enabled: false })).ok(),
    ).toBe(true);
    expect(
      (
        await api(owner, 'invitation/update-status', 'PATCH', {
          id: draftId,
          revision: 1,
          status: 'send_for_confirmation',
        })
      ).ok(),
    ).toBe(true);
    await simulateManagerNotification(draftJob);
    expect((await draftJob.get()).get('audit.count')).toBe(0);
    expect((await draftJob.collection('simulatedInbox').get()).empty).toBe(
      true,
    );
  } finally {
    await Promise.all([
      db.recursiveDelete(db.collection('workspace').doc(uid)),
      ...[...jobIds].map((id) =>
        db.recursiveDelete(db.collection('managerNotificationJobs').doc(id)),
      ),
    ]);
    for (const prior of before) {
      if (prior.exists) await prior.ref.set(prior.data()!);
      else await prior.ref.delete();
    }
  }
});
