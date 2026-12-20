import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { capture, labels, login, open, token } from './helpers';

const route = '/api/admin/breeds/suggestions';

test('dog writes validate breed evidence and count private suggestions once per account', async ({
  request,
}) => {
  const [owner, other, staff, manager] = await Promise.all(
    ['demo-breed-a', 'demo-breed-b', 'demo-desk', 'demo-manager'].map(token),
  );
  const headers = (auth: string, key?: string) => ({
    Authorization: 'Bearer ' + auth,
    ...(key ? { 'Idempotency-Key': key } : {}),
  });
  const dog = {
    dogName: 'Demo dog',
    dogBread: 'Demo Ridge Type',
    dogAge: '3',
    dogGender: 'Female',
  };
  const manual = { origin: 'manual' };
  const create = (auth: string, data: unknown[], key?: string) =>
    request.post('/api/dogs/create', { data, headers: headers(auth, key) });
  const update = (auth: string, data: unknown, key?: string) =>
    request.patch('/api/dogs/update', { data, headers: headers(auth, key) });

  expect((await request.get(route)).status()).toBe(401);
  for (const auth of [owner, staff]) {
    expect(
      (await request.get(route, { headers: headers(auth) })).status(),
    ).toBe(403);
  }
  expect(
    (
      await request.patch(route, { headers: headers(manager), data: {} })
    ).status(),
  ).toBe(405);
  const firestore =
    'http://127.0.0.1:8180/v1/projects/demo-hea-boarding/databases/(default)/documents';
  expect(
    (
      await request.get(firestore + '/breedSuggestions', {
        headers: headers(manager),
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await request.patch(firestore + '/breedSuggestions/fake', {
        headers: headers(owner),
        data: { fields: {} },
      })
    ).status(),
  ).toBe(403);

  const structured = { ...dog, breedSelection: manual };
  for (const selection of [
    { origin: 'catalog', id: 'breed-invalid' },
    { origin: 'catalog', id: 'breed-french-bulldog' },
    { origin: 'manual', count: 999 },
  ]) {
    expect(
      (await create(owner, [{ ...dog, breedSelection: selection }])).status(),
    ).toBe(400);
  }
  expect(
    (await create(owner, [{ ...structured, dogBread: '1234' }])).status(),
  ).toBe(400);
  expect(
    (await create(owner, [{ ...structured, dogBread: '   ' }])).status(),
  ).toBe(400);
  const createKey = randomUUID();
  const created = await Promise.all([
    create(owner, [structured], createKey),
    create(owner, [structured], createKey),
  ]);
  expect(created.map((response) => response.status())).toEqual([200, 200]);
  const result = await created[0].json();
  expect(await created[1].json()).toEqual(result);
  const [id] = result.ids;
  expect(
    (
      await create(owner, [{ ...structured, dogName: 'Changed' }], createKey)
    ).status(),
  ).toBe(409);
  expect(
    (
      await create(other, [{ ...structured, dogBread: 'dÉmo  ridge-type' }])
    ).ok(),
  ).toBe(true);
  expect(
    (
      await create(owner, [{ ...structured, dogBread: 'Demo Ridge-Type' }])
    ).ok(),
  ).toBe(true);
  expect(
    (await create(owner, [{ ...structured, dogBread: 'Frenchie' }])).ok(),
  ).toBe(true);
  expect(
    (
      await create(owner, [
        { ...structured, dogBread: 'Demo email@example.test' },
      ])
    ).ok(),
  ).toBe(true);
  expect(
    (await create(owner, [{ ...dog, dogBread: 'Demo free text' }])).ok(),
  ).toBe(true);
  const sameBreed = { ...structured, dogId: id, dogAge: '4', revision: 1 };
  const updateKey = randomUUID();
  expect((await update(other, sameBreed)).status()).toBe(404);
  expect((await update(owner, sameBreed, updateKey)).ok()).toBe(true);
  expect((await update(owner, sameBreed, updateKey)).ok()).toBe(true);
  expect(
    (
      await update(owner, { ...sameBreed, dogBread: 'Demo rejected update' })
    ).status(),
  ).toBe(409);
  const owned = await request.get('/api/dogs', { headers: headers(owner) });
  expect(await owned.json()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id,
        dogAge: '4',
        revision: 2,
        breedSelection: manual,
      }),
    ]),
  );
  const { breedSelection: _selection, ...oldClient } = sameBreed;
  expect(
    (
      await update(owner, {
        ...oldClient,
        revision: 2,
        dogBread: 'Demo old client',
      })
    ).ok(),
  ).toBe(true);
  const edited = await (
    await request.get('/api/dogs', { headers: headers(owner) })
  ).json();
  expect(
    edited.find((record: { id: string }) => record.id === id).breedSelection,
  ).toBeUndefined();
  const response = await request.get(route, { headers: headers(manager) });
  expect(response.ok()).toBe(true);
  const { items } = await response.json();
  expect(
    items.filter(({ name }: { name: string }) => name === 'demo ridge type'),
  ).toEqual([{ name: 'demo ridge type', count: 2, status: 'pending' }]);
  for (const name of [
    'frenchie',
    'demo email example test',
    'demo free text',
    'demo rejected update',
    'demo old client',
  ])
    expect(items.map((item: { name: string }) => item.name)).not.toContain(
      name,
    );
});

for (const lang of ['he', 'en'] as const) {
  test(
    'manager reviews only suggestion summaries · ' + lang,
    async ({ browser, request }) => {
      const t = labels(lang);
      const name = lang === 'he' ? 'דגם לתור סקירה' : 'Demo review queue';
      const auth = await token('demo-breed-review-' + lang);
      const response = await request.post('/api/dogs/create', {
        headers: { Authorization: 'Bearer ' + auth },
        data: [
          {
            dogName: 'Demo private dog label',
            dogBread: name,
            dogAge: '3',
            dogGender: 'Male',
            breedSelection: { origin: 'manual' },
          },
        ],
      });
      expect(response.ok()).toBe(true);
      const { page, context, failures } = await open(
        browser,
        lang,
        lang === 'he',
      );
      try {
        await login(page, lang, 'demo-manager');
        await page
          .getByRole('link', { name: t('operations'), exact: true })
          .click();
        await page
          .getByRole('link', { name: t('settings'), exact: true })
          .click();
        await page.getByRole('link', { name: t('breedSuggestions') }).click();
        const row = page
          .getByRole('listitem')
          .filter({ hasText: name.toLowerCase() });
        await expect(row.getByText(t('breedSuggestionPending'))).toBeVisible();
        await expect(
          row.getByText(t('breedSuggestionAccounts') + ' · 1'),
        ).toBeVisible();
        await expect(page.getByText('Demo private dog label')).toHaveCount(0);
        await capture(page, lang + '-breed-suggestions', true);
        expect(failures).toEqual([]);
      } finally {
        await context.close();
      }
    },
  );
}
