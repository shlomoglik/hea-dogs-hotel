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
