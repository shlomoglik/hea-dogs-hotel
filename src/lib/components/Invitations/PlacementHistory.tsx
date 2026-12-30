import { useState } from 'react';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import { useUserContext } from '@/lib/context/userContext';
import { useResource } from '@/lib/boarding/client';
import { hotelZone } from '@/lib/boarding/dates';
import type { IHistoryEntry, ISpan } from '@/lib/boarding/placementHistory';
import { useBookingUpdates } from '@/lib/hooks/useBookingUpdates';
import { Loaded } from '../common/Boarding';

type Stay = { ownerId: string; bookingId: string };

function Timeline({ ownerId, bookingId }: Stay) {
  const { user, t, lang } = useUserContext();
  const resource = useResource<IHistoryEntry[]>(
    user,
    'admin/kennels/history?' + new URLSearchParams({ ownerId, bookingId }),
  );
  useBookingUpdates('review', resource.refresh);
  const format = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'he-IL', {
    timeZone: hotelZone,
    dateStyle: 'short',
    timeStyle: 'medium',
  });
  function range({ start, end }: ISpan) {
    if (end !== null && end - start < 1_000_000) {
      return (
        <p>
          <bdi>{format.format(start / 1000)}</bdi> ·{' '}
          {t(end === start ? 'kennelInstant' : 'kennelBrief')}
        </p>
      );
    }
    return (
      <p>
        <bdi>{format.format(start / 1000)}</bdi> –{' '}
        <bdi>{end === null ? t('kennelNow') : format.format(end / 1000)}</bdi>
      </p>
    );
  }
  return (
    <Loaded resource={resource}>
      {(entries) =>
        entries.length ? (
          <div className='stack small'>
            <p>{t('kennelFacts')}</p>
            {entries.map((entry) => (
              <article
                key={entry.intervalId}
                className='panel stack small'
                style={{ overflowWrap: 'anywhere' }}
              >
                <div>
                  <strong>
                    <bdi>{entry.dogName}</bdi> · <bdi>{entry.label}</bdi> ·{' '}
                    <bdi>{entry.size}</bdi>
                  </strong>
                  {range(entry)}
                </div>
                {entry.shared.map((peer) => (
                  <div key={peer.intervalId}>
                    {t('kennelSharing')}{' '}
                    <strong>
                      <bdi>{peer.dogName}</bdi>
                    </strong>
                    {range(peer)}
                  </div>
                ))}
              </article>
            ))}
          </div>
        ) : (
          <p>{t('kennelNoHistory')}</p>
        )
      }
    </Loaded>
  );
}

export function PlacementHistory(props: Stay) {
  const { t } = useUserContext();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>{t('kennelHistory')}</Button>
      {open && (
        <Dialog open onClose={() => setOpen(false)} fullWidth maxWidth='sm'>
          <DialogTitle>{t('kennelHistory')}</DialogTitle>
          <DialogContent>
            <Timeline {...props} />
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setOpen(false)}>{t('kennelClose')}</Button>
          </DialogActions>
        </Dialog>
      )}
    </>
  );
}
