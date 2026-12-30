import { expect, test } from '@playwright/test';
import { capture, labels, login, open, token } from './helpers';
import admin from '../../src/lib/firebase/admin';
import { simulateManagerNotification } from '../../src/lib/api/managerNotifications';
import { presets } from '../../src/lib/boarding/access';

test('only bootstrap admins can update a registered account, atomically and reversibly', async ({
  request,
}) => {
  const uid = 'demo-grant-race';
  const [owner, subject] = await Promise.all(['demo-manager', uid].map(token));
  const api = (bearer: string, path: string, data?: unknown) =>
    request.fetch('/api/admin/' + path, {
      method: data ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + bearer },
      data,
    });
  const change = (
    capabilities: string[],
    revision = 0,
    target = uid,
    bearer = owner,
  ) => api(bearer, 'access/change', { uid: target, capabilities, revision });
  expect((await api(subject, 'access')).status()).toBe(403);
  for (const invalid of [
    ['admin'],
    ['termsPublish'],
    ['*'],
    ['deskRead', 'deskRead'],
  ])
    expect((await change(invalid)).status()).toBe(400);
  for (const protectedId of ['demo-manager', 'demo-publisher'])
    expect((await change([], 0, protectedId)).status()).toBe(403);
  const grant = ['deskRead', 'notifyReview'];
  const responses = await Promise.all([change(grant), change(grant)]);
  expect(responses.map((r) => r.status()).sort()).toEqual([200, 409]);
  expect((await api(subject, 'invitations')).status()).toBe(200);
  expect((await api(subject, 'access')).status()).toBe(403);
  expect((await change(presets.staff, 1, uid, subject)).status()).toBe(403);
  const db = admin.firestore();
  const ref = db.doc('applicationGrants/' + uid);
  const pref = db.doc('managerNotificationPreferences/' + uid);
  const preference = (method: 'GET' | 'PATCH') =>
    request.fetch('/api/admin/notifications/preference', {
      method,
      headers: { Authorization: 'Bearer ' + subject },
      data: method === 'PATCH' ? { enabled: true } : undefined,
    });
  expect(await (await preference('GET')).json()).toEqual({ enabled: false });
  expect((await preference('PATCH')).status()).toBe(200);
  expect(await (await preference('GET')).json()).toEqual({ enabled: true });
  expect((await pref.get()).get('enabled')).toBe(true);
  async function delivery() {
    const job = db.collection('managerNotificationJobs').doc();
    await job.create({ state: 'pending' });
    await simulateManagerNotification(job);
    return (await job.collection('simulatedInbox').doc(uid).get()).exists;
  }
  expect(await delivery()).toBe(true);
  expect((await change([], 1)).status()).toBe(200);
  expect(await delivery()).toBe(false);
  expect((await preference('GET')).status()).toBe(403);
  expect((await preference('PATCH')).status()).toBe(403);
  expect((await api(subject, 'invitations')).status()).toBe(403);
  expect((await change(grant)).status()).toBe(409);
  expect((await ref.get()).data()).toEqual({ revision: 2, capabilities: [] });
  const events = await ref.collection('audit').get();
  expect(events.size).toBe(2);
  expect(events.docs[1].data()).toMatchObject({
    actorId: 'demo-manager',
    targetId: uid,
    before: { capabilities: grant },
    after: { capabilities: [] },
    action: 'revoke',
    at: expect.anything(),
  });
  for (const path of [ref.path, events.docs[1].ref.path])
    for (const method of ['GET', 'PATCH']) {
      const result = await request.fetch(
        'http://127.0.0.1:8180/v1/projects/demo-hea-boarding/databases/(default)/documents/' +
          path,
        {
          method,
          headers: { Authorization: 'Bearer ' + owner },
          data: method === 'PATCH' ? { fields: {} } : undefined,
        },
      );
      expect(result.status()).toBe(403);
    }
});

for (const lang of ['en', 'he'] as const)
  for (const mobile of [false, true]) {
    const name = lang + '-' + (mobile ? 'mobile' : 'desktop');
    test(
      'grant and restore access through settings · ' + name,
      async ({ browser, request }) => {
        const uid = 'demo-access-' + name;
        const bearer = await token(uid);
        const editor = () =>
          request.get('/api/admin/agreements/editor', {
            headers: { Authorization: 'Bearer ' + bearer },
          });
        const { page, context, failures } = await open(browser, lang, mobile);
        const t = labels(lang);
        await login(page, lang, 'demo-manager');
        for (const key of ['operations', 'settings', 'userAccess'] as const)
          await page.getByRole('link', { name: t(key), exact: true }).click();
        await page.getByLabel(t('accessSearch')).fill(uid + '@example.test');
        await page.getByRole('button', { name: t('findUsers') }).click();
        const row = page
          .locator('article')
          .filter({ hasText: uid + '@example.test' });
        for (const key of ['termsPublisher', 'ordinary'] as const) {
          await row.getByRole('button', { name: t('edit') }).click();
          await page.getByRole('button', { name: t(key), exact: true }).click();
          await page.getByRole('button', { name: t('accessPreview') }).click();
          if (key === 'termsPublisher') await capture(page, name + '-access');
          await page
            .getByRole('button', { name: t('save'), exact: true })
            .click();
          await expect(row).toContainText(
            t(key === 'ordinary' ? 'ordinary' : 'delegated'),
          );
          const result = await editor();
          if (key === 'termsPublisher')
            expect(await result.json()).toMatchObject({
              canPublish: true,
              canEdit: false,
              canSetPolicy: false,
            });
          else expect(result.status()).toBe(403);
        }
        expect(failures).toEqual([]);
        await context.close();
        const guest = await open(browser, lang, mobile);
        await login(guest.page, lang, uid);
        for (const path of ['terms', 'access']) {
          await guest.page.goto('/app/admin/settings/' + path);
          await expect(guest.page.getByText(t('forbidden'))).toBeVisible();
        }
        await guest.context.close();
      },
    );
  }

test('directory is bounded to Auth pages and omits provider and token metadata', async ({
  request,
}) => {
  const auth = admin.auth();
  await Promise.all(
    Array.from({ length: 26 }, (_, n) =>
      auth.createUser({
        uid: 'demo-page-' + n,
        email: 'demo-page-' + n + '@example.test',
        displayName: 'Page Test ' + n,
      }),
    ),
  );
  const headers = { Authorization: 'Bearer ' + (await token('demo-manager')) };
  const page = await (
    await request.get('/api/admin/access', { headers })
  ).json();
  expect(page.items.length).toBe(25);
  expect(page.next).toBeTruthy();
  const rest = await (
    await request.get('/api/admin/access', {
      headers,
      params: { cursor: page.next },
    })
  ).json();
  expect(rest.items.length).toBeGreaterThan(0);
  const seen = new Set<string>();
  for (const item of [...page.items, ...rest.items]) {
    expect(Object.keys(item).sort()).toEqual([
      'capabilities',
      'disabled',
      'email',
      'name',
      'revision',
      'role',
      'supported',
      'uid',
    ]);
    expect(seen.has(item.uid)).toBe(false);
    seen.add(item.uid);
  }
  const found = await (
    await request.post('/api/admin/access/search', {
      headers,
      data: { q: 'page test' },
    })
  ).json();
  expect(found.items.length).toBeGreaterThan(0);
  for (const item of found.items) expect(item.name).toContain('Page Test');
});
