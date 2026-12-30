import Link from 'next/link';
import { useUserContext } from '@/lib/context/userContext';
import { useResource } from '@/lib/boarding/client';
import type { ITermsEditor } from '@/lib/boarding/terms';
import { Heading, Loaded, Refresh } from '@/lib/components/common/Boarding';
import TermsEditor from '@/lib/components/Agreements/TermsEditor';

export default function BookingTerms() {
  const { t, user } = useUserContext();
  const state = useResource<ITermsEditor>(user, 'admin/agreements/editor');
  return (
    <>
      <Link href='/app/admin/settings'>{t('settings')}</Link>
      <Heading title='bookingTerms' subtitle={t('draftPrivacy')}>
        <Refresh onClick={state.refresh} />
      </Heading>
      <Loaded resource={state}>
        {(data) => (
          <TermsEditor key={user.uid} data={data} refresh={state.refresh} />
        )}
      </Loaded>
    </>
  );
}
