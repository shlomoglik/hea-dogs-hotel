import { createInterface } from 'node:readline/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { startEmulator } from './emulator';
import { client, type scopes } from './grants';
import { assertIsolated } from '../../tests/isolated';
import admin from '../../src/lib/firebase/admin';

const uid = 'demo-mcp-local-customer';
const email = uid + '@example.test';
const offered: (typeof scopes)[number][] = [
  'dogs:read',
  'dogs:profile:read',
  'bookings:read',
  'bookings:discover',
  'handoffs:read',
  'drafts:create',
  'drafts:update',
];

async function inspect(resource: string, token: string) {
  console.info('Press Enter to list allowed tools, or type quit to finish.');
  const consoleInput = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    consoleInput.on('SIGINT', () => consoleInput.close());
    for await (const line of consoleInput) {
      if (line.trim() === 'quit') break;
      const sdk = new Client({ name: client, version: '1.0.0' });
      try {
        await sdk.connect(
          new StreamableHTTPClientTransport(new URL(resource), {
            requestInit: { headers: { Authorization: 'Bearer ' + token } },
          }),
        );
        const { tools } = await sdk.listTools();
        console.info(
          'Allowed tools: ' + tools.map(({ name }) => name).join(', '),
        );
      } catch {
        console.info(
          'No access. The request may still be pending, revoked, or expired.',
        );
      } finally {
        await sdk.close();
      }
    }
  } finally {
    consoleInput.close();
  }
}

async function run() {
  assertIsolated();
  const adapter = await startEmulator({ enabled: true, audit: () => {} });
  try {
    const handoffEmail = process.env.HEA_MCP_HANDOFF_EMAIL;
    if (handoffEmail) {
      const grant = await adapter.startHandoff(handoffEmail, offered);
      console.info(
        'Open this HEA link to verify your email and review access: ' +
          grant.url,
      );
      await inspect(adapter.resource, grant.token);
      return;
    }

    const password = process.env.HEA_MCP_DEMO_PASSWORD;
    if (!password || password.length < 8)
      throw new Error(
        'Use a disposable demo password of at least eight characters.',
      );
    await admin
      .auth()
      .createUser({ uid, email, password, emailVerified: true });
    try {
      const login = await fetch(
        'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-local-only',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, returnSecureToken: true }),
        },
      );
      if (!login.ok) throw new Error('Synthetic sign-in failed.');
      const { idToken } = await login.json();
      const grant = await adapter.requestConnection(idToken, offered);
      console.info(
        'Sign in at http://127.0.0.1:3300 using ' +
          email +
          ' and your disposable password. Open Home → Connect my agent.',
      );
      await inspect(adapter.resource, grant.token);
    } finally {
      await admin.auth().deleteUser(uid);
    }
  } finally {
    await adapter.close();
  }
}

run().catch(() => {
  console.error(
    'Could not run the synthetic client. Verify the demo inputs and use a clean local emulator session.',
  );
  process.exitCode = 1;
});
