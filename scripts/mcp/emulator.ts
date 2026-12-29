import { getOAuthProtectedResourceMetadataUrl } from '@modelcontextprotocol/sdk/server/auth/router.js';
import { localMcpConnectionsEnabled } from '../../src/lib/api/localMcpConnections';
import type { McpScope } from '../../src/lib/boarding/mcpConnections';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import admin from '../../src/lib/firebase/admin';
import { assertIsolated } from '../../tests/isolated';
import { syntheticLinker } from './grants';
import { createTools, type IAudit } from './tools';

// A test reference issuer supplies validated claims and an independently
// approved HEA connection. The existing opaque credential stays server-side.
type OAuthProof = {
  issuer: URL;
  scopes: McpScope[];
  verifyAccessToken: (token: string) => Promise<
    | ({
        subject: string;
        audience: string;
        scopes: string[];
      } & ({ consentToken: string } | { connectionId: string }))
    | null
  >;
};

type IOptions = {
  enabled?: boolean;
  now?: () => number;
  audit?: (event: IAudit) => void;
  oauthProof?: OAuthProof;
  observeProtocol?: (method: string, version: string | undefined) => void;
};

// Only an explicit test harness may opt in. This file is outside Next API routes
// and the server has no fixed port, public bind address or token-minting route.
export async function startEmulator(options: IOptions = {}) {
  if (options.enabled !== true) throw new Error('adapter_disabled');
  assertIsolated();
  const oauth = options.oauthProof;
  if (
    oauth &&
    (!localMcpConnectionsEnabled() ||
      process.env.HEA_LOCAL_MCP_OAUTH_PROOF !== '1' ||
      oauth.issuer.protocol !== 'http:' ||
      oauth.issuer.hostname !== '127.0.0.1' ||
      !oauth.issuer.port ||
      oauth.issuer.href !== oauth.issuer.origin + '/')
  )
    throw new Error('oauth_proof_disabled');

  const audit =
    options.audit ?? ((event: IAudit) => console.info(JSON.stringify(event)));
  const http = createServer();
  http.requestTimeout = 10000;
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  const addr = http.address();
  if (!addr || typeof addr === 'string') throw new Error('no_loopback');
  const url = new URL('http://127.0.0.1:' + addr.port + '/mcp');
  const links = syntheticLinker(url.href, options.now);
  const metadata = new URL(getOAuthProtectedResourceMetadataUrl(url));
  http.on('request', async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const stop = (code: number) => {
      res.writeHead(code).end();
    };
    try {
      assertIsolated();
      if (
        req.headers.host !== url.host ||
        (req.headers.origin !== undefined && req.headers.origin !== url.origin)
      )
        return stop(403);
      if (oauth && req.url === metadata.pathname && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(
          JSON.stringify({
            resource: url.href,
            authorization_servers: [oauth.issuer.origin],
            bearer_methods_supported: ['header'],
            scopes_supported: oauth.scopes,
          }),
        );
      }
      if (req.url !== url.pathname) return stop(404);
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return stop(405);
      }
      // Never dispatch a command from a slow body after its grant was revoked.
      const parts: Buffer[] = [];
      let size = 0;
      for await (const part of req) {
        size += part.length;
        if (size > 64 * 1024) return stop(413);
        parts.push(part);
      }
      const bearer = req.headers.authorization;
      let linked = null;
      if (oauth) {
        const token = /^Bearer ([A-Za-z0-9_-]{1,512})$/i.exec(
          bearer ?? '',
        )?.[1];
        const claims = token ? await oauth.verifyAccessToken(token) : null;
        if (claims?.audience === url.href) {
          const approved =
            'connectionId' in claims
              ? await links.approvedBrowserConnection(
                  claims.subject,
                  claims.connectionId,
                )
              : await links.authenticate('Bearer ' + claims.consentToken);
          const narrowed = oauth.scopes.filter((scope) =>
            claims.scopes.includes(scope),
          );
          if (
            approved?.actor.uid === claims.subject &&
            narrowed.length > 0 &&
            narrowed.length === claims.scopes.length &&
            narrowed.every((scope) => approved.grant.scopes.includes(scope))
          )
            linked = {
              ...approved,
              grant: { ...approved.grant, scopes: narrowed },
            };
        }
      } else {
        linked = await links.authenticate(bearer);
      }
      if (!linked) {
        audit({
          at: new Date().toISOString(),
          actor: null,
          client: null,
          action: 'authenticate',
          target: null,
          revision: null,
          outcome: 'denied',
        });
        res.setHeader(
          'WWW-Authenticate',
          oauth ? 'Bearer resource_metadata="' + metadata.href + '"' : 'Bearer',
        );
        return stop(401);
      }
      let body: unknown;
      try {
        body = JSON.parse(Buffer.concat(parts).toString('utf8'));
      } catch {
        return stop(400);
      }
      if (!body || typeof body !== 'object' || Array.isArray(body))
        return stop(400);
      if ('method' in body && typeof body.method === 'string') {
        const version = req.headers['mcp-protocol-version'];
        options.observeProtocol?.(
          body.method,
          typeof version === 'string' ? version : undefined,
        );
      }
      const server = createTools(
        { db: admin.firestore(), actor: linked.actor },
        linked.grant,
        audit,
      );
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      res.once('close', () => {
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch {
      // Never send SDK diagnostics, request data or authorization headers.
      if (!res.headersSent) stop(500);
      else res.end();
    }
  });
  return {
    resource: url.href,
    authorize: links.authorize,
    revoke: links.revoke,
    requestConnection: links.requestConnection,
    startHandoff: links.startHandoff,
    async close() {
      try {
        await links.clear();
      } finally {
        await new Promise<void>((resolve, reject) =>
          http.close((error) => (error ? reject(error) : resolve())),
        );
      }
    },
  };
}
