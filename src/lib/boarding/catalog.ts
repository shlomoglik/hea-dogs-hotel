import type { ILocale } from './dates';
import type { IStatus, IErrorCode } from './model';

// Each key must have both translations, including every domain error and status.
type IText = Record<ILocale, string>;
function words(en: string, he: string): IText {
  return { en, he };
}

export const catalog = {
  home: words('Home', 'בית'),
  dogs: words('My dogs', 'הכלבים שלי'),
  bookings: words('My bookings', 'ההזמנות שלי'),
  newBooking: words('Request a stay', 'בקשת אירוח'),
  profile: words('Profile', 'פרופיל'),
  operations: words('Staff desk', 'ממשק צוות'),
  customer: words('My account', 'החשבון שלי'),
  admin: words('Administrator', 'מנהל מערכת'),
  staff: words('Staff', 'צוות'),
  requests: words('Bookings', 'הזמנות'),
  allDogs: words('Dogs', 'כלבים'),
  settings: words('Settings', 'הגדרות'),
  language: words('עברית', 'English'),
  loading: words('Loading…', 'בטעינה…'),
  retry: words('Try again', 'ניסיון נוסף'),
  refresh: words('Refresh', 'רענון'),
  back: words('Back', 'חזרה'),
  cancel: words('Cancel', 'ביטול'),
  signin: words('Sign in', 'כניסה'),
  signout: words('Sign out', 'יציאה מהחשבון'),
  signup: words('Create account', 'יצירת חשבון'),
  welcome: words('Welcome back', 'ברוכים השבים'),
  join: words('Join HEA', 'הצטרפות ל־HEA'),
  signinHelp: words(
    'Sign in to manage your dogs and their stays.',
    'היכנסו כדי לנהל את פרטי הכלבים ואת ההזמנות שלכם.',
  ),
  signupHelp: words(
    'Register to add a dog and request a stay.',
    'הירשמו כדי להוסיף כלב ולהגיש בקשת אירוח.',
  ),
  newHere: words('New to HEA?', 'חדשים אצלנו?'),
  already: words('Already have an account?', 'כבר יש לכם חשבון?'),
  email: words('Email', 'דוא״ל'),
  password: words('Password', 'סיסמה'),
  repeat: words('Confirm password', 'אימות סיסמה'),
  passwordMismatch: words(
    'The passwords do not match.',
    'הסיסמאות אינן תואמות.',
  ),
  signInError: words(
    'Check your email and password and try again.',
    'בדקו את כתובת הדוא״ל והסיסמה ונסו שוב.',
  ),
  signupError: words(
    'Could not register. Check the email, or sign in if registered.',
    'ההרשמה לא הצליחה. בדקו את הדוא״ל או היכנסו לחשבון קיים.',
  ),
  weakPassword: words('Use at least 6 characters.', 'נדרשים לפחות 6 תווים.'),
  ownerName: words('Full name', 'שם מלא'),
  identityNumber: words('Owner ID number', 'מספר זהות של הבעלים'),
  phone: words('Phone', 'טלפון'),
  contact: words('Contact details', 'פרטי קשר'),
  save: words('Save changes', 'שמירת שינויים'),
  saved: words('Changes saved', 'השינויים נשמרו'),
  edit: words('Edit', 'עריכה'),
  required: words('Required fields are marked with *', 'שדות חובה מסומנים ב־*'),
  upcoming: words('Upcoming stays', 'הזמנות קרובות'),
  history: words('History', 'היסטוריה'),
  all: words('All', 'הכול'),
  viewAll: words('View all', 'הצגת הכול'),
  noDogs: words('Add your first dog', 'הוסיפו את הכלב הראשון שלכם'),
  noDogsHelp: words(
    'Save their details once, then select them for a stay.',
    'שמרו את פרטי הכלב כדי לבחור בו בכל הזמנה עתידית.',
  ),
  noStays: words('No bookings to show', 'אין הזמנות להצגה'),
  noResults: words('No matches found', 'לא נמצאו תוצאות'),
  addDog: words('Add dog', 'הוספת כלב'),
  editDog: words('Edit dog', 'עריכת פרטי כלב'),
  dog: words('Dog', 'כלב'),
  dogName: words('Dog name', 'שם הכלב'),
  dogBread: words('Breed', 'גזע'),
  dogAge: words('Age', 'גיל'),
  dogGender: words('Sex', 'מין'),
  select: words('Select…', 'בחירה…'),
  Male: words('Male', 'זכר'),
  Female: words('Female', 'נקבה'),
  NeuteredMale: words('Neutered male', 'זכר מסורס'),
  SpayedFemale: words('Spayed female', 'נקבה מעוקרת'),
  dogPhysicalDescription: words(
    'Appearance and markings',
    'תיאור חיצוני וסימנים מזהים',
  ),
  instructions: words('Care instructions', 'הנחיות לטיפול'),
  feeding: words(
    'Food, portions, schedule and treats',
    'מזון, כמויות, זמני האכלה ופינוקים',
  ),
  grooming: words('Grooming and bathing', 'טיפוח ורחצה'),
  care: words('Other care instructions', 'הנחיות טיפול נוספות'),
  dogAdded: words('Dog added', 'הכלב נוסף'),
  chooseDogs: words('Select dogs for this stay', 'בחרו כלבים לאירוח'),
  stayDates: words('Stay dates', 'תאריכי האירוח'),
  localTime: words(
    'All times are local to Israel.',
    'כל השעות לפי שעון ישראל.',
  ),
  startDate: words('Arrival date', 'תאריך כניסה'),
  endDate: words('Departure date', 'תאריך יציאה'),
  sHour: words('Arrival time', 'שעת כניסה'),
  eHour: words('Departure time', 'שעת יציאה'),
  notes: words('Notes for this stay', 'הערות לאירוח'),
  submit: words('Submit request', 'שליחת בקשה'),
  saveDraft: words('Save draft', 'שמירת טיוטה'),
  draftSaved: words('Draft saved', 'הטיוטה נשמרה'),
  sent: words('Request sent for approval', 'הבקשה נשלחה לאישור'),
  waiting: words(
    'The hotel will review your request. Check this page for updates.',
    'צוות הפנסיון יבדוק את הבקשה. עדכונים יופיעו בעמוד זה.',
  ),
  approvedMessage: words('Your stay is confirmed.', 'ההזמנה שלכם אושרה.'),
  details: words('Booking details', 'פרטי ההזמנה'),
  status: words('Status', 'סטטוס'),
  timeline: words('Booking history', 'היסטוריית ההזמנה'),
  draft: words('Draft', 'טיוטה'),
  send_for_confirmation: words('Pending approval', 'ממתינה לאישור'),
  confirmed: words('Approved', 'אושרה'),
  declined: words('Declined', 'נדחתה'),
  checked_in: words('Checked in', 'בפנסיון'),
  done: words('Checked out', 'הסתיימה'),
  canceled: words('Cancelled', 'בוטלה'),
  approve: words('Approve', 'אישור בקשה'),
  decline: words('Decline', 'דחיית בקשה'),
  checkIn: words('Check in', 'קליטת כלבים'),
  checkOut: words('Check out', 'רישום יציאה'),
  confirmAction: words('Confirm action', 'אישור הפעולה'),
  statusUpdated: words('Status updated', 'הסטטוס עודכן'),
  search: words(
    'Search by owner, dog or phone',
    'חיפוש לפי בעלים, כלב או טלפון',
  ),
  invalidDogDetails: words(
    'Enter your dog’s name, breed, age and sex.',
    'הזינו את שם הכלב, הגזע, הגיל והמין.',
  ),
  invalid: words(
    'Check the required fields and phone number.',
    'בדקו את שדות החובה ואת מספר הטלפון.',
  ),
  invalidDate: words(
    'Enter valid arrival and departure dates.',
    'הזינו תאריכי כניסה ויציאה תקינים.',
  ),
  invalidTime: words(
    'Choose a valid, unambiguous time in Israel.',
    'בחרו שעה תקינה וחד־משמעית לפי שעון ישראל.',
  ),
  reversedDates: words(
    'Departure must be on or after arrival.',
    'תאריך היציאה לא יכול להיות לפני תאריך הכניסה.',
  ),
  sameDayTimes: words(
    'For a same-day stay, enter both times with departure after arrival.',
    'לאירוח באותו יום יש להזין את שתי השעות. שעת היציאה חייבת להיות אחרי שעת הכניסה.',
  ),
  pastDate: words(
    'Choose today or a future arrival date.',
    'בחרו תאריך כניסה מהיום ואילך.',
  ),
  invalidDog: words(
    'Select at least one of your saved dogs.',
    'בחרו לפחות כלב אחד מהכלבים השמורים שלכם.',
  ),
  conflict: words(
    'This record has changed. Refresh to review the latest version.',
    'הרשומה השתנתה. רעננו כדי לבדוק את הגרסה העדכנית.',
  ),
  notFound: words('Record unavailable.', 'הרשומה אינה זמינה.'),
  unauthorized: words(
    'Your session expired. Sign in again.',
    'תוקף החיבור פג. היכנסו מחדש.',
  ),
  forbidden: words(
    'You do not have access to this page.',
    'אין לכם הרשאה לעמוד זה.',
  ),
  unavailable: words(
    'The service is unavailable. Please try again.',
    'השירות אינו זמין כרגע. נסו שוב.',
  ),
  invalidState: words(
    'This action is unavailable for the current status.',
    'הפעולה אינה זמינה בסטטוס הנוכחי.',
  ),
  method: words('Unsupported operation.', 'פעולה שאינה נתמכת.'),
} satisfies Record<IStatus | IErrorCode, IText> & Record<string, IText>;

export type IKey = keyof typeof catalog;
export type ITranslate = (key: IKey) => string;
export function detectLocale(
  saved: string | null,
  preferred: readonly string[],
): ILocale {
  if (saved === 'he' || saved === 'en') return saved;
  for (const language of preferred) {
    const code = language.toLowerCase().split('-')[0];
    if (code === 'he' || code === 'iw') return 'he';
    if (code === 'en') return 'en';
  }
  return 'he';
}
