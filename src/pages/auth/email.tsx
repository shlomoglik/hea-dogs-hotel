import { signInMethodsEnabled } from '@/lib/firebase/featureFlags';
import { useState, type FormEvent } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import Button from '@mui/material/Button';
import { isSignInWithEmailLink, signInWithEmailLink } from 'firebase/auth';
import { useLanguage } from '@/lib/context/userContext';
import { clientAuth } from '@/lib/firebase';
import {
  completeAccountEmailLink,
  assertSignInOrigin,
} from '@/lib/firebase/signInMethods';
import { AuthCard } from '@/lib/components/LoginModal/LoginModal';
import { Field, Problem } from '@/lib/components/common/Boarding';
import {
  mcpHandoffPath,
  rememberedMcpHandoff,
} from '@/lib/boarding/mcpHandoff';
import type { IKey } from '@/lib/boarding/catalog';

export default function EmailLinkPage() {
  const { t } = useLanguage();
  const router = useRouter();
  const [error, setError] = useState<IKey>();
  const [busy, setBusy] = useState(false);
  const intent =
    typeof router.query.heaLinkIntent === 'string'
      ? router.query.heaLinkIntent
      : '';

  if (!signInMethodsEnabled) return <Problem code='unavailable' />;

  async function complete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get('email')).trim();
    const href = window.location.href;
    const auth = clientAuth();
    setError(undefined);
    if (!isSignInWithEmailLink(auth, href)) return setError('emailLinkInvalid');
    if (!intent && auth.currentUser) return setError('emailLinkWrongSession');
    setBusy(true);
    try {
      assertSignInOrigin();
      if (intent) {
        await completeAccountEmailLink(auth.currentUser, email, href, intent);
      } else {
        await signInWithEmailLink(auth, email, href);
      }
      const handoff =
        !intent &&
        router.query.heaMcpResume === '1' &&
        process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === 'demo-hea-boarding'
          ? rememberedMcpHandoff()
          : '';
      await router.replace(
        intent
          ? '/app/settings/me'
          : handoff
            ? mcpHandoffPath + '#' + handoff
            : '/',
      );
    } catch {
      setError('emailLinkInvalid');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard>
      <Head>
        <meta name='referrer' content='no-referrer' />
      </Head>
      <form className='stack' onSubmit={complete}>
        <div>
          <h1>{t(intent ? 'linkAccountEmail' : 'finishEmailLink')}</h1>
          <p>{t('confirmLinkEmail')}</p>
        </div>
        <Field
          label='email'
          name='email'
          type='email'
          autoComplete='email'
          dir='ltr'
          required
        />
        <Problem code={error} />
        <Button type='submit' variant='contained' disabled={busy}>
          {t(busy ? 'loading' : 'confirmAction')}
        </Button>
        <Button
          type='button'
          onClick={() => void router.replace('/')}
          disabled={busy}
        >
          {t('cancel')}
        </Button>
      </form>
    </AuthCard>
  );
}
