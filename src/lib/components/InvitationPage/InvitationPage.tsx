import { RecordedAgreement } from '../Agreements/Agreements';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import Button from '@mui/material/Button';
import { useResource } from '@/lib/boarding/client';
import { useBookingUpdates } from '@/lib/hooks/useBookingUpdates';
import type { IBooking } from '@/lib/boarding/model';
import { displayTimestamp } from '@/lib/boarding/dates';
import { useLanguage, useUserContext } from '@/lib/context/userContext';
import {
  Problem,
  Heading,
  Loaded,
  Panel,
  Refresh,
  Status,
  Detail,
} from '../common/Boarding';
import { DogDetails } from '../Dogs/Dogs';
import InvitationForm from '../InvitationForm';
import { Dates } from '../Invitations/Invitations';

export function BookingDetails({
  booking: b,
  internal = false,
}: {
  booking: IBooking;
  internal?: boolean;
}) {
  const { lang } = useLanguage();
  return (
    <div className='stack small'>
      <div className='spread'>
        <Dates booking={b} />
        <Status value={b.status} />
      </div>
      <dl className='facts'>
        {(['ownerName', 'phone', 'email', 'notes'] as const).map((key) => (
          <Detail label={key} key={key}>
            {b[key]}
          </Detail>
        ))}
      </dl>
      {b.dogs.map((d) => (
        <DogDetails key={d.id} dog={d} />
      ))}
      <RecordedAgreement internal={internal} booking={b} />
      {b.history.length > 0 && (
        <Panel title='timeline'>
          {b.history.map((event, i) => (
            <div key={i} className='spread event'>
              <Status value={event.status} />
              <time dateTime={event.at}>
                {displayTimestamp(event.at, lang)}
              </time>
            </div>
          ))}
        </Panel>
      )}
    </div>
  );
}

export default function InvitationPage() {
  const { user, t } = useUserContext();
  const { query } = useRouter();
  const resource = useResource<IBooking[]>(user, 'invitation');
  const [editing, setEditing] = useState<string>();
  // Preserve unsaved fields. Resume with an authoritative read after editing.
  useBookingUpdates(
    editing === query.invitationId ? undefined : 'owner',
    resource.refresh,
  );
  return (
    <div className='narrow'>
      <Link href='/app/invitations'>{t('bookings')}</Link>
      <Heading title='details'>
        <Refresh onClick={resource.refresh} />
      </Heading>
      <Loaded resource={resource}>
        {(items) => {
          const booking = items.find((item) => item.id === query.invitationId);
          if (!booking) return <Problem code='notFound' />;
          if (booking.status === 'draft' && editing === booking.id)
            return (
              <InvitationForm
                key={booking.id}
                booking={booking}
                onSaved={async () => {
                  await resource.refresh();
                  setEditing(undefined);
                }}
              />
            );
          return (
            <div className='panel stack'>
              {booking.archived && <b>{t('archive')}</b>}
              {!booking.archived && booking.status === 'draft' && (
                <Button
                  variant='contained'
                  onClick={() => setEditing(booking.id)}
                >
                  {t('edit')}
                </Button>
              )}
              {!booking.archived &&
                booking.status === 'send_for_confirmation' && (
                  <p>{t('waiting')}</p>
                )}
              {!booking.archived && booking.status === 'confirmed' && (
                <h2>{t('approvedMessage')}</h2>
              )}
              <BookingDetails booking={booking} />
            </div>
          );
        }}
      </Loaded>
    </div>
  );
}
