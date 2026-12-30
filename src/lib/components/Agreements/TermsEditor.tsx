import { useState, type FormEvent } from 'react';
import Button from '@mui/material/Button';
import Alert from '@mui/material/Alert';
import { useUserContext } from '@/lib/context/userContext';
import { api } from '@/lib/boarding/client';
import type { ILocale } from '@/lib/boarding/dates';
import {
  draftFields,
  type ITermsChange,
  type ITermsEditor,
} from '@/lib/boarding/terms';
import {
  Field,
  Notes,
  FormActions,
  Panel,
  useAction,
} from '../common/Boarding';
import { TermsReview, Versions, type IReview } from './TermsReview';
import TermsHistory from './TermsHistory';
import styles from './Terms.module.css';

type IEdit = Extract<ITermsChange, { action: 'saveDraft' }>;

export default function TermsEditor({
  data,
  refresh,
}: {
  data: ITermsEditor;
  refresh: () => Promise<void>;
}) {
  const { t, lang, user, notify } = useUserContext();
  const [locale, setLocale] = useState<ILocale>(lang);
  const [edits, setEdits] = useState<Partial<Record<ILocale, IEdit>>>({});
  const [review, setReview] = useState<IReview>();
  const action = useAction();
  const saved = data.drafts[locale];
  const working: IEdit = edits[locale] ?? {
    action: 'saveDraft',
    version: saved?.version ?? '',
    text: saved?.text ?? '',
    locale,
    policyRevision: data.policyRevision,
    draftRevision: saved?.revision ?? null,
  };
  const ready = !!saved && !edits[locale];
  const canActivate = data.canPublish && ready;
  const missing = !data.active.he || !data.active.en;
  const policyAction = data.required ? 'optionalTerms' : 'requireTerms';

  function edit(values: Partial<Pick<IEdit, 'version' | 'text'>>) {
    // A local edit retains the revisions it started from across focus and
    // language changes. Saving one language never clears the other buffer.
    setEdits({ ...edits, [locale]: { ...working, ...values } });
    action.setError(undefined);
  }
  function valid() {
    if (!draftFields.shape.version.safeParse(working.version).success) {
      action.setError('invalidTermsVersion');
      return false;
    }
    if (!draftFields.shape.text.safeParse(working.text).success) {
      action.setError('invalidTermsText');
      return false;
    }
    if (
      saved &&
      working.version === saved.version &&
      working.text !== saved.text
    ) {
      action.setError('versionInUse');
      return false;
    }
    action.setError(undefined);
    return true;
  }
  function preview() {
    if (!valid()) return;
    setReview({
      title: canActivate
        ? 'reviewTerms'
        : ready
          ? 'savedPreview'
          : 'localPreview',
      copy: working,
      change: canActivate
        ? {
            action: 'activate',
            locale,
            version: saved.version,
            digest: saved.digest,
            draftRevision: saved.revision,
            policyRevision: data.policyRevision,
          }
        : undefined,
    });
  }
  function change(input: ITermsChange) {
    void action.run(async () => {
      await api(user, 'admin/agreements/change', 'POST', input);
      await refresh();
      if (input.action === 'saveDraft')
        setEdits((old) => ({ ...old, [input.locale]: undefined }));
      setReview(undefined);
      notify(
        input.action === 'saveDraft'
          ? 'draftSaved'
          : input.action === 'activate'
            ? 'termsActivated'
            : 'policyChanged',
      );
    });
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (data.canEdit && valid() && !ready) change(working);
  }

  return (
    <div className='stack'>
      <div className={styles.workspace}>
        <Panel title='termsDraft'>
          <form className='stack small' noValidate onSubmit={submit}>
            <div
              role='group'
              aria-label={t('termsLocale')}
              className={styles.picker}
            >
              {(['he', 'en'] as const).map((code) => (
                <Button
                  key={code}
                  type='button'
                  disabled={action.busy}
                  aria-pressed={code === locale}
                  variant={code === locale ? 'contained' : 'text'}
                  onClick={() => {
                    setLocale(code);
                    action.setError(undefined);
                  }}
                >
                  {t(code === 'he' ? 'hebrew' : 'english')}
                </Button>
              ))}
            </div>
            <p>{t(data.canEdit ? 'termsVersionHelp' : 'readTerms')}</p>
            <div>
              <Field
                label='version'
                required
                dir='ltr'
                maxLength={80}
                autoComplete='off'
                value={working.version}
                disabled={action.busy || !data.canEdit}
                aria-invalid={
                  action.error === 'invalidTermsVersion' ||
                  action.error === 'versionInUse'
                }
                aria-describedby='version-help'
                onChange={(e) => edit({ version: e.target.value })}
              />
              <small id='version-help' className={styles.help}>
                {t('draftPrivacy')}
              </small>
            </div>
            {action.error === 'versionInUse' && (
              <Button
                type='button'
                onClick={() =>
                  edit({
                    version:
                      working.version.slice(0, 68) +
                      '-' +
                      Date.now().toString(36),
                  })
                }
              >
                {t('suggestVersion')}
              </Button>
            )}
            <Notes
              label='termsText'
              lang={locale}
              dir={locale === 'he' ? 'rtl' : 'ltr'}
              rows={6}
              maxLength={100000}
              required
              value={working.text}
              disabled={action.busy || !data.canEdit}
              aria-invalid={action.error === 'invalidTermsText'}
              onChange={(e) => edit({ text: e.target.value })}
            />
            <FormActions
              busy={action.busy}
              error={review ? undefined : action.error}
            >
              {data.canEdit && (
                <Button
                  variant='contained'
                  type='submit'
                  disabled={ready || action.busy}
                >
                  {t('saveDraft')}
                </Button>
              )}
              <Button
                type='button'
                variant={canActivate ? 'contained' : 'outlined'}
                disabled={action.busy}
                onClick={preview}
              >
                {t(canActivate ? 'reviewTerms' : 'previewTerms')}
              </Button>
              {action.error === 'conflict' && (
                <Button
                  type='button'
                  onClick={() => {
                    setEdits({ ...edits, [locale]: undefined });
                    action.setError(undefined);
                    void refresh();
                  }}
                >
                  {t('discardTerms')}
                </Button>
              )}
            </FormActions>
          </form>
        </Panel>
        <div className='stack'>
          <Panel title='currentTerms'>
            <Versions
              active={data.active}
              read={(copy) => {
                action.setError(undefined);
                setReview({ title: 'currentTerms', copy });
              }}
            />
          </Panel>
          <Panel title='termsPolicyTitle'>
            <div className='stack small'>
              <b className={styles.policy}>
                {t(data.required ? 'neededToSubmit' : 'optionalAgreement')}
              </b>
              {missing && (
                <Alert severity={data.required ? 'warning' : 'info'}>
                  {t('missingTerms')}
                </Alert>
              )}
              {data.canSetPolicy ? (
                <Button
                  variant='outlined'
                  disabled={
                    action.busy ||
                    (!data.required && !data.active.en && !data.active.he)
                  }
                  onClick={() => {
                    action.setError(undefined);
                    setReview({
                      title: policyAction,
                      active: data.active,
                      change: {
                        action: 'setRequired',
                        required: !data.required,
                        policyRevision: data.policyRevision,
                      },
                    });
                  }}
                >
                  {t(policyAction)}
                </Button>
              ) : (
                <p>{t('publisherOnly')}</p>
              )}
            </div>
          </Panel>
        </div>
      </div>
      <TermsHistory history={data.history} />
      {review && (
        <TermsReview
          review={review}
          error={action.error}
          busy={action.busy}
          confirm={change}
          onClose={() => {
            if (action.error) void action.run(refresh);
            setReview(undefined);
            action.setError(undefined);
          }}
        />
      )}
    </div>
  );
}
