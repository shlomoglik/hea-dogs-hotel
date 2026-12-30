import { expect, test } from '@playwright/test';
import { hotelDay, moveDay } from '../../src/lib/boarding/dates';
import { customerSignal, reviewSignal } from '../../src/lib/boarding/signals';
import admin from '../../src/lib/firebase/admin';
import { assertIsolated } from '../isolated';
import { seed, token } from './helpers';
import { signInWithEmailAndPassword, signOut } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  terminate,
} from 'firebase/firestore';
import { clientAuth } from '../../src/lib/firebase';
import { watchBookingSignal } from '../../src/lib/firebase/bookingWatch';
import {
  prepareReviewWatch,
  signalBookingChange,
} from '../../src/lib/api/bookingSignals';

test('only the owner and authorized reviewers can get their respective marker, never list or write', async ({
  request,
}) => {
  assertIsolated();
  const uid = 'demo-signal-owner';
  const [owner, other, staff, manager, publisher] = await Promise.all(
    [
      uid,
      'demo-signal-other',
      'demo-desk',
      'demo-manager',
      'demo-publisher',
    ].map(token),
  );
  const headers = (bearer: string): Record<string, string> =>
    bearer ? { Authorization: 'Bearer ' + bearer } : {};
  const api = (bearer: string, path: string, data: unknown, method = 'POST') =>
    request.fetch('/api/' + path, { method, headers: headers(bearer), data });
  const firestore =
    'http://127.0.0.1:8180/v1/projects/demo-hea-boarding/databases/(default)/documents/';
  const direct = (bearer: string, path: string, method = 'GET') =>
    request.fetch(firestore + path, {
      headers: headers(bearer),
      method,
      data:
        method === 'PATCH'
          ? {
              fields: { changedAt: { timestampValue: '2025-02-01T00:00:00Z' } },
            }
          : undefined,
    });

  const db = admin.firestore();
  const queue = db.doc(reviewSignal);
  const own = db.doc(customerSignal(uid));
  const access = db.doc('bookingSignalAccess/bootstrap');
  const before = (await queue.get()).updateTime;
  const watch = 'admin/invitations/watch';
  expect((await api(other, watch, {})).status()).toBe(403);
  expect((await api(owner, watch, {})).status()).toBe(403);
  expect((await api(staff, watch, { uids: [uid] })).status()).toBe(400);
  expect((await api(staff, watch, {})).status()).toBe(200);
  expect((await api(manager, watch, {})).status()).toBe(200);
  expect((await api(publisher, watch, { uids: [uid] })).status()).toBe(400);
  expect((await api(publisher, watch, {})).status()).toBe(200);
  expect((await access.get()).get('uids')).toEqual([
    'demo-manager',
    'demo-publisher',
  ]);
  expect((await direct(staff, reviewSignal)).status()).toBe(before ? 200 : 404);
  expect((await direct(owner, own.path)).status()).toBe(404);

  const { ids } = await (
    await api(owner, 'dogs/create', [
      {
        dogName: 'Signal',
        dogAge: '4',
        dogGender: 'Female',
        dogBread: 'Mixed',
      },
    ])
  ).json();
  const body = {
    ownerName: 'Demo',
    phone: '0500000000',
    dogIds: ids,
    startDate: moveDay(hotelDay(), 32),
    endDate: moveDay(hotelDay(), 33),
  };
  const { id } = await (
    await api(owner, 'invitation/create', { ...body, status: 'draft' })
  ).json();
  const record = db.doc('workspace/' + uid + '/invitations/' + id);
  expect((await own.get()).updateTime).toEqual((await record.get()).updateTime);
  expect((await queue.get()).updateTime).toEqual(before);
  const submit = { id, revision: 1, status: 'send_for_confirmation' };
  expect(
    (await api(owner, 'invitation/update-status', submit, 'PATCH')).status(),
  ).toBe(200);
  const submitted = (await record.get()).updateTime;
  expect(submitted).toBeDefined();
  expect((await queue.get()).updateTime).toEqual(submitted);
  expect((await own.get()).updateTime).toEqual(submitted);
  expect(
    (await api(owner, 'invitation/update-status', submit, 'PATCH')).status(),
  ).toBe(409);
  expect((await queue.get()).updateTime).toEqual(submitted);
  expect((await own.get()).updateTime).toEqual(submitted);

  for (const [actor, bearer] of Object.entries({
    anonymous: '',
    owner,
    other,
    staff,
    manager,
    publisher,
  })) {
    for (const path of [own.path, reviewSignal, access.path]) {
      const allowed =
        path === own.path
          ? actor === 'owner'
          : path === reviewSignal &&
            (actor === 'staff' || actor === 'manager' || actor === 'publisher');
      const read = await direct(bearer, path);
      expect(read.status(), actor + ' get ' + path).toBe(allowed ? 200 : 403);
      if (allowed)
        expect((await read.json()).fields).toEqual({
          changedAt: { timestampValue: expect.any(String) },
        });
      for (const method of ['PATCH', 'DELETE']) {
        expect(
          (await direct(bearer, path, method)).status(),
          actor + ' ' + method,
        ).toBe(403);
      }
      expect(
        (await direct(bearer, path.split('/')[0])).status(),
        actor + ' list',
      ).toBe(403);
    }
  }
  expect(
    (
      await direct(other, customerSignal('demo-signal-other'), 'PATCH')
    ).status(),
  ).toBe(403);
  expect((await direct(staff, 'staffBookingSignals/other')).status()).toBe(403);
  expect((await direct(publisher, 'staffBookingSignals/other')).status()).toBe(
    403,
  );

  // Deliberately corrupt only the disposable markers. Rules reject even a
  // legitimate reader if a future writer accidentally adds business data.
  await own.update({ notes: 'Synthetic extra field' });
  await queue.update({ acknowledgement: true });
  expect((await direct(owner, own.path)).status()).toBe(403);
  expect((await direct(manager, reviewSignal)).status()).toBe(403);
  expect((await direct(publisher, reviewSignal)).status()).toBe(403);
  const decision = { id, ownerId: uid, revision: 2, status: 'declined' };
  expect(
    (
      await api(manager, 'admin/invitations/status', decision, 'PATCH')
    ).status(),
  ).toBe(200);
  const declined = (await record.get()).updateTime;
  expect((await queue.get()).updateTime).toEqual(declined);
  expect((await own.get()).updateTime).toEqual(declined);
  expect((await direct(owner, own.path)).status()).toBe(200);
  expect((await direct(staff, reviewSignal)).status()).toBe(200);
  expect((await direct(publisher, reviewSignal)).status()).toBe(200);
  expect((await db.doc(customerSignal('demo-signal-other')).get()).exists).toBe(
    false,
  );
});

test('removing a reviewer ends an open watch before the next queue timestamp is delivered', async ({
  request,
}) => {
  assertIsolated();
  const prior = 'demo-desk';
  const headers = { Authorization: 'Bearer ' + (await token('demo-manager')) };
  const original = (
    await admin
      .firestore()
      .doc('applicationGrants/' + prior)
      .get()
  ).get('capabilities');
  const setDesk = async (capabilities: string[]) => {
    const revision = (
      await admin
        .firestore()
        .doc('applicationGrants/' + prior)
        .get()
    ).get('revision');
    expect(
      (
        await request.post('/api/admin/access/change', {
          headers,
          data: { uid: prior, revision, capabilities },
        })
      ).status(),
    ).toBe(200);
  };
  const auth = clientAuth();
  const { email, password } = await seed(prior);
  await signInWithEmailAndPassword(auth, email, password);
  const db = admin.firestore();
  await prepareReviewWatch(db);
  let received = 0,
    denied = false;
  const stop = watchBookingSignal(
    reviewSignal,
    () => {
      received++;
    },
    () => {
      denied = true;
    },
  );
  const client = getFirestore(auth.app);
  try {
    await expect.poll(() => received).toBe(1);
    await db.runTransaction(async (tx) =>
      signalBookingChange(tx, db, 'demo-change', 'send_for_confirmation'),
    );
    await expect.poll(() => received).toBe(2);
    await setDesk([]);
    await db.runTransaction(async (tx) =>
      signalBookingChange(
        tx,
        db,
        'demo-change',
        'confirmed',
        'send_for_confirmation',
      ),
    );
    await expect.poll(() => denied).toBe(true);
    expect(received).toBe(2);
    await expect(
      getDocFromServer(doc(client, reviewSignal)),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(
      (await db.doc('bookingSignalAccess/bootstrap').get()).get('uids'),
    ).toEqual(['demo-manager', 'demo-publisher']);
    // Revoking desk must not revoke either administrator's queue access.
    for (const uid of ['demo-manager', 'demo-publisher']) {
      const bearer = await token(uid);
      const read = await request.get(
        'http://127.0.0.1:8180/v1/projects/demo-hea-boarding/databases/(default)/documents/' +
          reviewSignal,
        { headers: { Authorization: 'Bearer ' + bearer } },
      );
      expect(read.status(), uid + ' get after desk revocation').toBe(200);
      expect((await read.json()).fields).toEqual({
        changedAt: { timestampValue: expect.any(String) },
      });
    }
  } finally {
    await setDesk(original);
    stop();
    await prepareReviewWatch(db);
    await signOut(auth);
    await terminate(client);
  }
});
