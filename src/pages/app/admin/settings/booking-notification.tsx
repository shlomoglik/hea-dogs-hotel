import Link from 'next/link';
import { useRouter } from 'next/router';
import { useUserContext } from '@/lib/context/userContext';
import { useResource } from '@/lib/boarding/client';
import type { IBooking } from '@/lib/boarding/model';
import { Heading, Loaded, Status } from '@/lib/components/common/Boarding';
import { Dates, dogNames } from '@/lib/components/Invitations/Invitations';

export default function BookingNotification() {
  const { t, user } = useUserContext();
  const { query } = useRouter();
  const id = typeof query.id === 'string' ? query.id : '';
  const resource = useResource<IBooking>(
    user,
    'admin/notifications/booking?' + new URLSearchParams({ id }),
  );
  return (
    <div className='narrow'>
      <Link href='/app/admin/invitations'>{t('requests')}</Link>
      <Heading title='snapshot' />
      <Loaded resource={resource}>
        {(booking) => (
          <article className='panel stack'>
            <h2 dir='auto'>{dogNames(booking)}</h2>
            <Dates booking={booking} />
            <Status value={booking.status} />
          </article>
        )}
      </Loaded>
    </div>
  );
}
