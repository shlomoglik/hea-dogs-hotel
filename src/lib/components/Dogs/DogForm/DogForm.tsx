import { useState, type FormEvent } from 'react';
import Button from '@mui/material/Button';
import { dogSchema, genders, type IDog } from '@/lib/boarding/model';
import { api } from '@/lib/boarding/client';
import { useUserContext } from '@/lib/context/userContext';
import {
  Field,
  Notes,
  Panel,
  SelectField,
  useAction,
  FormActions,
} from '../../common/Boarding';

export default function DogForm({
  dog,
  onSaved,
  onCancel,
}: {
  dog?: IDog;
  onSaved: (id: string) => Promise<void>;
  onCancel?: () => void;
}) {
  const { t, user, notify } = useUserContext();
  const action = useAction();
  const [initial] = useState(dog);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = dogSchema.safeParse(
      Object.fromEntries(new FormData(event.currentTarget)),
    );
    if (!parsed.success) return action.setError('invalidDogDetails');
    void action.run(async () => {
      let id: string;
      if (initial) {
        const result = await api<{ id: string }>(user, 'dogs/update', 'PATCH', {
          ...parsed.data,
          dogId: initial.id,
          revision: initial.revision,
        });
        id = result.id;
      } else {
        const result = await api<{ ids: string[] }>(
          user,
          'dogs/create',
          'POST',
          [parsed.data],
        );
        id = result.ids[0];
      }
      await onSaved(id);
      notify(initial ? 'saved' : 'dogAdded');
    });
  }
  return (
    <form className='stack' noValidate onSubmit={submit}>
      <Panel title='dog'>
        <div className='fields'>
          <Field
            required
            name='dogName'
            label='dogName'
            dir='auto'
            maxLength={160}
            defaultValue={initial?.dogName}
          />
          <Field
            required
            name='dogBread'
            label='dogBread'
            dir='auto'
            maxLength={160}
            defaultValue={initial?.dogBread}
          />
          <Field
            required
            name='dogAge'
            label='dogAge'
            dir='auto'
            maxLength={160}
            defaultValue={initial?.dogAge}
          />
          <SelectField
            required
            name='dogGender'
            label='dogGender'
            defaultValue={initial?.dogGender ?? ''}
          >
            <option value=''>{t('select')}</option>
            {genders.map((code) => (
              <option key={code} value={code}>
                {t(code)}
              </option>
            ))}
          </SelectField>
          <Notes
            name='dogPhysicalDescription'
            label='dogPhysicalDescription'
            defaultValue={initial?.dogPhysicalDescription}
          />
        </div>
      </Panel>
      <Panel title='instructions'>
        <div className='fields'>
          <Notes
            label='feeding'
            name='feeding'
            defaultValue={initial?.feeding}
          />
          {(['feedingFrequency', 'feedingAmount', 'treats'] as const).map(
            (key) => (
              <Notes
                key={key}
                name={key}
                label={key}
                rows={1}
                defaultValue={initial?.[key]}
              />
            ),
          )}
          {(['grooming', 'care'] as const).map((key) => (
            <Notes
              key={key}
              name={key}
              label={key}
              defaultValue={initial?.[key]}
            />
          ))}
        </div>
      </Panel>
      <FormActions
        busy={action.busy}
        error={action.error}
        cancel={onCancel ? undefined : '/app/dogs'}
      >
        <Button variant='contained' type='submit' disabled={action.busy}>
          {t(initial ? 'save' : 'addDog')}
        </Button>
        {onCancel && (
          <Button onClick={onCancel} disabled={action.busy}>
            {t('cancel')}
          </Button>
        )}
      </FormActions>
    </form>
  );
}
