import Link from 'next/link';
import { useState, useCallback } from 'react';
import Button from '@mui/material/Button';
import {
  capabilities,
  needs,
  presets,
  type Capability,
  type AccountAccess,
  type Directory,
} from '@/lib/boarding/access';
import { useUserContext } from '@/lib/context/userContext';
import { api, useResource } from '@/lib/boarding/client';
import {
  Field,
  Heading,
  Panel,
  Loaded,
  Problem,
  useAction,
} from '@/lib/components/common/Boarding';

function Edit({
  account,
  close,
}: {
  account: AccountAccess;
  close: () => void;
}) {
  const { t, user, notify } = useUserContext();
  const [keys, select] = useState(account.capabilities);
  const [preview, review] = useState(false);
  const action = useAction();
  const changed = capabilities.some(
    (k) => keys.includes(k) !== account.capabilities.includes(k),
  );
  function summary(list: Capability[]) {
    return list.length ? (
      <ul>
        {list.map((k) => (
          <li key={k}>{t(k)}</li>
        ))}
      </ul>
    ) : (
      <p>{t('ordinary')}</p>
    );
  }
  function save() {
    void action.run(async () => {
      await api(user, 'admin/access/change', 'POST', {
        uid: account.uid,
        revision: account.revision,
        capabilities: keys,
      });
      notify('saved');
      close();
    });
  }
  return (
    <section className='stack small'>
      <div className='spread'>
        <h2 dir='auto'>{account.name || account.email}</h2>
        <Button disabled={action.busy} onClick={close}>
          {t('back')}
        </Button>
      </div>
      {account.name && <bdi>{account.email}</bdi>}
      <Panel title='accessCurrent'>{summary(account.capabilities)}</Panel>
      {preview ? (
        <Panel title='accessAfter'>{summary(keys)}</Panel>
      ) : (
        <>
          <p>{t('accessPresets')}</p>
          <div className='actions'>
            <Button variant='outlined' onClick={() => select([])}>
              {t('ordinary')}
            </Button>
            {!account.disabled &&
              (['staff', 'termsAuthor', 'termsPublisher'] as const).map((k) => (
                <Button
                  key={k}
                  variant='outlined'
                  onClick={() => select(presets[k])}
                >
                  {t(k)}
                </Button>
              ))}
          </div>
          {!account.disabled &&
            (['operations', 'settings', 'agreement'] as const).map(
              (title, i) => (
                <Panel key={title} title={title}>
                  {capabilities
                    .slice([0, 5, 9][i], [5, 9, capabilities.length][i])
                    .map((k) => {
                      const required = needs[k];
                      return (
                        <label key={k} className='dogOption'>
                          <input
                            type='checkbox'
                            checked={keys.includes(k)}
                            disabled={!!required && !keys.includes(required)}
                            onChange={(e) =>
                              select(
                                e.target.checked
                                  ? [...keys, k]
                                  : keys.filter(
                                      (key) => key !== k && needs[key] !== k,
                                    ),
                              )
                            }
                          />
                          <span>
                            {t(k)}
                            {required && !keys.includes(required) && (
                              <small>
                                {t('accessNeeds')} · {t(required)}
                              </small>
                            )}
                          </span>
                        </label>
                      );
                    })}
                </Panel>
              ),
            )}
        </>
      )}
      <Problem code={action.error} />
      {action.error ? (
        <Button onClick={close}>{t('accessRecheck')}</Button>
      ) : (
        <div className='actions'>
          {preview && (
            <Button disabled={action.busy} onClick={() => review(false)}>
              {t('cancel')}
            </Button>
          )}
          <Button
            variant='contained'
            disabled={!changed || action.busy}
            onClick={() => (preview ? save() : review(true))}
          >
            {t(preview ? 'save' : 'accessPreview')}
          </Button>
        </div>
      )}
    </section>
  );
}

export default function UserAccess() {
  const { user, t } = useUserContext();
  const [search, setSearch] = useState('');
  const [q, query] = useState('');
  const [pages, page] = useState<string[]>([]);
  const [selected, choose] = useState<AccountAccess>();
  const cursor = pages.at(-1);
  const searchPage = useCallback(
    () => api<Directory>(user, 'admin/access/search', 'POST', { q, cursor }),
    [user, q, cursor],
  );
  const resource = useResource<Directory>(
    user,
    JSON.stringify([q, cursor]),
    searchPage,
  );
  return (
    <div className='narrow stack' style={{ overflowWrap: 'anywhere' }}>
      <Link href='/app/admin/settings'>{t('settings')}</Link>
      <Heading title='userAccess' />
      {selected ? (
        <Edit
          account={selected}
          close={() => {
            choose(undefined);
            void resource.refresh();
          }}
        />
      ) : (
        <>
          <form
            className='actions'
            onSubmit={(e) => {
              e.preventDefault();
              query(search.trim());
              page([]);
            }}
          >
            <Field
              label='accessSearch'
              maxLength={160}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Button type='submit' variant='contained'>
              {t('findUsers')}
            </Button>
          </form>
          <Loaded resource={resource}>
            {({ items, next }) => (
              <div className='stack small'>
                {!items.length && <p>{t('accessEmpty')}</p>}
                {items.map((account) => (
                  <article key={account.uid} className='panel spread'>
                    <div>
                      <b dir='auto'>{account.name || account.email || '—'}</b>
                      {account.name && (
                        <p>
                          <bdi>{account.email}</bdi>
                        </p>
                      )}
                      <small>
                        {t(account.disabled ? 'userDisabled' : 'userEnabled')} ·{' '}
                        {t(
                          account.role === 'admin'
                            ? 'protectedAdmin'
                            : !account.supported
                              ? 'unsupportedUid'
                              : account.role === 'staff'
                                ? 'staff'
                                : account.capabilities.length
                                  ? 'delegated'
                                  : 'ordinary',
                        )}
                      </small>
                    </div>
                    {account.role !== 'admin' && account.supported && (
                      <Button
                        variant='outlined'
                        onClick={() => choose(account)}
                      >
                        {t('edit')}
                      </Button>
                    )}
                  </article>
                ))}
                <div className='actions'>
                  {!!pages.length && (
                    <Button onClick={() => page(pages.slice(0, -1))}>
                      {t('back')}
                    </Button>
                  )}
                  {next && (
                    <Button onClick={() => page([...pages, next])}>
                      {t('moreUsers')}
                    </Button>
                  )}
                </div>
              </div>
            )}
          </Loaded>
        </>
      )}
    </div>
  );
}
