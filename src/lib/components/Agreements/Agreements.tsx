import { useState } from 'react';
import Link from 'next/link';

import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import { useUserContext, useLanguage } from '@/lib/context/userContext';
import { useResource } from '@/lib/boarding/client';
import { displayTimestamp } from '@/lib/boarding/dates';
import type { IBooking } from '@/lib/boarding/model';
import {
  type ICopy,
  type IOffer,
  type IAgreementSummary,
} from '@/lib/boarding/agreement';
import { Detail, Panel, Loaded } from '../common/Boarding';

export function AgreementText({
  copy,
  internal = false,
}: {
  internal?: boolean;
  copy: Pick<ICopy, 'text' | 'locale' | 'version'>;
}) {
  const { t } = useLanguage();
  return (
    <div className='stack small'>
      <b>
        {internal && (
          <>
            {t('version')} <bdi>{copy.version}</bdi> ·{' '}
          </>
        )}
        {t(copy.locale === 'he' ? 'hebrew' : 'english')}
      </b>
      <p
        lang={copy.locale}
        dir={copy.locale === 'he' ? 'rtl' : 'ltr'}
        className='agreementText'
      >
        {copy.text}
      </p>
    </div>
  );
}

export function AgreementChoice({
  offer,
  checked,
  change,
}: {
  offer: IOffer;
  checked: boolean;
  change: (value: boolean) => void;
}) {
  const { t } = useLanguage();
  if (!offer.copy)
    return offer.required ? (
      <Alert severity='warning'>{t('noApprovedAgreement')}</Alert>
    ) : null;
  return (
    <Panel title='agreement'>
      <div className='stack small'>
        <AgreementText copy={offer.copy} />
        <label className='dogOption'>
          <input
            type='checkbox'
            checked={checked}
            onChange={(e) => change(e.target.checked)}
          />
          <span>
            {t('acknowledge')}{' '}
            <small>
              {t(offer.required ? 'neededToSubmit' : 'optionalAgreement')}
            </small>
          </span>
        </label>
      </div>
    </Panel>
  );
}

function OriginalCopy({
  booking,
  internal = false,
}: {
  booking: IBooking;
  internal?: boolean;
}) {
  const { user } = useUserContext();
  const args = new URLSearchParams({ id: booking.id });
  if (booking.ownerId !== user.uid) args.set('ownerId', booking.ownerId);
  const copy = useResource<ICopy>(user, 'agreements/recorded?' + args);
  return (
    <Loaded resource={copy}>
      {(data) => <AgreementText internal={internal} copy={data} />}
    </Loaded>
  );
}
export function RecordedAgreement({
  booking,
  internal = false,
}: {
  booking: IBooking;
  internal?: boolean;
}) {
  const { t, lang } = useLanguage();
  const [open, setOpen] = useState(false);
  const ack = booking.acknowledgement;
  if (!ack)
    return booking.status === 'draft' ? null : (
      <p>
        <small>{t('noAcknowledgement')}</small>
      </p>
    );
  return (
    <Panel title='acknowledged'>
      <div className='stack small'>
        <div className='spread'>
          <b>
            {t(ack.locale === 'he' ? 'hebrew' : 'english')}
            {internal && (
              <>
                {' '}
                · <bdi>{ack.version}</bdi>
              </>
            )}
          </b>
          <time dateTime={ack.at}>{displayTimestamp(ack.at, lang)}</time>
        </div>
        <Button aria-expanded={open} onClick={() => setOpen(!open)}>
          {t(open ? 'hideCopy' : 'viewCopy')}
        </Button>
        {open && <OriginalCopy internal={internal} booking={booking} />}
      </div>
    </Panel>
  );
}

export function AgreementSettings() {
  const { user, t } = useUserContext();
  const summary = useResource<IAgreementSummary>(user, 'admin/agreements');
  return (
    <Panel
      title='agreement'
      action={
        <Button
          component={Link}
          variant='outlined'
          href='/app/admin/settings/terms'
        >
          {t('bookingTerms')}
        </Button>
      }
    >
      <Loaded resource={summary}>
        {({ required, active }) => (
          <div className='stack small'>
            <p>{t(required ? 'neededToSubmit' : 'optionalAgreement')}</p>
            <dl>
              <Detail label='hebrew'>{active.he ?? t('unpublished')}</Detail>
              <Detail label='english'>{active.en ?? t('unpublished')}</Detail>
            </dl>
            <p>{t('agreementHelp')}</p>
          </div>
        )}
      </Loaded>
    </Panel>
  );
}
