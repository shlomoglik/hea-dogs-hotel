import type { NextApiHandler } from 'next';
import { endpoint } from '@/lib/api/endpoint';
import {
  changeLocalConnection,
  localMcpConnectionsEnabled,
} from '@/lib/api/localMcpConnections';
import { mcpConnectionChange } from '@/lib/boarding/mcpConnections';

const change = endpoint(
  'PATCH',
  'verifiedCustomer',
  mcpConnectionChange,
  changeLocalConnection,
);

const handler: NextApiHandler = (request, response) => {
  if (!localMcpConnectionsEnabled()) {
    response.setHeader('Cache-Control', 'private, no-store');
    return response.status(404).json({ error: 'notFound' });
  }
  return change(request, response);
};

export default handler;
