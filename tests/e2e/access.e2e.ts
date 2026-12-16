import { expect, test, type APIRequestContext } from '@playwright/test';
import { token } from './helpers';
import { hotelDay, moveDay } from '../../src/lib/boarding/dates';

function session(request: APIRequestContext, id: string) {
  return (path: string, method = 'GET', data?: unknown) =>
    request.fetch('/api/' + path, {
      method,
      data,
      headers: { Authorization: 'Bearer ' + id },
    });
}
test('account boundaries, denied direct access, ownership and stale staff decisions', async ({
  request,
}) => {
  const a = await token('demo-api-a'),
    b = await token('demo-api-b'),
    s = await token('demo-desk');
  const owner = session(request, a),
    other = session(request, b),
    staff = session(request, s);
  expect((await request.get('/api/user')).status()).toBe(401);
  expect(
    (
      await request.get('/api/user', { headers: { cookie: 'token=' + a } })
    ).status(),
  ).toBe(401);
  for (const path of ['admin/check', 'admin/dogs', 'admin/invitations']) {
    expect((await owner(path)).status()).toBe(403);
  }
  expect((await staff('admin/check')).status()).toBe(403);
  expect(
    (
      await session(request, await token('demo-manager'))('admin/check')
    ).status(),
  ).toBe(200);
  expect(
    (
      await owner('user/update', 'PATCH', {
        role: 'admin',
        ownerName: 'Guest',
        phone: '0500000000',
        revision: 0,
      })
    ).status(),
  ).toBe(400);
  const dog = {
    dogName: 'Emulator dog',
    dogGender: 'Male',
    dogBread: 'Mixed',
    dogAge: '3',
  };
  const response = await owner('dogs/create', 'POST', [dog]);
  expect(response.status()).toBe(200);
  const { ids } = await response.json();
  expect(await (await other('dogs')).json()).toEqual([]);
  expect(
    (
      await other('dogs/update', 'PATCH', {
        ...dog,
        dogId: ids[0],
        revision: 1,
      })
    ).status(),
  ).toBe(404);
  const direct =
    'http://127.0.0.1:8180/v1/projects/demo-hea-boarding/databases/(default)/documents/workspace/demo-api-a/dogs/' +
    ids[0];
  for (const method of ['GET', 'PATCH']) {
    const denied = await request.fetch(direct, {
      method,
      headers: { Authorization: 'Bearer ' + b },
      data: method === 'GET' ? undefined : { fields: {} },
    });
    expect(denied.status()).toBe(403);
  }
  const day = hotelDay();
  const body = {
    dogIds: ids,
    ownerName: 'Demo A',
    phone: '0500000000',
    identityNumber: '00012',
    startDate: day,
    endDate: moveDay(day, 2),
    status: 'send_for_confirmation',
    notes: '  עברית & English  ',
  };
  expect((await other('invitation/create', 'POST', body)).status()).toBe(404);
  for (const override of [
    { status: 'confirmed' },
    { ownerId: 'demo-api-b' },
    { dogIds: [] },
    { endDate: moveDay(day, -1) },
    { startDate: '2026-02-30' },
  ]) {
    expect(
      (
        await owner('invitation/create', 'POST', { ...body, ...override })
      ).status(),
    ).toBe(400);
  }
  const { id } = await (await owner('invitation/create', 'POST', body)).json();
  expect(id).toBeTruthy();
  const decision = { id, revision: 1, status: 'confirmed' };
  expect(
    (await owner('invitation/update-status', 'PATCH', decision)).status(),
  ).toBe(409);
  expect(
    (
      await owner('admin/invitations/status', 'PATCH', {
        ...decision,
        ownerId: 'demo-api-a',
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await other('invitation/update', 'PATCH', { ...body, id, revision: 1 })
    ).status(),
  ).toBe(404);
  expect(await (await other('invitation')).json()).toEqual([]);
  expect((await other('invitation?ownerId=demo-api-a')).status()).toBe(400);
  const decide = () =>
    staff('admin/invitations/status', 'PATCH', {
      ...decision,
      ownerId: 'demo-api-a',
    });
  const race = await Promise.all([decide(), decide()]);
  expect(race.map((result) => result.status()).sort()).toEqual([200, 409]);
  const [persisted] = await (await owner('invitation')).json();
  expect(persisted).toMatchObject({
    revision: 2,
    status: 'confirmed',
    phone: body.phone,
    identityNumber: body.identityNumber,
    notes: body.notes,
  });
  expect(persisted.history).toHaveLength(2);
  expect(
    (
      await owner('invitation/update', 'PATCH', { ...body, id, revision: 2 })
    ).status(),
  ).toBe(409);
});
