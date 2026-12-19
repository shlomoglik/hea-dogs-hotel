import {
  createContext,
  useContext,
  useCallback,
  type PropsWithChildren,
} from 'react';
import { useRouter } from 'next/router';
import { useBookingUpdates } from '@/lib/hooks/useBookingUpdates';
import { useResource, usePages } from '@/lib/boarding/client';
import type { IRestriction } from '@/lib/boarding/calendar';
import type { IBooking } from '@/lib/boarding/model';
import { useUserContext } from './userContext';
import { Loaded } from '../components/common/Boarding';

type IOperations = {
  items: IBooking[];
  rules: IRestriction[];
  refresh: () => Promise<void>;
};
const StaffContext = createContext<IOperations | null>(null);
export function OperationsProvider({ children }: PropsWithChildren) {
  const { user } = useUserContext();
  const bookings = usePages<IBooking>(user, 'admin/invitations');
  const flags = useResource<IRestriction[]>(user, 'admin/restrictions');
  const { refresh: reloadBookings } = bookings;
  const { refresh: reloadFlags } = flags;
  const { pathname } = useRouter();
  const reviews =
    pathname === '/app/admin' || pathname === '/app/admin/invitations';
  useBookingUpdates(reviews ? 'review' : undefined, reloadBookings);
  const refresh = useCallback(async () => {
    await Promise.all([reloadBookings(), reloadFlags()]);
  }, [reloadBookings, reloadFlags]);
  return (
    <Loaded resource={bookings}>
      {(items) => (
        <Loaded resource={flags}>
          {(rules) => (
            <StaffContext.Provider value={{ items, rules, refresh }}>
              {children}
            </StaffContext.Provider>
          )}
        </Loaded>
      )}
    </Loaded>
  );
}
export function useOperations() {
  const context = useContext(StaffContext);
  if (!context) throw new Error('Missing operations context');
  return context;
}
