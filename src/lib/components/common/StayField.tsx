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
import HandoffPicker from './HandoffPicker';
import type { HandoffSlot } from '@/lib/boarding/nextHandoff';
import type { Handoff } from '@/lib/boarding/handoffAvailability';

const actions = {
  startDate: 'pickArrivalDate',
  endDate: 'pickDepartureDate',
  sHour: 'pickArrivalTime',
  eHour: 'pickDepartureTime',
} as const;

type IStayField = {
  required?: boolean;
  label: keyof IStay;
  value: string;
  onChange: (value: string) => void;
  reference?: string;
  error?: IKey;
  handoff?: Handoff;
  forDate?: string;
  forTime?: string;
  opposite?: { date: string; time: string; apply: (slot: HandoffSlot) => void };
};

export function DateTimeField({
  label,
  kind,
  title,
  name = label,
  value,
  onChange,
  reference,
  error,
  required,
  allowPast = false,
  maxDate,
  autoFocus,
  disabled,
  compactTime = false,
  invalid,
  describedBy,
  handoff,
  forDate,
  forTime,
  opposite,
}: {
  label: IKey;
  kind: 'date' | 'month' | 'time';
  title?: IKey;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  reference?: string;
  error?: IKey;
  required?: boolean;
  allowPast?: boolean;
  maxDate?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  compactTime?: boolean;
  invalid?: boolean;
  describedBy?: string;
  handoff?: Handoff;
  forDate?: string;
  forTime?: string;
  opposite?: { date: string; time: string; apply: (slot: HandoffSlot) => void };
}) {
  const { lang, t } = useLanguage();
  const id = useId();
  const errorId = error ? id + '-error' : undefined;
  const month = kind === 'month';
  const day = kind !== 'time';
  const normalized = compactTime
    ? value.replace(/^(\d{2})(\d{2})$/, '$1:$2')
    : value;
  const canonical = day
    ? month
      ? /^\d{4}-\d{2}$/.test(value) && calendarDate(value + '-01')
        ? value
        : null
      : calendarDate(value)
    : compactTime && !/^\d{2}:\d{2}$/.test(normalized)
      ? null
      : clockTime(normalized);
  const [open, setOpen] = useState(false);
  const pickerTitle =
    t(title ?? (month ? 'pickBirthMonth' : day ? 'pickDate' : 'pickTime')) +
    (title ? '' : ' · ' + t(label));
  const pickerProps = {
    day,
    monthOnly: month,
    maxDate,
    title: pickerTitle,
    allowPast,
    value: canonical,
    reference,
    cancel: () => setOpen(false),
    apply: (next: string) => {
      onChange(next);
      setOpen(false);
    },
  };
  return (
    <div className='field stayField'>
      <label htmlFor={id}>
        {t(label)}
        {required ? ' *' : ''}
      </label>
      <div className='stayEditor'>
        <input
          id={id}
          name={name}
          dir='ltr'
          autoComplete='off'
          autoFocus={autoFocus}
          type='text'
          value={value}
          required={required}
          disabled={disabled}
          inputMode={compactTime ? 'numeric' : undefined}
          maxLength={compactTime ? 5 : undefined}
          aria-invalid={!!errorId || !!invalid || (!!value && !canonical)}
          aria-describedby={
            describedBy ?? [errorId, id + '-format'].filter(Boolean).join(' ')
          }
          aria-keyshortcuts='Alt+ArrowDown'
          placeholder={t(
            month
              ? 'birthMonthFormat'
              : day
                ? 'dayPlaceholder'
                : 'timePlaceholder',
          )}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' && e.altKey) {
              e.preventDefault();
              setOpen(true);
            }
          }}
          onChange={(e) => onChange(e.target.value)}
          onBlur={compactTime ? () => onChange(normalized) : undefined}
        />
        {canonical && (
          <span className='formattedStay' aria-hidden='true'>
            <bdi>
              {day && !month
                ? displayDay(canonical, lang, !allowPast)
                : canonical}
            </bdi>
          </span>
        )}
        <IconButton
          type='button'
          aria-haspopup='dialog'
          aria-expanded={open}
          aria-label={pickerTitle}
          disabled={disabled}
          onClick={() => setOpen(true)}
        >
          {day ? <CalendarMonthRounded /> : <ScheduleRounded />}
        </IconButton>
      </div>
      <span className='stayHint' id={id + '-format'}>
        {t(month ? 'birthMonthFormat' : day ? 'dayFormat' : 'timeFormat')}
      </span>
      {error && (
        <div id={errorId}>
          <Problem code={error} />
        </div>
      )}
      {open &&
        (handoff && (day || forDate) ? (
          <HandoffPicker
            {...pickerProps}
            handoff={handoff}
            forDate={forDate}
            forTime={forTime}
            opposite={
              opposite && {
                ...opposite,
                apply: (slot) => {
                  opposite.apply(slot);
                  setOpen(false);
                },
              }
            }
          />
        ) : (
          <StayPicker {...pickerProps} chooseDateFirst={!!handoff} />
        ))}
    </div>
  );
}

export function StayField(props: IStayField) {
  const day = props.label === 'startDate' || props.label === 'endDate';
  return (
    <DateTimeField
      {...props}
      kind={day ? 'date' : 'time'}
      title={actions[props.label]}
      required={day || props.required}
    />
  );
}
