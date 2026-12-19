/** @jest-environment node */
import { syntheticWorkbook } from './fixture';
import { plan } from './plan';

test('partitions every reservation exactly once, including duplicate candidates', () => {
  const { report, decisions } = plan(syntheticWorkbook());
  expect(report.total).toEqual({
    input: 12,
    eligible: 6,
    excluded: 1,
    exception: 5,
  });
  expect(report.layouts.current).toEqual({
    input: 5,
    eligible: 3,
    excluded: 0,
    exception: 2,
  });
  expect(report.layouts.historical).toEqual({
    input: 7,
    eligible: 3,
    excluded: 1,
    exception: 3,
  });
  expect(report).toMatchObject({
    statuses: {
      send_for_confirmation: 2,
      confirmed: 2,
      declined: 1,
      canceled: 1,
    },
    reasons: {
      outside_scope: 1,
      missing_binding: 1,
      ambiguous_time: 1,
      unknown_status: 1,
      possible_duplicate: 2,
    },
    customers: 2,
    dogs: 3,
    references: 15,
  });
  expect(decisions.map((item) => item.position)).toEqual(
    Array.from({ length: 12 }, (_, i) => i + 1),
  );
  expect(JSON.stringify(report)).not.toMatch(
    /Clover|@example|0500000|urn:demo/,
  );
});

test('preserves original text, string IDs, links, care and Israeli timestamps without inferring consent or check-ins', () => {
  const input = syntheticWorkbook();
  const before = JSON.stringify(input);
  const { rows } = plan(input);
  expect(JSON.stringify(input)).toBe(before);
  const first = rows[0];
  expect(first.booking).toMatchObject({
    ownerId: 'demo-migration-a',
    identityNumber: '000000101',
    phone: '0500000001',
    createdAt: '2030-01-02T06:04:27Z',
    startDate: '2031-07-07',
    sHour: '08:15',
    endDate: '2031-07-09',
    eHour: '16:45',
    notes: '  Keep spaces · הערה  ',
    history: [],
    archived: false,
  });
  expect(first.privateSource).toMatchObject({
    sourceId: '00001',
    arrival: '2031-07-07T05:15:00Z',
    departure: '2031-07-09T13:45:00Z',
    cells: input.rows[0].cells,
    references: {
      document: 'urn:demo:document:00001',
      edit: 'urn:demo:edit:00001',
      auxiliary: '',
    },
  });
  const historic = rows[3];
  expect(historic.booking).toMatchObject({
    notes: '  הערה ישנה\nLine 2  ',
    archived: true,
    status: 'confirmed',
    history: [],
  });
  expect(historic.dog).toMatchObject({
    feeding: 'Original food',
    feedingFrequency: 'twice',
    feedingAmount: '1 cup',
    treats: 'carrots',
    grooming: 'Brush before bed',
  });
  expect(historic.privateSource).toMatchObject({
    cells: input.rows[3].cells,
    originalGroomingConsent: 'legacy-only',
    originalAgreement: 'legacy-flag',
    references: { auxiliary: 'urn:demo:archive:00004' },
  });
  for (const row of rows) {
    expect(row.booking.acknowledgement).toBeUndefined();
    expect(JSON.stringify(row.booking)).not.toMatch(
      /urn:demo|legacy-flag|legacy-check|legacy-only|auxiliary Y/,
    );
  }
});

test('uses reviewed profile rows and stable IDs independent of input order', () => {
  const source = syntheticWorkbook();
  const a = plan(source);
  source.rows.reverse();
  const b = plan(source);
  const index = (result: typeof a) =>
    Object.fromEntries(
      result.rows.map((row) => [row.privateSource.sourceId, row.booking.id]),
    );
  expect(index(a)).toEqual(index(b));
  expect(b.report).toEqual(a.report);
  expect(b.pets.map((p) => p.dog.id).sort()).toEqual([
    'demo-clover',
    'demo-mint',
    'demo-sage',
  ]);
  expect(b.customers).toHaveLength(2);
  expect(b.pets.find((p) => p.dog.id === 'demo-clover')?.dog.dogAge).toBe('4');
});

test('a malformed duplicate cannot allow its valid twin through', () => {
  const source = syntheticWorkbook();
  const twin = source.rows[3];
  const result = plan({
    ...source,
    rows: [...source.rows, { ...twin, cells: [1, 2] }],
  });
  expect(result.report.reasons).toMatchObject({ bad_row: 1, duplicate_id: 1 });
  expect(result.rows.some((p) => p.row.sourceId === twin.sourceId)).toBe(false);
});

test('quarantines ambiguous owner associations, duplicate IDs and dependent rows', () => {
  const source = syntheticWorkbook();
  source.rows.push({ ...source.rows[0] });
  const duplicated = plan(source);
  expect(duplicated.report.reasons.duplicate_id).toBe(2);
  expect(duplicated.report.reasons.profile_row_unavailable).toBeGreaterThan(0);
  expect(
    duplicated.rows.some((p) => p.booking.ownerId === 'demo-migration-a'),
  ).toBe(false);
  const ambiguous = syntheticWorkbook();
  ambiguous.people[1].uid = ambiguous.people[0].uid;
  expect(plan(ambiguous).report.total.eligible).toBe(0);
  const collision = syntheticWorkbook();
  collision.rows[1].cells[3] = collision.rows[0].cells[3];
  expect(plan(collision).report.reasons.conflicting_identity).toBeGreaterThan(
    1,
  );
});

test('rejects truncated, malformed, mismatched, unknown and unsafely interpreted values', () => {
  const input = syntheticWorkbook();
  const row = input.rows[3];
  const variants = [
    { ...row, cells: row.cells.slice(1) },
    { ...row, cells: row.cells.map((v, i) => (i === 4 ? 5000 : v)) },
    {
      ...row,
      cells: row.cells.map((v, i) => (i === 5 ? 'different@example.test' : v)),
    },
    { ...row, cells: row.cells.map((v, i) => (i === 6 ? '31/02/2023' : v)) },
    { ...row, cells: row.cells.map((v, i) => (i === 7 ? '01:15:48' : v)) },
    {
      ...row,
      cells: row.cells.map((v, i) => (i === 0 ? '29/10/2023 01:30' : v)),
    },
    { ...row, cells: row.cells.map((v, i) => (i === 11 ? 'other' : v)) },
    { ...row, exclude: 'empty' },
    { ...row, sourceId: '' },
    null,
  ];
  const report = plan({
    ...input,
    rows: variants.map((v, i) =>
      v && v.sourceId ? { ...v, sourceId: String(i) } : v,
    ),
  }).report;
  expect(report.total).toEqual({
    input: 10,
    eligible: 0,
    exception: 10,
    excluded: 0,
  });
  expect(report.reasons).toEqual({
    wrong_width: 1,
    bad_row: 4,
    contact_mismatch: 1,
    invalid_stay: 2,
    invalid_timestamp: 1,
    unknown_gender: 1,
  });
  expect(() => plan({ rows: [] })).toThrow('invalid_workbook_contract');
});

test('retains missing time without assigning midnight and quarantines questionable archive placement', () => {
  const input = syntheticWorkbook();
  input.rows[3].cells[9] = '';
  input.rows[3].cells[7] = '';
  const result = plan(input);
  expect(result.rows[3].privateSource).toMatchObject({
    arrival: null,
    departure: null,
  });
  input.asOf = '2023-01-01';
  expect(plan(input).report.reasons.unexpected_historical_date).toBeGreaterThan(
    0,
  );
  input.asOf = '2032-01-01';
  expect(plan(input).report.reasons.past_current_request).toBeGreaterThan(0);
});
