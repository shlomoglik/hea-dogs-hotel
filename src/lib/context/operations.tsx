import {
  useEffect,
  useState,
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

import { hotelDay } from '../boarding/dates';
type IOperations = {
  today: string;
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
  const [today, setToday] = useState(() => hotelDay());
  useEffect(() => {
    const update = () => setToday(hotelDay());
    const timer = setInterval(update, 15000);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  const reviews =
    pathname === '/app/admin/calendar' ||
    pathname === '/app/admin/daily' ||
    pathname === '/app/admin' ||
    pathname === '/app/admin/invitations';
  useBookingUpdates(reviews ? 'review' : undefined, reloadBookings);
  const refresh = useCallback(async () => {
    await Promise.all([reloadBookings(), reloadFlags()]);
  }, [reloadBookings, reloadFlags]);
  return (
    <Loaded resource={bookings}>
      {(items) => (
        <Loaded resource={flags}>
          {(rules) => (
            <StaffContext.Provider value={{ today, items, rules, refresh }}>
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
