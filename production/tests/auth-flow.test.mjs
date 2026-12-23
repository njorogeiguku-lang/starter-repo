import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { fileURLToPath } from 'node:url';

const serverPath = fileURLToPath(new URL('../server.mjs', import.meta.url));
const testUser = {
  id: '2c2b0c5a-0b3d-4ef5-8c2e-9a2d9b5f1a10',
  email: 'vexusn-test@example.com',
  user_metadata: { workspace_name: 'VEXUSN Test Workspace' }
};
const authSession = {
  access_token: 'vexusn-mock-access-token',
  refresh_token: 'vexusn-mock-refresh-token',
  expires_in: 3600,
  user: testUser
};

let app;
let auth;
let baseUrl;
let authRequests = [];

async function freePort() {
  const server = createNetServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(body === null ? '' : JSON.stringify(body));
}

before(async () => {
  auth = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    const url = new URL(req.url, 'http://127.0.0.1');
    authRequests.push({ method: req.method, path: url.pathname, query: url.search, body, authorization: req.headers.authorization });

    if (req.method === 'POST' && url.pathname === '/auth/v1/signup') {
      assert.equal(body.data?.workspace_name, 'VEXUSN Test Workspace');
      return send(res, 200, { user: testUser, session: null });
    }
    if (req.method === 'POST' && url.pathname === '/auth/v1/verify') {
      assert.equal(body.token_hash, 'valid-test-token');
      assert.equal(body.type, 'email');
      return send(res, 200, authSession);
    }
    if (req.method === 'POST' && url.pathname === '/auth/v1/token') {
      assert.equal(url.searchParams.get('grant_type'), 'password');
      assert.equal(body.email, testUser.email);
      assert.equal(body.password, 'A-long-test-password-123!');
      return send(res, 200, authSession);
    }
    if (req.method === 'GET' && url.pathname === '/auth/v1/user') {
      if (req.headers.authorization !== `Bearer ${authSession.access_token}`) return send(res, 401, { message: 'Unauthorized' });
      return send(res, 200, testUser);
    }
    if (req.method === 'POST' && url.pathname === '/auth/v1/logout') return send(res, 204, null);
    return send(res, 404, { message: 'Mock Supabase route not found.' });
  });

  const authPort = await freePort();
  await new Promise((resolve, reject) => auth.once('error', reject).listen(authPort, '127.0.0.1', resolve));

  const appPort = await freePort();
  baseUrl = `http://127.0.0.1:${appPort}`;
  app = spawn(process.execPath, [serverPath], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: {
      ...process.env,
      PORT: String(appPort),
      HOST: '127.0.0.1',
      NODE_ENV: 'test',
      SUPABASE_URL: `http://127.0.0.1:${authPort}`,
      SUPABASE_ANON_KEY: 'mock-anon-key',
      VEXUSN_SESSION_SECRET: 'vexusn-test-session-secret-at-least-32-chars',
      OPENAI_API_KEY: ''
    },
    stdio: 'ignore'
  });

  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    if (app.exitCode !== null) throw new Error(`VEXUSN server exited before auth tests (code ${app.exitCode}).`);
    try {
      const response = await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(1000) });
      if (response.ok) {
        const health = await response.json();
        if (health.ok === true) { ready = true; break; }
      }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  if (!ready) throw new Error('VEXUSN server did not become ready for authenticated flow tests.');
});

after(async () => {
  if (app && app.exitCode === null) app.kill();
  if (auth?.listening) await new Promise(resolve => auth.close(resolve));
});

test('configured authentication keeps the public workspace open for signed-out visitors', async () => {
  const session = await fetch(`${baseUrl}/api/session`);
  assert.equal(session.status, 200);
  const data = await session.json();
  assert.equal(data.authRequired, true);
  assert.equal(data.authenticated, false);
  assert.equal(data.user, null);

  const workspace = await fetch(baseUrl);
  assert.equal(workspace.status, 200);
  assert.match(await workspace.text(), /What are we building today/);

  const account = await fetch(`${baseUrl}/account`);
  assert.equal(account.status, 200);
  assert.match(await account.text(), /Welcome back/);
});

test('registration creates a Supabase user and requires email verification', async () => {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: testUser.email,
      password: 'A-long-test-password-123!',
      workspaceName: 'VEXUSN Test Workspace'
    })
  });
  assert.equal(response.status, 202);
  assert.deepEqual(await response.json(), { authenticated: false, confirmationRequired: true });
  assert.ok(authRequests.some(item => item.path === '/auth/v1/signup'));
});

test('email verification creates an encrypted session cookie and opens the session', async () => {
  const verify = await fetch(`${baseUrl}/api/auth/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tokenHash: 'valid-test-token', type: 'email' })
  });
  assert.equal(verify.status, 200);
  assert.equal((await verify.json()).authenticated, true);
  const cookie = verify.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie, 'verification must set the HttpOnly session cookie');
  assert.match(verify.headers.get('set-cookie'), /HttpOnly/i);

  const session = await fetch(`${baseUrl}/api/session`, { headers: { Cookie: cookie } });
  assert.equal(session.status, 200);
  const data = await session.json();
  assert.equal(data.authRequired, true);
  assert.equal(data.authenticated, true);
  assert.equal(data.user.email, testUser.email);
  assert.equal(data.user.workspaceName, 'VEXUSN Test Workspace');
});

test('password sign-in creates a session and sign-out clears it', async () => {
  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: testUser.email, password: 'A-long-test-password-123!' })
  });
  assert.equal(login.status, 200);
  assert.equal((await login.json()).authenticated, true);
  const cookie = login.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie, 'successful sign-in must set a session cookie');

  const session = await fetch(`${baseUrl}/api/session`, { headers: { Cookie: cookie } });
  assert.equal((await session.json()).authenticated, true);

  const logout = await fetch(`${baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: '{}'
  });
  assert.equal(logout.status, 200);
  assert.equal((await logout.json()).signedOut, true);
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);

  const afterLogout = await fetch(`${baseUrl}/api/session`);
  assert.equal((await afterLogout.json()).authenticated, false);
});
