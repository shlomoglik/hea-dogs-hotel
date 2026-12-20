import { useState, type ComponentProps } from 'react';
import { useUserContext } from '@/lib/context/userContext';
import { useResource } from '@/lib/boarding/client';
import { hotelDay } from '@/lib/boarding/dates';
import type { Handoff, HandoffMonth } from '@/lib/boarding/handoffAvailability';
import StayPicker from './StayPicker';

export default function HandoffPicker({
  handoff,
  forDate,
  ...props
}: ComponentProps<typeof StayPicker> & {
  handoff: Handoff;
  forDate?: string;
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
