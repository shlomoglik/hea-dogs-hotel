import { Temporal } from '@js-temporal/polyfill';
import { z } from 'zod';

const civilDay = z.iso.date().refine((day) => !day.startsWith('0000'));
const birthDate = z.strictObject({
  kind: z.literal('birth-date'),
  date: civilDay,
});
const birthMonth = z.strictObject({
  kind: z.literal('birth-month'),
  month: z.string().regex(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/),
});
const reported = z.strictObject({
  kind: z.literal('reported'),
  years: z.int().nonnegative(),
  months: z.int().min(0).max(11).default(0),
});

export const dogAgeDeclarationSchema = z.discriminatedUnion('kind', [
  birthDate,
  birthMonth,
  reported,
]);

export const dogAgeEvidenceSchema = z.discriminatedUnion('kind', [
  birthDate.extend({ version: z.literal(1) }),
  birthMonth.extend({ version: z.literal(1) }),
  reported.extend({
    version: z.literal(1),
    months: z.int().min(0).max(11),
    asOf: civilDay,
  }),
]);

export type DogAgeEvidence = z.output<typeof dogAgeEvidenceSchema>;

type Age = { years: number; months: number };
type ResolvedDogAge =
  | { kind: 'exact'; age: Age }
  | { kind: 'birth-month'; youngest: Age; oldest: Age }
  | { kind: 'reported'; age: Age; asOf: string }
  | { kind: 'legacy'; text: string };

function startsBy(evidence: DogAgeEvidence, day: string) {
  switch (evidence.kind) {
    case 'birth-date':
      return evidence.date <= day;
    case 'birth-month':
      return evidence.month <= day.slice(0, 7);
    case 'reported':
      return evidence.asOf <= day;
  }
}

/** Call only for an explicit declaration, with hotelDay() from the server clock. */
export function createDogAgeEvidence(
  declaration: unknown,
  today: string,
): DogAgeEvidence | null {
  const parsed = dogAgeDeclarationSchema.safeParse(declaration);
  if (!parsed.success || !civilDay.safeParse(today).success) return null;
  const value = parsed.data;
  const evidence: DogAgeEvidence =
    value.kind === 'reported'
      ? { ...value, version: 1, asOf: today }
      : { ...value, version: 1 };
  return startsBy(evidence, today) ? evidence : null;
}

function completedMonths(start: Temporal.PlainDate, end: Temporal.PlainDate) {
  const months = (end.year - start.year) * 12 + end.month - start.month;
  // The monthly anniversary is clamped to the last day of a short month.
  const anniversary = start.add({ months }, { overflow: 'constrain' });
  return Temporal.PlainDate.compare(anniversary, end) > 0 ? months - 1 : months;
}

function ageFromMonths(months: number): Age {
  return { years: Math.floor(months / 12), months: months % 12 };
}

/** Derive a view for a Jerusalem civil day, with no writes or inferred birthday. */
export function dogAgeOn(
  dog: { dogAge: string; ageEvidence?: unknown },
  today: string,
): ResolvedDogAge {
  const legacy = { kind: 'legacy', text: dog.dogAge } as const;
  const parsed = dogAgeEvidenceSchema.safeParse(dog.ageEvidence);
  if (
    !parsed.success ||
    !civilDay.safeParse(today).success ||
    !startsBy(parsed.data, today)
  )
    return legacy;

  const evidence = parsed.data;
  const end = Temporal.PlainDate.from(today);
  switch (evidence.kind) {
    case 'birth-date':
      return {
        kind: 'exact',
        age: ageFromMonths(
          completedMonths(Temporal.PlainDate.from(evidence.date), end),
        ),
      };
    case 'birth-month': {
      const first = Temporal.PlainDate.from(evidence.month + '-01');
      const last = first.with({ day: first.daysInMonth });
      const newest = Temporal.PlainDate.compare(last, end) > 0 ? end : last;
      return {
        kind: 'birth-month',
        youngest: ageFromMonths(completedMonths(newest, end)),
        oldest: ageFromMonths(completedMonths(first, end)),
      };
    }
    case 'reported': {
      const elapsed = completedMonths(
        Temporal.PlainDate.from(evidence.asOf),
        end,
      );
      const added = ageFromMonths(evidence.months + elapsed);
      const years = evidence.years + added.years;
      return Number.isSafeInteger(years)
        ? {
            kind: 'reported',
            age: { years, months: added.months },
            asOf: evidence.asOf,
          }
        : legacy;
    }
  }
}
