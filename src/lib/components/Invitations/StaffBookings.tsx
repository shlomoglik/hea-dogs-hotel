import { PlacementHistory } from './PlacementHistory';
import { useState } from 'react';
import { decisionKey } from '@/lib/boarding/access';
import Link from 'next/link';
import { useOperations } from '@/lib/context/operations';
import { overlaps } from '@/lib/boarding/dates';
import { affected } from '@/lib/boarding/calendar';
import CareChanges from './CareChanges';
import StaffNotes from './StaffNotes';
import DateFlags from './DateFlags';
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
  readOnly = false,
}: {
  booking: IBooking;
  refresh: () => Promise<void>;
  open?: boolean;
  readOnly?: boolean;
}) {
  const { user, t, role, notify, capabilities } = useUserContext();
  const { today, rules } = useOperations();

  const late =
    readOnly || booking.archived
      ? null
      : booking.status === 'checked_in' && booking.endDate < today
        ? 'lateDeparture'
        : booking.status === 'confirmed' && booking.startDate < today
          ? 'lateArrival'
          : booking.status === 'send_for_confirmation' &&
              booking.startDate < today
            ? 'latePending'
            : null;
  const hasFlags =
    !booking.archived && rules.some((rule) => affected(booking, rule));
  const [expanded, setExpanded] = useState(open);
  const [decision, setDecision] = useState<{
    status: IStatus;
    booking: IBooking;
  }>();
  const action = useAction();
  const actions =
    readOnly || booking.archived
      ? []
      : transitions(booking.status, role).filter((s) =>
          capabilities.includes(decisionKey(s)),
        );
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
        {booking.archived && <b>{t('archive')}</b>}
        <Status value={booking.status} />
      </div>
      {(expanded || late || hasFlags) && (
        <div className='stack small'>
          {late && <p className='flagText'>{t(late)}</p>}
          {hasFlags && <DateFlags stay={booking} rules={rules} />}
          {expanded && (
            <>
              <Link href={'/app/admin/users/' + booking.ownerId}>
                {t('viewCustomer')}
              </Link>
              {!readOnly && !booking.archived && (
                <CareChanges booking={booking} />
              )}
              <h3>{t('snapshot')}</h3>
              <BookingDetails internal booking={booking} />
              {!booking.archived &&
                (booking.status === 'checked_in' ||
                  booking.status === 'done') && (
                  <PlacementHistory
                    ownerId={booking.ownerId}
                    bookingId={booking.id}
                  />
                )}
              {!readOnly && <StaffNotes booking={booking} />}
            </>
          )}
        </div>
      )}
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
          <CareChanges booking={decision.booking}>
            {(changes, ready) => (
              <>
                <DialogTitle>{t(actionLabel[decision.status]!)}</DialogTitle>
                <DialogContent>
                  <DateFlags stay={decision.booking} rules={rules} />
                  {decision.status === 'checked_in' &&
                    !overlaps(decision.booking, today, today) && (
                      <p className='flagText'>{t('unexpectedArrival')}</p>
                    )}
                  {changes}
                  <h3>{t('snapshot')}</h3>
                  <BookingDetails internal booking={decision.booking} />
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
                    disabled={
                      !ready || action.busy || action.error === 'conflict'
                    }
                  >
                    {t('confirmAction')}
                  </Button>
                </DialogActions>
              </>
            )}
          </CareChanges>
        )}
      </Dialog>
    </article>
  );
}
export function StaffBookings({
  items,
  refresh,
  showCare = false,
  readOnly = false,
}: {
  showCare?: boolean;
  readOnly?: boolean;
  items: IBooking[];
  refresh: () => Promise<void>;
}) {
  const { t } = useUserContext();
  const [count, setCount] = useState(20);
  if (!items.length) return <div className='empty'>{t('noResults')}</div>;
  return (
    <div className='stack small'>
      {items.slice(0, count).map((booking) => (
        <StaffBooking
          key={booking.ownerId + '/' + booking.id}
          booking={booking}
          open={showCare}
          readOnly={readOnly}
          refresh={refresh}
        />
      ))}
      {count < items.length && (
        <Button onClick={() => setCount(count + 20)}>{t('more')}</Button>
      )}
    </div>
  );
}
