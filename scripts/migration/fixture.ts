import type { IWorkbook, IRow } from './source';

// Only generated examples. No identifiers, links or values from operational data.
export function syntheticWorkbook(): IWorkbook {
  const make = (
    layout: 'current' | 'historical',
    sourceId: string,
    status: string,
    day: number,
    person = 'p1',
    dog = 'd1',
  ): IRow => {
    const current = layout === 'current',
      second = person === 'p2';
    const month = current ? '07/2031' : '04/2023';
    const shared = [
      current ? '02/01/2030 08:04:27' : '2023-01-09 06:01:32',
      status,
      second ? 'Guest Two' : 'Guest One',
      second ? '000000102' : '000000101',
      second ? '0500000002' : '0500000001',
      second
        ? 'demo-migration-b@example.test'
        : 'demo-migration-a@example.test',
      String(day) + '/' + month,
      '08:15',
      String(day + 2) + '/' + month,
      '16:45',
      dog === 'd2' ? 'Mint' : second ? 'Sage' : 'Clover',
      dog === 'd2' ? 'fixture-male' : 'fixture-female',
      'Mixed',
      current ? '4' : '2',
      '  Original · לבן  ',
    ];
    const extra = current
      ? [
          '  Keep spaces · הערה  ',
          'legacy-check',
          'urn:demo:document:' + sourceId,
          'urn:demo:edit:' + sourceId,
        ]
      : [
          'Original food',
          'twice',
          '1 cup',
          'carrots',
          '  הערה ישנה\nLine 2  ',
          'legacy-flag',
          'Brush before bed',
          'legacy-only',
          'urn:demo:document:' + sourceId,
          'auxiliary Y',
          'urn:demo:archive:' + sourceId,
          'alpha',
          'beta',
          'gamma',
          'urn:demo:edit:' + sourceId,
        ];
    return { sourceId, layout, person, dog, cells: [...shared, ...extra] };
  };
  const missing = make('current', 'unlinked', 'pending', 21);
  delete missing.person;
  const badDate = make('historical', 'gap', 'accepted', 14);
  badDate.cells[6] = '24/03/2023';
  badDate.cells[7] = '02:30';
  const excluded = make('historical', 'exclude', 'accepted', 10);
  excluded.exclude = 'outside_scope';
  return {
    asOf: '2030-01-02',
    codes: {
      status: {
        pending: 'open',
        accepted: 'approved',
        refused: 'hotel_declined',
        withdrawn: 'owner_cancelled',
      },
      gender: { 'fixture-female': 'Female', 'fixture-male': 'NeuteredMale' },
    },
    people: [
      {
        key: 'p1',
        uid: 'demo-migration-a',
        email: 'demo-migration-a@example.test',
        profileRow: '00001',
      },
      {
        key: 'p2',
        uid: 'demo-migration-b',
        email: 'demo-migration-b@example.test',
        profileRow: '00002',
      },
    ],
    dogs: [
      { key: 'd1', id: 'demo-clover', person: 'p1', profileRow: '00001' },
      { key: 'd2', id: 'demo-mint', person: 'p1', profileRow: '00003' },
      { key: 'd3', id: 'demo-sage', person: 'p2', profileRow: '00002' },
    ],
    rows: [
      make('current', '00001', 'pending', 7),
      make('current', '00002', 'accepted', 9, 'p2', 'd3'),
      make('current', '00003', 'refused', 13, 'p1', 'd2'),
      make('historical', '00004', 'accepted', 5),
      make('historical', '00005', 'withdrawn', 11, 'p2', 'd3'),
      make('historical', '00006', 'pending', 15, 'p1', 'd2'),
      excluded,
      missing,
      badDate,
      make('current', 'unknown', 'unmapped', 19),
      make('historical', 'similar-1', 'accepted', 22),
      make('historical', 'similar-2', 'accepted', 22),
    ],
  };
}
