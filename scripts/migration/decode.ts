import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  profileSchema,
  dogSchema,
  type IBooking,
  type IDog,
  type IProfile,
} from '../../src/lib/boarding/model';
import { dateError, localInstant } from '../../src/lib/boarding/dates';
import { daySchema } from '../../src/lib/boarding/calendar';
import type { IRow, IWorkbook } from './source';

export const hash = (text: string) =>
  createHash('sha256').update(text, 'utf8').digest('hex');

const outcomes = {
  open: 'send_for_confirmation',
  approved: 'confirmed',
  hotel_declined: 'declined',
  owner_cancelled: 'canceled',
} as const;

export type IReject =
  | 'bad_row'
  | 'wrong_width'
  | 'unknown_status'
  | 'unknown_gender'
  | 'missing_binding'
  | 'ambiguous_binding'
  | 'contact_mismatch'
  | 'invalid_profile'
  | 'invalid_dog'
  | 'invalid_stay'
  | 'invalid_timestamp'
  | 'ambiguous_time'
  | 'unexpected_historical_date'
  | 'past_current_request'
  | 'duplicate_id'
  | 'possible_duplicate'
  | 'profile_row_unavailable'
  | 'conflicting_identity'
  | 'oversize_source';

export type IProjection = {
  row: IRow;
  customer: IProfile;
  dog: IDog;
  booking: IBooking;
  privateSource: {
    sourceId: string;
    layout: IRow['layout'];
    cells: string[];
    person: string;
    dog: string;
    references: { document: string; edit: string; auxiliary: string };
    arrival: string | null;
    departure: string | null;
    suppliedAt: string;
    originalAgreement: string;
    originalGroomingConsent: string;
  };
};

function convertDate(value: string) {
  const parts = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  const day = parts
    ? parts[3] +
      '-' +
      parts[2].padStart(2, '0') +
      '-' +
      parts[1].padStart(2, '0')
    : value;
  if (daySchema.safeParse(day).success) return day;
}
function convertTime(value: string) {
  if (!value) return '';
  const match = /^([01]?\d|2[0-3]):([0-5]\d)(?::00)?$/.exec(value);
  return match ? match[1].padStart(2, '0') + ':' + match[2] : undefined;
}

function timestamp(value: string) {
  const local =
    /^(\S+?)[ T]((?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?)$/.exec(
      value,
    );
  if (!local) return;
  const day = convertDate(local[1]);
  if (!day) return;
  try {
    return localInstant(day, local[2].replace(/^(\d):/, '0$1:')).toString();
  } catch {
    return;
  }
}

export function decode(
  book: Pick<IWorkbook, 'asOf' | 'codes'>,
  row: IRow,
  person: IWorkbook['people'][number],
  dogBinding: IWorkbook['dogs'][number],
): IProjection | IReject {
  const c = row.cells;
  const current = row.layout === 'current';
  if (c.length !== (current ? 19 : 30)) return 'wrong_width';
  if (Buffer.byteLength(JSON.stringify(row), 'utf8') > 700000)
    return 'oversize_source';
  const statusKey = c[1];
  if (!Object.hasOwn(book.codes.status, statusKey)) return 'unknown_status';
  const status = outcomes[book.codes.status[statusKey]];
  if (!Object.hasOwn(book.codes.gender, c[11])) return 'unknown_gender';
  if (c[5].trim().toLowerCase() !== person.email.trim().toLowerCase())
    return 'contact_mismatch';
  const contact = profileSchema.safeParse({
    ownerName: c[2],
    identityNumber: c[3],
    phone: c[4],
  });
  if (!contact.success) return 'invalid_profile';
  const pet = dogSchema.safeParse({
    dogName: c[10],
    dogGender: book.codes.gender[c[11]],
    dogBread: c[12],
    dogAge: c[13],
    dogPhysicalDescription: c[14],
    feeding: current ? '' : c[15],
    feedingFrequency: current ? '' : c[16],
    feedingAmount: current ? '' : c[17],
    treats: current ? '' : c[18],
    grooming: current ? '' : c[21],
  });
  if (!pet.success) return 'invalid_dog';
  const notes = current ? c[15] : c[19];
  if (!z.string().max(2000).safeParse(notes).success) return 'invalid_stay';
  const startDate = convertDate(c[6]),
    sHour = convertTime(c[7]),
    endDate = convertDate(c[8]),
    eHour = convertTime(c[9]);
  if (!startDate || !endDate || sHour === undefined || eHour === undefined)
    return 'invalid_stay';
  const dates = { startDate, sHour, endDate, eHour };
  const invalid = dateError(dates);
  if (invalid)
    return invalid === 'invalidTime' ? 'ambiguous_time' : 'invalid_stay';
  if (!current && endDate >= book.asOf) return 'unexpected_historical_date';
  if (
    current &&
    endDate < book.asOf &&
    (status === 'send_for_confirmation' || status === 'confirmed')
  )
    return 'past_current_request';
  const suppliedAt = timestamp(c[0]);
  if (!suppliedAt) return 'invalid_timestamp';
  const customer = { ...contact.data, email: c[5], revision: 1 };
  const dog = {
    ...pet.data,
    id: dogBinding.id,
    dogId: dogBinding.id,
    revision: row.sourceId === dogBinding.profileRow ? 1 : 0,
  };
  const booking: IBooking = {
    ...customer,
    ...dates,
    id: 'reservation-' + hash(row.sourceId),
    ownerId: person.uid,
    status,
    dogs: [dog],
    notes,
    createdAt: suppliedAt,
    history: [],
    archived: !current,
  };
  return {
    row,
    customer,
    dog,
    booking,
    privateSource: {
      sourceId: row.sourceId,
      layout: row.layout,
      cells: [...c],
      person: person.key,
      dog: dogBinding.key,
      references: {
        document: current ? c[17] : c[23],
        edit: current ? c[18] : c[29],
        auxiliary: current ? '' : c[25],
      },
      arrival: sHour ? localInstant(startDate, sHour).toString() : null,
      departure: eHour ? localInstant(endDate, eHour).toString() : null,
      suppliedAt,
      originalAgreement: current ? c[16] : c[20],
      originalGroomingConsent: current ? '' : c[22],
    },
  };
}
