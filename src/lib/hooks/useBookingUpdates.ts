import { useEffect } from 'react';
import { api } from '../boarding/client';
import { customerSignal, reviewSignal } from '../boarding/signals';
import { useUserContext } from '../context/userContext';
import { clientAuth } from '../firebase';

export function useBookingUpdates(
  scope: 'owner' | 'review' | undefined,
  refresh: () => Promise<void>,
) {
  const { user, role, notify } = useUserContext();
  useEffect(() => {
    if (!scope || (scope === 'review' && role === 'customer')) return;
    const path = scope === 'owner' ? customerSignal(user.uid) : reviewSignal;
    let generation = 0;
    let stop: (() => void) | undefined;

    function disconnect() {
      generation++;
      stop?.();
      stop = undefined;
    }

    function connect() {
      disconnect();
      const attempt = generation;
      const current = () =>
        attempt === generation && clientAuth().currentUser === user;
      const reconcile = () => {
        if (current()) void refresh();
      };
      const failed = () => {
        if (!current()) return;
        notify('liveUpdatesPaused');
        // The authenticated API also rechecks access if the reviewer lost it.
        reconcile();
      };
      void import('../firebase/bookingWatch')
        .then(async ({ watchBookingSignal }) => {
          if (!current()) return;
          if (scope === 'review')
            await api(user, 'admin/invitations/watch', 'POST', {});
          if (current()) stop = watchBookingSignal(path, reconcile, failed);
        })
        .catch(failed);
    }

    if (navigator.onLine) connect();
    window.addEventListener('online', connect);
    window.addEventListener('offline', disconnect);
    return () => {
      disconnect();
      window.removeEventListener('online', connect);
      window.removeEventListener('offline', disconnect);
    };
  }, [scope, user, role, refresh, notify]);
}
