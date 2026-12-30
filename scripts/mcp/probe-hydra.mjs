import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createReadStream } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { setTimeout } from 'node:timers/promises';

const binary = process.env.HEA_TEST_HYDRA;
const binaryHash = '5420126fcc96e23243f578801a68ea58a0bee74b38d431e4f29d92c3ba4bc928';
assert(process.env.HEA_LOCAL_HYDRA_PROBE === '1' && binary && isAbsolute(binary),
  'Explicitly opt in and supply the absolute path to the pinned Linux Hydra binary');
const mode = process.argv[2];
assert(['off', 'on'].includes(mode), 'Choose resource indicator mode: off or on');
const hash = createHash('sha256');
for await (const chunk of createReadStream(binary)) hash.update(chunk);
assert.equal(hash.digest('hex'), binaryHash, 'Hydra binary checksum mismatch');

async function freePort() {
  const socket = createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const { port } = socket.address();
  await new Promise((resolve, reject) => socket.close((error) => error ? reject(error) : resolve()));
  return port;
}

const opaque = () => randomBytes(32).toString('base64url');
const loopback = (port) => 'http://127.0.0.1:' + port;
const publicPort = await freePort();
const adminPort = await freePort();
assert.notEqual(publicPort, adminPort);
const issuer = loopback(publicPort);
const admin = loopback(adminPort);
const callback = issuer + '/unused-callback';
const resource = issuer + '/mcp';
const wrongResource = issuer + '/unrelated';
const testDir = await mkdtemp(join(tmpdir(), 'hea-hydra-'));
const configPath = join(testDir, 'config.json');
const request = (url, options) => fetch(url, {
  redirect: 'manual',
  signal: AbortSignal.timeout(3000),
  ...options,
});

try {
  await writeFile(configPath, JSON.stringify({
    dsn: 'memory',
    urls: { self: { issuer }, login: issuer + '/unused-login', consent: issuer + '/unused-consent' },
    serve: {
      public: { host: '127.0.0.1', port: publicPort },
      admin: { host: '127.0.0.1', port: adminPort },
    },
    secrets: { system: [opaque()] },
    oauth2: { pkce: { enforced: true } },
    feature_flags: { resource_indicators_enabled: mode === 'on' },
  }), { mode: 0o600 });
  const child = spawn(binary, ['serve', 'all', '--dev', '--sqa-opt-out', '-c', configPath], {
    env: {},
    stdio: 'ignore',
  });
  const stopped = once(child, 'exit');
  try {
    let ready = false;
    for (let attempt = 0; attempt < 50 && !ready && child.exitCode === null; attempt++) {
      ready = await request(admin + '/health/ready').then((res) => res.ok, () => false);
      if (!ready) await setTimeout(100);
    }
    assert(ready, 'Pinned Hydra did not start on its loopback ports');
    const listeners = execFileSync('ss', ['-H', '-ltn'], { encoding: 'utf8' })
      .trim().split('\n').map((line) => line.trim().split(/\s+/)[3]);
    for (const port of [publicPort, adminPort])
      assert.deepEqual(listeners.filter((entry) => entry.endsWith(':' + port)), ['127.0.0.1:' + port]);

    const metadata = await request(issuer + '/.well-known/openid-configuration').then((res) => res.json());
    assert.equal(metadata.issuer.replace(/\/$/, ''), issuer);
    assert.equal(metadata.authorization_endpoint, issuer + '/oauth2/auth');
    assert.equal(metadata.token_endpoint, issuer + '/oauth2/token');
    assert(metadata.code_challenge_methods_supported.includes('S256'));
    console.log('OIDC discovery and PKCE S256 advertised');

    const client = await request(admin + '/admin/clients', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: 'hea-hydra-probe',
        grant_types: ['authorization_code'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
        redirect_uris: [callback],
        audience: [resource],
        scope: 'dogs:read',
      }),
    });
    assert.equal(client.status, 201, 'Could not register the static public test client');
    await client.body?.cancel();
    assert.equal((await request(issuer + '/admin/clients')).status, 404,
      'The admin API must be absent on the public listener');

    async function authorize(label, parameters) {
      const query = new URLSearchParams({
        client_id: 'hea-hydra-probe',
        response_type: 'code',
        redirect_uri: callback,
        scope: 'dogs:read',
        state: opaque(),
        code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(opaque()).digest('base64url'),
        ...parameters,
      });
      const response = await request(metadata.authorization_endpoint + '?' + query);
      const location = response.headers.get('location');
      assert(location, 'Authorization did not provide a redirect for ' + label);
      const next = new URL(location);
      assert.equal(next.origin, issuer);
      if (next.pathname !== '/unused-login') {
        assert.equal(next.pathname, '/unused-callback');
        const error = next.searchParams.get('error');
        assert(['invalid_target', 'invalid_request'].includes(error), 'Unexpected OAuth error code');
        return { error };
      }
      const challenge = next.searchParams.get('login_challenge');
      assert(challenge, 'Hydra did not issue a login challenge');
      const inspected = await request(admin + '/admin/oauth2/auth/requests/login?' +
        new URLSearchParams({ login_challenge: challenge }));
      assert.equal(inspected.status, 200);
      const login = await inspected.json();
      assert.deepEqual(login.requested_scope, ['dogs:read']);
      assert.equal(login.skip, false);
      return {
        login: 'required',
        resources: login.requested_resources ?? [],
        audiences: login.requested_access_token_audience ?? [],
      };
    }

    const unbound = { login: 'required', resources: [], audiences: [] };
    for (const [label, parameters, expected] of [
      ['resource: allowed', { resource }, unbound],
      ['resource: unregistered', { resource: wrongResource }, unbound],
      ['resource: absent', {}, unbound],
      ['audience: allowed', { audience: resource }, { ...unbound, audiences: [resource] }],
      ['audience: unregistered', { audience: wrongResource }, { error: 'invalid_request' }],
    ]) {
      const result = await authorize(label, parameters);
      assert.deepEqual(result, expected, 'Pinned release behavior changed for ' + label);
      console.log(label + ' -> ' + (result.error ?? (
        'login required; resources=' + result.resources.length +
        '; audiences=' + result.audiences.length
      )));
    }
  } finally {
    child.kill();
    await stopped;
  }
} finally {
  await rm(testDir, { recursive: true, force: true });
}
