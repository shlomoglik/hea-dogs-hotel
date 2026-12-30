import type { NextApiHandler } from 'next';
import { empty, endpoint } from '@/lib/api/endpoint';
import {
  listLocalConnections,
  localMcpConnectionsEnabled,
} from '@/lib/api/localMcpConnections';

const list = endpoint('GET', 'verifiedCustomer', empty, (context) =>
  listLocalConnections(context),
);

const handler: NextApiHandler = (request, response) => {
  if (!localMcpConnectionsEnabled()) {
    response.setHeader('Cache-Control', 'private, no-store');
    return response.status(404).json({ error: 'notFound' });
  }
  return list(request, response);
};

export default handler;
