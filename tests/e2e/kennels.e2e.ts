import { randomUUID } from 'node:crypto';
import type { IBoard } from '../../src/lib/boarding/placements';
import { test, expect } from '@playwright/test';
import { token, open, login, labels, capture } from './helpers';
import admin from '../../src/lib/firebase/admin';

const path = '/api/admin/kennels';
test('inventory authorization, normalized races, revisions, occupied archive and audit', async ({
  request,
}) => {
  const [manager, desk, customer] = await Promise.all(
    ['demo-manager', 'demo-desk', 'demo-kennel-owner'].map(token),
  );
  const headers = (id: string) => ({ Authorization: 'Bearer ' + id });
  const get = (id: string) => request.get(path, { headers: headers(id) });
  const write = (data: unknown, id = manager) =>
    request.patch(path + '/update', { headers: headers(id), data });
  const data = {
    action: 'create',
    label: 'Suite  12A',
    size: 'XL',
    capacity: 3,
  };
  expect((await request.get(path)).status()).toBe(401);
  expect((await get(customer)).status()).toBe(403);
  for (const id of [desk, customer])
    expect((await write(data, id)).status()).toBe(403);
  expect((await write({ ...data, capacity: 0 })).status()).toBe(400);
  const responses = await Promise.all([
    write(data),
    write({ ...data, label: ' suite １２a ' }),
  ]);
  expect(responses.map((r) => r.status()).sort()).toEqual([200, 409]);
  const { id } = await responses.find((r) => r.ok())!.json();
  const archive = { action: 'archive', id, revision: 1 };
  const db = admin.firestore();
  const occupant = db.collection('currentPlacements').doc();
  await occupant.create({ kennelId: id });
  try {
    expect((await (await write(archive)).json()).error).toBe('kennelOccupied');
  } finally {
    await occupant.delete();
  }
  expect((await write(archive)).status()).toBe(200);
  expect((await write(data)).status()).toBe(409);
  expect((await write(archive)).status()).toBe(409);
  expect((await write({ action: 'restore', id, revision: 2 })).status()).toBe(
    200,
  );
  expect(await (await get(desk)).json()).toContainEqual(
    expect.objectContaining({ id, revision: 3, archived: false }),
  );
  const audit = await db
    .collection('kennels')
    .doc(id)
    .collection('audit')
    .get();
  expect(audit.size).toBe(3);
  for (const row of audit.docs) {
    expect(row.get('actorId')).toBe('demo-manager');
    expect(row.get('at').toMillis()).toBeGreaterThan(0);
  }
  for (const bearer of [desk, customer, manager]) {
    const direct = await request.get(
      'http://127.0.0.1:8180/v1/projects/demo-hea-boarding/databases/(default)/documents/kennels/' +
        id,
      { headers: headers(bearer) },
    );
    expect(direct.status()).toBe(403);
  }
});
test('staff placement races, capacity confirmation, move and atomic multi-dog checkout', async ({
  request,
  browser,
}) => {
  test.setTimeout(100000);
  const ownerId = 'demo-kennel-guest';
  const bookingId = 'stay';
  const [desk, manager, owner] = await Promise.all(
    ['demo-desk', 'demo-manager', ownerId].map(token),
  );
  const headers = (id: string) => ({ Authorization: 'Bearer ' + id });
  const board = async (): Promise<IBoard> => {
    const result = await request.get(path + '/board', {
      headers: headers(desk),
    });
    expect(result.status()).toBe(200);
    return result.json();
  };
  const place = (data: unknown, id = desk) =>
    request.post(path + '/place', { headers: headers(id), data });
  const status = (status: string, revision: number) =>
    request.patch('/api/admin/invitations/status', {
      headers: headers(desk),
      data: { id: bookingId, ownerId, status, revision },
    });
  const db = admin.firestore();
  await db.doc('workspace/' + ownerId + '/invitations/' + bookingId).create({
    status: 'confirmed',
    revision: 1,
    ownerName: 'Demo Stay',
    history: [],
    dogs: ['Birch', 'Cedar', 'Pine'].map((id) => ({ id, dogName: id })),
  });
  const rooms = await Promise.all(
    ['East', 'West'].map(async (label) => {
      const result = await request.patch(path + '/update', {
        headers: headers(manager),
        data: { action: 'create', label, size: 'L', capacity: 1 },
      });
      expect(result.status()).toBe(200);
      return (await result.json()).id as string;
    }),
  );
  const command = (kennelId: string) => ({
    ownerId,
    bookingId,
    bookingRevision: 2,
    kennelId,
    kennelRevision: 1,
    occupancyRevision: 0,
    dogId: 'Birch',
    intervalId: null,
    requestId: randomUUID(),
  });
  expect(
    (await request.get(path + '/board', { headers: headers(owner) })).status(),
  ).toBe(403);
  expect((await place(command(rooms[0]), owner)).status()).toBe(403);
  expect(
    (await place({ ...command(rooms[0]), bookingRevision: 1 })).status(),
  ).toBe(409);
  expect((await status('checked_in', 1)).status()).toBe(200);
  expect(
    (await board()).guests.filter((g) => g.ownerId === ownerId && !g.kennelId),
  ).toHaveLength(3);
  const commands = rooms.map(command);
  const race = await Promise.all([
    place(commands[0]),
    place(commands[1], manager),
  ]);
  expect(race.map((r) => r.status()).sort()).toEqual([200, 409]);
  const winner = race.findIndex((r) => r.ok());
  const first = await race[winner].json();
  expect(
    await (await place(commands[winner], [desk, manager][winner])).json(),
  ).toEqual(first);
  const target = rooms[1 - winner];
  const move = await place({
    ...command(target),
    intervalId: first.intervalId,
  });
  expect(move.status()).toBe(200);
  const moved = await move.json();
  const read = async (id: string) =>
    (await db.doc('placementIntervals/' + id).get()).data()!;
  expect(
    (await read(first.intervalId)).endedAt.isEqual(
      (await read(moved.intervalId)).startedAt,
    ),
  ).toBe(true);
  const second = { ...command(target), dogId: 'Cedar', occupancyRevision: 1 };
  expect((await place(second)).status()).toBe(409);
  const override = {
    confirmed: true,
    capacity: 1,
    targetCount: 2,
    reason: 'Staff review',
  };
  expect(
    (
      await place({ ...second, override: { ...override, reason: '   ' } })
    ).status(),
  ).toBe(400);
  expect(
    (
      await place({ ...second, override: { ...override, confirmed: false } })
    ).status(),
  ).toBe(400);
  const observer = await open(browser, 'en', false);
  await login(observer.page, 'en', 'demo-manager');
  const en = labels('en');
  for (const key of ['operations', 'kennels', 'kennelBoard'] as const)
    await observer.page
      .getByRole('link', { name: en(key), exact: true })
      .click();
  const observerAction = (key: 'kennelMove' | 'kennelAssign') =>
    observer.page.getByRole('button', { name: en(key) + ' Cedar' });
  await expect(observerAction('kennelAssign')).toBeVisible();
  await observer.page.evaluate(() =>
    window.addEventListener(
      'focus',
      (event) => event.stopImmediatePropagation(),
      true,
    ),
  );
  const t = labels('he');
  const { page, context, failures } = await open(browser, 'he', true);
  await login(page, 'he', 'demo-desk');
  for (const key of ['operations', 'kennels', 'kennelBoard'] as const)
    await page.getByRole('link', { name: t(key), exact: true }).click();
  await page
    .getByRole('button', { name: t('kennelAssign') + ' Cedar' })
    .click();
  await page.getByLabel(t('kennelLabel')).selectOption(target);
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    t('kennelWarning'),
  );
  await page.getByLabel(t('reason')).fill(override.reason);
  await page.getByLabel(t('kennelConfirm')).check();
  await capture(page, 'kennel-override-he-mobile');
  await page.getByRole('button', { name: t('confirmAction') }).click();
  await expect(
    page.getByRole('button', { name: t('kennelMove') + ' Cedar' }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('button', { name: t('kennelMove') + ' Cedar' }),
  ).toBeVisible();
  await expect(observerAction('kennelMove')).toBeVisible();
  await capture(observer.page, 'kennel-board-en-desktop');
  const cedar = (await board()).guests.find(
    (g) => g.ownerId === ownerId && g.dogId === 'Cedar',
  )!;
  const audit = await read(cedar.intervalId!);
  expect(audit).toMatchObject({
    actorId: 'demo-desk',
    dogId: 'Cedar',
    bookingId,
    capacity: 1,
    targetCount: 2,
    override,
  });
  expect(audit.startedAt.toMillis()).toBeGreaterThan(0);
  expect((await place({ ...second, dogId: 'Pine', override })).status()).toBe(
    409,
  );
  expect((await status('done', 2)).status()).toBe(200);
  await expect(
    page.getByRole('button', { name: t('kennelMove') + ' Cedar' }),
  ).toHaveCount(0);
  expect(
    (await board()).guests.filter((g) => g.ownerId === ownerId),
  ).toHaveLength(0);
  for (const id of [moved.intervalId, cedar.intervalId!])
    expect((await read(id)).endReason).toBe('checkout');
  expect(
    (
      await db
        .collection('currentPlacements')
        .where('ownerId', '==', ownerId)
        .get()
    ).empty,
  ).toBe(true);
  await expect(observerAction('kennelMove')).toHaveCount(0);
  expect(observer.failures).toEqual([]);
  await observer.context.close();
  expect(failures).toEqual([]);
  await context.close();
});

for (const lang of ['en', 'he'] as const)
  for (const mobile of [true, false]) {
    const variant = lang + (mobile ? '-mobile' : '-desktop');
    test(
      'root to manager settings and live staff inventory ' + variant,
      async ({ browser }) => {
        const t = labels(lang);
        const manager = await open(browser, lang, mobile);
        const staff = await open(browser, lang, !mobile);
        for (const session of [staff, manager]) {
          const { page } = session;
          await login(
            page,
            lang,
            session === staff ? 'demo-desk' : 'demo-manager',
          );
          const link = (name: string) =>
            page.getByRole('link', { name, exact: true });
          await link(t('operations')).click();
          if (session === manager) await link(t('settings')).click();
          await link(t('kennels')).click();
          await expect(
            page.getByRole('heading', { name: t('kennelActive') }),
          ).toBeVisible();
        }
        const { page } = manager;
        const button = (name: string) =>
          page.getByRole('button', { name, exact: true });
        await expect(
          staff.page.getByRole('button', { name: t('kennelNew') }),
        ).toHaveCount(0);
        await staff.page.evaluate(() =>
          window.addEventListener(
            'focus',
            (e) => e.stopImmediatePropagation(),
            true,
          ),
        );
        await button(t('kennelNew')).click();
        await page.getByLabel(t('kennelLabel')).fill(variant);
        await page.getByLabel(t('kennelSize')).selectOption('M');
        await page.getByLabel(t('kennelCapacity')).fill('2');
        await capture(page, 'kennel-editor-' + variant);
        await button(t('save')).click();
        await expect(
          staff.page.getByText(variant, { exact: true }),
        ).toBeVisible();
        const renamed = variant + ' A';
        await button(t('edit') + ' ' + variant).click();
        await page.getByLabel(t('kennelLabel')).fill(renamed);
        await button(t('save')).click();
        await expect(
          staff.page.getByText(renamed, { exact: true }),
        ).toBeVisible();
        await capture(page, 'kennels-' + variant);
        await button(t('kennelArchive') + ' ' + renamed).click();
        await button(t('kennelArchive')).click();
        await expect(button(t('kennelRestore') + ' ' + renamed)).toBeVisible();
        await page.reload();
        await expect(button(t('kennelRestore') + ' ' + renamed)).toBeVisible();
        expect([...manager.failures, ...staff.failures]).toEqual([]);
        await Promise.all([manager.context.close(), staff.context.close()]);
      },
    );
  }
