import { settingsAllowed } from '@/lib/boarding/access';
import { OccupancySummary } from '@/lib/components/Invitations/OccupancySummary';
import Link from 'next/link';
import { useState } from 'react';
import PetsOutlined from '@mui/icons-material/PetsOutlined';
import LoginRounded from '@mui/icons-material/LoginRounded';
import LogoutRounded from '@mui/icons-material/LogoutRounded';
import PendingActionsRounded from '@mui/icons-material/PendingActionsRounded';
import NightsStayRounded from '@mui/icons-material/NightsStayRounded';
import WarningAmberRounded from '@mui/icons-material/WarningAmberRounded';

import { useUserContext } from '@/lib/context/userContext';
import { useOperations } from '@/lib/context/operations';
import { liveLabel, boardFor, dogCount } from '@/lib/boarding/calendar';
import { displayDay } from '@/lib/boarding/dates';
import { Heading, Refresh } from '@/lib/components/common/Boarding';
import { StaffBookings } from '@/lib/components/Invitations/StaffBookings';

const metrics = {
  current: PetsOutlined,
  arrivals: LoginRounded,
  departures: LogoutRounded,
  pending: PendingActionsRounded,

  nights: NightsStayRounded,
  alerts: WarningAmberRounded,
};
type IMetric = keyof typeof metrics;
export default function Dashboard() {
  const { today, items, rules, refresh } = useOperations();
  const { t, role, lang, capabilities } = useUserContext();

  const board = boardFor(items, today, rules);
  const [selected, setSelected] = useState<IMetric>('pending');
  return (
    <>
      <Heading title='dashboard' subtitle={displayDay(today, lang, true)}>
        <div className='actions'>
          <Link href='/app/admin/kennels'>{t('kennels')}</Link>
          <Link href='/app/admin/reports'>{t('reports')}</Link>
          {settingsAllowed({ role, capabilities }) && (
            <Link href='/app/admin/settings'>{t('settings')}</Link>
          )}
          <Refresh onClick={refresh} />
        </div>
      </Heading>
      <div className='stack'>
        <div className='metrics'>
          {(Object.keys(metrics) as IMetric[]).map((key) => {
            const list = board[key];
            const Icon = metrics[key];
            const dogs = key !== 'alerts' && key !== 'pending';
            return (
              <button
                key={key}
                type='button'
                aria-pressed={selected === key}
                onClick={() => setSelected(key)}
                className={'metric ' + key}
              >
                <span>
                  <Icon />
                  {t(liveLabel(key))}
                </span>
                <strong>{dogs ? dogCount(list) : list.length}</strong>
                <small>
                  {dogs ? list.length : dogCount(list)}{' '}
                  {t(dogs ? 'bookingTotal' : 'dogTotal')}
                </small>
              </button>
            );
          })}
        </div>
        <OccupancySummary day={today} />
        <div className='spread'>
          <h2>{t(liveLabel(selected))}</h2>
          <Link
            href={
              selected === 'current'
                ? '/app/admin/daily'
                : '/app/admin/calendar'
            }
          >
            {t(selected === 'current' ? 'daily' : 'calendar')}
          </Link>
        </div>
        {selected === 'alerts' && !board.alerts.length ? (
          <div className='empty'>{t('clearAlerts')}</div>
        ) : (
          <StaffBookings items={board[selected]} refresh={refresh} />
        )}
      </div>
    </>
  );
}
