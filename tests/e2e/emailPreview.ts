import { mkdir, writeFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';
import { capture, labels, seed } from './helpers';
import { assertIsolated } from '../isolated';
import {
  displayDay,
  moveDay,
  type ILocale,
} from '../../src/lib/boarding/dates';
import type { IEmailKind } from '../../src/lib/api/emailPreview';
import admin from '../../src/lib/firebase/admin';

assertIsolated();

export async function verifiedGuest(uid: string) {
  await seed(uid);
  await admin.auth().updateUser(uid, { emailVerified: true });
}

export async function inspectEmail(
  customer: Page,
  uid: string,
  lang: ILocale,
  kind: IEmailKind,
  today: string,
) {
  const t = labels(lang);
  const url = customer.url();
  const id = new URL(url).pathname.split('/').pop();
  if (!id) throw new Error('Missing booking reference');
  expect(url).toBe('http://127.0.0.1:3300/app/invitations/' + id);
  const approved = kind === 'approval';
  const inbox = admin
    .firestore()
    .collection(`workspace/${uid}/invitations/${id}/bookingEmails`);
  expect((await inbox.get()).docs.map((doc) => doc.id).sort()).toEqual(
    approved ? ['approval', 'receipt'] : ['receipt'],
  );
  const job = await inbox.doc(kind).get();
  expect(job.data()).toMatchObject({
    mode: 'preview',
    state: 'previewed',
    attempts: 1,
    revision: approved ? 2 : 1,
    locale: lang,
  });
  const preview = job.get('preview');
  expect(preview.subject).toBe(t(approved ? 'mailApproved' : 'mailPending'));
  for (const sensitive of [
    '@example.test',
    '0500000000',
    '000000001',
    'Demo Guest',
    'Bring harness',
    'Carrots',
    'Short walks',
    'Brush after walks',
  ]) {
    expect(JSON.stringify(job.data())).not.toContain(sensitive);
  }
  const message = await customer.context().newPage();
  try {
    await message.setContent(preview.html);
    await expect(message.locator('html')).toHaveAttribute('lang', lang);
    await expect(message.locator('html')).toHaveAttribute(
      'dir',
      lang === 'he' ? 'rtl' : 'ltr',
    );
    await expect(message.getByRole('heading')).toHaveText(
      t(approved ? 'mailApproved' : 'mailReceived'),
    );
    await expect(
      message.getByText(t(approved ? 'mailWelcome' : 'mailReview')),
    ).toBeVisible();
    for (const value of [
      id,
      displayDay(today, lang),
      displayDay(moveDay(today, 3), lang),
    ]) {
      await expect(
        message.getByRole('cell', { name: value, exact: true }),
      ).toBeVisible();
      expect(preview.text).toContain(value);
    }
    const reference = message
      .getByRole('cell', { name: id, exact: true })
      .locator('span');
    await expect(reference).toHaveAttribute('dir', 'ltr');
    expect(
      await reference.evaluate((element) => element.getClientRects().length),
    ).toBe(1);
    const link = message.getByRole('link', { name: t('mailOpen') });
    await expect(link).toHaveAttribute('href', url);
    expect(preview.text).toContain(url);
    const size =
      (message.viewportSize()?.width ?? 0) < 500 ? 'mobile' : 'desktop';
    const name = `${lang}-${size}-email-${kind}`;
    await capture(message, name);
    // Export only the three reviewed message fields, never the job or envelope.
    const dir = '.local/email-previews';
    await mkdir(dir, { recursive: true });
    await writeFile(`${dir}/${name}.html`, preview.html);
    await writeFile(
      `${dir}/${name}.txt`,
      preview.subject + '\n\n' + preview.text + '\n',
    );
    await link.click();
    await expect(message).toHaveURL(url);
    await expect(
      message.getByText(t(approved ? 'approvedMessage' : 'waiting')),
    ).toBeVisible();
  } finally {
    await message.close();
  }
}
