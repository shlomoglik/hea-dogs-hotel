import type { GetServerSideProps } from 'next';
import Home from '@/lib/components/Home';
import { localMcpConnectionsEnabled } from '@/lib/api/localMcpConnections';

export const getServerSideProps: GetServerSideProps<{
  connections: boolean;
}> = async ({ res }) => {
  res.setHeader('Cache-Control', 'private, no-store');
  return { props: { connections: localMcpConnectionsEnabled() } };
};

export default function AppRoute({ connections }: { connections: boolean }) {
  return <Home connections={connections} />;
}
