import { test, expect } from '@playwright/test';
import { token } from './helpers';
import { hotelDay, moveDay } from '../../src/lib/boarding/dates';
import type { IFlag } from '../../src/lib/boarding/calendar';

test('only admin changes date rules and approval checks rules added after submission', async ({
  request,
}) => {
  const guest = await token('demo-rule-guest'),
    staff = await token('demo-desk'),
    admin = await token('demo-manager');
  const day = moveDay(hotelDay(), 51);
  const call = (auth: string, path: string, method: string, data?: unknown) =>
    request.fetch('/api/' + path, {
      method,
      headers: { Authorization: 'Bearer ' + auth },
      data,
    });
  const patch = (auth: string, mode: string, revision: number) =>
    call(auth, 'admin/restrictions/update', 'PATCH', {
      day,
      mode,
      revision,
      reason: 'Staff-only test note',
    });
  expect((await patch(guest, 'closed', 0)).status()).toBe(403);
  expect((await patch(staff, 'closed', 0)).status()).toBe(403);
  expect((await patch(admin, 'review', 0)).status()).toBe(200);
  const clientFlags = (await (
    await call(guest, 'restrictions', 'GET')
  ).json()) as IFlag[];
  expect(clientFlags.find((flag) => flag.day === day)).toEqual({
    day,
    mode: 'review',
  });
  const { ids } = await (
    await call(guest, 'dogs/create', 'POST', [
      { dogName: 'Skye', dogGender: 'Female', dogAge: '5', dogBread: 'Mixed' },
    ])
  ).json();
  const stay = {
    dogIds: ids,
    ownerName: 'Demo',
    phone: '0500000000',
    status: 'send_for_confirmation',
    startDate: moveDay(day, -1),
    endDate: moveDay(day, 1),
  };
  const submit = () => call(guest, 'invitation/create', 'POST', stay);
  const { id } = await (await submit()).json();
  expect(id).toBeTruthy();
  const approve = () =>
    call(staff, 'admin/invitations/status', 'PATCH', {
      ownerId: 'demo-rule-guest',
      id,
      revision: 1,
      status: 'confirmed',
    });
  expect((await patch(admin, 'noOvernight', 1)).status()).toBe(200);
  expect((await patch(admin, 'review', 1)).status()).toBe(409);
  expect((await submit()).status()).toBe(409);
  expect(await (await approve()).json()).toEqual({ error: 'restricted' });
  expect((await patch(admin, 'clear', 2)).status()).toBe(200);
  expect((await approve()).status()).toBe(200);
});

test('arrival, departure and overnight restrictions check the correct boundaries including draft submission', async ({
  request,
}) => {
  const uid = 'demo-rule-edges';
  const guest = await token(uid),
    admin = await token('demo-manager'),
    staff = await token('demo-desk');
  const send = (auth: string, path: string, data: unknown, method = 'PATCH') =>
    request.fetch('/api/' + path, {
      method,
      data,
      headers: { Authorization: 'Bearer ' + auth },
    });
  const day = moveDay(hotelDay(), 75);
  const previous = moveDay(day, -1),
    following = moveDay(day, 1);
  const { ids } = await (
    await send(
      guest,
      'dogs/create',
      [
        {
          dogName: 'Demo Cedar',
          dogGender: 'Male',
          dogAge: '4',
          dogBread: 'Mixed',
        },
      ],
      'POST',
    )
  ).json();
  const stay = {
    ownerName: 'Demo',
    phone: '0500000000',
    dogIds: ids,
    sHour: '08:00',
    eHour: '16:00',
    status: 'send_for_confirmation',
  };
  const submit = (startDate: string, endDate: string, status = stay.status) =>
    send(
      guest,
      'invitation/create',
      { ...stay, startDate, endDate, status },
      'POST',
    );
  let revision = 0;
  const setRule = async (mode: string) => {
    const response = await send(admin, 'admin/restrictions/update', {
      day,
      mode,
      revision,
      reason: 'Internal fixture',
    });
    expect(response.status()).toBe(200);
    revision++;
  };
  await setRule('arrivalsOnly');
  expect((await submit(day, following)).status()).toBe(409);
  expect((await submit(previous, day)).status()).toBe(200);
  await setRule('departuresOnly');
  expect((await submit(previous, day)).status()).toBe(409);
  expect((await submit(day, following)).status()).toBe(200);
  await setRule('noOvernight');
  expect((await submit(previous, following)).status()).toBe(409);
  expect((await submit(previous, day)).status()).toBe(200);
  const daytime = await (await submit(day, day)).json();
  const confirmed = await send(staff, 'admin/invitations/status', {
    ownerId: uid,
    id: daytime.id,
    revision: 1,
    status: 'confirmed',
  });
  expect(confirmed.status()).toBe(200);
  await setRule('closed');
  for (const [from, to] of [
    [previous, day],
    [day, following],
    [day, day],
    [previous, following],
  ])
    expect((await submit(from, to)).status()).toBe(409);
  const { id } = await (await submit(day, following, 'draft')).json();
  const action = { id, revision: 1, status: stay.status };
  expect(
    (
      await send(guest, 'invitation/update', {
        ...stay,
        ...action,
        startDate: day,
        endDate: following,
      })
    ).status(),
  ).toBe(409);
  expect((await send(guest, 'invitation/update-status', action)).status()).toBe(
    409,
  );
  const records = await (
    await request.get('/api/invitation', {
      headers: { Authorization: 'Bearer ' + guest },
    })
  ).json();
  expect(records).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: daytime.id,
        status: 'confirmed',
        revision: 2,
      }),
      expect.objectContaining({ id, status: 'draft', revision: 1 }),
    ]),
  );
  await setRule('clear');
  expect((await send(guest, 'invitation/update-status', action)).status()).toBe(
    200,
  );
});
