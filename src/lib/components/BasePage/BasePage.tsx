import Link from 'next/link';
import { OperationsProvider } from '@/lib/context/operations';
import DashboardOutlined from '@mui/icons-material/DashboardOutlined';
import EventNoteOutlined from '@mui/icons-material/EventNoteOutlined';
import GroupsOutlined from '@mui/icons-material/GroupsOutlined';
import { useRouter } from 'next/router';
import { signOut } from 'firebase/auth';
import { useEffect, useState, type PropsWithChildren } from 'react';
import HomeRounded from '@mui/icons-material/HomeRounded';
import PetsRounded from '@mui/icons-material/PetsRounded';
import CalendarMonthRounded from '@mui/icons-material/CalendarMonthRounded';
import AccountCircleOutlined from '@mui/icons-material/AccountCircleOutlined';
import LogoutRounded from '@mui/icons-material/LogoutRounded';
import SwapHorizRounded from '@mui/icons-material/SwapHorizRounded';
import { clientAuth } from '@/lib/firebase';
import { useUserContext } from '@/lib/context/userContext';
import type { IKey } from '@/lib/boarding/catalog';
import { Brand, LanguageButton } from '../common/Boarding';

type INav = [string, IKey, typeof HomeRounded];
const account: INav[] = [
  ['/app', 'home', HomeRounded],
  ['/app/dogs', 'dogs', PetsRounded],
  ['/app/invitations', 'bookings', CalendarMonthRounded],
  ['/app/settings/me', 'profile', AccountCircleOutlined],
];
const staff: INav[] = [
  ['/app/admin', 'dashboard', DashboardOutlined],
  ['/app/admin/daily', 'daily', PetsRounded],
  ['/app/admin/calendar', 'calendar', CalendarMonthRounded],
  ['/app/admin/invitations', 'requests', EventNoteOutlined],
  ['/app/admin/users', 'people', GroupsOutlined],
];

export function BasePage({ children }: PropsWithChildren) {
  const { t, role, profile, capabilities } = useUserContext();
  const router = useRouter();
  const path = router.pathname === '/' ? '/app' : router.pathname;
  const inStaff = path.startsWith('/app/admin') && role !== 'customer';
  const [destination, setDestination] = useState<string>();
  const { events } = router;
  useEffect(() => {
    // The desk and booking list both have actionable copies of a pending stay.
    // Disable the outgoing page while Next loads its replacement, preserving inputs on cancellation.
    function start(url: string) {
      setDestination(url);
    }
    function finish(url: string) {
      setDestination((value) => (value === url ? undefined : value));
    }
    function cancel(_error: unknown, url: string) {
      finish(url);
    }
    events.on('routeChangeStart', start);
    events.on('routeChangeComplete', finish);
    events.on('routeChangeError', cancel);
    return () => {
      events.off('routeChangeStart', start);
      events.off('routeChangeComplete', finish);
      events.off('routeChangeError', cancel);
    };
  }, [events]);
  const changing = inStaff && !!destination;
  return (
    <div className='layout'>
      <aside className='sidebar'>
        <div className='brandLine'>
          <Link href='/app'>
            <Brand />
          </Link>
          <LanguageButton />
        </div>
        {role === 'customer' && capabilities.length > 0 && (
          <Link
            className='mode'
            href={
              path.startsWith('/app/admin') ? '/app' : '/app/admin/settings'
            }
          >
            <SwapHorizRounded />
            {t(path.startsWith('/app/admin') ? 'customer' : 'settings')}
          </Link>
        )}
        {role !== 'customer' && (
          <Link className='mode' href={inStaff ? '/app' : '/app/admin'}>
            <SwapHorizRounded />
            {t(inStaff ? 'customer' : 'operations')}
          </Link>
        )}
        <nav>
          {(inStaff ? staff : account).map(([href, key, Icon]) => (
            <Link
              key={href}
              href={href}
              aria-current={
                path === href ||
                (href !== '/app' &&
                  href !== '/app/admin' &&
                  path.startsWith(href + '/'))
                  ? 'page'
                  : undefined
              }
            >
              <Icon />
              {t(key)}
            </Link>
          ))}
        </nav>
        <div className='accountLine'>
          <div>
            <b dir='auto'>{profile.ownerName || profile.email}</b>
            <span>{t(role)}</span>
          </div>
          <button
            type='button'
            className='iconButton'
            aria-label={t('signout')}
            title={t('signout')}
            onClick={async () => {
              await signOut(clientAuth());
              void router.replace('/');
            }}
          >
            <LogoutRounded />
          </button>
        </div>
      </aside>
      {changing && (
        <div className='routeNotice' role='status'>
          {t('loading')}
        </div>
      )}
      <main className='main' inert={changing} aria-busy={changing}>
        {inStaff &&
        path !== '/app/admin/kennels' &&
        path !== '/app/admin/placements' &&
        !path.startsWith('/app/admin/settings') ? (
          <OperationsProvider>{children}</OperationsProvider>
        ) : (
          children
        )}
      </main>
    </div>
  );
}
export default BasePage;
