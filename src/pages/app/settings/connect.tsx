import { useEffect, useState } from 'react';
import type { GetServerSideProps } from 'next';
import { useRouter } from 'next/router';
import Head from 'next/head';
import Button from '@mui/material/Button';
import { localMcpConnectionsEnabled } from '@/lib/api/localMcpConnections';
import { api, failure } from '@/lib/boarding/client';
import {
  forgetMcpHandoff,
  mcpHandoffId,
  rememberedMcpHandoff,
  rememberMcpHandoff,
} from '@/lib/boarding/mcpHandoff';
import type { IKey } from '@/lib/boarding/catalog';
import { Heading, Problem } from '@/lib/components/common/Boarding';
import { useUserContext } from '@/lib/context/userContext';

export const getServerSideProps: GetServerSideProps = async ({ res }) => {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  return localMcpConnectionsEnabled()
    ? { props: { mcpHandoffLogin: true } }
    : { notFound: true };
};

export default function ConnectAssistant() {
  const { user, role, t, capabilities } = useUserContext();
  const router = useRouter();
  const [id, setId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<IKey>();

  useEffect(() => {
    const fragment = window.location.hash.slice(1);
    const parsed = mcpHandoffId.safeParse(fragment || rememberedMcpHandoff());
    if (parsed.success && fragment) rememberMcpHandoff(parsed.data);
    if (fragment)
      window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname,
      );
    let current = true;
    queueMicrotask(() => {
      if (current) {
        setId(parsed.success ? parsed.data : '');
        setError(undefined);
      }
    });
    return () => {
      current = false;
    };
  }, [router.asPath]);

  async function finish(action: 'claim' | 'decline') {
    if (!id || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await api(user, 'user/mcp-connections/handoff', 'POST', { id, action });
      forgetMcpHandoff();
      await router.replace(
        action === 'claim' ? '/app/settings/connections' : '/app',
      );
    } catch (error) {
      setError(
        failure(error) === 'unavailable'
          ? 'unavailable'
          : 'mcpHandoffUnavailable',
      );
    } finally {
      setBusy(false);
    }
  }

  const eligible =
    role === 'customer' && !capabilities.length && user.emailVerified;
  return (
    <div className='narrow stack'>
      <Head>
        <meta name='referrer' content='no-referrer' />
      </Head>
      <Heading title='mcpHandoff' subtitle={t('mcpLocalOnly')} />
      {!eligible ? (
        <Problem
          code={
            role === 'customer' && !capabilities.length
              ? 'mcpVerifyHandoff'
              : 'forbidden'
          }
        />
      ) : id ? (
        <>
          <p>{t('mcpHandoffHelp')}</p>
          <Button
            variant='contained'
            disabled={busy}
            onClick={() => void finish('claim')}
          >
            {t('mcpReviewHandoff')}
          </Button>
          <Button disabled={busy} onClick={() => void finish('decline')}>
            {t('mcpDecline')}
          </Button>
          <Problem code={error} />
        </>
      ) : id === '' ? (
        <Problem code='mcpHandoffUnavailable' />
      ) : null}
    </div>
  );
}
