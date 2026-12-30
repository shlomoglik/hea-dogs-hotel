import { signInMethodsEnabled } from '@/lib/firebase/featureFlags';
import { clientAuth } from '@/lib/firebase';
import type { AppProps } from 'next/app';
import { useMemo, useState, type PropsWithChildren } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { createTheme, ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import Snackbar from '@mui/material/Snackbar';
import Button from '@mui/material/Button';
import { signOut, type User } from 'firebase/auth';
import '@fontsource/assistant/400.css';
import '@fontsource/assistant/600.css';
import '@fontsource/assistant/700.css';
import '@fontsource/assistant/800.css';
import './boarding.css';
import { useAuth } from '@/lib/hooks/useAuth';
import {
  LocaleProvider,
  UserProvider,
  useLanguage,
} from '@/lib/context/userContext';
import { useResource } from '@/lib/boarding/client';
import type { ISession } from '@/lib/boarding/model';
import type { IKey } from '@/lib/boarding/catalog';
import { LoginModal } from '@/lib/components/LoginModal';
import BasePage from '@/lib/components/BasePage';
import { Loading, Problem } from '@/lib/components/common/Boarding';

function Account({ user, children }: PropsWithChildren<{ user: User }>) {
  const session = useResource<ISession>(user, 'user');
  const { t } = useLanguage();
  const { pathname, isReady } = useRouter();
  const [notice, notify] = useState<IKey>();
  if (session.error)
    return (
      <main className='narrow stack'>
        <Problem code={session.error} retry={session.refresh} />
        <Button onClick={() => signOut(clientAuth())}>{t('signout')}</Button>
      </main>
    );
  if (!session.data || !isReady) return <Loading />;
  const denied =
    pathname.startsWith('/app/admin') &&
    (session.data.role === 'customer' ||
      (pathname.startsWith('/app/admin/settings') &&
        session.data.role !== 'admin'));
  return (
    <UserProvider
      value={{ user, ...session.data, notify, refreshSession: session.refresh }}
    >
      <BasePage>{denied ? <Problem code='forbidden' /> : children}</BasePage>
      <Snackbar
        open={!!notice}
        autoHideDuration={3200}
        message={notice ? t(notice) : ''}
        onClose={() => notify(undefined)}
      />
    </UserProvider>
  );
}
function Shell({
  children,
  handoffLogin,
}: PropsWithChildren<{ handoffLogin?: boolean }>) {
  const { lang } = useLanguage();
  const { pathname } = useRouter();
  const { loading, failed, user } = useAuth();
  const theme = useMemo(
    () =>
      createTheme({
        direction: lang === 'he' ? 'rtl' : 'ltr',
        palette: {
          primary: { main: '#145744' },
          background: { default: '#f7f8f3' },
          text: { primary: '#19372e' },
        },
        shape: { borderRadius: 12 },
        typography: {
          fontFamily: 'Assistant, Arial, sans-serif',
          button: { textTransform: 'none', fontWeight: 700, fontSize: '1rem' },
        },
        components: {
          MuiButton: {
            defaultProps: { disableElevation: true },
            styleOverrides: {
              root: { minHeight: 44, paddingInline: 18, gap: 6 },
            },
          },
        },
      }),
    [lang],
  );
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <div dir={theme.direction} lang={lang} className='app'>
        {loading ? (
          <Loading />
        ) : failed ? (
          <main className='narrow'>
            <Problem
              code='unavailable'
              retry={() => window.location.reload()}
            />
          </main>
        ) : signInMethodsEnabled && pathname === '/auth/email' ? (
          children
        ) : user ? (
          <Account key={user.uid} user={user}>
            {children}
          </Account>
        ) : (
          <LoginModal handoffLogin={handoffLogin} />
        )}
      </div>
    </ThemeProvider>
  );
}
export default function App({ Component, pageProps }: AppProps) {
  return (
    <LocaleProvider>
      <Head>
        <title>HEA Dogs Hotel</title>
        <meta name='viewport' content='width=device-width, initial-scale=1' />
        <link rel='icon' href='/hea.svg' type='image/svg+xml' />
      </Head>
      <Shell handoffLogin={pageProps.mcpHandoffLogin === true}>
        <Component {...pageProps} />
      </Shell>
    </LocaleProvider>
  );
}
