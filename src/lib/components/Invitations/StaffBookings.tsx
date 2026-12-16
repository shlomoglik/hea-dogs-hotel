import { useState } from 'react';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded';
import { transitions, type IBooking, type IStatus } from '@/lib/boarding/model';
import { useUserContext } from '@/lib/context/userContext';
import { api } from '@/lib/boarding/client';
import type { IKey } from '@/lib/boarding/catalog';
import { Problem, Status, useAction } from '../common/Boarding';
import { BookingDetails } from '../InvitationPage/InvitationPage';
import { Dates, dogNames } from './Invitations';

const actionLabel: Partial<Record<IStatus, IKey>> = {
  confirmed: 'approve',
  declined: 'decline',
  checked_in: 'checkIn',
  done: 'checkOut',
};
export function StaffBooking({
  booking,
  refresh,
  open = false,
}: {
  booking: IBooking;
  refresh: () => Promise<void>;
  open?: boolean;
}) {
  const { user, t, role, notify } = useUserContext();
  const [expanded, setExpanded] = useState(open);
  const [decision, setDecision] = useState<{
    status: IStatus;
    booking: IBooking;
  }>();
  const action = useAction();
  const actions = transitions(booking.status, role);
  function commit() {
    if (!decision) return;
    const {
      booking: { id, revision, ownerId },
      status,
    } = decision;
    void action.run(async () => {
      await api(user, 'admin/invitations/status', 'PATCH', {
        id,
        ownerId,
        status,
        revision,
      });
      setDecision(undefined);
      await refresh();
      notify('statusUpdated');
    });
  }
  return (
    <article className='panel staffBooking'>
      <div className='spread'>
        <button
          type='button'
          className='expand'
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          <ExpandMoreRounded />
          <div>
            <b dir='auto'>{dogNames(booking)}</b>
            <span dir='auto'>{booking.ownerName}</span>
            <Dates booking={booking} />
          </div>
        </button>
        <Status value={booking.status} />
      </div>
      {expanded && <BookingDetails booking={booking} />}
      {actions.length > 0 && (
        <div className='actions'>
          {actions.map((status) => (
            <Button
              key={status}
              variant={status === 'declined' ? 'text' : 'contained'}
              onClick={() => {
                action.setError(undefined);
                setDecision({ booking, status });
              }}
            >
              {t(actionLabel[status]!)}
            </Button>
          ))}
        </div>
      )}
      <Dialog
        open={!!decision}
        onClose={() => !action.busy && setDecision(undefined)}
        maxWidth='sm'
        fullWidth
      >
        {decision && (
          <>
            <DialogTitle>{t(actionLabel[decision.status]!)}</DialogTitle>
            <DialogContent>
              <BookingDetails booking={decision.booking} />
              <Problem
                code={action.error}
                retry={
                  action.error === 'conflict'
                    ? () => {
                        setDecision(undefined);
                        void refresh();
                      }
                    : undefined
                }
              />
            </DialogContent>
            <DialogActions>
              <Button
                onClick={() => setDecision(undefined)}
                disabled={action.busy}
              >
                {t('cancel')}
              </Button>
              <Button
                variant='contained'
                onClick={commit}
                disabled={action.busy || action.error === 'conflict'}
              >
                {t('confirmAction')}
              </Button>
            </DialogActions>
          </>
        )}
      </Dialog>
    </article>
  );
}
export function StaffBookings({
  items,
  refresh,
}: {
  items: IBooking[];
  refresh: () => Promise<void>;
}) {
  const { t } = useUserContext();
  if (!items.length) return <div className='empty'>{t('noResults')}</div>;
  return (
    <div className='stack small'>
      {items.map((booking) => (
        <StaffBooking
          key={booking.ownerId + '/' + booking.id}
          booking={booking}
          refresh={refresh}
        />
      ))}
    </div>
  );
}
