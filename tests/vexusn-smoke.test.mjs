import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer as createNetServer } from 'node:net';

let child;
let baseUrl;
let logs = '';

before(async () => {
  const probe = createNetServer();
  await new Promise((resolve, reject) => probe.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  baseUrl = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['production/server.mjs'], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: String(port),
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'test-anon-key',
      VEXUSN_SESSION_SECRET: 'test-session-secret-that-is-at-least-32-characters-long'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', chunk => { logs += chunk.toString(); });
  child.stderr.on('data', chunk => { logs += chunk.toString(); });
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    if (child.exitCode !== null) break;
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) { ready = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.equal(ready, true, `server failed to start: ${logs}`);
});

after(() => {
  if (child && child.exitCode === null) child.kill('SIGTERM');
});

test('health endpoint survives 1,000 requests in repeated concurrent bursts', async () => {
  let total = 0;
  for (let wave = 0; wave < 5; wave++) {
    const responses = await Promise.all(Array.from({ length: 200 }, () => fetch(`${baseUrl}/api/health`)));
    assert.ok(responses.every(response => response.status === 200), `wave ${wave + 1} returned a non-200 response`);
    const payloads = await Promise.all(responses.map(response => response.json()));
    assert.ok(payloads.every(payload => payload.ok === true && payload.authRequired === true));
    total += responses.length;
  }
  assert.equal(total, 1000);
});

test('security headers are present on API responses', async () => {
  const response = await fetch(`${baseUrl}/api/health`);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('x-frame-options'), 'DENY');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.match(response.headers.get('content-security-policy') || '', /default-src 'self'/);
});

test('seller order endpoint rejects unauthenticated access', async () => {
  const response = await fetch(`${baseUrl}/api/store-orders`);
  assert.equal(response.status, 401);
});

test('write requests reject cross-origin submissions', async () => {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { Origin: 'https://attacker.invalid', 'Content-Type': 'application/json' },
    body: '{}'
  });
  assert.equal(response.status, 403);
});

test('request body limit rejects oversized payloads', async () => {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { Origin: baseUrl, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'a'.repeat(1_000_100), password: 'irrelevant' })
  });
  assert.equal(response.status, 413);
});

test('malformed JSON is rejected cleanly', async () => {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { Origin: baseUrl, 'Content-Type': 'application/json' },
    body: '{not-json'
  });
  assert.equal(response.status, 400);
});

test('Pesapal checkout and IPN endpoints remain disabled without sandbox configuration', async () => {
  const pay = await fetch(`${baseUrl}/api/public/store/pay`, {
    method: 'POST',
    headers: { Origin: baseUrl, 'Content-Type': 'application/json' },
    body: '{}'
  });
  assert.equal(pay.status, 503);
  const ipn = await fetch(`${baseUrl}/api/public/store/pesapal/ipn?OrderTrackingId=bad&OrderMerchantReference=bad&OrderNotificationType=IPNCHANGE`);
  assert.equal(ipn.status, 503);
});
