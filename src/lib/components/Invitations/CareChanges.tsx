import type { ReactNode } from 'react';
import Alert from '@mui/material/Alert';
import { useUserContext } from '@/lib/context/userContext';
import { useResource } from '@/lib/boarding/client';
import type { IBooking } from '@/lib/boarding/model';
import type { ICustomerDetail } from '@/lib/boarding/directory';
import { Loaded } from '../common/Boarding';
import { DogDetails } from '../Dogs/Dogs';

export default function CareChanges({
  booking,
  children,
}: {
  booking: IBooking;
  children?: (changes: ReactNode, ready: boolean) => ReactNode;
}) {
  const { user, t } = useUserContext();
  const detail = useResource<ICustomerDetail>(
    user,
    'admin/users/detail?ownerId=' + encodeURIComponent(booking.ownerId),
  );
  const changes = (
    <Loaded resource={detail}>
      {({ dogs }) => {
        const newer = dogs.filter((d) =>
          booking.dogs.some(
            (old) => old.id === d.id && (old.revision ?? 0) < d.revision,
          ),
        );
        return newer.length ? (
          <div className='stack small'>
            <Alert severity='warning'>{t('detailsChanged')}</Alert>
            <h3>{t('currentDog')}</h3>
            {newer.map((d) => (
              <DogDetails key={d.id} dog={d} />
            ))}
          </div>
        ) : null;
      }}
    </Loaded>
  );
  return children ? children(changes, !!detail.data) : changes;
}
