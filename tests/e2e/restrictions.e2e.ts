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
