import { useId, useRef, useState, type FormEvent } from 'react';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import AddRounded from '@mui/icons-material/AddRounded';
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import { useUserContext } from '@/lib/context/userContext';
import { api } from '@/lib/boarding/client';
import type { IKey } from '@/lib/boarding/catalog';
import { displayDay } from '@/lib/boarding/dates';
import {
  handoffs,
  hoursIssue,
  isWeekday,
  windowKinds,
  type IHours,
  type IWindow,
} from '@/lib/boarding/hours';
import { Field, LanguageButton, Problem, useAction } from '../common/Boarding';
import styles from './Hours.module.css';

function Options<K extends IKey>({
  label,
  value,
  choices,
  change,
}: {
  label: IKey;
  value: K;
  choices: readonly K[];
  change: (value: K) => void;
}) {
  const { t } = useUserContext();
  const name = useId();
  return (
    <fieldset className={styles.options}>
      <legend>{t(label)}</legend>
      <div>
        {choices.map((key) => (
          <label key={key}>
            <input
              type='radio'
              name={name}
              value={key}
              checked={key === value}
              onChange={() => change(key)}
            />
            <span>{t(key)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

type IMode = 'hoursOpen' | 'hoursClosed' | 'clearHours' | 'inheritWeek';
const blank: IWindow = { start: '', end: '', handoff: 'both', kind: 'regular' };
const time = (value: string) => value.replace(/^(\d{2})(\d{2})$/, '$1:$2');

export function HoursEditor({
  rule,
  onClose,
  onReload,
  onSaved,
}: {
  rule: IHours;
  onClose: () => void;
  onReload: (next: IHours) => void;
  onSaved: (saved: IHours) => Promise<void>;
}) {
  const { t, lang, user } = useUserContext();
  const weekly = isWeekday(rule.day);
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const action = useAction();
  const [mode, setMode] = useState<IMode>(
    rule.windows?.length === 0 ? 'hoursClosed' : 'hoursOpen',
  );
  const modes: IMode[] = ['hoursOpen', 'hoursClosed'];
  if (rule.windows !== null) modes.push(weekly ? 'clearHours' : 'inheritWeek');
  const [rows, setRows] = useState(() =>
    (rule.windows?.length ? rule.windows : [blank]).map((slot, key) => ({
      key,
      slot,
    })),
  );
  const nextKey = useRef(rows.length);
  const [validate, setValidate] = useState(false);
  function update(index: number, change: Partial<IWindow>) {
    setRows((current) =>
      current.map((row, i) =>
        i === index ? { ...row, slot: { ...row.slot, ...change } } : row,
      ),
    );
  }
  function focus(name: string) {
    requestAnimationFrame(() => {
      const input = form.current?.elements.namedItem(name);
      if (input instanceof HTMLInputElement) input.focus();
    });
  }
  const windows =
    mode === 'hoursOpen'
      ? rows.map(({ slot }) => ({
          ...slot,
          start: time(slot.start),
          end: time(slot.end),
        }))
      : mode === 'hoursClosed'
        ? []
        : null;
  const issue = windows ? hoursIssue(rule.day, windows) : undefined;
  function submit(event: FormEvent) {
    event.preventDefault();
    if (issue) {
      setValidate(true);
      focus(issue.field + issue.index);
      return;
    }
    void action.run(async () => {
      const saved = await api<IHours>(user, 'admin/hours/update', 'PATCH', {
        ...rule,
        windows,
      });
      await onSaved(saved);
    });
  }
  function reload() {
    void action.run(async () => {
      const latest = await api<IHours[]>(user, 'admin/hours');
      const next = latest.find((r) => r.day === rule.day);
      if (next) onReload(next);
      else onClose();
    });
  }
  return (
    <Dialog
      open
      fullWidth
      maxWidth='sm'
      aria-labelledby={id + '-title'}
      onClose={(_, reason) => {
        if (!action.busy && reason === 'escapeKeyDown') onClose();
      }}
      slotProps={{
        paper: {
          lang,
          dir: lang === 'he' ? 'rtl' : 'ltr',
          className: styles.dialog,
        },
      }}
    >
      <DialogTitle component='div' id={id + '-header'} className={styles.title}>
        <div>
          <span className={styles.source}>
            {t(weekly ? 'weeklyHours' : 'fromException')}
          </span>
          <h2 id={id + '-title'}>
            {isWeekday(rule.day)
              ? t(rule.day)
              : displayDay(rule.day, lang, true)}
          </h2>
        </div>
        <LanguageButton />
      </DialogTitle>
      <DialogContent dividers className={styles.content}>
        <form id={id} noValidate ref={form} onSubmit={submit}>
          <fieldset className={styles.body} disabled={action.busy}>
            <Options
              label='dayMode'
              choices={modes}
              value={mode}
              change={setMode}
            />
            {mode === 'hoursOpen' && (
              <>
                <p className={styles.clock}>{t('hoursClock')}</p>
                {rows.map(({ key, slot }, index) => (
                  <fieldset key={key} className={styles.block}>
                    <legend>
                      {t('hoursWindow')} {index + 1}
                    </legend>
                    <div className={styles.times}>
                      {(['start', 'end'] as const).map((field) => {
                        const invalid =
                          validate &&
                          issue?.index === index &&
                          issue.field === field;
                        return (
                          <Field
                            key={field}
                            label={
                              field === 'start' ? 'hoursStart' : 'hoursEnd'
                            }
                            name={field + index}
                            required
                            dir='ltr'
                            type='text'
                            inputMode='numeric'
                            autoComplete='off'
                            placeholder='HH:mm'
                            maxLength={5}
                            value={slot[field]}
                            aria-invalid={invalid}
                            aria-describedby={
                              invalid ? id + '-error' : undefined
                            }
                            onChange={(event) =>
                              update(index, { [field]: event.target.value })
                            }
                            onBlur={(event) =>
                              update(index, {
                                [field]: time(event.target.value),
                              })
                            }
                          />
                        );
                      })}
                    </div>
                    {validate && issue?.index === index && (
                      <p
                        id={id + '-error'}
                        className={styles.error}
                        role='alert'
                      >
                        {t(issue.message)}
                      </p>
                    )}
                    <Options
                      label='hoursPurpose'
                      choices={handoffs}
                      value={slot.handoff}
                      change={(handoff) => update(index, { handoff })}
                    />
                    <Options
                      label='hoursAccess'
                      choices={windowKinds}
                      value={slot.kind}
                      change={(kind) => update(index, { kind })}
                    />
                    {rows.length > 1 && (
                      <Button
                        type='button'
                        color='error'
                        aria-label={t('removeWindow') + ' ' + (index + 1)}
                        onClick={() => {
                          setRows(rows.filter((row) => row.key !== key));
                          focus('start' + Math.min(index, rows.length - 2));
                        }}
                      >
                        <DeleteOutlineRounded fontSize='small' />
                        {t('removeWindow')}
                      </Button>
                    )}
                  </fieldset>
                ))}
                <Button
                  variant='outlined'
                  type='button'
                  onClick={() => {
                    setRows([...rows, { slot: blank, key: nextKey.current++ }]);
                    focus('start' + rows.length);
                  }}
                >
                  <AddRounded fontSize='small' />
                  {t('addWindow')}
                </Button>
              </>
            )}
          </fieldset>
        </form>
      </DialogContent>
      {action.error && (
        <div className={styles.failure}>
          <Problem code={action.error} />
          {action.error === 'conflict' && (
            <Button onClick={reload}>{t('reloadHours')}</Button>
          )}
        </div>
      )}
      <DialogActions disableSpacing className={styles.actions}>
        <Button disabled={action.busy} onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button
          variant='contained'
          loading={action.busy}
          form={id}
          type='submit'
        >
          {t('save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
