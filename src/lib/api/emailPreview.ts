import { z } from 'zod';
import { catalog } from '../boarding/catalog';
import { displayDay, type ILocale } from '../boarding/dates';
import { keySchema } from '../boarding/model';

export type IEmailKind = 'receipt' | 'approval';

// This template deliberately has no booking object, recipient, or request URL.
export function emailPreview(
  kind: IEmailKind,
  locale: ILocale,
  id: string,
  startDate: string,
  endDate: string,
) {
  const ref = keySchema.parse(id);
  const url = 'http://127.0.0.1:3300/app/invitations/' + ref;
  const dir = locale === 'he' ? 'rtl' : 'ltr';
  const approved = kind === 'approval';
  const subject = (approved ? catalog.mailApproved : catalog.mailPending)[
    locale
  ];
  const heading = (approved ? catalog.mailApproved : catalog.mailReceived)[
    locale
  ];
  const body = (approved ? catalog.mailWelcome : catalog.mailReview)[locale];
  const rows = [
    [catalog.mailReference[locale], ref],
    [
      catalog.startDate[locale],
      displayDay(z.iso.date().parse(startDate), locale),
    ],
    [catalog.endDate[locale], displayDay(z.iso.date().parse(endDate), locale)],
  ];
  const action = catalog.mailOpen[locale];
  const help = catalog.mailAccount[locale];
  const text = [
    'HEA Dogs Hotel',
    heading,
    body,
    '',
    ...rows.map(([key, value]) => key + ' · ' + value),
    '',
    action,
    url,
    help,
  ].join('\n');

  // No remote assets or tracking URLs. Only validated IDs and formatted calendar
  // dates enter the markup alongside static catalog text.
  const html = `<!doctype html>
<html lang="${locale}" dir="${dir}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${subject}</title></head>
<body dir="${dir}" style="margin:0;background:#f7f8f3;color:#19372e;font:16px/1.5 Arial,sans-serif">
  <div style="padding:28px 14px">
    <div style="max-width:540px;margin:auto;background:#fff;border:1px solid #d7e3dc;border-radius:16px;overflow:hidden">
      <div style="padding:18px 24px;background:#145744;color:white;font-size:18px;font-weight:bold"><span dir="ltr">HEA Dogs Hotel</span></div>
      <div style="padding:26px 24px">
        <div style="width:40px;height:5px;border-radius:3px;background:${approved ? '#25875f' : '#dfa13a'}"></div>
        <h1 style="margin:14px 0 8px;font-size:26px;line-height:1.22">${heading}</h1>
        <p style="margin:0 0 22px">${body}</p>
        <table dir="${dir}" style="width:100%;border-collapse:collapse;font-size:15px">
          ${rows
            .map(
              ([key, value], i) => `<tr>
            <th scope="row" align="${dir === 'rtl' ? 'right' : 'left'}" style="padding:11px 0;border-top:1px solid #d7e3dc;font-weight:normal;color:#47665b">${key}</th>
            <td align="${dir === 'rtl' ? 'left' : 'right'}" style="border-top:1px solid #d7e3dc;font-weight:bold;overflow-wrap:anywhere"><span dir="${i === 0 ? 'ltr' : dir}"${i === 0 ? ' style="font: bold 14px monospace"' : ''}>${value}</span></td>
          </tr>`,
            )
            .join('')}
        </table>
        <div style="margin:18px 0 12px"><a href="${url}" style="background:#145744;color:white;text-decoration:none;padding:12px 22px;display:inline-block;border-radius:9px;font-weight:bold">${action}</a></div>
        <p style="font-size:14px;color:#47665b;margin:0">${help}</p>
      </div>
    </div>
  </div>
</body></html>`;
  return { subject, text, html };
}
