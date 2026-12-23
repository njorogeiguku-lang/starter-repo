import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

process.env.VERCEL = '1';
process.env.NODE_ENV = 'production';
process.env.SUPABASE_URL = 'https://vexusn-test.supabase.co';
process.env.SUPABASE_ANON_KEY = 'public-test-key';
process.env.VEXUSN_SESSION_SECRET = 'test-session-secret-with-more-than-thirty-two-characters';

const { default: handler } = await import('../api/handler.mjs');
const { buildSupabaseAdminHeaders } = await import('../server.mjs');

function responseRecorder() {
  return {
    headers: {},
    status: 0,
    body: '',
    headersSent: false,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    writeHead(status, headers = {}) {
      this.status = status;
      for (const [name, value] of Object.entries(headers)) this.headers[name.toLowerCase()] = value;
    },
    end(body = '') {
      this.body = Buffer.isBuffer(body) ? body.toString('utf8') : String(body);
      this.headersSent = true;
    },
    destroy() { this.destroyed = true; }
  };
}

function request(url, method = 'GET') {
  return {
    method,
    url,
    headers: { host: 'vexusn-preview.vercel.app', 'x-forwarded-proto': 'https' },
    socket: { encrypted: true, remoteAddress: '127.0.0.1' },
    async *[Symbol.asyncIterator]() {}
  };
}

test('Vercel adapter restores the original API path and preserves query parameters', async () => {
  const req = request('/api/handler?__vexusn_path=%2Fapi%2Fhealth&check=smoke');
  const res = responseRecorder();
  await handler(req, res);
  assert.equal(req.url, '/api/health?check=smoke');
  assert.equal(res.status, 200);
  const body = JSON.parse(res.body);
  assert.equal(body.ok, true);
  assert.equal(body.authRequired, true);
  assert.equal(body.aiAvailable, false);
  assert.equal(body.payments, 'not-configured');
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.match(res.headers['content-security-policy'], /default-src 'self'/);
});

test('unknown API paths are blocked before route dispatch when no session exists', async () => {
  const req = request('/api/handler?__vexusn_path=%2Fapi%2Fnot-a-real-route');
  const res = responseRecorder();
  await handler(req, res);
  assert.equal(res.status, 401);
  assert.equal(JSON.parse(res.body).error, 'Sign in to continue.');
});

test('mutating requests without a same-origin Origin header are rejected', async () => {
  const req = request('/api/handler?__vexusn_path=%2Fapi%2Fauth%2Flogout', 'POST');
  const res = responseRecorder();
  await handler(req, res);
  assert.equal(res.status, 403);
});

test('public Vercel startup refuses to run without Supabase authentication settings', () => {
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', "await import('./server.mjs')"], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: { ...process.env, VERCEL: '1', SUPABASE_URL: '', SUPABASE_ANON_KEY: '', VEXUSN_SESSION_SECRET: '' }
  });
  assert.notEqual(child.status, 0);
  assert.match(child.stderr, /Refusing public startup/);
});

test('platform billing status is explicitly disabled and never blocks workspace access', async () => {
  const req = request('/api/handler?__vexusn_path=%2Fapi%2Fbilling%2Fstatus');
  const res = responseRecorder();
  await handler(req, res);
  assert.equal(res.status, 200);
  const body = JSON.parse(res.body);
  assert.equal(body.configured, false);
  assert.equal(body.required, false);
  assert.equal(body.entitled, true);
  assert.match(body.message, /no payment is requested/i);
});

test('billing information page contains no retired payment checkout', async () => {
  const req = request('/api/handler?__vexusn_path=%2Fbilling');
  const res = responseRecorder();
  await handler(req, res);
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'], /text\/html/);
  assert.match(res.body, /Payments are being prepared/);
  assert.doesNotMatch(res.body, /Paystack|checkout\.paystack\.com/i);
});

test('modern Supabase secret keys are sent only in the apikey header', () => {
  assert.deepEqual(buildSupabaseAdminHeaders('sb_secret_staging', 'legacy-service-role'), {
    apikey: 'sb_secret_staging'
  });
});

test('legacy Supabase service-role keys retain the bearer header fallback', () => {
  assert.deepEqual(buildSupabaseAdminHeaders('', 'legacy-service-role'), {
    apikey: 'legacy-service-role',
    Authorization: 'Bearer legacy-service-role'
  });
});
