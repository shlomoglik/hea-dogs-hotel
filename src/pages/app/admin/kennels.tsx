import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import Button from '@mui/material/Button';
import { useUserContext } from '@/lib/context/userContext';
import { api, useResource } from '@/lib/boarding/client';
import { kennelSizes, type IKennel } from '@/lib/boarding/kennels';
import { useBookingUpdates } from '@/lib/hooks/useBookingUpdates';
import {
  Heading,
  Loaded,
  Panel,
  Field,
  FormActions,
  useAction,
} from '@/lib/components/common/Boarding';

type Editor =
  | { action: 'create' }
  | { action: 'edit' | 'archive' | 'restore'; room: IKennel };
const titles = {
  create: 'kennelNew',
  edit: 'kennelEdit',
  archive: 'kennelArchive',
  restore: 'kennelRestore',
} as const;

function KennelEditor({
  editor,
  close,
  refresh,
}: {
  editor: Editor;
  close: () => void;
  refresh: () => Promise<void>;
}) {
  const { user, t, notify } = useUserContext();
  const action = useAction();
  const room = 'room' in editor ? editor.room : undefined;
  const editing = editor.action === 'create' || editor.action === 'edit';
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    void action.run(async () => {
      await api(user, 'admin/kennels/update', 'PATCH', {
        action: editor.action,
        ...(room && { id: room.id, revision: room.revision }),
        ...(editing && {
          label: data.get('label'),
          size: data.get('size'),
          capacity: Number(data.get('capacity')),
        }),
      });
      await refresh();
      close();
      notify('saved');
    });
  }
  return (
    <Panel title={titles[editor.action]}>
      <form onSubmit={submit} className='stack'>
        {editing ? (
          <div className='fields'>
            <Field
              wide
              required
              label='kennelLabel'
              name='label'
              dir='auto'
              maxLength={60}
              defaultValue={room?.label}
            />
            <label className='field'>
              <span>{t('kennelSize')} *</span>
              <select required name='size' defaultValue={room?.size ?? ''}>
                <option disabled value=''>
                  —
                </option>
                {kennelSizes.map((size) => (
                  <option key={size}>{size}</option>
                ))}
              </select>
            </label>
            <Field
              required
              type='number'
              inputMode='numeric'
              min={1}
              step={1}
              name='capacity'
              label='kennelCapacity'
              defaultValue={room?.capacity}
            />
          </div>
        ) : (
          <p>
            {t('kennelLabel')} · <bdi>{room?.label}</bdi>
          </p>
        )}
        <FormActions error={action.error} busy={action.busy}>
          <Button type='submit' variant='contained' disabled={action.busy}>
            {t(editing ? 'save' : titles[editor.action])}
          </Button>
          <Button type='button' disabled={action.busy} onClick={close}>
            {t('cancel')}
          </Button>
        </FormActions>
      </form>
    </Panel>
  );
}

export default function Kennels() {
  const { user, t, capabilities } = useUserContext();
  const manager = capabilities.includes('manageKennels');
  const resource = useResource<IKennel[]>(user, 'admin/kennels');
  useBookingUpdates('review', resource.refresh);
  const [editor, setEditor] = useState<Editor>();
  function row(room: IKennel) {
    const toggle = room.archived ? 'restore' : 'archive';
    return (
      <div className='spread event' key={room.id}>
        <div style={{ overflowWrap: 'anywhere' }}>
          <strong>
            <bdi>{room.label}</bdi>
          </strong>{' '}
          · {t('kennelSize')} <bdi>{room.size}</bdi>
          <p>
            {t('kennelCapacity')} · {room.capacity}
          </p>
        </div>
        {manager && (
          <div className='actions'>
            {!room.archived && (
              <Button
                aria-label={t('edit') + ' ' + room.label}
                onClick={() => setEditor({ action: 'edit', room })}
              >
                {t('edit')}
              </Button>
            )}
            <Button
              aria-label={t(titles[toggle]) + ' ' + room.label}
              onClick={() => setEditor({ action: toggle, room })}
            >
              {t(titles[toggle])}
            </Button>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className='narrow stack'>
      <Link href='/app/admin'>{t('returnToDesk')}</Link>
      <Heading title='kennels' subtitle={t('kennelHint')}>
        <Button
          component={Link}
          href='/app/admin/placements'
          variant='outlined'
        >
          {t('kennelBoard')}
        </Button>
      </Heading>
      {editor && manager ? (
        <KennelEditor
          editor={editor}
          close={() => setEditor(undefined)}
          refresh={resource.refresh}
        />
      ) : (
        <Loaded resource={resource}>
          {(rooms) => {
            const active = rooms.filter((room) => !room.archived);
            const archived = rooms.filter((room) => room.archived);
            return (
              <>
                <Panel
                  title='kennelActive'
                  action={
                    manager && (
                      <Button
                        variant='contained'
                        onClick={() => setEditor({ action: 'create' })}
                      >
                        {t('kennelNew')}
                      </Button>
                    )
                  }
                >
                  {active.length ? active.map(row) : <p>{t('kennelEmpty')}</p>}
                </Panel>
                {!!archived.length && (
                  <Panel title='kennelArchived'>{archived.map(row)}</Panel>
                )}
              </>
            );
          }}
        </Loaded>
      )}
    </div>
  );
}
