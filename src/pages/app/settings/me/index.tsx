import Link from 'next/link';
import Button from '@mui/material/Button';
import type { GetServerSideProps } from 'next';
import UserProfileForm from '@/lib/components/UserProfileForm';
import { localMcpConnectionsEnabled } from '@/lib/api/localMcpConnections';
import { useUserContext } from '@/lib/context/userContext';

export const getServerSideProps: GetServerSideProps<{
  connections: boolean;
}> = async ({ res }) => {
  res.setHeader('Cache-Control', 'private, no-store');
  return { props: { connections: localMcpConnectionsEnabled() } };
};

export default function ProfileSettings({
  connections,
}: {
  connections: boolean;
}) {
  const { t, role } = useUserContext();
  return (
    <>
      <UserProfileForm />
      {connections && role === 'customer' && (
        <div className='narrow'>
          <Button component={Link} href='/app/settings/connections'>
            {t('mcpConnections')}
          </Button>
        </div>
      )}
    </>
  );
}
