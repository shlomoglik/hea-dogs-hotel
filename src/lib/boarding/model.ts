import { z } from 'zod';
import { acceptance, type IEvidence } from './agreement';
import { dateError, type IStay } from './dates';
import type { DogAgeEvidence } from './dogAge';

export const genders = [
  'Male',
  'Female',
  'NeuteredMale',
  'SpayedFemale',
] as const;
export const statuses = [
  'draft',
  'send_for_confirmation',
  'confirmed',
  'declined',
  'checked_in',
  'done',
  'canceled',
] as const;
export type IStatus = (typeof statuses)[number];
export type IRole = 'customer' | 'staff' | 'admin';

export const keySchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const revisionSchema = z.number().int().nonnegative();
const note = z.string().max(2000).default('');
const text = z.string().trim().min(1).max(160);
export const dogSchema = z.strictObject({
  dogName: text,
  dogGender: z.enum(genders),
  dogBread: text,
  dogAge: text,
  dogPhysicalDescription: note,
  feeding: note,
  feedingFrequency: note,
  feedingAmount: note,
  treats: note,
  grooming: note,
  care: note,
});
export type IDogInput = z.output<typeof dogSchema>;
export type IDog = IDogInput & {
  id: string;
  dogId: string;
  revision: number;
  ageEvidence?: DogAgeEvidence;
};

export const profileSchema = z.strictObject({
  ownerName: text,
  identityNumber: z.string().trim().max(40).default(''),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[\d\s().-]{5,32}$/)
    .refine((v) => v.replace(/\D/g, '').length >= 5),
});
export type IProfile = z.output<typeof profileSchema> & {
  email: string;
  revision: number;
};
export type ISession = import('./access').Access & {
  profile: IProfile;
  today: string;
};

const requestDates = {
  startDate: z.string().max(10),
  endDate: z.string().max(10),
  sHour: z.string().max(5).default(''),
  eHour: z.string().max(5).default(''),
};
export const requestSchema = z.strictObject({
  ...requestDates,
  ...profileSchema.shape,
  dogIds: z
    .array(keySchema)
    .min(1)
    .refine((ids) => new Set(ids).size === ids.length),
  notes: note,
  status: z.enum(['draft', 'send_for_confirmation']),
  acknowledgement: acceptance.optional(),
});
export type IRequest = z.output<typeof requestSchema>;
export type IChange = { status: IStatus; at: string };
export type IBooking = IStay &
  Omit<IProfile, 'revision'> & {
    id: string;
    ownerId: string;
    revision: number;
    status: IStatus;
    dogs: IDog[];
    notes: string;
    history: IChange[];
    createdAt: string;
    archived?: boolean;
    acknowledgement?: IEvidence;
  };
export type IStaffDog = IDog & { ownerId: string };

const staffActions: Partial<Record<IStatus, IStatus[]>> = {
  send_for_confirmation: ['confirmed', 'declined'],
  confirmed: ['checked_in'],
  checked_in: ['done'],
};
export function transitions(status: IStatus, role: IRole): IStatus[] {
  if (role === 'customer')
    return status === 'draft' ? ['send_for_confirmation'] : [];
  return staffActions[status] ?? [];
}

export const errorCodes = [
  'invalid',
  'restricted',
  'arrivalOutsideHours',
  'pickupOutsideHours',
  'agreementChanged',
  'agreementRequired',
  'agreementUnavailable',
  'versionInUse',
  'invalidDate',
  'invalidTime',
  'reversedDates',
  'sameDayTimes',
  'pastDate',
  'invalidDog',
  'conflict',
  'kennelDuplicate',
  'kennelOccupied',
  'notFound',
  'unauthorized',
  'forbidden',
  'unavailable',
  'invalidState',
  'method',
] as const;
export type IErrorCode = (typeof errorCodes)[number];
export class BoardingError extends Error {
  public constructor(
    public readonly code: IErrorCode,
    public readonly status = 400,
  ) {
    super(code);
  }
}
export function validateStay(stay: IStay, today?: string) {
  const error = dateError(stay, today);
  if (error) throw new BoardingError(error);
}
export function checkRevision(expected: number, actual: number) {
  if (expected !== actual) throw new BoardingError('conflict', 409);
}
