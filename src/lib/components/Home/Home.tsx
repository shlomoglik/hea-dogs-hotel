import Link from 'next/link';
import Button from '@mui/material/Button';
import HubOutlined from '@mui/icons-material/HubOutlined';
import AddRounded from '@mui/icons-material/AddRounded';
import { useUserContext } from '@/lib/context/userContext';
import { useResource } from '@/lib/boarding/client';
import { displayDay, hotelDay } from '@/lib/boarding/dates';
import type { IBooking, IDog } from '@/lib/boarding/model';
import { Loaded, Heading, Panel, PrimaryLink } from '../common/Boarding';
import { DogList } from '../Dogs/Dogs';
import { BookingList } from '../Invitations/Invitations';

export default function Home({ connections }: { connections: boolean }) {
  const { user, t, lang, role, capabilities } = useUserContext();
  const dogs = useResource<IDog[]>(user, 'dogs');
  const bookings = useResource<IBooking[]>(user, 'invitation');
  const today = hotelDay();
  return (
    <>
      <Heading title='home' subtitle={displayDay(today, lang, true)}>
        <PrimaryLink href='/app/invitations/new'>
          <AddRounded />
          {t('newBooking')}
        </PrimaryLink>
      </Heading>
      <div className='stack'>
        {connections && role === 'customer' && !capabilities.length && (
          <Panel
            title='mcpConnections'
            action={
              <Button
                component={Link}
                href='/app/settings/connections'
                variant='contained'
              >
                <HubOutlined />
                {t('mcpConnectAgent')}
              </Button>
            }
          >
            {t('mcpLocalOnly')}
          </Panel>
        )}
        <Loaded resource={dogs}>
          {(items) =>
            items.length === 0 ? (
              <section className='hero'>
                <div>
                  <h2>{t('noDogs')}</h2>
                  <p>{t('noDogsHelp')}</p>
                  <PrimaryLink href='/app/dogs/new'>
                    <AddRounded />
                    {t('addDog')}
                  </PrimaryLink>
                </div>
                <div className='illustration' aria-hidden='true' />
              </section>
            ) : (
              <Panel
                title='dogs'
                action={<Link href='/app/dogs/new'>{t('addDog')}</Link>}
              >
                <DogList dogs={items} />
              </Panel>
            )
          }
        </Loaded>
        <Panel
          title='upcoming'
          action={<Link href='/app/invitations'>{t('viewAll')}</Link>}
        >
          <Loaded resource={bookings}>
            {(items) => (
              <BookingList
                items={items
                  .filter(
                    (b) =>
                      !b.archived &&
                      b.endDate >= today &&
                      !['canceled', 'declined', 'done', 'draft'].includes(
                        b.status,
                      ),
                  )
                  .sort((a, b) => a.startDate.localeCompare(b.startDate))
                  .slice(0, 5)}
              />
            )}
          </Loaded>
        </Panel>
      </div>
    </>
  );
}
