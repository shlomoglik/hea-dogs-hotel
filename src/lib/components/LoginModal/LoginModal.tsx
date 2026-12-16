import { useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
} from 'firebase/auth';
import Button from '@mui/material/Button';
import { useLanguage } from '@/lib/context/userContext';
import { clientAuth } from '@/lib/firebase';
import type { IKey } from '@/lib/boarding/catalog';
import { Brand, LanguageButton, Field, Problem } from '../common/Boarding';

export function LoginModal() {
  const { t } = useLanguage();
  const [signup, setSignup] = useState(false);
  const [error, setError] = useState<IKey>();
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email')).trim(),
      password = String(data.get('password'));
    if (signup && password !== data.get('repeat'))
      return setError('passwordMismatch');
    if (signup && password.length < 6) return setError('weakPassword');
    if (!email || !password) return setError('signInError');
    setBusy(true);
    setError(undefined);
    try {
      await (
        signup ? createUserWithEmailAndPassword : signInWithEmailAndPassword
      )(clientAuth(), email, password);
    } catch {
      setError(signup ? 'signupError' : 'signInError');
      setBusy(false);
    }
  }
  return (
    <main className='loginShell'>
      <div className='loginHeader'>
        <Brand />
        <LanguageButton />
      </div>
      <div className='loginCard'>
        <div className='illustration' aria-hidden='true' />
        <form noValidate onSubmit={submit} className='stack'>
          <div>
            <h1>{t(signup ? 'join' : 'welcome')}</h1>
            <p>{t(signup ? 'signupHelp' : 'signinHelp')}</p>
          </div>
          <Field
            label='email'
            name='email'
            type='email'
            dir='ltr'
            autoComplete='email'
            required
          />
          <Field
            label='password'
            name='password'
            type='password'
            dir='ltr'
            autoComplete={signup ? 'new-password' : 'current-password'}
            required
          />
          {signup && (
            <Field
              label='repeat'
              name='repeat'
              type='password'
              dir='ltr'
              autoComplete='new-password'
              required
            />
          )}
          <Problem code={error} />
          <Button variant='contained' type='submit' disabled={busy} fullWidth>
            {t(busy ? 'loading' : signup ? 'signup' : 'signin')}
          </Button>
          <div className='center'>
            {t(signup ? 'already' : 'newHere')}{' '}
            <button
              type='button'
              disabled={busy}
              className='textButton'
              onClick={() => {
                setSignup(!signup);
                setError(undefined);
              }}
            >
              {t(signup ? 'signin' : 'signup')}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
