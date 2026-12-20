import { useRef, useState, type FormEvent } from 'react';
import Button from '@mui/material/Button';
import AgeField, { type AgeDeclaration } from './AgeField';
import BreedField from './BreedField';
import { ChoiceField } from '../../common/ChoiceField';
import { genders, type IDog } from '@/lib/boarding/model';
import {
  dogProfileWriteSchema,
  hasDogAge,
} from '@/lib/boarding/dogProfileWrite';
import { api } from '@/lib/boarding/client';
import type { BreedSelection } from '@/lib/boarding/breedSelection';
import { useUserContext } from '@/lib/context/userContext';
import {
  Field,
  Notes,
  Panel,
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
  const ageDeclaration = useRef<AgeDeclaration>(undefined);
  const breedSelection = useRef<BreedSelection>(undefined);
  const lastSave = useRef<{ body: string; key: string }>(undefined);
  const genderInput = useRef<{ focus(): void }>(null);
  const [genderError, setGenderError] = useState(false);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = dogProfileWriteSchema
      .refine(hasDogAge, { path: ['dogAge'] })
      .safeParse({
        ...Object.fromEntries(new FormData(event.currentTarget)),
        ageDeclaration: ageDeclaration.current,
      });
    if (!parsed.success) {
      const onlyGender = parsed.error.issues.every(
        ({ path }) => path[0] === 'dogGender',
      );
      setGenderError(onlyGender);
      if (onlyGender) genderInput.current?.focus();
      return action.setError(onlyGender ? undefined : 'invalidDogDetails');
    }
    const details = {
      ...parsed.data,
      ...(ageDeclaration.current
        ? { ageDeclaration: ageDeclaration.current }
        : {}),
      ...(breedSelection.current
        ? { breedSelection: breedSelection.current }
        : {}),
    };
    const body = JSON.stringify(details);
    const key =
      lastSave.current?.body === body
        ? lastSave.current.key
        : crypto.randomUUID();
    lastSave.current = { body, key };
    void action.run(async () => {
      let id: string;
      if (initial) {
        const result = await api<{ id: string }>(
          user,
          'dogs/update',
          'PATCH',
          {
            ...details,
            dogId: initial.id,
            revision: initial.revision,
          },
          key,
        );
        id = result.id;
      } else {
        const result = await api<{ ids: string[] }>(
          user,
          'dogs/create',
          'POST',
          [details],
          key,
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
          <BreedField
            initial={initial?.dogBread}
            onSelect={(selection) => {
              breedSelection.current = selection;
            }}
          />
          <AgeField
            dog={initial}
            onSelect={(declaration) => {
              ageDeclaration.current = declaration;
            }}
          />
          <ChoiceField
            required
            name='dogGender'
            label='dogGender'
            defaultValue={initial?.dogGender ?? ''}
            options={genders}
            inputRef={genderInput}
            error={genderError ? 'invalidDogDetails' : undefined}
            onChange={() => setGenderError(false)}
          />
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
