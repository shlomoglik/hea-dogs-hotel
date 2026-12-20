import { useId, useState } from 'react';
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
import { DateCalendar } from '@mui/x-date-pickers/DateCalendar';
import { MultiSectionDigitalClock } from '@mui/x-date-pickers/MultiSectionDigitalClock';
import { heIL, enUS } from '@mui/x-date-pickers/locales';
import { useLanguage } from '@/lib/context/userContext';
import { hotelDay, hotelZone, displayDay } from '@/lib/boarding/dates';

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

export default function StayPicker({
  day,
  title,
  value,
  reference,
  allowPast = false,
  cancel,
  apply,
}: {
  day: boolean;
  title: string;
  value: string | null;
  reference?: string;
  allowPast?: boolean;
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
  const valid = selected && (!day || selected >= minDay);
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
            <bdi>{day ? displayDay(selected, lang, true) : selected}</bdi>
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
            <DateCalendar
              autoFocus
              reduceAnimations
              fixedWeekNumber={6}
              timezone={hotelZone}
              minDate={localDay(minDay)}
              maxDate={localDay('9999-12-31')}
              referenceDate={localDay(
                reference && reference >= minDay ? reference : today,
              )}
              views={allowPast ? ['year', 'month', 'day'] : ['day']}
              openTo='day'
              value={selected && selected >= minDay ? localDay(selected) : null}
              onChange={(next) =>
                setSelected(next?.format('YYYY-MM-DD') ?? null)
              }
            />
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
