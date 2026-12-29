import { signInMethodsEnabled } from '@/lib/firebase/featureFlags';
import { useState, type FormEvent, type PropsWithChildren } from 'react';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import Button from '@mui/material/Button';
import { useLanguage } from '@/lib/context/userContext';
import {
  authCode,
  assertSignInOrigin,
  rememberGoogleCollision,
  sendEmailLink,
} from '@/lib/firebase/signInMethods';
import { clientAuth } from '@/lib/firebase';
import { mcpHandoffId, rememberMcpHandoff } from '@/lib/boarding/mcpHandoff';
import type { IKey } from '@/lib/boarding/catalog';
import { Brand, LanguageButton, Field, Problem } from '../common/Boarding';

export function AuthCard({ children }: PropsWithChildren) {
  return (
    <main className='loginShell'>
      <div className='loginHeader'>
        <Brand />
        <LanguageButton />
      </div>
      <div className='loginCard'>
        <div className='illustration' aria-hidden='true' />
        {children}
      </div>
    </main>
  );
}

export function LoginModal({
  handoffLogin = false,
}: { handoffLogin?: boolean } = {}) {
  const { t } = useLanguage();
  const [signup, setSignup] = useState(false);
  const [error, setError] = useState<IKey>();
  const [busy, setBusy] = useState(false);
  const [emailMode, setEmailMode] = useState(handoffLogin);
  const [sent, setSent] = useState(false);

  async function google() {
    setBusy(true);
    setError(undefined);
    try {
      assertSignInOrigin();
      const result = await signInWithPopup(
        clientAuth(),
        new GoogleAuthProvider(),
      );
      if (!result.user.emailVerified) {
        await signOut(clientAuth());
        setError('providerRecovery');
      }
    } catch (failure) {
      rememberGoogleCollision(failure);
      const code = authCode(failure);
      setError(
        code === 'auth/popup-blocked'
          ? 'googleBlocked'
          : code === 'auth/popup-closed-by-user' ||
              code === 'auth/cancelled-popup-request'
            ? 'googleClosed'
            : 'providerRecovery',
      );
    } finally {
      setBusy(false);
    }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email')).trim(),
      password = String(data.get('password'));
    if (emailMode) {
      if (!event.currentTarget.checkValidity()) {
        event.currentTarget.reportValidity();
        return;
      }
      setBusy(true);
      setError(undefined);
      try {
        const handoff =
          handoffLogin && mcpHandoffId.safeParse(window.location.hash.slice(1));
        if (handoff && handoff.success) rememberMcpHandoff(handoff.data);
        await sendEmailLink(email, !!handoff && handoff.success);
        setSent(true);
      } catch {
        setError('emailLinkError');
      } finally {
        setBusy(false);
      }
      return;
    }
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
    <AuthCard>
      <form noValidate onSubmit={submit} className='stack'>
        <div>
          <h1>{t(signup ? 'join' : 'welcome')}</h1>
          <p>
            {t(
              handoffLogin && emailMode
                ? 'mcpVerifyHandoff'
                : signup
                  ? 'signupHelp'
                  : 'signinHelp',
            )}
          </p>
        </div>
        <Field
          label='email'
          name='email'
          type='email'
          dir='ltr'
          autoComplete='email'
          required
        />
        {!emailMode && (
          <Field
            label='password'
            name='password'
            type='password'
            dir='ltr'
            autoComplete={signup ? 'new-password' : 'current-password'}
            required
          />
        )}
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
        {emailMode && sent && <p aria-live='polite'>{t('emailLinkSent')}</p>}
        <Button variant='contained' type='submit' disabled={busy} fullWidth>
          {t(
            busy
              ? 'loading'
              : emailMode
                ? 'sendEmailLink'
                : signup
                  ? 'signup'
                  : 'signin',
          )}
        </Button>
        {signInMethodsEnabled && !signup && (
          <>
            <Button
              type='button'
              variant='outlined'
              disabled={busy}
              onClick={() => {
                setEmailMode(!emailMode);
                setError(undefined);
                setSent(false);
              }}
            >
              {t(emailMode ? 'usePassword' : 'useEmailLink')}
            </Button>
            <Button
              type='button'
              variant='outlined'
              disabled={busy}
              onClick={google}
            >
              {t('continueGoogle')}
            </Button>
          </>
        )}
        {!emailMode && (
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
        )}
      </form>
    </AuthCard>
  );
}
