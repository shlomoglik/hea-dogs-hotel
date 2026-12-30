import type { NextApiHandler } from 'next';
import { endpoint } from '@/lib/api/endpoint';
import { localMcpConnectionsEnabled } from '@/lib/api/localMcpConnections';
import { finishLocalHandoff } from '@/lib/api/localMcpHandoff';
import { mcpHandoffAction } from '@/lib/boarding/mcpHandoff';

const finish = endpoint(
  'POST',
  'verifiedCustomer',
  mcpHandoffAction,
  finishLocalHandoff,
);

const handler: NextApiHandler = (request, response) => {
  if (!localMcpConnectionsEnabled()) {
    response.setHeader('Cache-Control', 'private, no-store');
    return response.status(404).json({ error: 'notFound' });
  }
  return finish(request, response);
};

export default handler;
