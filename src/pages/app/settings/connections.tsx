import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { GetServerSideProps } from 'next';
import { Button, Checkbox, FormControlLabel } from '@mui/material';
import { localMcpConnectionsEnabled } from '@/lib/api/localMcpConnections';
import { localOidcBrowserIssuer } from '@/lib/api/localOidcInteraction';
import { BoardingError } from '@/lib/boarding/model';
import { api, useResource } from '@/lib/boarding/client';
import type { IKey } from '@/lib/boarding/catalog';
import { displayTimestamp } from '@/lib/boarding/dates';
import type { McpConnection, McpScope } from '@/lib/boarding/mcpConnections';
import {
  Heading,
  Loaded,
  Panel,
  Problem,
  useAction,
} from '@/lib/components/common/Boarding';
import { useUserContext } from '@/lib/context/userContext';

export const getServerSideProps: GetServerSideProps = async ({ res }) => {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  return localMcpConnectionsEnabled()
    ? { props: { oidcIssuer: localOidcBrowserIssuer() } }
    : { notFound: true };
};

const scopeLabel: Record<McpScope, IKey> = {
  'bookings:read': 'mcpReadBookings',
  'bookings:discover': 'mcpDiscoverBookings',
  'handoffs:read': 'mcpSuggestHandoffs',
  'dogs:read': 'mcpReadDogs',
  'dogs:profile:read': 'mcpReadDogProfile',
  'drafts:create': 'mcpCreateDraft',
  'drafts:update': 'mcpEditDraft',
  'dogs:create': 'mcpCreateDog',
  'dogs:update': 'mcpEditDog',
};

const stateLabel: Record<McpConnection['state'], IKey> = {
  pending: 'mcpPending',
  active: 'mcpActive',
  revoked: 'mcpRevoked',
  expired: 'mcpExpired',
};

function ConnectionCard({
  entry,
  refresh,
  proceed,
}: {
  entry: McpConnection;
  refresh: () => Promise<void>;
  proceed?: () => Promise<void>;
}) {
  const { user, t, lang } = useUserContext();
  const [selected, setSelected] = useState<McpScope[]>([]);
  const [consent, setConsent] = useState(false);
  const action = useAction();
  const pending = entry.state === 'pending';
  const timestamp = new Date(entry.expires).toISOString();

  function change(kind: 'allow' | 'revoke') {
    void action.run(async () => {
      const input =
        kind === 'allow'
          ? { action: kind, id: entry.id, scopes: selected, consent }
          : { action: kind, id: entry.id };
      await api(user, 'user/mcp-connections/change', 'PATCH', input);
      await refresh();
      if (proceed) await proceed();
    });
  }

  return (
    <Panel title={stateLabel[entry.state]}>
      <div className='stack'>
        <div>
          <strong dir='ltr'>{entry.client}</strong>
        </div>
        <div>
          {t('mcpExpires')}{' '}
          <time dateTime={timestamp}>{displayTimestamp(timestamp, lang)}</time>
        </div>
        {pending ? (
          <>
            <fieldset disabled={action.busy}>
              <legend>{t('mcpChooseScopes')}</legend>
              <div className='stack'>
                {entry.scopes.map((scope) => (
                  <FormControlLabel
                    key={scope}
                    label={t(scopeLabel[scope])}
                    control={
                      <Checkbox
                        checked={selected.includes(scope)}
                        onChange={(_, checked) => {
                          setSelected((current) =>
                            checked
                              ? [...current, scope]
                              : current.filter((item) => item !== scope),
                          );
                          setConsent(false);
                        }}
                      />
                    }
                  />
                ))}
              </div>
            </fieldset>
            <FormControlLabel
              label={t('mcpConsent')}
              control={
                <Checkbox
                  checked={consent}
                  disabled={action.busy || !selected.length}
                  onChange={(_, checked) => setConsent(checked)}
                />
              }
            />
            <Button
              variant='contained'
              disabled={action.busy || !selected.length || !consent}
              onClick={() => change('allow')}
            >
              {t('mcpAllow')}
            </Button>
          </>
        ) : (
          <ul>
            {entry.scopes.map((scope) => (
              <li key={scope}>{t(scopeLabel[scope])}</li>
            ))}
          </ul>
        )}
        {(pending || entry.state === 'active') && (
          <Button disabled={action.busy} onClick={() => change('revoke')}>
            {t(pending ? 'mcpDecline' : 'mcpRevoke')}
          </Button>
        )}
        <Problem code={action.error} />
      </div>
    </Panel>
  );
}

const oidcFragment =
  /^#oidc=([A-Za-z0-9_-]{16,128})\.([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})$/;

function OidcConsent({ issuer, proof }: { issuer: string; proof: string[] }) {
  const { user, t } = useUserContext();
  const [connectionId, setConnectionId] = useState<string>();
  const action = useAction();
  const resource = useResource<McpConnection[]>(user, 'user/mcp-connections');
  const [interaction, handle, csrf] = proof;

  async function send(step: 'review' | 'continue' | 'cancel') {
    const response = await fetch(issuer + '/interaction/' + interaction, {
      method: 'POST',
      credentials: 'include',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + (await user.getIdToken()),
      },
      body: JSON.stringify({ action: step, handle, csrf }),
    });
    if (!response.ok) throw new BoardingError('forbidden', 403);
    const data = await response.json();
    if (
      typeof data.connectionId === 'string' &&
      /^[a-f0-9]{64}$/.test(data.connectionId)
    ) {
      setConnectionId(data.connectionId);
      await resource.refresh();
    } else {
      const next = new URL(data.next);
      if (next.origin !== issuer || !next.pathname.startsWith('/auth/'))
        throw new BoardingError('forbidden', 403);
      window.location.assign(next.href);
    }
  }

  return (
    <div className='stack'>
      {!connectionId ? (
        <>
          <p>{t('mcpHandoffHelp')}</p>
          <Button
            disabled={action.busy}
            onClick={() => void action.run(() => send('review'))}
          >
            {t('mcpReviewHandoff')}
          </Button>
          <Button
            disabled={action.busy}
            onClick={() => void action.run(() => send('cancel'))}
          >
            {t('mcpDecline')}
          </Button>
        </>
      ) : (
        <Loaded resource={resource}>
          {(entries) => {
            const entry = entries.find(({ id }) => id === connectionId);
            return entry ? (
              <>
                <ConnectionCard
                  key={entry.id + entry.state}
                  entry={entry}
                  refresh={resource.refresh}
                  proceed={() => send('continue')}
                />
                {entry.state !== 'pending' && (
                  <Button
                    disabled={action.busy}
                    onClick={() => void action.run(() => send('continue'))}
                  >
                    {t('mcpReturnToAssistant')}
                  </Button>
                )}
              </>
            ) : (
              <Problem code='mcpHandoffUnavailable' />
            );
          }}
        </Loaded>
      )}
      <Problem code={action.error} />
    </div>
  );
}

function CustomerConnections() {
  const { user, t } = useUserContext();
  const resource = useResource<McpConnection[]>(user, 'user/mcp-connections');
  return (
    <Loaded resource={resource}>
      {(entries) =>
        entries.length ? (
          entries.map((entry) => (
            <ConnectionCard
              key={entry.id + entry.state}
              entry={entry}
              refresh={resource.refresh}
            />
          ))
        ) : (
          <p>{t('mcpNoConnections')}</p>
        )
      }
    </Loaded>
  );
}

export default function ConnectionSettings({
  oidcIssuer,
}: {
  oidcIssuer?: string | null;
}) {
  const { role, t, user, capabilities } = useUserContext();
  const [proof, setProof] = useState<string[]>();
  useEffect(() => {
    if (!oidcIssuer) return;
    const fragment = oidcFragment.exec(window.location.hash);
    if (!fragment) return;
    window.history.replaceState(
      window.history.state,
      '',
      window.location.pathname,
    );
    queueMicrotask(() => setProof(fragment.slice(1)));
  }, [oidcIssuer]);
  return (
    <div className='narrow stack'>
      <Link href='/app'>{t('home')}</Link>
      <Heading title='mcpConnections' subtitle={t('mcpLocalOnly')} />
      {role === 'customer' && !capabilities.length ? (
        <>
          <Panel title='mcpGuide'>
            <ol>
              <li>{t('mcpGuideStart')}</li>
              <li>{t('mcpGuideAllow')}</li>
              <li>{t('mcpGuideRevoke')}</li>
            </ol>
          </Panel>
          {user.emailVerified ? (
            oidcIssuer && proof ? (
              <OidcConsent key={user.uid} issuer={oidcIssuer} proof={proof} />
            ) : (
              <CustomerConnections key={user.uid} />
            )
          ) : (
            <Problem code='mcpVerifyHandoff' />
          )}
        </>
      ) : (
        <Problem code='forbidden' />
      )}
    </div>
  );
}
