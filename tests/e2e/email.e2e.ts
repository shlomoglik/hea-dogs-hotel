import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { assertIsolated } from '../isolated';
import { token } from './helpers';
import { verifiedGuest } from './emailPreview';
import { hotelDay, moveDay } from '../../src/lib/boarding/dates';
import { bookingsFor } from '../../src/lib/api/records';
import { bookingEmail } from '../../src/lib/api/bookingEmail';
import { attemptPreview } from '../../src/lib/api/previewMailbox';
import admin from '../../src/lib/firebase/admin';

assertIsolated();
const db = admin.firestore();
const review = 'send_for_confirmation';
const approve = 'admin/invitations/status';
const guests = new Set<string>();

test.afterEach(async () => {
  assertIsolated();
  // Remove only this file's synthetic workspaces before the other staff flows.
  for (const uid of guests) {
    if (!/^demo-email-[a-z]+$/.test(uid))
      throw new Error('Unexpected test guest');
    await db.recursiveDelete(db.collection('workspace').doc(uid));
  }
  guests.clear();
});

async function as(request: APIRequestContext, uid: string) {
  const headers = { Authorization: 'Bearer ' + (await token(uid)) };
  return (path: string, data?: unknown) =>
    request.fetch('/api/' + path, {
      method: !data ? 'GET' : path.endsWith('/create') ? 'POST' : 'PATCH',
      headers,
      data,
    });
}

async function setup(request: APIRequestContext, uid: string, verified = true) {
  guests.add(uid);
  if (verified) await verifiedGuest(uid);
  const owner = await as(request, uid);
  const manager = await as(request, 'demo-manager');
  const dogs = await owner('dogs/create', [
    {
      dogName: 'Pine',
      dogGender: 'Male',
      dogAge: '5',
      dogBread: 'Mixed',
      care: 'Private care',
    },
  ]);
  const startDate = moveDay(hotelDay(), 8);
  const input = {
    dogIds: (await dogs.json()).ids,
    startDate,
    endDate: moveDay(startDate, 2),
    notes: 'Private booking note',
    ownerName: 'Example Guest',
    phone: '0500000000',
    status: review,
    locale: 'en',
  };
  const bookings = bookingsFor(db, uid);
  const inbox = (id: string) => bookings.doc(id).collection('bookingEmails');
  return { owner, manager, input, bookings, inbox };
}

test('a duplicate new request, racing approvals and repeated jobs keep just two private previews', async ({
  request,
}) => {
  const ownerId = 'demo-email-replay';
  const { owner, manager, input, bookings, inbox } = await setup(
    request,
    ownerId,
  );
  const body = { ...input, idempotencyKey: randomUUID() };
  const create = (extra = {}) =>
    owner('invitation/create', { ...body, ...extra });
  for (const override of [
    { email: 'other@example.test' },
    { locale: 'bogus' },
    { status: 'confirmed' },
    { startDate: 'invalid' },
  ])
    expect((await create(override)).status()).toBe(400);
  expect((await bookings.get()).empty).toBe(true);
  const [a, b] = await Promise.all([create(), create()]);
  expect([a.status(), b.status()]).toEqual([200, 200]);
  const { id } = await a.json();
  expect(await b.json()).toEqual({ id });
  expect((await bookings.get()).size).toBe(1);
  expect((await create({ notes: 'changed' })).status()).toBe(409);
  const receipt = inbox(id).doc('receipt');
  const before = await receipt.get();
  expect(before.data()).toMatchObject({
    state: 'previewed',
    attempts: 1,
    locale: 'en',
  });
  const decision = { id, ownerId, status: 'confirmed', revision: 1 };
  expect((await owner(approve, decision)).status()).toBe(403);
  expect((await manager(approve, { ...decision, locale: 'he' })).status()).toBe(
    400,
  );
  expect((await manager(approve, { ...decision, revision: 3 })).status()).toBe(
    409,
  );
  expect((await inbox(id).get()).size).toBe(1);
  const answers = await Promise.all([
    manager(approve, decision),
    manager(approve, decision),
  ]);
  expect(answers.map((a) => a.status()).sort()).toEqual([200, 409]);
  expect(await (await create()).json()).toEqual({ id });
  const approval = inbox(id).doc('approval');
  const after = await approval.get();
  expect(after.data()).toMatchObject({
    state: 'previewed',
    attempts: 1,
    locale: 'en',
    revision: 2,
  });
  expect(after.get('preview.subject')).not.toBe(before.get('preview.subject'));
  await Promise.all([attemptPreview(receipt), attemptPreview(approval)]);
  expect((await receipt.get()).updateTime).toEqual(before.updateTime);
  expect((await approval.get()).updateTime).toEqual(after.updateTime);
  expect((await inbox(id).get()).size).toBe(2);
  const [record] = await (await owner('invitation')).json();
  expect(record).toMatchObject({ id, status: 'confirmed', revision: 2 });
  for (const key of ['idempotencyKey', 'bookingEmails', 'preview', 'locale'])
    expect(record).not.toHaveProperty(key);

  const path =
    'http://127.0.0.1:8180/v1/projects/demo-hea-boarding/databases/(default)/documents/';
  for (const uid of [
    '',
    ownerId,
    'demo-email-neighbor',
    'demo-desk',
    'demo-manager',
  ]) {
    const headers: Record<string, string> = uid
      ? { Authorization: 'Bearer ' + (await token(uid)) }
      : {};
    for (const target of [
      receipt.path,
      inbox(id).path,
      'workspace/' + ownerId + '/bookingRequests',
    ]) {
      expect((await request.get(path + target, { headers })).status()).toBe(
        403,
      );
    }
    expect(
      (
        await request.patch(path + receipt.path, {
          headers,
          data: { fields: { state: { stringValue: 'pending' } } },
        })
      ).status(),
    ).toBe(403);
  }
});

test('only a committed draft submission queues a receipt on either customer endpoint', async ({
  request,
}) => {
  const ownerId = 'demo-email-drafts';
  const { owner, manager, input, inbox } = await setup(request, ownerId);
  for (const edit of [true, false]) {
    const draft = { ...input, status: 'draft' };
    const { id } = await (await owner('invitation/create', draft)).json();
    expect(
      (
        await owner('invitation/update', { ...draft, id, revision: 1 })
      ).status(),
    ).toBe(200);
    const change = edit
      ? { ...input, id, revision: 2 }
      : { id, revision: 2, status: review };
    const path = edit ? 'invitation/update' : 'invitation/update-status';
    expect((await owner(path, { ...change, revision: 1 })).status()).toBe(409);
    expect((await inbox(id).get()).empty).toBe(true);
    expect((await owner(path, change)).status()).toBe(200);
    expect((await owner(path, change)).status()).toBe(409);
    expect((await inbox(id).doc('receipt').get()).data()).toMatchObject({
      state: 'previewed',
      locale: edit ? 'en' : 'he',
      revision: 3,
      attempts: 1,
    });
    expect(
      (
        await manager(approve, { id, ownerId, revision: 3, status: 'declined' })
      ).status(),
    ).toBe(200);
    expect((await inbox(id).get()).size).toBe(1);
  }
});

test('unverified, missing, disabled and changed contacts never receive a preview or prevent approval', async ({
  request,
}) => {
  for (const condition of [
    'unverified',
    'missing',
    'disabled',
    'changed',
    'deleted',
  ]) {
    const ownerId = 'demo-email-' + condition;
    const { owner, manager, input, bookings, inbox } = await setup(
      request,
      ownerId,
      false,
    );
    const { id } = await (await owner('invitation/create', input)).json();
    const receipt = inbox(id).doc('receipt');
    expect((await receipt.get()).get('state')).toBe('skipped');
    if (condition === 'deleted') await admin.auth().deleteUser(ownerId);
    else if (condition !== 'unverified') {
      await admin.auth().updateUser(ownerId, {
        emailVerified: true,
        disabled: condition === 'disabled',
      });
      // Model an old contact without triggering Firebase's email-change flow.
      if (condition === 'missing' || condition === 'changed')
        await bookings.doc(id).update({
          email: condition === 'missing' ? '' : 'old-contact@example.test',
        });
    }
    expect(
      (
        await manager(approve, {
          id,
          ownerId,
          revision: 1,
          status: 'confirmed',
        })
      ).status(),
    ).toBe(200);
    expect((await bookings.doc(id).get()).get('status')).toBe('confirmed');
    await attemptPreview(receipt);
    for (const job of (await inbox(id).get()).docs) {
      expect(job.data()).toMatchObject({ state: 'skipped', attempts: 1 });
      expect(job.get('preview')).toBeUndefined();
    }
    expect((await inbox(id).get()).size).toBe(2);
  }
});

// Exercise the same transaction boundary with the worker deliberately paused.
// No fault-injection switch or recipient override is exposed to the browser.
test('fake transport outages, recovery and interrupted attempts leave committed stays intact', async () => {
  const uid = 'demo-email-retry';
  guests.add(uid);
  await verifiedGuest(uid);
  async function stage(abort = false) {
    const booking = bookingsFor(db, uid).doc();
    const receipt = booking.collection('bookingEmails').doc('receipt');
    const commit = db.runTransaction(async (tx) => {
      await bookingEmail(booking, review, 1, 'en')?.queue(tx);
      tx.create(booking, {
        status: review,
        revision: 1,
        email: uid + '@example.test',
        startDate: hotelDay(),
        endDate: moveDay(hotelDay(), 1),
        notes: 'Private guest note',
        staffNotes: 'Private staff note',
        acknowledgement: 'Private agreement evidence',
      });
      if (abort) throw new Error('abort');
    });
    if (abort) {
      await expect(commit).rejects.toThrow('abort');
      expect((await receipt.get()).exists).toBe(false);
    } else await commit;
    return { booking, receipt };
  }
  await stage(true);
  const { booking, receipt } = await stage();
  const failed = () => {
    throw new Error('Private diagnostic');
  };
  await attemptPreview(receipt, failed);
  expect((await receipt.get()).data()).toMatchObject({
    state: 'retry',
    attempts: 1,
  });
  expect((await receipt.get()).get('preview')).toBeUndefined();
  expect((await booking.get()).get('status')).toBe(review);
  await Promise.all([attemptPreview(receipt), attemptPreview(receipt)]);
  const delivered = await receipt.get();
  expect(delivered.data()).toMatchObject({ state: 'previewed', attempts: 2 });
  expect(delivered.get('preview.text')).toContain(booking.id);
  expect(JSON.stringify(delivered.data())).not.toMatch(/Private|@example.test/);

  const stale = await stage();
  await attemptPreview(stale.receipt, failed);
  const approval = stale.booking.collection('bookingEmails').doc('approval');
  await db.runTransaction(async (tx) => {
    await bookingEmail(stale.booking, 'confirmed', 2)?.queue(tx);
    tx.update(stale.booking, { status: 'confirmed', revision: 2 });
  });
  for (let n = 0; n < 4; n++) await attemptPreview(approval, failed);
  expect((await approval.get()).data()).toMatchObject({
    state: 'failed',
    attempts: 3,
  });
  expect((await stale.booking.get()).get('status')).toBe('confirmed');
  const interrupted = await stage();
  const transient = await stage();
  await attemptPreview(transient.receipt, failed);
  const recover = () =>
    execFileSync(process.execPath, ['scripts/demo.mjs', 'email-retry'], {
      encoding: 'utf8',
    });
  expect(recover().trim()).toBe('Local preview jobs checked 3');
  expect((await stale.receipt.get()).get('state')).toBe('superseded');
  expect((await stale.receipt.get()).get('preview')).toBeUndefined();
  expect((await approval.get()).get('preview')).toBeUndefined();
  expect((await interrupted.receipt.get()).data()).toMatchObject({
    state: 'previewed',
    attempts: 1,
  });
  expect((await transient.receipt.get()).data()).toMatchObject({
    state: 'previewed',
    attempts: 2,
  });
  expect(recover().trim()).toBe('Local preview jobs checked 0');
  expect((await receipt.get()).updateTime).toEqual(delivered.updateTime);

  // Verification can be lost between attempts. Do not reuse a prior lookup.
  const changed = await stage();
  await attemptPreview(changed.receipt, failed);
  await admin.auth().updateUser(uid, { emailVerified: false });
  await attemptPreview(changed.receipt);
  const skipped = await changed.receipt.get();
  expect(skipped.data()).toMatchObject({ state: 'skipped', attempts: 2 });
  expect(skipped.get('preview')).toBeUndefined();
});
