import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

const serverPath = fileURLToPath(new URL('../server.mjs', import.meta.url));
let child;
let baseUrl;

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

before(async () => {
  const port = await freePort();
  baseUrl = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, [serverPath], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      NODE_ENV: 'test',
      SUPABASE_URL: '',
      SUPABASE_ANON_KEY: '',
      VEXUSN_SESSION_SECRET: '',
      OPENAI_API_KEY: ''
    },
    stdio: 'ignore'
  });

  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    if (child.exitCode !== null) throw new Error(`VEXUSN server exited before startup (code ${child.exitCode}).`);
    try {
      const response = await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(1000) });
      if (response.ok) { ready = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  if (!ready) {
    child.kill();
    throw new Error('VEXUSN server did not become ready for smoke tests.');
  }
});

after(() => {
  if (child && child.exitCode === null) child.kill();
});

test('health endpoint reports safe local demo configuration', async () => {
  const response = await fetch(`${baseUrl}/api/health`);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.authRequired, false);
  assert.equal(data.aiAvailable, false);
  assert.equal(data.paidServicesEnabled, false);
  assert.equal(data.billingProvider, 'pesapal');
  assert.equal(data.billingConfigured, false);
  assert.equal(data.billingRequired, false);
});

test('health endpoint ignores client-supplied AI Gateway credentials', async () => {
  const response = await fetch(`${baseUrl}/api/health`, { headers: { 'x-vercel-oidc-token': 'attacker-supplied-token' } });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.aiGateway.configured, false);
  assert.equal(data.aiAvailable, false);
});

test('public entry opens the VEXUSN workspace without authentication', async () => {
  const response = await fetch(baseUrl);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') || '', /text\/html/);
  const html = await response.text();
  assert.match(html, /What are we building today/);
  assert.match(html, /AI Project Builder/);
});

test('legacy sign-in URLs redirect while account and sign-up pages remain reachable', async () => {
  for (const route of ['/login', '/login.html']) {
    const response = await fetch(`${baseUrl}${route}`, { redirect: 'manual' });
    assert.equal(response.status, 302, `${route} should redirect`);
    assert.equal(response.headers.get('location'), '/');
  }
  for (const route of ['/account', '/signup']) {
    const response = await fetch(`${baseUrl}${route}`);
    assert.equal(response.status, 200, `${route} should serve the account page`);
    assert.match(await response.text(), /Create your workspace|Welcome back/);
  }
});

test('authentication assets are served', async () => {
  for (const route of ['/login.js', '/login.css']) {
    const response = await fetch(`${baseUrl}${route}`);
    assert.equal(response.status, 200, `${route} should load`);
  }
});

test('unauthenticated local session endpoint returns a non-error response', async () => {
  const response = await fetch(`${baseUrl}/api/session`);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.authRequired, false);
  assert.equal(data.authenticated, false);
  assert.equal(data.mode, 'public-demo');
});

test('AI endpoint fails closed when authentication is not configured', async () => {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'Create a project plan.' }] })
  });
  assert.equal(response.status, 503);
  const data = await response.json();
  assert.match(data.error, /authentication|not configured/i);
});

test('unknown static paths are not served', async () => {
  const response = await fetch(`${baseUrl}/.env`);
  assert.equal(response.status, 404);
});

test('legacy payment checkout is disabled while Pesapal sandbox is pending', async () => {
  const response = await fetch(`${baseUrl}/api/billing/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tier: 'solo', consent: true })
  });
  assert.equal(response.status, 503);
  const data = await response.json();
  assert.equal(data.provider, 'pesapal');
  assert.match(data.error, /Pesapal sandbox/i);
  assert.match(data.error, /No payment has been taken/i);
});


test('bounded concurrent traffic keeps core public routes responsive', async () => {
  const routes = [
    { path: '/', expectedStatus: 200 },
    { path: '/api/health', expectedStatus: 200 },
    { path: '/api/session', expectedStatus: 200 }
  ];
  const requests = Array.from({ length: 10 }, (_, index) => {
    const route = routes[index % routes.length];
    return fetch(`${baseUrl}${route.path}`, { signal: AbortSignal.timeout(5000) })
      .then(async response => {
        assert.equal(response.status, route.expectedStatus, `${route.path} should remain available under concurrent requests`);
        if (route.path.startsWith('/api/')) assert.equal(response.headers.get('content-type')?.includes('application/json'), true);
        else assert.equal((response.headers.get('content-type') || '').includes('text/html'), true);
        await response.arrayBuffer();
      });
  });
  await Promise.all(requests);
});
