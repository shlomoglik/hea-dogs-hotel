import { PlacementHistory } from '@/lib/components/Invitations/PlacementHistory';
import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import Button from '@mui/material/Button';
import Alert from '@mui/material/Alert';
import { useUserContext } from '@/lib/context/userContext';
import { api, useResource } from '@/lib/boarding/client';
import type {
  IBoard,
  IGuest,
  IRoom,
  IPlacementCommand,
} from '@/lib/boarding/placements';
import { useBookingUpdates } from '@/lib/hooks/useBookingUpdates';
import {
  Heading,
  Loaded,
  Panel,
  Notes,
  FormActions,
  useAction,
} from '@/lib/components/common/Boarding';

type Selection = { guest: IGuest; rooms: IRoom[] };

function PlacementEditor({
  selection,
  close,
}: {
  selection: Selection;
  close: () => Promise<void>;
}) {
  const { user, t, notify } = useUserContext();
  const action = useAction();
  const { guest, rooms } = selection;
  const [target, setTarget] = useState('');
  const [requestId] = useState(() => crypto.randomUUID());
  const room = rooms.find((r) => r.id === target);
  const above = room && room.count >= room.capacity;
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!room) return;
    const data = new FormData(e.currentTarget);
    const { ownerId, dogId, bookingId, bookingRevision, intervalId } = guest;
    const command: IPlacementCommand = {
      ownerId,
      dogId,
      bookingId,
      bookingRevision,
      intervalId,
      requestId,
      kennelId: room.id,
      kennelRevision: room.revision,
      occupancyRevision: room.occupancyRevision,
      ...(above &&
        data.has('confirmed') && {
          override: {
            confirmed: true,
            reason: String(data.get('reason')),
            targetCount: room.count + 1,
            capacity: room.capacity,
          },
        }),
    };
    void action.run(async () => {
      await api(user, 'admin/kennels/place', 'POST', command);
      await close();
      notify('saved');
    });
  }
  return (
    <Panel title={guest.intervalId ? 'kennelMove' : 'kennelAssign'}>
      <form className='stack' onSubmit={submit}>
        <strong>
          <bdi>{guest.dogName}</bdi> · <bdi>{guest.ownerName}</bdi>
        </strong>
        <label className='field'>
          <span>{t('kennelLabel')}</span>
          <select
            required
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          >
            <option disabled value=''>
              —
            </option>
            {rooms
              .filter((r) => r.id !== guest.kennelId)
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label} · {r.size} · {r.count}/{r.capacity}
                </option>
              ))}
          </select>
        </label>
        {above && (
          <div className='stack small' key={target}>
            <Alert severity='warning'>
              {t('kennelWarning')} ·{' '}
              <bdi>
                {room.count + 1}/{room.capacity}
              </bdi>
            </Alert>
            <Notes required label='reason' name='reason' maxLength={500} />
            <label>
              <input required name='confirmed' type='checkbox' />{' '}
              {t('kennelConfirm')}
            </label>
          </div>
        )}
        <FormActions busy={action.busy} error={action.error}>
          <Button
            type='submit'
            variant='contained'
            disabled={!room || action.busy || action.error === 'conflict'}
          >
            {t('confirmAction')}
          </Button>
          <Button
            type='button'
            disabled={action.busy}
            onClick={() => void close()}
          >
            {t('cancel')}
          </Button>
        </FormActions>
      </form>
    </Panel>
  );
}

export default function Placements() {
  const { user, t, capabilities } = useUserContext();
  const canPlace = capabilities.includes('placeDogs');
  const resource = useResource<IBoard>(user, 'admin/kennels/board');
  useBookingUpdates('review', resource.refresh);
  const [selection, setSelection] = useState<Selection>();
  return (
    <div className='narrow stack'>
      <Link href='/app/admin/kennels'>{t('kennels')}</Link>
      <Heading title='kennelBoard' subtitle={t('kennelHint')} />
      {selection && canPlace ? (
        <PlacementEditor
          selection={selection}
          close={async () => {
            await resource.refresh();
            setSelection(undefined);
          }}
        />
      ) : (
        <Loaded resource={resource}>
          {({ rooms, guests }) => {
            const unassigned = guests.filter((g) => !g.kennelId);
            function row(guest: IGuest) {
              const label = t(guest.intervalId ? 'kennelMove' : 'kennelAssign');
              return (
                <div
                  className='spread event'
                  key={[guest.ownerId, guest.bookingId, guest.dogId].join('.')}
                >
                  <span>
                    <bdi>{guest.dogName}</bdi> · <bdi>{guest.ownerName}</bdi>
                  </span>
                  {guest.intervalId && (
                    <PlacementHistory
                      ownerId={guest.ownerId}
                      bookingId={guest.bookingId}
                    />
                  )}
                  {guest.blocked ? (
                    <span>{t('kennelBlocked')}</span>
                  ) : (
                    canPlace && (
                      <Button
                        aria-label={label + ' ' + guest.dogName}
                        disabled={!rooms.some((r) => r.id !== guest.kennelId)}
                        onClick={() => setSelection({ guest, rooms })}
                      >
                        {label}
                      </Button>
                    )
                  )}
                </div>
              );
            }
            return (
              <>
                <Panel title='kennelUnassigned'>
                  {unassigned.length ? (
                    unassigned.map(row)
                  ) : (
                    <p>{t('kennelAllPlaced')}</p>
                  )}
                </Panel>
                {!rooms.length && <p>{t('kennelEmpty')}</p>}
                {rooms.map((room) => (
                  <section className='panel' key={room.id}>
                    <div className='spread'>
                      <h2>
                        <bdi>{room.label}</bdi> · {room.size}
                      </h2>
                      <strong dir='ltr'>
                        {room.count}/{room.capacity}
                      </strong>
                    </div>
                    <p>
                      {room.count > room.capacity
                        ? t('kennelWarning')
                        : t('kennelAvailable') +
                          ' · ' +
                          (room.capacity - room.count)}
                    </p>
                    {guests.filter((g) => g.kennelId === room.id).map(row)}
                  </section>
                ))}
              </>
            );
          }}
        </Loaded>
      )}
    </div>
  );
}
