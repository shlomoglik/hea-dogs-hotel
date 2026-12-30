import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { promisify } from 'node:util';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { startEmulator } from '../../scripts/mcp/emulator';
import { client, issuer } from '../../scripts/mcp/grants';
import { hotelDay, moveDay } from '../../src/lib/boarding/dates';
import admin from '../../src/lib/firebase/admin';
import { assertIsolated } from '../isolated';
import { capture, labels, login, open, seed, token } from './helpers';

assertIsolated();
const run = promisify(execFile);
const inspector = process.env.HEA_INSPECTOR_CLI
  ? resolve(process.env.HEA_INSPECTOR_CLI)
  : undefined;
const origin = 'http://127.0.0.1:3300';

async function verified(uid: string) {
  await seed(uid);
  await admin.auth().updateUser(uid, { emailVerified: true });
  return token(uid);
}

async function createDog(request: APIRequestContext, identity: string) {
  const headers = { Authorization: 'Bearer ' + identity };
  const profile = await request.patch('/api/user/update', {
    headers,
    data: {
      ownerName: 'Inspector Fixture',
      phone: '0500000000',
      identityNumber: '000000009',
      revision: 0,
    },
  });
  expect(profile.ok()).toBe(true);
  const dogs = await request.post('/api/dogs/create', {
    headers,
    data: [
      {
        dogName: 'Inspector Maple',
        dogAge: '4',
        dogGender: 'Female',
        dogBread: 'Mixed',
      },
    ],
  });
  expect(dogs.ok()).toBe(true);
  return (await dogs.json()).ids as string[];
}

test('official Inspector CLI connects, creates and edits an owned draft only', async ({
  request,
  browser,
}) => {
  test.skip(
    !inspector,
    'Set HEA_INSPECTOR_CLI to the pinned external Inspector CLI entry',
  );
  test.setTimeout(90000);
  const cliDir = dirname(inspector!);
  const metadata = JSON.parse(
    await readFile(resolve(cliDir, '..', 'package.json'), 'utf8'),
  );
  expect(metadata).toMatchObject({
    name: '@modelcontextprotocol/inspector-cli',
    version: '1.0.10',
  });
  const protocol: { method: string; version?: string }[] = [];
  let deniedAuth = 0;
  const adapter = await startEmulator({
    enabled: true,
    audit: (event) => {
      if (event.action === 'authenticate' && event.outcome === 'denied')
        deniedAuth++;
    },
    observeProtocol: (method, version) => protocol.push({ method, version }),
  });
  const uid = 'demo-mcp-inspector-owner';
  const otherUid = 'demo-mcp-inspector-other';
  const db = admin.firestore();
  const owner = db.collection('workspace').doc(uid);
  try {
    const identity = await verified(uid);
    const otherIdentity = await verified(otherUid);
    const dogIds = await createDog(request, identity);
    const link = (idToken: string, scope: 'drafts:create' | 'drafts:update') =>
      adapter.authorize(idToken, {
        consent: true,
        issuer,
        clientId: client,
        resource: adapter.resource,
        scopes: [scope],
      });
    const creator = await link(identity, 'drafts:create');
    const editor = await link(identity, 'drafts:update');
    const other = await link(otherIdentity, 'drafts:update');

    async function invoke(
      grant: string,
      method: 'tools/list' | 'tools/call',
      name?: string,
      input?: Record<string, unknown>,
    ) {
      const args = [
        inspector!,
        adapter.resource,
        '--transport',
        'http',
        '--method',
        method,
      ];
      if (name) args.push('--tool-name', name);
      for (const [key, value] of Object.entries(input ?? {}))
        args.push('--tool-arg', key + '=' + JSON.stringify(value));
      args.push('--header', 'Authorization: Bearer ' + grant);
      // Child diagnostics can contain CLI arguments. Keep synthetic grants out of output.
      try {
        const { stdout } = await run(process.execPath, args, {
          cwd: cliDir,
          timeout: 12000,
        });
        return {
          output: JSON.parse(stdout),
          failed: false,
        };
      } catch (error) {
        const diagnostic = error as { code?: number; stderr?: string };
        return {
          exitCode: diagnostic.code,
          connectionFailed:
            diagnostic.stderr?.includes('Failed to connect to MCP server:') ??
            false,
          failed: true,
        };
      }
    }

    async function call(
      grant: string,
      name: string,
      input: Record<string, unknown>,
      denied = false,
    ) {
      const { output, failed } = await invoke(grant, 'tools/call', name, input);
      expect(failed).toBe(false);
      expect(output.isError ?? false).toBe(denied);
      return JSON.parse(output.content[0].text);
    }

    const create = 'create_booking_draft';
    const update = 'update_booking_draft';
    for (const [grant, tool] of [
      [creator, create],
      [editor, update],
    ]) {
      const { output, failed } = await invoke(grant, 'tools/list');
      expect(failed).toBe(false);
      expect(output.tools.map(({ name }: { name: string }) => name)).toEqual([
        tool,
      ]);
    }
    expect(protocol).toContainEqual({
      method: 'initialize',
      version: undefined,
    });
    expect(protocol).toContainEqual({
      method: 'tools/list',
      version: '2025-11-25',
    });

    const initial = {
      dogIds,
      startDate: moveDay(hotelDay(), 12),
      endDate: moveDay(hotelDay(), 14),
      notes: 'Independent MCP fixture',
      idempotencyKey: 'inspector-create',
    };
    const created = await call(creator, create, initial);
    const { id, url } = created;
    expect(id).toEqual(expect.any(String));
    expect(created).toEqual({ id, url: origin + '/app/invitations/' + id });
    const booking = owner.collection('invitations').doc(id);
    const original = (await booking.get()).data();
    const intent = {
      id,
      revision: 1,
      changes: { notes: 'Updated using official MCP Inspector' },
      idempotencyKey: 'inspector-edit',
    };

    expect(await call(creator, update, intent, true)).toEqual({
      error: 'forbidden',
    });
    expect(await call(other, update, intent, true)).toEqual({
      error: 'notFound',
    });
    expect(
      await call(
        editor,
        update,
        {
          ...intent,
          changes: { acknowledgement: { locale: 'en' } },
        },
        true,
      ),
    ).toEqual({ error: 'invalid' });
    expect(await call(editor, 'submit_booking', { id }, true)).toEqual({
      error: 'forbidden',
    });
    expect((await booking.get()).data()).toEqual(original);
    expect(await call(editor, update, intent)).toEqual({
      id,
      url,
      revision: 2,
    });
    expect(protocol).toContainEqual({
      method: 'tools/call',
      version: '2025-11-25',
    });

    const deniedBefore = deniedAuth;
    adapter.revoke(editor);
    const reattempt = await invoke(editor, 'tools/call', update, {
      ...intent,
      revision: 2,
      changes: { notes: 'Revoked grant must not edit' },
      idempotencyKey: 'inspector-revoked-edit',
    });
    // The standalone CLI treats HEA's empty 401 as a generic connection error.
    expect(reattempt).toMatchObject({
      failed: true,
      exitCode: 1,
      connectionFailed: true,
    });
    expect(deniedAuth).toBe(deniedBefore + 1);
    expect((await booking.get()).data()).toEqual({
      ...original,
      notes: intent.changes.notes,
      revision: 2,
    });
    expect((await owner.collection('draftEditRequests').get()).size).toBe(1);

    expect((await request.get('/api/invitation')).status()).toBe(401);
    const otherBookings = await request.get('/api/invitation', {
      headers: { Authorization: 'Bearer ' + otherIdentity },
    });
    expect(otherBookings.ok()).toBe(true);
    expect(await otherBookings.json()).toEqual([]);

    const { context, page } = await open(browser, 'en', false);
    try {
      await login(page, 'en', uid);
      await page.goto(url);
      await expect(
        page.getByText(intent.changes.notes, { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText(labels('en')('draft'), { exact: true }).first(),
      ).toBeVisible();
      await capture(page, 'mcp-inspector-owned-summary-en');
    } finally {
      await context.close();
    }
  } finally {
    await adapter.close();
    assertIsolated();
    await db.recursiveDelete(owner);
  }
});
