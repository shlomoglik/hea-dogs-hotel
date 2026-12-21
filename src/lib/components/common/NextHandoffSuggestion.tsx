import { useState } from 'react';
import Button from '@mui/material/Button';
import { api } from '@/lib/boarding/client';
import { displayDay } from '@/lib/boarding/dates';
import { handoffText } from '@/lib/boarding/handoffCopy';
import type { HandoffMonth } from '@/lib/boarding/handoffAvailability';
import {
  handoffSearch,
  nextHandoffSlot,
  type HandoffSlot,
} from '@/lib/boarding/nextHandoff';
import { useUserContext } from '@/lib/context/userContext';

export default function NextHandoffSuggestion({
  input,
  apply,
}: {
  input: Omit<Parameters<typeof handoffSearch>[0], 'now'>;
  apply: (slot: HandoffSlot) => void;
}) {
  const { user, lang } = useUserContext();
  const [state, setState] = useState<
    'idle' | 'loading' | 'none' | 'failed' | HandoffSlot
  >('idle');
  async function find() {
    const search = handoffSearch({ ...input, now: new Date() });
    if (!search?.days.length) return setState('none');
    setState('loading');
    try {
      const months = [...new Set(search.days.map((date) => date.slice(0, 7)))];
      const projections = await Promise.all(
        months.map((month) =>
          api<HandoffMonth>(
            user,
            'handoff-availability?' +
              new URLSearchParams({ month, handoff: input.handoff }),
          ),
        ),
      );
      setState(
        nextHandoffSlot(Object.assign({}, ...projections), search) ?? 'none',
      );
    } catch {
      setState('failed');
    }
  }
  return (
    <div className='stack small'>
      <Button
        type='button'
        variant='outlined'
        aria-disabled={state === 'loading'}
        onClick={() => {
          if (state !== 'loading') void find();
        }}
      >
        {handoffText(lang, 'find-next')}
      </Button>
      <div aria-live='polite'>
        {state === 'loading' && <span>{handoffText(lang, 'loading')}</span>}
        {state === 'none' && <span>{handoffText(lang, 'no-next')}</span>}
        {state === 'failed' && <span>{handoffText(lang, 'failed')}</span>}
        {typeof state === 'object' && (
          <div className='stack small'>
            <span>
              <bdi>{displayDay(state.date, lang, true)}</bdi> ·{' '}
              <bdi>{state.time}</bdi>
            </span>
            <small>{handoffText(lang, 'suggestion-only')}</small>
            <Button type='button' onClick={() => apply(state)}>
              {handoffText(lang, 'use-next')}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
