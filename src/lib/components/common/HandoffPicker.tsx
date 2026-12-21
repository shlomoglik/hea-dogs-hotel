import { useState, type ComponentProps } from 'react';
import { useUserContext } from '@/lib/context/userContext';
import { useResource } from '@/lib/boarding/client';
import { hotelDay } from '@/lib/boarding/dates';
import type { Handoff, HandoffMonth } from '@/lib/boarding/handoffAvailability';
import type { HandoffSlot } from '@/lib/boarding/nextHandoff';
import NextHandoffSuggestion from './NextHandoffSuggestion';
import StayPicker from './StayPicker';

export default function HandoffPicker({
  handoff,
  forDate,
  forTime,
  opposite,
  ...props
}: ComponentProps<typeof StayPicker> & {
  handoff: Handoff;
  forDate?: string;
  forTime?: string;
  opposite?: { date: string; time: string; apply: (slot: HandoffSlot) => void };
}) {
  const { user } = useUserContext();
  const [month, setMonth] = useState(() => {
    const today = hotelDay();
    const reference = props.value ?? props.reference;
    return (
      forDate ?? (reference && reference >= today ? reference : today)
    ).slice(0, 7);
  });
  const resource = useResource<HandoffMonth>(
    user,
    'handoff-availability?' + new URLSearchParams({ month, handoff }),
  );
  return (
    <StayPicker
      {...props}
      suggestion={
        opposite &&
        ((selected) => {
          const anchor = [selected, props.reference].find((value) =>
            value?.startsWith(month + '-'),
          );
          const date = props.day ? (anchor ?? month + '-01') : forDate;
          const time = props.day ? forTime : (selected ?? undefined);
          return (
            <NextHandoffSuggestion
              key={JSON.stringify([date, time, opposite.date, opposite.time])}
              input={{
                handoff,
                date,
                time,
                otherDate: opposite.date,
                otherTime: opposite.time,
              }}
              apply={opposite.apply}
            />
          );
        })
      }
      availability={{
        dates: resource.data,
        loading: !resource.data && !resource.error,
        failed: !!resource.error,
        forDate,
        onMonthChange: setMonth,
      }}
    />
  );
}
