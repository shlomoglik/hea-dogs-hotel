import { useMemo } from 'react';
import WbSunnyRounded from '@mui/icons-material/WbSunnyRounded';
import BarChartRounded from '@mui/icons-material/BarChartRounded';
import NightsStayRounded from '@mui/icons-material/NightsStayRounded';
import PetsOutlined from '@mui/icons-material/PetsOutlined';
import PendingActionsRounded from '@mui/icons-material/PendingActionsRounded';
import { occupancyFor } from '@/lib/boarding/occupancy';
import { useOperations } from '@/lib/context/operations';
import { useLanguage } from '@/lib/context/userContext';
import styles from './OccupancySummary.module.css';

export function OccupancySummary({ day }: { day: string }) {
  const { items, today } = useOperations();
  const { t } = useLanguage();
  const counts = useMemo(
    () => occupancyFor(items, day, today),
    [items, day, today],
  );
  const past = counts.mode === 'recorded';
  const rows = [
    ['daytime', WbSunnyRounded, counts.daytime],
    ['peak', BarChartRounded, counts.peak],
    ['nights', NightsStayRounded, counts.overnight],
    ['current', PetsOutlined, counts.current],
  ] as const;
  return (
    <section
      className={'panel ' + styles.summary}
      aria-label={t('loadSummary')}
    >
      <h3>
        {t('loadSummary')} · {t(past ? 'recorded' : 'forecast')}
      </h3>
      <dl>
        {rows.map(([key, Icon, value]) =>
          key === 'current' && value === null ? null : (
            <div key={key}>
              <dt>
                <Icon
                  fontSize='small'
                  color={key === 'nights' ? 'secondary' : 'primary'}
                />
                {t(key)}
              </dt>
              <dd>{value ?? '—'}</dd>
            </div>
          ),
        )}
      </dl>
      {counts.unknown > 0 && (
        <p>
          {t('unknown')} · {counts.unknown}
        </p>
      )}
      {!past && counts.peak === null && <p>{t('missingHours')}</p>}
      <p className={styles.pending}>
        <PendingActionsRounded fontSize='small' />
        {t(past ? 'unresolved' : 'pending')} · {counts.pendingBookings}{' '}
        {t('bookingTotal')} / {counts.pendingDogs} {t('dogTotal')}
      </p>
      <small>{t('pendingHelp')}</small>
    </section>
  );
}
