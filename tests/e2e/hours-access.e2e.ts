import { test, expect, type APIRequestContext } from '@playwright/test';
import { token } from './helpers';
import { hotelDay, moveDay } from '../../src/lib/boarding/dates';
import type { IHours } from '../../src/lib/boarding/hours';
import admin from '../../src/lib/firebase/admin';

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

test('hours stay separate from date restrictions, submissions, decisions and existing stays', async ({
  request,
}) => {
  const ownerId = 'demo-hours-boundaries';
  const guest = await access(request, ownerId);
  const staff = await access(request, 'demo-desk');
  const manager = await access(request, 'demo-manager');
  const flags = async () => (await guest('restrictions')).json();
  const before = await flags();
  const arrival = moveDay(hotelDay(), 119);
  const holiday = moveDay(arrival, 1);
  const pickup = moveDay(arrival, 2);
  const save = async (
    day: string,
    revision: number,
    windows: IHours['windows'],
  ) => {
    expect(
      (
        await manager('admin/hours/update', 'PATCH', { day, revision, windows })
      ).status(),
    ).toBe(200);
  };
  await save(holiday, 0, []);
  await save(arrival, 0, []);
  const { ids } = await (
    await guest('dogs/create', 'POST', [
      { dogName: 'Basil', dogGender: 'Female', dogAge: '7', dogBread: 'Mixed' },
    ])
  ).json();
  const response = await guest('invitation/create', 'POST', {
    startDate: arrival,
    endDate: pickup,
    ownerName: 'Demo',
    phone: '0500000000',
    dogIds: ids,
    status: 'send_for_confirmation',
  });
  expect(response.status()).toBe(200);
  const { id } = await response.json();
  await save(pickup, 0, []);
  expect(
    (
      await staff('admin/invitations/status', 'PATCH', {
        ownerId,
        id,
        revision: 1,
        status: 'confirmed',
      })
    ).status(),
  ).toBe(200);
  const stays = async () => (await guest('invitation')).json();
  const confirmed = await stays();
  expect(confirmed).toMatchObject([{ id, status: 'confirmed' }]);
  await save(arrival, 1, [{ ...slot, kind: 'appointment' }]);
  expect(await stays()).toEqual(confirmed);
  expect(await flags()).toEqual(before);
  await save(arrival, 2, null);
  await save(holiday, 1, null);
  await save(pickup, 1, null);
});
