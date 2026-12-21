import { displayDay, hotelDay, languageTag, type ILocale } from './dates';
import { dogAgeOn } from './dogAge';

export function dogAgeLabel(
  dog: Parameters<typeof dogAgeOn>[0],
  lang: ILocale,
  today = hotelDay(),
) {
  const view = dogAgeOn(dog, today);
  const units = (age: { years: number; months: number }) => {
    const format = (unit: 'year' | 'month', count: number) =>
      new Intl.NumberFormat(languageTag(lang), {
        style: 'unit',
        unit,
        unitDisplay: 'long',
      }).format(count);
    return [
      age.years ? format('year', age.years) : '',
      age.months || !age.years ? format('month', age.months) : '',
    ]
      .filter(Boolean)
      .join(lang === 'he' ? ' ו־' : ', ');
  };
  if (view.kind === 'legacy') return view.text;
  if (view.kind === 'exact') return units(view.age);
  if (view.kind === 'reported')
    return (lang === 'he' ? 'כ־' : 'About ') + units(view.age);
  const min = units(view.youngest);
  const max = units(view.oldest);
  return (
    (lang === 'he' ? 'כ־' : 'About ') + (min === max ? min : min + ' – ' + max)
  );
}

export function dogAgeSource(
  dog: Parameters<typeof dogAgeOn>[0],
  lang: ILocale,
) {
  const view = dogAgeOn(dog, hotelDay());
  if (view.kind === 'reported')
    return (
      (lang === 'he' ? 'הערכה שדווחה ב־' : 'Estimate reported on ') +
      displayDay(view.asOf, lang)
    );
  if (view.kind === 'birth-month')
    return lang === 'he' ? 'לפי חודש הלידה' : 'Based on birth month';
  if (view.kind === 'exact')
    return lang === 'he' ? 'לפי תאריך הלידה' : 'Based on birth date';
  return view.text
    ? lang === 'he'
      ? 'גיל קודם ללא תאריך ייחוס'
      : 'Previous age without a reference date'
    : '';
}
