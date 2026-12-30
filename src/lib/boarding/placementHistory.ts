import type { IKennel } from './kennels';

// UTC microseconds retain Firestore precision at a move boundary.
export type ISpan = {
  intervalId: string;
  dogName: string;
  start: number;
  end: number | null;
};
export type IInterval = ISpan & {
  kennelId: string;
  ownerId: string;
  dogId: string;
  bookingId: string;
  label: string;
  size: IKennel['size'];
};
export type IHistoryEntry = ISpan &
  Pick<IInterval, 'label' | 'size'> & { shared: ISpan[] };

export function overlap(
  a: IInterval,
  b: IInterval,
  asOf: number,
): ISpan | undefined {
  if (
    a.kennelId !== b.kennelId ||
    (a.ownerId === b.ownerId && a.dogId === b.dogId)
  )
    return;
  const start = Math.max(a.start, b.start);
  const end = Math.min(a.end ?? asOf, b.end ?? asOf, asOf);
  if (!(start < end)) return;
  return {
    intervalId: b.intervalId,
    dogName: b.dogName,
    start,
    end: a.end === null && b.end === null ? null : end,
  };
}
