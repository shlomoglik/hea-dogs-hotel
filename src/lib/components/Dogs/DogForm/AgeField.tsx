import { useId, useState } from 'react';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded';
import { z } from 'zod';
import {
  createDogAgeEvidence,
  dogAgeDeclarationSchema,
  dogAgeOn,
} from '@/lib/boarding/dogAge';
import { dogAgeLabel, dogAgeSource } from '@/lib/boarding/dogAgeDisplay';
import { hotelDay } from '@/lib/boarding/dates';
import type { IDog } from '@/lib/boarding/model';
import { useLanguage } from '@/lib/context/userContext';
import { ChoiceField } from '../../common/ChoiceField';
import { DateTimeField } from '../../common/StayField';
import { calendarDate } from '@/lib/boarding/formDates';
import { Field } from '../../common/Boarding';
import styles from './BreedField.module.css';

export type AgeDeclaration = z.output<typeof dogAgeDeclarationSchema>;
const modes = ['ageBirthDate', 'ageBirthMonth', 'ageEstimate'] as const;
type Mode = (typeof modes)[number];

export default function AgeField({
  dog,
  onSelect,
}: {
  dog?: IDog;
  onSelect: (declaration: AgeDeclaration) => void;
}) {
  const { lang, t } = useLanguage();
  const title = useId();
  const [picked, setPicked] = useState<AgeDeclaration>();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>('ageEstimate');
  const [date, setDate] = useState('');
  const [month, setMonth] = useState('');
  const [years, setYears] = useState('');
  const [months, setMonths] = useState('');
  const today = hotelDay();
  const current = dog ?? { dogAge: '', ageEvidence: undefined };
  const shown = picked
    ? { ...current, ageEvidence: createDogAgeEvidence(picked, today) }
    : current;
  const label = dogAgeLabel(shown, lang, today);
  const initialSource = dogAgeSource(current, lang);
  const draft =
    mode === 'ageBirthDate'
      ? { kind: 'birth-date', date: calendarDate(date) ?? date }
      : mode === 'ageBirthMonth'
        ? { kind: 'birth-month', month }
        : {
            kind: 'reported',
            years: years === '' && months === '' ? NaN : Number(years),
            months: Number(months),
          };
  const parsed = dogAgeDeclarationSchema.safeParse(draft);
  const preview = parsed.success
    ? createDogAgeEvidence(parsed.data, today)
    : null;
  function show() {
    const evidence = shown.ageEvidence;
    const resolved = dogAgeOn(shown, today);
    setMode(
      evidence?.kind === 'birth-date'
        ? 'ageBirthDate'
        : evidence?.kind === 'birth-month'
          ? 'ageBirthMonth'
          : 'ageEstimate',
    );
    setDate(evidence?.kind === 'birth-date' ? evidence.date : '');
    setMonth(evidence?.kind === 'birth-month' ? evidence.month : '');
    setYears(resolved.kind === 'reported' ? String(resolved.age.years) : '');
    setMonths(resolved.kind === 'reported' ? String(resolved.age.months) : '');
    setOpen(true);
  }

  return (
    <div className='field'>
      <span>
        {t('dogAge')} <span aria-hidden='true'>*</span>
      </span>
      {!picked && current.dogAge && (
        <input type='hidden' name='dogAge' value={current.dogAge} />
      )}
      <button
        type='button'
        className={styles.trigger}
        aria-label={t('dogAge') + ': ' + (label || t('chooseDogAge'))}
        aria-haspopup='dialog'
        aria-expanded={open}
        onClick={show}
      >
        <bdi>{label || t('chooseDogAge')}</bdi>
        <ExpandMoreRounded fontSize='small' />
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        aria-labelledby={title}
        dir={lang === 'he' ? 'rtl' : 'ltr'}
        fullWidth
        maxWidth='xs'
      >
        <DialogTitle id={title}>{t('chooseDogAge')}</DialogTitle>
        <DialogContent dividers className='stack small'>
          {initialSource && <p>{initialSource}</p>}
          <ChoiceField
            label='ageMode'
            name='ageMode'
            options={modes}
            value={mode}
            empty={null}
            onChange={(value) => setMode(value as Mode)}
          />
          {mode === 'ageBirthDate' && (
            <DateTimeField
              label='ageBirthDate'
              kind='date'
              allowPast
              autoFocus
              maxDate={today}
              value={date}
              onChange={setDate}
            />
          )}
          {mode === 'ageBirthMonth' && (
            <DateTimeField
              label='ageBirthMonth'
              kind='month'
              allowPast
              autoFocus
              maxDate={today}
              value={month}
              onChange={setMonth}
            />
          )}
          {mode === 'ageEstimate' && (
            <>
              <div className='fields'>
                <Field
                  label='ageYears'
                  type='number'
                  autoFocus
                  min={0}
                  step={1}
                  value={years}
                  onChange={(event) => setYears(event.target.value)}
                />
                <Field
                  label='ageMonths'
                  type='number'
                  min={0}
                  max={11}
                  step={1}
                  value={months}
                  onChange={(event) => setMonths(event.target.value)}
                />
              </div>
              <p>{t('ageServerDate')}</p>
            </>
          )}
          <p aria-live='polite'>
            {preview
              ? dogAgeLabel({ dogAge: '', ageEvidence: preview }, lang, today)
              : date || month || years || months
                ? t('ageInvalid')
                : ''}
          </p>
        </DialogContent>
        <DialogActions>
          <Button type='button' onClick={() => setOpen(false)}>
            {t('cancel')}
          </Button>
          <Button
            type='button'
            variant='contained'
            disabled={!preview}
            onClick={() => {
              if (!parsed.success || !preview) return;
              setPicked(parsed.data);
              onSelect(parsed.data);
              setOpen(false);
            }}
          >
            {t('applyChoice')}
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
}
