import { emailPreview } from './emailPreview';
import { catalog } from '../boarding/catalog';

for (const locale of ['he', 'en'] as const) {
  test(
    'pending and approved previews are distinct, local and minimal in ' +
      locale,
    () => {
      const id = 'HEA-booking_0042';
      const dates = ['2027-03-25', '2027-03-29'] as const;
      const receipt = emailPreview('receipt', locale, id, ...dates);
      const approval = emailPreview('approval', locale, id, ...dates);
      expect(receipt.subject).toBe(catalog.mailPending[locale]);
      expect(approval.subject).toBe(catalog.mailApproved[locale]);
      expect(receipt.text).toContain(
        locale === 'he' ? 'ממתינה לאישור' : 'pending review',
      );
      expect(approval.text).toContain(locale === 'he' ? 'אושרה' : 'approved');
      expect(receipt.text).not.toContain(approval.subject);
      expect(approval.text).not.toContain(catalog.mailReview[locale]);
      for (const message of [receipt, approval]) {
        const doc = new DOMParser().parseFromString(message.html, 'text/html');
        expect(doc.documentElement.lang).toBe(locale);
        expect(doc.documentElement.dir).toBe(locale === 'he' ? 'rtl' : 'ltr');
        expect(doc.querySelectorAll('a')).toHaveLength(1);
        const url = 'http://127.0.0.1:3300/app/invitations/' + id;
        expect(doc.querySelector('a')?.href).toBe(url);
        expect(doc.querySelectorAll('[src],script,form,iframe')).toHaveLength(
          0,
        );
        expect(message.text).toContain(url);
        for (const value of [id, '25', '29', '2027']) {
          expect(doc.body.textContent).toContain(value);
          expect(message.text).toContain(value);
        }
      }
    },
  );
}

test('booking identifiers cannot introduce extra links, query parameters or markup', () => {
  for (const ref of [
    '../other',
    'bogus?token=bad',
    'a#b',
    '<script>',
    'a" onclick="bad',
  ]) {
    expect(() =>
      emailPreview('receipt', 'en', ref, '2027-03-25', '2027-03-29'),
    ).toThrow();
  }
  expect(() =>
    emailPreview('approval', 'he', 'safe', '2027-03-25', '<img>'),
  ).toThrow();
});
