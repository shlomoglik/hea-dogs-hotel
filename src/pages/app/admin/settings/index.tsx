import { ManagerNotificationPreference } from '@/lib/components/ManagerNotificationPreference/ManagerNotificationPreference';
import { demoProject } from '@/lib/firebase/target';
import { DateTimeField } from '@/lib/components/common/StayField';
import { calendarDate } from '@/lib/boarding/formDates';
import { ChoiceField } from '@/lib/components/common/ChoiceField';
import { AgreementSettings } from '@/lib/components/Agreements/Agreements';
import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import Button from '@mui/material/Button';
import Box from '@mui/material/Box';
import AccessTimeRounded from '@mui/icons-material/AccessTimeRounded';
import { useUserContext } from '@/lib/context/userContext';
import { useResource, api } from '@/lib/boarding/client';
import { restrictionModes, type IRestriction } from '@/lib/boarding/calendar';
import { hotelDay, displayDay } from '@/lib/boarding/dates';
import {
  Heading,
  Panel,
  Loaded,
  Notes,
  FormActions,
  useAction,
  Detail,
} from '@/lib/components/common/Boarding';

function RuleForm({
  day,
  previous,
  refresh,
}: {
  day: string;
  previous?: IRestriction;
  refresh: () => Promise<void>;
}) {
  const { t, user, notify } = useUserContext();
  const action = useAction();
  const saved = previous;
  const active = !!saved && saved.mode !== 'clear';
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget));
    void action.run(async () => {
      const update = {
        day,
        revision: saved?.revision ?? 0,
        mode: form.mode as IRestriction['mode'],
        reason: form.mode === 'clear' ? '' : String(form.reason),
      };
      await api(user, 'admin/restrictions/update', 'PATCH', update);

      await refresh();
      notify('saved');
    });
  }
  return (
    <form className='stack' noValidate onSubmit={submit}>
      <ChoiceField
        label='restriction'
        name='mode'
        empty={null}
        defaultValue={active ? saved.mode : 'review'}
        options={active ? [...restrictionModes, 'clear'] : restrictionModes}
      />
      <Notes
        label='reason'
        name='reason'
        defaultValue={saved?.reason}
        maxLength={500}
      />
      <FormActions error={action.error} busy={action.busy}>
        <Button
          type='submit'
          variant='contained'
          disabled={action.busy || !day}
        >
          {t('updateRule')}
        </Button>
        {action.error === 'conflict' && (
          <Button onClick={() => window.location.reload()}>
            {t('refresh')}
          </Button>
        )}
      </FormActions>
    </form>
  );
}

function Restrictions() {
  const { user, t, lang } = useUserContext();
  const resource = useResource<IRestriction[]>(user, 'admin/restrictions');
  const [dayText, setDay] = useState(() => hotelDay());
  const day = calendarDate(dayText) ?? '';
  return (
    <Loaded resource={resource}>
      {(rules) => {
        const active = rules.filter((r) => r.mode !== 'clear');
        const previous = rules.find((r) => r.day === day);
        return (
          <div className='stack'>
            <Panel title='restrictions'>
              <div className='stack small'>
                <p>{t('restrictionHelp')}</p>
                <DateTimeField
                  kind='date'
                  label='day'
                  allowPast
                  value={dayText}
                  onChange={setDay}
                />
                <RuleForm
                  key={day + '/' + (previous?.revision ?? 0)}
                  day={day}
                  previous={previous}
                  refresh={resource.refresh}
                />
              </div>
            </Panel>
            <Panel title='calendar'>
              {active.length ? (
                active.map((rule) => (
                  <div key={rule.day} className='spread event'>
                    <div>
                      <b>
                        {displayDay(rule.day, lang)} · {t(rule.mode)}
                      </b>
                      <p dir='auto'>{rule.reason}</p>
                    </div>
                    <Button onClick={() => setDay(rule.day)}>
                      {t('edit')}
                    </Button>
                  </div>
                ))
              ) : (
                <p>{t('noRestrictions')}</p>
              )}
              <dl>
                <Detail label='capacity'>{t('notSet')}</Detail>
              </dl>
            </Panel>
          </div>
        );
      }}
    </Loaded>
  );
}

export default function Settings() {
  const { role, capabilities: c, t } = useUserContext();
  return (
    <div className='narrow stack'>
      {c.includes('deskRead') && (
        <Link href='/app/admin'>{t('returnToDesk')}</Link>
      )}
      <Heading title='settings' subtitle={t('israel')} />
      <div className='actions'>
        {role === 'admin' && (
          <Button
            component={Link}
            href='/app/admin/settings/access'
            variant='contained'
          >
            {t('userAccess')}
          </Button>
        )}
        {c.includes('manageKennels') && (
          <Button component={Link} href='/app/admin/kennels' variant='outlined'>
            {t('kennels')}
          </Button>
        )}
        {c.includes('manageHours') && (
          <Button
            component={Link}
            href='/app/admin/settings/hours'
            variant='outlined'
          >
            <AccessTimeRounded fontSize='small' />
            {t('openingHours')}
          </Button>
        )}
        {c.includes('manageBreeds') && (
          <Button
            component={Link}
            href='/app/admin/settings/breeds'
            variant='outlined'
          >
            {t('breedSuggestions')}
          </Button>
        )}
      </div>
      {c.includes('notifyReview') &&
        process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === demoProject && (
          <Box sx={{ mb: 2.75 }}>
            <ManagerNotificationPreference />
          </Box>
        )}
      {c.includes('manageRestrictions') && <Restrictions />}
      {c.includes('termsRead') && <AgreementSettings />}
    </div>
  );
}
