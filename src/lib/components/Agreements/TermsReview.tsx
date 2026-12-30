import { useEffect, useRef } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import { useLanguage } from '@/lib/context/userContext';
import type { ICopy } from '@/lib/boarding/agreement';
import type { ITermsEditor, ITermsChange } from '@/lib/boarding/terms';
import type { IKey } from '@/lib/boarding/catalog';
import { Problem } from '../common/Boarding';
import { AgreementText } from './Agreements';
import styles from './Terms.module.css';

type IRelease = Exclude<ITermsChange, { action: 'saveDraft' }>;
export type IReview = {
  title: IKey;
  copy?: Pick<ICopy, 'locale' | 'text' | 'version'>;
  active?: ITermsEditor['active'];
  change?: IRelease;
};

export function Versions({
  active,
  read,
}: {
  active: ITermsEditor['active'];
  read?: (copy: ICopy) => void;
}) {
  const { t } = useLanguage();
  return (
    <div className={styles.versions}>
      {(['he', 'en'] as const).map((locale) => {
        const copy = active[locale];
        const label = t(locale === 'he' ? 'hebrew' : 'english');
        return (
          <div key={locale} className={styles.version}>
            <div>
              <b>{label}</b>
              <span>
                <bdi>{copy?.version ?? t('unpublished')}</bdi>
              </span>
            </div>
            {read && copy && (
              <Button
                aria-label={t('readTerms') + ' · ' + label}
                onClick={() => read(copy)}
              >
                {t('readTerms')}
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Keep the reviewed text and revisions together even if a focus refresh
// loads someone else's changes while this dialog is open.
export function TermsReview({
  review,
  error,
  busy,
  onClose,
  confirm,
}: {
  review: IReview;
  error?: IKey;
  busy: boolean;
  onClose: () => void;
  confirm: (change: IRelease) => void;
}) {
  const { t, lang } = useLanguage();
  const { change, active, copy } = review;
  const cancel = useRef<HTMLButtonElement>(null);
  // A failed confirmation disables the focused button. Keep keyboard focus
  // inside the dialog so Escape and the remaining action are available.
  useEffect(() => {
    if (error && !busy) cancel.current?.focus();
  }, [error, busy]);
  return (
    <Dialog
      open
      dir={lang === 'he' ? 'rtl' : 'ltr'}
      aria-labelledby='terms-title'
      onClose={() => !busy && onClose()}
      fullWidth
      maxWidth='sm'
    >
      <DialogTitle id='terms-title'>{t(review.title)}</DialogTitle>
      <DialogContent>
        <div className='stack small'>
          {copy && <AgreementText internal copy={copy} />}
          {change?.action === 'activate' && <p>{t('activationHelp')}</p>}
          {active && (
            <>
              <Versions active={active} />
              <p>{t('policyHelp')}</p>
              {change?.action === 'setRequired' &&
                change.required &&
                (!active.he || !active.en) && (
                  <Alert severity='warning'>{t('missingTerms')}</Alert>
                )}
            </>
          )}
          <Problem code={error} />
          {error && <p>{t('reviewAgain')}</p>}
        </div>
      </DialogContent>
      <DialogActions disableSpacing sx={{ flexWrap: 'wrap', gap: 1, p: 2 }}>
        <Button ref={cancel} onClick={onClose} disabled={busy}>
          {t(change ? 'cancel' : 'closeTerms')}
        </Button>
        {error && (
          <Button disabled={busy} onClick={onClose}>
            {t('refresh')}
          </Button>
        )}
        {change && (
          <Button
            variant='contained'
            disabled={busy || !!error}
            onClick={() => confirm(change)}
          >
            {t(
              change.action === 'activate'
                ? 'activateTerms'
                : change.required
                  ? 'requireTerms'
                  : 'optionalTerms',
            )}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
