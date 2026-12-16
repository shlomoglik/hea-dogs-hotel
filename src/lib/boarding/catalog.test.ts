import { catalog, detectLocale } from './catalog';
import { statuses, errorCodes } from './model';
test('all visible keys, errors and statuses have both translations', () => {
  for (const key of [...statuses, ...errorCodes])
    expect(catalog).toHaveProperty(key);
  for (const pair of Object.values(catalog)) {
    expect(Object.keys(pair).sort()).toEqual(['en', 'he']);
    for (const value of Object.values(pair)) expect(value.trim()).not.toBe('');
  }
});
test('saved choice wins over preferred browser locales with Hebrew fallback', () => {
  expect(detectLocale('en', ['he-IL'])).toBe('en');
  expect(detectLocale(null, ['de', 'en-US'])).toBe('en');
  expect(detectLocale('invalid', ['iw-IL', 'en'])).toBe('he');
  expect(detectLocale(null, ['zh'])).toBe('he');
});
