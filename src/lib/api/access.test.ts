jest.mock('../firebase/admin', () => ({}));
import { changeAccess, resolveAccess } from './access';
import type { Firestore } from 'firebase-admin/firestore';
import { allowedPage, presets } from '../boarding/access';
test('inaccessible or malformed grants never become customer or staff authority', async () => {
  const db = {
    doc: () => ({
      get: async () => ({
        exists: true,
        data: () => ({ revision: 1, capabilities: ['deskRead', 'admin'] }),
      }),
    }),
  } as unknown as Firestore;
  await expect(resolveAccess(db, 'test-unassigned')).rejects.toThrow();
  await expect(
    resolveAccess({} as Firestore, 'test-unassigned'),
  ).rejects.toThrow();
  for (const capabilities of [
    ['unknown'],
    ['termsEdit'],
    ['stayCare'],
    ['termsPolicy'],
    ['notifyReview'],
    ['deskRead', 'deskRead'],
  ]) {
    expect(
      changeAccess.safeParse({ uid: 'target', revision: 0, capabilities })
        .success,
    ).toBe(false);
  }
});
test('agreement delegates have a settings path without desk or user directory access', () => {
  const editor = {
    role: 'customer',
    capabilities: presets.termsAuthor,
  } as const;
  for (const path of ['/app/admin/settings', '/app/admin/settings/terms'])
    expect(allowedPage(path, editor)).toBe(true);
  for (const path of [
    '/app/admin',
    '/app/admin/settings/access',
    '/app/admin/settings/hours',
  ])
    expect(allowedPage(path, editor)).toBe(false);
});
