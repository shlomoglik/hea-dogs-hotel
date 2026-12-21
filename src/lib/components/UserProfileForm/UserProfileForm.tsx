import { demoSignInMethods } from '@/lib/firebase/signInMethods';
import SignInMethods from './SignInMethods';
import { demoProject } from '@/lib/firebase/target';
import ProfileAvatar from './ProfileAvatar';
import Button from '@mui/material/Button';
import Box from '@mui/material/Box';
import { useState, type FormEvent } from 'react';
import { useUserContext } from '@/lib/context/userContext';
import { api } from '@/lib/boarding/client';
import { profileSchema, type IProfile } from '@/lib/boarding/model';
import {
  Field,
  FormActions,
  Heading,
  Panel,
  useAction,
} from '../common/Boarding';

export function ContactFields({
  profile,
}: {
  profile: Omit<IProfile, 'revision'>;
}) {
  return (
    <div className='fields'>
      <Field
        name='ownerName'
        label='ownerName'
        required
        autoComplete='name'
        dir='auto'
        maxLength={160}
        defaultValue={profile.ownerName}
      />
      <Field
        name='phone'
        label='phone'
        type='tel'
        required
        autoComplete='tel'
        dir='ltr'
        maxLength={32}
        defaultValue={profile.phone}
      />
      <Field
        name='identityNumber'
        label='identityNumber'
        dir='ltr'
        maxLength={40}
        defaultValue={profile.identityNumber}
      />
      <Field
        label='email'
        type='email'
        dir='ltr'
        readOnly
        value={profile.email}
      />
    </div>
  );
}
export default function UserProfileForm() {
  const { profile, user, notify, refreshSession, t } = useUserContext();
  const action = useAction();
  const [initial, setInitial] = useState(profile);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = profileSchema.safeParse(
      Object.fromEntries(new FormData(event.currentTarget)),
    );
    if (!input.success) return action.setError('invalid');
    void action.run(async () => {
      const saved = await api<IProfile>(user, 'user/update', 'PATCH', {
        ...input.data,
        revision: initial.revision,
      });
      setInitial(saved);
      await refreshSession();
      notify('saved');
    });
  }
  return (
    <div className='narrow'>
      <Heading title='profile' />
      {process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === demoProject && (
        <ProfileAvatar key={user.uid} />
      )}
      <form className='stack' noValidate onSubmit={submit}>
        <Panel title='contact'>
          <ContactFields profile={initial} />
        </Panel>
        <FormActions busy={action.busy} error={action.error}>
          <Button type='submit' disabled={action.busy} variant='contained'>
            {t('save')}
          </Button>
        </FormActions>
      </form>
      {demoSignInMethods && (
        <Box sx={{ mt: 2.5 }}>
          <SignInMethods />
        </Box>
      )}
    </div>
  );
}
