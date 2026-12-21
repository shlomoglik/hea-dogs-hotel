import {
  createContext,
  useContext,
  useId,
  useState,
  type ReactNode,
} from 'react';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import 'dayjs/locale/he';
import 'dayjs/locale/en-gb';
import RtlProvider from '@mui/system/RtlProvider';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { PickerDay, type PickerDayProps } from '@mui/x-date-pickers/PickerDay';
import { DateCalendar } from '@mui/x-date-pickers/DateCalendar';
import { MultiSectionDigitalClock } from '@mui/x-date-pickers/MultiSectionDigitalClock';
import { heIL, enUS } from '@mui/x-date-pickers/locales';
import { useLanguage } from '@/lib/context/userContext';
import {
  hotelDay,
  hotelZone,
  displayDay,
  localInstant,
} from '@/lib/boarding/dates';
import {
  handoffTime,
  unavailable,
  type HandoffDay,
  type HandoffMonth,
} from '@/lib/boarding/handoffAvailability';
import { handoffText } from '@/lib/boarding/handoffCopy';

dayjs.extend(utc);
dayjs.extend(timezone);

const localDay = (day: string) => dayjs.tz(day, hotelZone);
// Model the clock as a civil value. Only the shared stay validator resolves the
// selected time on the actual Israeli date (including gaps and repeated times).
const clock = (hour: string) => dayjs.utc('2000-01-01T' + hour + ':00Z');

// MUI centers columns when the value changes. Rotating a phone can shrink
// them without a value change. Keep keyboard focus ahead of the saved choice.
function keepClockInView(root: HTMLDivElement | null) {
  if (!root) return;
  const observer = new ResizeObserver(() => {
    for (const list of root.querySelectorAll<HTMLElement>('[role="listbox"]')) {
      const active =
        list.querySelector<HTMLElement>('[role="option"]:focus') ??
        list.querySelector<HTMLElement>('[aria-selected="true"]');
      if (active)
        list.scrollTo({
          top: active.offsetTop - (list.clientHeight - active.offsetHeight) / 2,
          behavior: 'instant',
        });
    }
  });
  observer.observe(root);
  return () => observer.disconnect();
}

function invalidLocalClock(date?: string, time?: string | null) {
  if (!date || !time) return false;
  try {
    localInstant(date, time);
    return false;
  } catch {
    return true;
  }
}

type Availability = {
  dates?: HandoffMonth;
  loading: boolean;
  failed: boolean;
  forDate?: string;
  onMonthChange: (month: string) => void;
};

const CalendarAvailability = createContext<HandoffMonth | undefined>(undefined);

function HandoffCalendarDay(props: PickerDayProps) {
  const dates = useContext(CalendarAvailability);
  const { lang } = useLanguage();
  const date = props.day.format('YYYY-MM-DD');
  const kind = dates?.[date]?.kind;
  if (!unavailable(kind)) return <PickerDay {...props} />;
  const label = displayDay(date, lang, true) + ' · ' + handoffText(lang, kind);
  return (
    <PickerDay
      {...props}
      aria-label={label}
      title={label}
      sx={{ textDecoration: 'line-through' }}
    />
  );
}

function HoursPreview({
  day,
  time,
  availability,
}: {
  day?: HandoffDay;
  time?: string;
  availability: Availability;
}) {
  const { lang, t } = useLanguage();
  if (availability.failed) return <p>{handoffText(lang, 'failed')}</p>;
  if (availability.loading) return <p>{handoffText(lang, 'loading')}</p>;
  if (!day) return null;
  if (day.kind !== 'windows') return <p>{handoffText(lang, day.kind)}</p>;
  const classification = time ? handoffTime(day, time) : undefined;
  return (
    <>
      <ul className='stack small'>
        {day.windows.map(({ start, end, kind }) => (
          <li key={start}>
            <bdi>
              {start}–{end}
            </bdi>{' '}
            · {t(kind)}
          </li>
        ))}
      </ul>
      {classification === 'outside-hours' && (
        <p>{handoffText(lang, 'outside-time')}</p>
      )}
      {classification === 'boundary-needs-policy' && (
        <p>{handoffText(lang, classification)}</p>
      )}
    </>
  );
}

export default function StayPicker({
  day,
  title,
  value,
  reference,
  allowPast = false,
  monthOnly = false,
  maxDate = '9999-12-31',
  availability,
  chooseDateFirst,
  suggestion,
  cancel,
  apply,
}: {
  day: boolean;
  title: string;
  value: string | null;
  reference?: string;
  allowPast?: boolean;
  monthOnly?: boolean;
  maxDate?: string;
  availability?: Availability;
  chooseDateFirst?: boolean;
  suggestion?: (selected: string | null) => ReactNode;
  cancel: () => void;
  apply: (next: string) => void;
}) {
  const { lang, t } = useLanguage();
  const titleId = useId();
  const [selected, setSelected] = useState(value);
  const today = hotelDay();
  const he = lang === 'he';
  const language = (he ? heIL : enUS).components.MuiLocalizationProvider
    .defaultProps.localeText;
  const minDay = allowPast ? '0001-01-01' : today;
  const selectedDay = monthOnly && selected ? selected + '-01' : selected;
  const activeDate = day ? selected : availability?.forDate;
  const schedule = activeDate ? availability?.dates?.[activeDate] : undefined;
  const classification =
    schedule && handoffTime(schedule, day ? '' : (selected ?? ''));
  const invalidClock = invalidLocalClock(availability?.forDate, selected);
  const valid =
    selected &&
    (!day ||
      (!!selectedDay && selectedDay >= minDay && selectedDay <= maxDate)) &&
    !unavailable(classification) &&
    !invalidClock;
  return (
    <Dialog
      open
      onClose={cancel}
      aria-labelledby={titleId}
      className='stayPicker'
      dir={he ? 'rtl' : 'ltr'}
      lang={lang}
      disableScrollLock
    >
      <DialogTitle id={titleId}>{title}</DialogTitle>
      <DialogContent>
        <div className='pickerSelection' aria-live='polite'>
          {selected ? (
            <bdi>
              {day && !monthOnly
                ? displayDay(selected, lang, !allowPast)
                : selected}
            </bdi>
          ) : (
            t('select')
          )}
        </div>
        <LocalizationProvider
          dateAdapter={AdapterDayjs}
          adapterLocale={he ? 'he' : 'en-gb'}
          localeText={language}
        >
          {day ? (
            <CalendarAvailability.Provider value={availability?.dates}>
              <DateCalendar
                autoFocus
                reduceAnimations
                fixedWeekNumber={6}
                timezone={hotelZone}
                minDate={localDay(minDay)}
                maxDate={localDay(maxDate)}
                referenceDate={localDay(
                  reference && reference >= minDay ? reference : today,
                )}
                views={
                  monthOnly
                    ? ['year', 'month']
                    : allowPast
                      ? ['year', 'month', 'day']
                      : ['day']
                }
                openTo={monthOnly ? 'month' : 'day'}
                slots={availability ? { day: HandoffCalendarDay } : undefined}
                shouldDisableDate={
                  availability?.dates
                    ? (date) =>
                        unavailable(
                          availability.dates?.[date.format('YYYY-MM-DD')]?.kind,
                        )
                    : undefined
                }
                onMonthChange={
                  availability
                    ? (date) =>
                        availability.onMonthChange(date.format('YYYY-MM'))
                    : undefined
                }
                value={
                  selectedDay && selectedDay >= minDay && selectedDay <= maxDate
                    ? localDay(selectedDay)
                    : null
                }
                onChange={(next) =>
                  setSelected(
                    next?.format(monthOnly ? 'YYYY-MM' : 'YYYY-MM-DD') ?? null,
                  )
                }
              />
            </CalendarAvailability.Provider>
          ) : (
            <div ref={keepClockInView} dir='ltr' className='clockChoices'>
              <div className='clockLabels' aria-hidden='true'>
                <span>{t('pickerHour')}</span>
                <span>{t('pickerMinute')}</span>
              </div>
              {/* A numeric HH:mm pair keeps the same order as the preview.
                  MUI otherwise reverses the columns again in a Hebrew theme. */}
              <RtlProvider value={false}>
                <MultiSectionDigitalClock
                  autoFocus
                  ampm={false}
                  timezone='UTC'
                  referenceDate={clock('00:00')}
                  value={selected ? clock(selected) : null}
                  timeSteps={{ hours: 1, minutes: 1 }}
                  onChange={(next) =>
                    setSelected(next?.format('HH:mm') ?? null)
                  }
                />
              </RtlProvider>
            </div>
          )}
        </LocalizationProvider>
        {day &&
          availability?.dates &&
          Object.values(availability.dates).some(({ kind }) =>
            unavailable(kind),
          ) && <p>{handoffText(lang, 'legend')}</p>}
        {availability && (
          <div aria-live='polite'>
            <HoursPreview
              day={schedule}
              time={day || invalidClock ? undefined : (selected ?? undefined)}
              availability={availability}
            />
            {invalidClock && <p>{t('invalidTime')}</p>}
          </div>
        )}
        {chooseDateFirst && <p>{handoffText(lang, 'choose-day')}</p>}
        {suggestion?.(selected)}
      </DialogContent>
      <DialogActions>
        <Button type='button' className='clearChoice' onClick={() => apply('')}>
          {t('clearChoice')}
        </Button>
        <Button type='button' onClick={cancel}>
          {t('cancel')}
        </Button>
        <Button
          type='button'
          variant='contained'
          disabled={!valid}
          onClick={() => selected && apply(selected)}
        >
          {t('applyChoice')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
