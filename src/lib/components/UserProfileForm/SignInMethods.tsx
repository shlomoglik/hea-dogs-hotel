import { useState } from 'react';
import Button from '@mui/material/Button';
import {
  canRecoverGoogle,
  linkRecoveredGoogle,
  sendAccountEmailLink,
} from '@/lib/firebase/signInMethods';
import { useUserContext } from '@/lib/context/userContext';
import { Panel, Problem, useAction } from '../common/Boarding';

export default function SignInMethods() {
  const { user, t } = useUserContext();
  const action = useAction();
  const [sent, setSent] = useState(false);
  const [googleConnected, setGoogleConnected] = useState(false);
  const providers = user.providerData.map(({ providerId }) => providerId);
  const google = googleConnected || providers.includes('google.com');
  const email = providers.includes('password');
  return (
    <Panel title='signInMethods'>
      <div className='stack'>
        <ul>
          <li>{t(google ? 'googleLinked' : 'googleUnlinked')}</li>
          <li>
            {t(email ? 'emailCredentialLinked' : 'emailCredentialUnlinked')}
          </li>
        </ul>
        {!user.emailVerified && <p>{t('verifyAccountEmail')}</p>}
        {user.emailVerified && user.email && (
          <div>
            <Button
              type='button'
              variant='outlined'
              disabled={action.busy}
              onClick={() =>
                void action.run(async () => {
                  setSent(false);
                  await sendAccountEmailLink(user);
                  setSent(true);
                })
              }
            >
              {t('linkAccountEmail')}
            </Button>
          </div>
        )}
        {!google && canRecoverGoogle(user) && (
          <div>
            <Button
              type='button'
              variant='outlined'
              disabled={action.busy}
              onClick={() =>
                void action.run(async () => {
                  await linkRecoveredGoogle(user);
                  setGoogleConnected(true);
                })
              }
            >
              {t('linkGoogle')}
            </Button>
          </div>
        )}
        <Problem code={action.error} />
        {sent && <p aria-live='polite'>{t('accountEmailLinkSent')}</p>}
      </div>
    </Panel>
  );
}
