import { useId, useState } from 'react';
import IconButton from '@mui/material/IconButton';
import CalendarMonthRounded from '@mui/icons-material/CalendarMonthRounded';
import ScheduleRounded from '@mui/icons-material/ScheduleRounded';
import { useLanguage } from '@/lib/context/userContext';
import { displayDay, type IStay } from '@/lib/boarding/dates';
import { calendarDate, clockTime } from '@/lib/boarding/formDates';
import type { IKey } from '@/lib/boarding/catalog';
import { Problem } from './Boarding';
import StayPicker from './StayPicker';

const actions = {
  startDate: 'pickArrivalDate',
  endDate: 'pickDepartureDate',
  sHour: 'pickArrivalTime',
  eHour: 'pickDepartureTime',
} as const;

export function StayField({
  label,
  value,
  onChange,
  reference,
  error,
}: {
  label: keyof IStay;
  value: string;
  onChange: (value: string) => void;
  reference?: string;
  error?: IKey;
}) {
  const { lang, t } = useLanguage();
  const id = useId();
  const errorId = error ? id + '-error' : undefined;
  const day = label === 'startDate' || label === 'endDate';
  const canonical = day ? calendarDate(value) : clockTime(value);
  const [open, setOpen] = useState(false);
  const title = t(actions[label]);
  return (
    <div className='field stayField'>
      <label htmlFor={id}>
        {t(label)}
        {day ? ' *' : ''}
      </label>
      <div className='stayEditor'>
        <input
          id={id}
          name={label}
          dir='ltr'
          autoComplete='off'
          type='text'
          value={value}
          required={day}
          aria-invalid={!!errorId || (!!value && !canonical)}
          aria-describedby={
            errorId ? errorId + ' ' + id + '-format' : id + '-format'
          }
          aria-keyshortcuts='Alt+ArrowDown'
          placeholder={t(day ? 'dayPlaceholder' : 'timePlaceholder')}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' && e.altKey) {
              e.preventDefault();
              setOpen(true);
            }
          }}
          onChange={(e) => onChange(e.target.value)}
        />
        {canonical && (
          <span className='formattedStay' aria-hidden='true'>
            <bdi>{day ? displayDay(canonical, lang, true) : canonical}</bdi>
          </span>
        )}
        <IconButton
          type='button'
          aria-haspopup='dialog'
          aria-expanded={open}
          aria-label={title}
          onClick={() => setOpen(true)}
        >
          {day ? <CalendarMonthRounded /> : <ScheduleRounded />}
        </IconButton>
      </div>
      <span className='stayHint' id={id + '-format'}>
        {t(day ? 'dayFormat' : 'timeFormat')}
      </span>
      {error && (
        <div id={errorId}>
          <Problem code={error} />
        </div>
      )}
      {open && (
        <StayPicker
          day={day}
          title={title}
          value={canonical}
          reference={reference}
          cancel={() => setOpen(false)}
          apply={(next) => {
            onChange(next);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}
