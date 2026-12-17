import type { IBooking, IDog, IProfile } from './model';
import { searchTerms } from './calendar';

export type ICustomer = Pick<IProfile, 'email' | 'ownerName' | 'phone'> & {
  id: string;
};
export type ICustomerDetail = { customer: ICustomer; dogs: IDog[] };
export function customerDirectory(
  profiles: ICustomer[],
  bookings: IBooking[],
  query: string,
) {
  const records = new Map<string, ICustomer>();
  const pets = new Map<string, Set<string>>();
  for (const booking of bookings) {
    const { ownerId: id, email, ownerName, phone } = booking;
    records.set(id, { id, email, ownerName, phone });
    const names = pets.get(id) ?? new Set<string>();
    booking.dogs.forEach((d) => names.add(d.dogName));
    pets.set(id, names);
  }
  profiles.forEach((p) => records.set(p.id, p));
  return Array.from(records.values())
    .map((p) => ({ ...p, names: Array.from(pets.get(p.id) ?? []) }))
    .filter((p) =>
      searchTerms(query, [p.ownerName, p.phone, p.email, ...p.names]),
    )
    .sort(
      (a, b) =>
        a.ownerName.localeCompare(b.ownerName) || a.id.localeCompare(b.id),
    );
}
