import { expect, test } from '@playwright/test';
import { capture, labels, login, open, seed, token } from './helpers';
import { assertIsolated } from '../isolated';
import { previewRehearsal, rehearse } from '../../scripts/migration/rehearsal';
import { syntheticWorkbook } from '../../scripts/migration/fixture';
import { plan } from '../../scripts/migration/plan';
import admin from '../../src/lib/firebase/admin';
import type { IBooking } from '../../src/lib/boarding/model';

assertIsolated();
test('dry run, apply twice, verify history through the app and roll back only owned documents', async ({
  browser,
  request,
}) => {
  const db = admin.firestore();
  const receipt = db.doc('importReceipts/synthetic-boarding-v1');
  const owner = 'demo-migration-a',
    other = 'demo-migration-b';
  await seed(owner);
  await seed(other);
  const source = syntheticWorkbook();
  const mapped = plan(source);
  const preview = previewRehearsal();
  const { fingerprint } = preview;
  expect(preview.writes).toBe(0);
  expect(preview.report).toEqual(mapped.report);
  expect(preview.report.total).toEqual({
    input: 12,
    eligible: 6,
    excluded: 1,
    exception: 5,
  });
  expect((await receipt.get()).exists).toBe(false);
  await expect(rehearse('apply', 'stale')).rejects.toThrow('preview_changed');
  const control = db.doc('workspace/demo-control/invitations/unrelated');
  const controlData = {
    ...mapped.rows[0].booking,
    id: 'unrelated',
    ownerId: 'demo-control',
    ownerName: 'Unrelated control',
    dogs: mapped.rows[0].booking.dogs.map((dog) => ({
      ...dog,
      dogName: 'Control dog',
    })),
  };
  const initial = await control.create(controlData);
  const occupant = db.doc('workspace/' + owner);
  const conflict = await occupant.create({ ownerName: 'Existing record' });
  await expect(rehearse('apply', fingerprint)).rejects.toThrow(
    'target_or_receipt_changed',
  );
  expect((await receipt.get()).exists).toBe(false);
  expect((await occupant.get()).get('ownerName')).toBe('Existing record');
  await occupant.delete({ lastUpdateTime: conflict.writeTime });

  const first = await rehearse('apply', fingerprint);
  expect(first).toMatchObject({
    input: 12,
    migrated: 6,
    excluded: 1,
    exception: 5,
    writes: 18,
    unchanged: false,
  });
  expect(first.input).toBe(first.migrated + first.excluded + first.exception);
  const initialReceipt = await receipt.get();
  await expect(rehearse('rollback', 'stale')).rejects.toThrow(
    'preview_changed',
  );
  expect(
    (await receipt.get()).updateTime?.isEqual(initialReceipt.updateTime!),
  ).toBe(true);
  expect(initialReceipt.get('report')).toEqual(preview.report);
  const repeat = await rehearse('apply', fingerprint);
  expect(repeat).toMatchObject({ migrated: 6, writes: 0, unchanged: true });
  expect(
    (await receipt.get()).updateTime?.isEqual(initialReceipt.updateTime!),
  ).toBe(true);

  const archived = mapped.rows.find(
    (p) => p.booking.archived && p.booking.status === 'confirmed',
  )!;
  const privateDoc = receipt.collection('sources').doc(archived.booking.id);
  expect((await privateDoc.get()).get('cells')).toEqual(archived.row.cells);
  expect((await privateDoc.get()).get('references')).toEqual(
    archived.privateSource.references,
  );
  expect((await receipt.collection('sources').get()).size).toBe(first.migrated);
  const auth = await token(owner);
  const staff = await token('demo-desk');
  const headers = (id: string) => ({ Authorization: 'Bearer ' + id });
  const direct =
    'http://127.0.0.1:8180/v1/projects/demo-hea-boarding/databases/(default)/documents/' +
    privateDoc.path;
  for (const actor of [auth, staff]) {
    expect(
      (await request.get(direct, { headers: headers(actor) })).status(),
    ).toBe(403);
  }
  const read = async (id: string) =>
    (await (
      await request.get('/api/invitation', { headers: headers(id) })
    ).json()) as IBooking[];
  const a = await read(auth),
    b = await read(await token(other));
  expect(a).toHaveLength(4);
  expect(b).toHaveLength(2);
  expect(a.every((item) => item.ownerId === owner)).toBe(true);
  expect(b.every((item) => item.ownerId === other)).toBe(true);
  expect([...a, ...b].map((row) => row.id).sort()).toEqual(
    mapped.rows.map((p) => p.booking.id).sort(),
  );
  for (const row of [...a, ...b]) {
    const expected = mapped.rows.find((p) => p.booking.id === row.id)!.booking;
    expect(row.status).toEqual(expected.status);
    expect(row.notes).toEqual(expected.notes);
    expect(row.dogs).toEqual(expected.dogs);
    expect(row.identityNumber).toEqual(expected.identityNumber);
    expect(row.phone).toEqual(expected.phone);
    expect(row.acknowledgement).toBeUndefined();
    expect(JSON.stringify(row)).not.toMatch(
      /urn:demo|importRun|legacy-flag|sourceId|privateSource/,
    );
  }
  const locked = await request.patch('/api/admin/invitations/status', {
    headers: headers(staff),
    data: {
      ownerId: owner,
      id: archived.booking.id,
      status: 'checked_in',
      revision: 1,
    },
  });
  expect(locked.status()).toBe(409);
  expect(await locked.json()).toEqual({ error: 'invalidState' });
  for (const lang of ['he', 'en'] as const) {
    for (const mobile of [false, true]) {
      const { context, page, failures } = await open(browser, lang, mobile);
      const t = labels(lang);
      await login(page, lang, owner);
      await expect(
        page.locator('.bookingRow').filter({ hasText: t('archive') }),
      ).toHaveCount(0);
      await page
        .getByRole('navigation')
        .getByRole('link', { name: t('bookings') })
        .click();
      const row = page
        .locator('.bookingRow')
        .filter({ hasText: t('archive') })
        .filter({ hasText: 'Clover' });
      await expect(row).toHaveCount(1);
      await row.click();
      await expect(page).toHaveURL('/app/invitations/' + archived.booking.id);
      await expect(
        page.getByRole('heading', { name: t('details'), exact: true }),
      ).toBeVisible();
      await expect(page.getByText(t('archive'), { exact: true })).toBeVisible();
      await expect(page.getByText('Original food')).toBeVisible();
      await expect(page.getByText('carrots')).toBeVisible();
      await expect(page.getByText('Brush before bed')).toBeVisible();
      await expect(page.getByText('twice')).toBeVisible();
      await expect(page.getByText('1 cup')).toBeVisible();
      await expect(page.getByText(t('approvedMessage'))).toHaveCount(0);
      await expect(page.getByText(t('acknowledged'))).toHaveCount(0);
      await expect(page.getByText(t('noAcknowledgement'))).toBeVisible();
      await expect(
        page.getByRole('button', { name: t('viewCopy') }),
      ).toHaveCount(0);
      await expect(page.getByText(/urn:demo/)).toHaveCount(0);
      await page
        .getByText('Original food')
        .evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await capture(
        page,
        lang + (mobile ? '-mobile' : '-desktop') + '-historical-stay',
      );
      expect(failures).toEqual([]);
      await context.close();
    }
  }

  // The operational queue must never offer an action on an archived request.
  for (const lang of ['he', 'en'] as const) {
    const { context, page, failures } = await open(browser, lang, true);
    const t = labels(lang);
    await login(page, lang, 'demo-desk');
    await page.getByRole('link', { name: t('operations') }).click();
    await expect(
      page.getByRole('heading', { name: t('dashboard'), exact: true }),
    ).toBeVisible();
    await page
      .getByRole('navigation')
      .getByRole('link', { name: t('requests'), exact: true })
      .click();
    await expect(page).toHaveURL('/app/admin/invitations');
    await expect(
      page.getByRole('heading', { name: t('requests'), level: 1, exact: true }),
    ).toBeVisible();
    await page.getByLabel(t('search')).fill('Clover');
    const records = page
      .locator('article.staffBooking')
      .filter({ hasText: 'Clover' });
    await expect(records).toHaveCount(2);
    const history = records.filter({ hasText: t('archive') });
    await expect(history).toHaveCount(1);
    await expect(
      history.getByRole('button', { name: t('checkIn'), exact: true }),
    ).toHaveCount(0);
    await expect(
      records.getByRole('button', { name: t('approve'), exact: true }),
    ).toHaveCount(1);
    await history.getByRole('button', { name: /Clover/ }).click();
    await expect(history.getByText('Original food')).toBeVisible();
    await expect(history.getByText(t('currentDog'))).toHaveCount(0);
    await expect(history.getByText(t('acknowledged'))).toHaveCount(0);
    await expect(history.getByText(t('noAcknowledgement'))).toBeVisible();
    await expect(
      history.getByRole('button', { name: t('viewCopy') }),
    ).toHaveCount(0);
    await page.getByLabel(t('search')).fill('Mint');
    const archivedRequest = page
      .locator('article.staffBooking')
      .filter({ hasText: 'Mint' })
      .filter({ hasText: t('archive') });
    await expect(archivedRequest).toHaveCount(1);
    await expect(archivedRequest.locator('.actions')).toHaveCount(0);
    expect(failures).toEqual([]);
    await context.close();
  }

  // Changed contents or children mean the owner needs a manual reconciliation.
  const editedReceipt = await receipt.update({ documentCount: 0 });
  await expect(rehearse('rollback', fingerprint)).rejects.toThrow(
    'target_or_receipt_changed',
  );
  expect((await privateDoc.get()).exists).toBe(true);
  await receipt.update(
    { documentCount: initialReceipt.get('documentCount') },
    { lastUpdateTime: editedReceipt.writeTime },
  );
  const dog = occupant.collection('dogs').doc(archived.dog.id);
  const original = await dog.get();
  const touched = await dog.update({ care: 'New on-site update' });
  await expect(rehearse('apply', fingerprint)).rejects.toThrow(
    'target_or_receipt_changed',
  );
  await expect(rehearse('rollback', fingerprint)).rejects.toThrow(
    'target_or_receipt_changed',
  );
  expect((await dog.get()).get('care')).toBe('New on-site update');
  expect((await privateDoc.get()).exists).toBe(true);
  await dog.update(
    { care: original.get('care') },
    { lastUpdateTime: touched.writeTime },
  );
  const note = occupant
    .collection('invitations')
    .doc(archived.booking.id)
    .collection('staffNotes')
    .doc('concurrent');
  const created = await note.create({ text: 'New note' });
  await expect(rehearse('rollback', fingerprint)).rejects.toThrow(
    'unexpected_children',
  );
  expect((await note.get()).exists).toBe(true);
  await note.delete({ lastUpdateTime: created.writeTime });
  expect(await rehearse('rollback', fingerprint)).toMatchObject({
    writes: 18,
    rolledBack: 6,
    unchanged: false,
  });
  expect((await receipt.get()).exists).toBe(false);
  expect((await receipt.collection('sources').get()).empty).toBe(true);
  for (const uid of [owner, other]) {
    const profile = db.doc('workspace/' + uid);
    expect((await profile.get()).exists).toBe(false);
    expect((await profile.collection('dogs').get()).empty).toBe(true);
    expect((await profile.collection('invitations').get()).empty).toBe(true);
  }
  expect(await read(auth)).toEqual([]);
  expect(await rehearse('rollback', fingerprint)).toMatchObject({
    writes: 0,
    rolledBack: 0,
    unchanged: true,
  });
  const after = await control.get();
  expect(after.updateTime?.isEqual(initial.writeTime)).toBe(true);
  expect(after.data()).toEqual(controlData);
  await control.delete({ lastUpdateTime: initial.writeTime });
});
