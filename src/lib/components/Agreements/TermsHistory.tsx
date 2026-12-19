import type { ITermEvent } from '@/lib/boarding/terms';
import { displayTimestamp } from '@/lib/boarding/dates';
import { useLanguage } from '@/lib/context/userContext';
import { Panel } from '../common/Boarding';
import styles from './Terms.module.css';

const labels = {
  saveDraft: 'draftSaved',
  activate: 'termsActivated',
  setRequired: 'policyChanged',
} as const;
const languages = {
  he: 'hebrew',
  en: 'english',
  both: 'bothLanguages',
} as const;

function Change({ event }: { event: ITermEvent }) {
  const { t, lang } = useLanguage();
  const { action, locale, before, after } = event;
  function value(state: ITermEvent['before']) {
    if (locale === 'both')
      return t(state.required ? 'termsRequired' : 'termsOptional');
    const version = action === 'saveDraft' ? state.draft : state.active[locale];
    return version?.version ?? '—';
  }
  return (
    <li className={styles.entry}>
      <div className='spread'>
        <b>
          {t(labels[action])} · {t(languages[locale])}
        </b>
        <span>
          <bdi>{value(before)}</bdi> {lang === 'he' ? '←' : '→'}{' '}
          <bdi>{value(after)}</bdi>
        </span>
      </div>
      <small>
        <bdi>{event.actorId}</bdi> ·{' '}
        <time dateTime={event.at}>{displayTimestamp(event.at, lang)}</time>
      </small>
    </li>
  );
}

export default function TermsHistory({ history }: { history: ITermEvent[] }) {
  const { t } = useLanguage();
  return (
    <Panel title='termsHistory'>
      {!history.length ? (
        <p>{t('noTermsHistory')}</p>
      ) : (
        <div className='stack small'>
          <p>{t('termsHistoryHelp')}</p>
          <ol
            className={styles.changes}
            aria-label={t('termsHistory')}
            tabIndex={0}
          >
            {history.map((event) => (
              <Change key={event.id} event={event} />
            ))}
          </ol>
        </div>
      )}
    </Panel>
  );
}
