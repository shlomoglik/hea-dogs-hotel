import { compareKennels, kennelCommand, labelKey } from './kennels';
const create = {
  action: 'create',
  label: ' ６a   north ',
  size: 'XL',
  capacity: 2,
};
test('canonical labels and natural order', () => {
  const room = kennelCommand.parse(create);
  if (!('label' in room)) throw new Error();
  expect(labelKey(room.label)).toBe('6A NORTH');
  const rows = ['10', '6B', '6', '2', '6A', '7'].map((label) => ({
    ...room,
    id: label,
    label,
    archived: false,
    revision: 1,
  }));
  expect(rows.sort(compareKennels).map((r) => r.label)).toEqual([
    '2',
    '6',
    '6A',
    '6B',
    '7',
    '10',
  ]);
});
test.each([
  { capacity: 0 },
  { capacity: 1.5 },
  { capacity: '3' },
  { label: ' ' },
  { label: '\u200b' },
  { size: 'XXL' },
  { id: 'forged' },
  { archived: true },
])('reject invalid create %j', (change) => {
  expect(kennelCommand.safeParse({ ...create, ...change }).success).toBe(false);
});
