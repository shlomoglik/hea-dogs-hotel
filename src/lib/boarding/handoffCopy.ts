import type { ILocale } from './dates';

const messages = {
  'find-next': ['Find next regular time', 'חיפוש השעה הרגילה הבאה'],
  'no-next': [
    'No reliable regular time found in the 14-day search.',
    'לא נמצאה שעה רגילה שאפשר להציע בטווח החיפוש של 14 ימים.',
  ],
  'suggestion-only': [
    'Suggested reception time. Subject to booking approval.',
    'שעת קבלה מוצעת, בכפוף לאישור ההזמנה.',
  ],
  'use-next': ['Use suggested date and time', 'בחירת התאריך והשעה המוצעים'],
  closed: [
    'Closed for handoffs on this date.',
    'סגור לקבלה ולאיסוף בתאריך זה.',
  ],
  'outside-hours': [
    'No hours for this handoff.',
    'לא הוגדרו שעות לפעולה זו בתאריך הזה.',
  ],
  'outside-time': [
    'Choose a time within the listed hours.',
    'יש לבחור שעה בטווחי השעות המוצגים.',
  ],
  unconfigured: [
    'Handoff hours are not configured for this date.',
    'לא הוגדרו שעות קבלה ואיסוף לתאריך זה.',
  ],
  'schedule-needs-review': [
    'Handoff hours for this date need staff review.',
    'שעות הקבלה והאיסוף בתאריך זה דורשות בדיקת צוות.',
  ],
  'boundary-needs-policy': [
    'This is a closing time. Staff will review it.',
    'זו שעת סגירה. הצוות יבדוק את הבקשה.',
  ],
  legend: [
    'Crossed-out dates are unavailable for this handoff.',
    'תאריך מחוק מסמן שלא ניתן לבצע בו את הפעולה הזו.',
  ],
  loading: ['Checking handoff hours…', 'בודקים את שעות הקבלה והאיסוף…'],
  failed: [
    'Could not load handoff hours. Staff will check the current hours.',
    'לא ניתן לטעון את שעות הקבלה והאיסוף. הצוות יבדוק את השעות העדכניות.',
  ],
  'choose-day': [
    'Select a date to see its handoff hours.',
    'בחרו תאריך כדי לראות את שעות הקבלה והאיסוף.',
  ],
} as const;

export const handoffText = (lang: ILocale, key: keyof typeof messages) =>
  messages[key][lang === 'he' ? 1 : 0];
