import { test, expect } from '@playwright/test';
import { token } from './helpers';
import { hotelDay, moveDay } from '../../src/lib/boarding/dates';
import { assertIsolated } from '../isolated';

test('direct Firestore record access stays closed even for owners and staff, while authorized API paths work', async ({
  request,
}) => {
  assertIsolated();
  const owner = 'demo-rules-owner';
  const [ownerToken, otherToken, staffToken, adminToken] = await Promise.all([
    token(owner),
    token('demo-rules-other'),
    token('demo-desk'),
    token('demo-manager'),
  ]);
  function server(
    bearer: string,
    path: string,
    method = 'GET',
    data?: unknown,
  ) {
    return request.fetch('/api/' + path, {
      method,
      data,
      headers: bearer ? { Authorization: 'Bearer ' + bearer } : {},
    });
  }
  for (const [path, method] of [
    ['user', 'GET'],
    ['agreements?locale=he', 'GET'],
    ['agreements/recorded?id=demo', 'GET'],
    ['admin/agreements', 'GET'],
    ['dogs', 'GET'],
    ['invitation', 'GET'],
    ['admin/dogs', 'GET'],
    ['admin/invitations', 'GET'],
    ['admin/invitations/watch', 'POST'],
    ['admin/check', 'GET'],
    ['admin/notes', 'GET'],
    ['admin/notes/create', 'POST'],
    ['admin/hours', 'GET'],
    ['admin/hours/update', 'PATCH'],
    ['admin/restrictions', 'GET'],
    ['admin/restrictions/update', 'PATCH'],
    ['admin/users', 'GET'],
    ['admin/users/detail', 'GET'],
    ['restrictions', 'GET'],
    ['dogs/update', 'PATCH'],
    ['invitation/update', 'PATCH'],
    ['invitation/update-status', 'PATCH'],
    ['dogs/create', 'POST'],
    ['user/update', 'PATCH'],
    ['invitation/create', 'POST'],
    ['admin/invitations/status', 'PATCH'],
  ]) {
    expect((await server('', path, method)).status(), path).toBe(401);
  }
  const dog = {
    dogName: 'Pixel',
    dogAge: '3',
    dogGender: 'Male',
    dogBread: 'Mixed',
  };
  const { ids } = await (
    await server(ownerToken, 'dogs/create', 'POST', [dog])
  ).json();
  const today = hotelDay();
  const requestBody = {
    ownerName: 'Example owner',
    phone: '0500000000',
    startDate: today,
    endDate: moveDay(today, 1),
    status: 'send_for_confirmation',
    dogIds: ids,
  };
  const { id } = await (
    await server(ownerToken, 'invitation/create', 'POST', requestBody)
  ).json();
  expect(id).toBeTruthy();

  // Use ordinary browser-equivalent Firebase ID tokens, never Admin SDK credentials here.
  const base =
    'http://127.0.0.1:8180/v1/projects/demo-hea-boarding/databases/(default)/documents/';
  const account = 'workspace/' + owner;
  const stay = account + '/invitations/' + id;
  const pet = account + '/dogs/' + ids[0];
  const probes = [
    ['GET', 'settings/agreements'],
    ['PATCH', 'settings/agreements'],
    ['GET', 'settings/agreements/he/demo'],
    ['PATCH', 'settings/agreements/he/demo'],
    ['GET', account],
    ['GET', account + '/dogs'],
    ['GET', pet],
    ['GET', stay],
    ['GET', stay + '/audit'],
    ['GET', stay + '/staffNotes'],
    ['PATCH', stay + '/staffNotes/invalid'],
    ['GET', 'settings/openingHours/days'],
    ['GET', 'settings/openingHours/days/sun'],
    ['PATCH', 'settings/openingHours/days/sun'],
    ['GET', 'settings/openingHours/days/sun/audit'],
    ['GET', 'settings/calendar/restrictions'],
    ['PATCH', 'settings/calendar/restrictions/' + today],
    ['GET', 'settings/agreements/en/demo'],
    ['PATCH', 'settings/agreements/en/demo'],
    ['GET', 'importReceipts/synthetic-boarding-v1/sources'],
    ['PATCH', 'importReceipts/synthetic-boarding-v1'],
    ['PATCH', account + '/dogs/new'],
    ['PATCH', stay],
    ['PATCH', account],
    ['DELETE', pet],
  ];
  for (const [category, bearer] of [
    ['anonymous', ''],
    ['customer', ownerToken],
    ['other', otherToken],
    ['staff', staffToken],
    ['admin', adminToken],
  ]) {
    for (const [method, path] of probes) {
      const direct = await request.fetch(base + path, {
        method,
        headers: bearer ? { Authorization: 'Bearer ' + bearer } : {},
        data:
          method === 'PATCH'
            ? {
                fields: {
                  status: { stringValue: 'confirmed' },
                  role: { stringValue: 'admin' },
                },
              }
            : undefined,
      });
      expect(direct.status(), category + ' direct ' + method).toBe(403);
    }
  }
  expect(
    (
      await server(ownerToken, 'user/update', 'PATCH', {
        ownerName: 'Test',
        phone: '0500000000',
        revision: 1,
        role: 'staff',
      })
    ).status(),
  ).toBe(400);
  expect((await (await server(ownerToken, 'user')).json()).role).toBe(
    'customer',
  );
  expect((await server(ownerToken, 'admin/invitations')).status()).toBe(403);
  expect(
    (
      await server(ownerToken, 'invitation/update-status', 'PATCH', {
        id,
        status: 'confirmed',
        revision: 1,
      })
    ).status(),
  ).toBe(409);
  expect(await (await server(otherToken, 'dogs')).json()).toEqual([]);
  expect(await (await server(otherToken, 'invitation')).json()).toEqual([]);
  expect(await (await server(ownerToken, 'dogs')).json()).toHaveLength(1);
  const decision = { id, ownerId: owner, revision: 1, status: 'confirmed' };
  expect(
    (
      await server(ownerToken, 'admin/invitations/status', 'PATCH', decision)
    ).status(),
  ).toBe(403);
  expect(
    (
      await server(staffToken, 'admin/invitations/status', 'PATCH', decision)
    ).status(),
  ).toBe(200);
  const [actual] = await (await server(ownerToken, 'invitation')).json();
  expect(actual).toMatchObject({ id, status: 'confirmed', revision: 2 });
  expect(actual).not.toHaveProperty('actorId');
});
