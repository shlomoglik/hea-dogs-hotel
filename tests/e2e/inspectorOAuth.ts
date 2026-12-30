import { execFile, spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect } from '@playwright/test';

const exec = promisify(execFile);
const shellQuote = (value: string) =>
  "'" + value.replaceAll("'", "'\\''") + "'";

export async function exerciseInspector({
  binary,
  resource,
  issuer,
  callback,
  clientId,
  completeInteraction,
  revoke,
  browserDeliversCallback = false,
  readOnly = false,
  verifyAuthorizationDenial,
}: {
  binary: string;
  resource: string;
  issuer: string;
  callback: string;
  clientId: string;
  completeInteraction: (url: URL) => Promise<URL>;
  revoke: () => Promise<void>;
  browserDeliversCallback?: boolean;
  readOnly?: boolean;
  verifyAuthorizationDenial?: (url: URL) => Promise<void>;
}) {
  const stateDir = await mkdtemp(join(tmpdir(), 'hea-inspector-oauth-'));
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: 'test',
    PATH: process.env.PATH,
    NO_COLOR: '1',
    MCP_STORAGE_DIR: stateDir,
    MCP_INSPECTOR_SECRET_STORE: 'file',
    MCP_AUTO_OPEN_ENABLED: 'false',
  };
  const args = [
    binary,
    '--cli',
    resource,
    '--transport',
    'http',
    '--client-id',
    clientId,
    '--callback-url',
    callback,
  ];
  try {
    const version = await exec(
      process.execPath,
      [binary, '--cli', '--version'],
      { env, timeout: 10000 },
    );
    expect(version.stdout.trim()).toBe('2.21.0');
    const command = [process.execPath, ...args, '--method', 'tools/list']
      .map(shellQuote)
      .join(' ');
    const child = spawn('script', ['-q', '-e', '-c', command, '/dev/null'], {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    const settled = new Promise<number | null>((resolve, reject) => {
      child.on('error', reject);
      child.on('close', resolve);
    });
    let interaction: Promise<void> | undefined;
    let denied = false;
    const read = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-32768);
      if (interaction) return;
      const prompt = output
        .split('\n')
        .slice(0, -1)
        .find((line) => line.includes('Please navigate to:'));
      const match = prompt?.match(
        /http:\/\/127\.0\.0\.1:\d+\/auth\?[^\s\x1b]+/,
      );
      if (!match) return;
      interaction = (async () => {
        const url = new URL(match[0]);
        expect(url.origin).toBe(issuer);
        expect(url.searchParams.get('redirect_uri')).toBe(callback);
        expect(url.searchParams.get('resource')).toBe(resource);
        expect(url.searchParams.get('code_challenge_method')).toBe('S256');
        if (verifyAuthorizationDenial) {
          await verifyAuthorizationDenial(url);
          denied = true;
          child.kill();
          return;
        }
        const final = await completeInteraction(url);
        expect(final.href.split('?')[0]).toBe(callback);
        expect(final.searchParams.get('state')).toBe(
          url.searchParams.get('state'),
        );
        expect(final.searchParams.has('code')).toBe(true);
        if (!browserDeliversCallback) {
          const response = await fetch(final, { redirect: 'manual' });
          expect(response.ok).toBe(true);
          await response.text();
        }
      })().catch(() => {
        child.kill();
        throw new Error('Inspector issuer interaction or callback failed');
      });
      void interaction.catch(() => {});
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    const deadline = setTimeout(() => child.kill(), 20_000);
    let code: number | null;
    try {
      code = await settled;
      await interaction;
    } finally {
      clearTimeout(deadline);
    }
    if (denied) return;
    if (code !== 0) {
      // Never reveal OAuth URLs, codes, tokens or raw CLI output in a failing test.
      const reason =
        output.match(/"(?:code|error)"\s*:\s*"([a-z_]+)"/)?.[1] ??
        'unclassified';
      throw new Error(
        'Inspector discovery failed with exit ' + code + ' (' + reason + ')',
      );
    }
    expect(!!interaction).toBe(true);
    expect(output.includes('list_my_dogs')).toBe(true);
    expect(output.includes('create_dog')).toBe(!readOnly);
    expect(output.includes('booking_status')).toBe(false);

    async function call(name: string, input: Record<string, unknown>) {
      const callArgs = [
        ...args,
        '--stored-auth-only',
        '--method',
        'tools/call',
        '--tool-name',
        name,
      ];
      for (const [field, value] of Object.entries(input))
        callArgs.push(
          '--tool-arg',
          field +
            '=' +
            (typeof value === 'string' ? value : JSON.stringify(value)),
        );
      try {
        return await exec(process.execPath, callArgs, { env, timeout: 12000 });
      } catch (error) {
        const failure = error as { code?: number; stderr?: string };
        const reason = failure.stderr?.match(/"code"\s*:\s*"([a-z_]+)"/)?.[1];
        throw new Error(
          'Inspector call failed with exit ' +
            failure.code +
            ' (' +
            (reason ?? 'unclassified') +
            ')',
        );
      }
    }

    const before = JSON.parse(
      JSON.parse((await call('list_my_dogs', {})).stdout).content[0].text,
    );
    expect(before).toEqual({ dogs: [] });
    if (!readOnly) {
      const created = JSON.parse(
        JSON.parse(
          (
            await call('create_dog', {
              dogName: 'OAuth Inspector fixture',
              dogGender: 'Female',
              dogBread: 'Mixed breed',
              breedSelection: { origin: 'catalog', id: 'mixed' },
              ageDeclaration: { kind: 'birth-month', month: '2024-02' },
              idempotencyKey: crypto.randomUUID(),
            })
          ).stdout,
        ).content[0].text,
      );
      const after = JSON.parse(
        JSON.parse((await call('list_my_dogs', {})).stdout).content[0].text,
      );
      expect(after.dogs).toEqual([
        { id: created.id, dogName: 'OAuth Inspector fixture' },
      ]);
    }
    await expect(call('booking_status', { id: 'absent' })).rejects.toThrow(
      'tool_not_found',
    );
    await revoke();
    await expect(call('list_my_dogs', {})).rejects.toThrow(
      /auth_required|unauthorized|http_error/,
    );
  } finally {
    await rm(stateDir, { recursive: true, force: true });
  }
}
