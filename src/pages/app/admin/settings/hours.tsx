import { DateTimeField } from '@/lib/components/common/StayField';
import { calendarDate } from '@/lib/boarding/formDates';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Button from '@mui/material/Button';
import AccessTimeRounded from '@mui/icons-material/AccessTimeRounded';
import EditOutlined from '@mui/icons-material/EditOutlined';
import { useUserContext } from '@/lib/context/userContext';
import { useResource } from '@/lib/boarding/client';
import { daySchema } from '@/lib/boarding/calendar';
import { displayDay, hotelZone } from '@/lib/boarding/dates';
import {
  hoursForDate,
  isWeekday,
  weekdays,
  type IHours,
} from '@/lib/boarding/hours';
import {
  Heading,
  Panel,
  Loaded,
  Problem,
} from '@/lib/components/common/Boarding';
import { HoursEditor } from '@/lib/components/Hours/HoursEditor';
import styles from '@/lib/components/Hours/Hours.module.css';

function Windows({ windows }: Pick<IHours, 'windows'>) {
  const { t } = useUserContext();
  if (!windows) return <span className={styles.unset}>{t('notSet')}</span>;
  if (!windows.length)
    return <span className={styles.closed}>{t('hoursClosed')}</span>;
  return (
    <div className={styles.windows}>
      {windows.map(({ start, end, kind, handoff }) => (
        <div className={styles.slot} key={start + handoff}>
          <bdi dir='ltr'>
            {start}–{end}
          </bdi>
          <span>{t(handoff)}</span>
          <span
            className={
              kind === 'appointment' ? styles.appointment : styles.regular
            }
          >
            {t(kind)}
          </span>
        </div>
      ))}
    </div>
  );
}

function DayRow({ rule, edit }: { rule: IHours; edit: (day: IHours) => void }) {
  const { t, lang } = useUserContext();
  const label = isWeekday(rule.day)
    ? t(rule.day)
    : displayDay(rule.day, lang, true);
  return (
    <li className={styles.row}>
      <div>
        <h3>{label}</h3>
        <Windows windows={rule.windows} />
      </div>
      <button
        type='button'
        className='iconButton'
        aria-label={t('edit') + ' ' + label}
        onClick={() => edit(rule)}
      >
        <EditOutlined fontSize='small' />
      </button>
    </li>
  );
}

function ruleFor(rules: IHours[], day: string): IHours {
  return (
    rules.find((r) => r.day === day) ?? { day, windows: null, revision: 0 }
  );
}

export default function OpeningHours() {
  const { user, t, lang, today, notify } = useUserContext();
  const resource = useResource<IHours[]>(user, 'admin/hours');
  const [dateText, setDate] = useState(today);
  const date = calendarDate(dateText) ?? '';
  const exceptionButton = useRef<HTMLButtonElement>(null);
  const restoreExceptionFocus = useRef(false);
  const valid = daySchema.safeParse(date).success;
  // A refresh on window focus must never advance an open editor's revision.
  const [editor, setEditor] = useState<IHours>();
  useEffect(() => {
    if (editor || !restoreExceptionFocus.current) return;
    restoreExceptionFocus.current = false;
    exceptionButton.current?.focus();
  }, [editor]);
  return (
    <>
      <Link href='/app/admin/settings'>{t('settings')}</Link>
      <Heading title='openingHours' subtitle={t('hoursZone')}>
        <span className={styles.zone}>
          <AccessTimeRounded fontSize='small' />
          <bdi dir='ltr'>{hotelZone}</bdi>
        </span>
      </Heading>
      <p className={styles.scope}>{t('hoursScope')}</p>
      <Loaded resource={resource}>
        {(rules) => {
          const preview = valid ? hoursForDate(rules, date) : undefined;
          const exceptions = rules
            .filter((r) => !isWeekday(r.day) && r.windows !== null)
            .sort((a, b) => a.day.localeCompare(b.day));
          return (
            <div className={styles.columns}>
              <Panel title='weeklyHours'>
                <ul className={styles.list}>
                  {weekdays.map((day) => (
                    <DayRow
                      key={day}
                      rule={ruleFor(rules, day)}
                      edit={setEditor}
                    />
                  ))}
                </ul>
              </Panel>
              <Panel title='hoursExceptions'>
                <div className='stack small'>
                  <p>{t('exceptionHelp')}</p>
                  <DateTimeField
                    label='hoursDate'
                    kind='date'
                    allowPast
                    value={dateText}
                    onChange={setDate}
                    invalid={!valid}
                    describedBy={valid ? undefined : 'invalid-date'}
                  />
                  {preview ? (
                    <div className={styles.preview}>
                      <div aria-live='polite'>
                        <span className={styles.source}>
                          {t(preview.exception ? 'fromException' : 'fromWeek')}
                        </span>
                        <h3>{displayDay(date, lang, true)}</h3>
                        <Windows windows={preview.windows} />
                        <Problem code={preview.issue?.message} />
                      </div>
                      <Button
                        ref={exceptionButton}
                        variant='outlined'
                        onClick={() => setEditor(ruleFor(rules, date))}
                      >
                        {t(
                          preview.exception ? 'editException' : 'addException',
                        )}
                      </Button>
                    </div>
                  ) : (
                    <p id='invalid-date' role='alert'>
                      {t('hoursInvalidDate')}
                    </p>
                  )}
                  {exceptions.length > 0 && (
                    <>
                      <h3 className={styles.saved}>{t('savedExceptions')}</h3>
                      <ul className={styles.list}>
                        {exceptions.map((rule) => (
                          <DayRow key={rule.day} rule={rule} edit={setEditor} />
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              </Panel>
            </div>
          );
        }}
      </Loaded>
      {editor && (
        <HoursEditor
          key={editor.day + '/' + editor.revision}
          rule={editor}
          onClose={() => {
            setEditor(undefined);
            // A conflict can be resolved inside the editor without a tab refocus.
            void resource.refresh();
          }}
          onReload={setEditor}
          onSaved={async (saved) => {
            const exception = !isWeekday(saved.day);
            if (exception) setDate(saved.day);
            await resource.refresh();
            // The saved exception's edit button disappears with its row.
            // Return focus after React unmounts the dialog and its focus trap.
            restoreExceptionFocus.current = exception && saved.windows === null;
            setEditor(undefined);
            notify('saved');
          }}
        />
      )}
    </>
  );
}
