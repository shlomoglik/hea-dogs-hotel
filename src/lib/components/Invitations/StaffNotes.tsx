import { useState } from 'react';
import Button from '@mui/material/Button';
import { useUserContext } from '@/lib/context/userContext';
import { displayTimestamp } from '@/lib/boarding/dates';
import { api, useResource } from '@/lib/boarding/client';
import type { IBooking } from '@/lib/boarding/model';
import {
  Loaded,
  Notes,
  Panel,
  FormActions,
  useAction,
} from '../common/Boarding';

type IStaffNote = { text: string; id: string; at: string };
export default function StaffNotes({
  booking: { ownerId, id },
}: {
  booking: IBooking;
}) {
  const { t, user, lang, capabilities } = useUserContext();
  const notes = useResource<IStaffNote[]>(
    user,
    'admin/notes?' + new URLSearchParams({ ownerId, id }),
  );
  const [text, setText] = useState('');
  const action = useAction();
  function add() {
    void action.run(async () => {
      await api(user, 'admin/notes/create', 'POST', { id, ownerId, text });
      setText('');
      await notes.refresh();
    });
  }
  return (
    <Panel title='staffNotes'>
      <div className='stack small'>
        <Loaded resource={notes}>
          {(items) =>
            items.length ? (
              items.map((note) => (
                <div className='staffNote' key={note.id}>
                  <time dateTime={note.at}>
                    {displayTimestamp(note.at, lang)}
                  </time>
                  <p dir='auto'>{note.text}</p>
                </div>
              ))
            ) : (
              <p>{t('noNotes')}</p>
            )
          }
        </Loaded>
        {capabilities.includes('stayCare') && (
          <>
            <Notes
              label='privateNote'
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={action.busy}
            />
            <FormActions busy={action.busy} error={action.error}>
              <Button
                variant='outlined'
                disabled={!text.trim() || action.busy}
                onClick={add}
              >
                {t('addNote')}
              </Button>
            </FormActions>
          </>
        )}
      </div>
    </Panel>
  );
}
