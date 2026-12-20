import { hotelDay } from './dates';
import { createDogAgeEvidence, dogAgeOn } from './dogAge';
import { dogSchema } from './model';

const legacy = '  about 4 (reported)  ';
const declarationDay = '2024-05-31';

function at(declaration: unknown, day: string) {
  return dogAgeOn(
    {
      dogAge: legacy,
      ageEvidence: createDogAgeEvidence(declaration, declarationDay),
    },
    day,
  );
}

it.each([
  ['2024-02-29', { years: 0, months: 0 }],
  ['2024-03-28', { years: 0, months: 0 }],
  ['2024-03-29', { years: 0, months: 1 }],
  ['2025-02-27', { years: 0, months: 11 }],
  ['2025-02-28', { years: 1, months: 0 }],
])('calculates a leap-day puppy age on %s', (day, age) => {
  expect(at({ kind: 'birth-date', date: '2024-02-29' }, day)).toEqual({
    kind: 'exact',
    age,
  });
});

it('retains only month precision and derives age bounds', () => {
  const declaration = { kind: 'birth-month', month: '2024-05' };
  expect(createDogAgeEvidence(declaration, '2024-05-01')).toEqual({
    ...declaration,
    version: 1,
  });
  expect(at(declaration, '2024-05-31')).toEqual({
    kind: 'birth-month',
    youngest: { years: 0, months: 0 },
    oldest: { years: 0, months: 0 },
  });
  expect(at(declaration, '2025-06-01')).toEqual({
    kind: 'birth-month',
    youngest: { years: 1, months: 0 },
    oldest: { years: 1, months: 1 },
  });
});

it('anchors an estimate to the Jerusalem day and keeps the original basis', () => {
  const asOf = hotelDay(new Date('2024-05-30T21:15:00Z'));
  const ageEvidence = createDogAgeEvidence(
    { kind: 'reported', years: 0, months: 11 },
    asOf,
  );
  expect(ageEvidence).toEqual({
    version: 1,
    kind: 'reported',
    years: 0,
    months: 11,
    asOf: '2024-05-31',
  });
  const dog = { dogAge: legacy, ageEvidence };
  for (const [day, years, months] of [
    ['2024-05-31', 0, 11],
    ['2024-06-29', 0, 11],
    ['2024-06-30', 1, 0],
    ['2024-07-30', 1, 0],
    ['2024-07-31', 1, 1],
    ['2025-06-30', 2, 0],
  ] as const) {
    expect(dogAgeOn(dog, day)).toEqual({
      kind: 'reported',
      age: { years, months },
      asOf,
    });
  }
  expect(dog.ageEvidence).toMatchObject({ years: 0, months: 11, asOf });
  expect(
    createDogAgeEvidence({ kind: 'reported', years: 2 }, asOf),
  ).toMatchObject({ months: 0 });
});

it.each([
  { kind: 'birth-date', date: '2023-02-29' },
  { kind: 'birth-date', date: '2024-06-01' },
  { kind: 'birth-date', date: '0000-05-01' },
  { kind: 'birth-date', date: '2024-05' },
  { kind: 'birth-month', month: '2024-13' },
  { kind: 'birth-month', month: '2024-06' },
  { kind: 'birth-month', month: '2024-05', date: '2024-05-01' },
  { kind: 'reported', years: -1 },
  { kind: 'reported', years: 1.5 },
  { kind: 'reported', years: 1, months: 12 },
  { kind: 'reported', years: 1, months: -1 },
  { kind: 'reported', years: 1, asOf: '2024-01-01' },
])('rejects invalid or client-anchored evidence %o', (declaration) => {
  expect(createDogAgeEvidence(declaration, declarationDay)).toBeNull();
});

it('preserves unanchored and unsupported age text verbatim', () => {
  const dog = { dogAge: legacy };
  const expected = { kind: 'legacy', text: legacy };
  expect(dogAgeOn(dog, declarationDay)).toEqual(expected);
  expect(
    dogAgeOn(
      {
        ...dog,
        ageEvidence: { kind: 'birth-date', version: 2, date: '2023-05-30' },
      },
      declarationDay,
    ),
  ).toEqual(expected);
  expect(
    dogAgeOn(
      {
        ...dog,
        ageEvidence: {
          kind: 'reported',
          version: 1,
          years: 2,
          months: 0,
          asOf: '2024-06-01',
        },
      },
      declarationDay,
    ),
  ).toEqual(expected);
  expect(
    createDogAgeEvidence({ kind: 'reported', years: 0 }, '2024-02-30'),
  ).toBeNull();
});

it('keeps the existing create/update age input contract', () => {
  const dog = { dogName: 'Demo Oak', dogBread: 'Mixed', dogGender: 'Male' };
  expect(dogSchema.safeParse(dog).success).toBe(false);
  expect(dogSchema.parse({ ...dog, dogAge: 'Under one year' }).dogAge).toBe(
    'Under one year',
  );
  expect(
    dogSchema.safeParse({ ...dog, dogAge: '1', ageEvidence: {} }).success,
  ).toBe(false);
});
