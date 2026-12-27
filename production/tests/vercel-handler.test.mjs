import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

process.env.VERCEL = '1';
process.env.NODE_ENV = 'production';
process.env.SUPABASE_URL = 'https://vexusn-test.supabase.co';
process.env.SUPABASE_ANON_KEY = 'public-test-key';
process.env.SUPABASE_SECRET_KEY = 'sb_secret_test_key';
process.env.VEXUSN_SESSION_SECRET = 'test-session-secret-with-more-than-thirty-two-characters';
process.env.VEXUSN_SITE_URL = 'https://vexusn-staging.test';
process.env.OPENAI_API_KEY = 'test-only-key';
process.env.VEXUSN_AI_ENABLED = 'false';

const { default: handler } = await import('../api/handler.mjs');
const { buildSupabaseAdminHeaders, isAiProviderEnabled } = await import('../server.mjs');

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

function jsonRequest(url, method, body) {
  const bytes = Buffer.from(JSON.stringify(body));
  return {
    method,
    url,
    headers: {
      host: 'vexusn-preview.vercel.app',
      origin: 'https://vexusn-preview.vercel.app',
      'x-forwarded-proto': 'https',
      'content-type': 'application/json'
    },
    socket: { encrypted: true, remoteAddress: '127.0.0.1' },
    async *[Symbol.asyncIterator]() { yield bytes; }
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
  assert.deepEqual(body.readiness, {
    authenticationConfigured: true,
    sessionSecretValid: true,
    publicHttpsSiteUrl: true,
    sandboxPaymentConfigured: false,
    privilegedDatabaseConfigured: true,
    configurationReady: false
  });
  assert.doesNotMatch(res.body, /test-session-secret|sb_secret_test_key|test-only-key/);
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

test('billable AI usage stays disabled unless explicitly opted in', () => {
  assert.equal(isAiProviderEnabled('false', 'test-only-key'), false);
  assert.equal(isAiProviderEnabled(undefined, 'test-only-key'), false);
  assert.equal(isAiProviderEnabled('true', ''), false);
  assert.equal(isAiProviderEnabled('true', 'test-only-key'), true);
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

test('signup creates a secure HttpOnly session and uses the configured staging redirect origin', async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrl = '';
  globalThis.fetch = async (url) => {
    requestedUrl = String(url);
    return new Response(JSON.stringify({
      access_token: 'test-access-token',
      refresh_token: 'test-refresh-token',
      expires_in: 3600,
      user: { id: '11111111-1111-4111-8111-111111111111', email: 'pilot@example.test' }
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const req = jsonRequest('/api/auth/register', 'POST', {
      email: 'pilot@example.test',
      password: 'a-very-long-test-password',
      workspaceName: 'Pilot workspace'
    });
    const res = responseRecorder();
    await handler(req, res);
    assert.equal(res.status, 201);
    assert.equal(JSON.parse(res.body).authenticated, true);
    assert.match(decodeURIComponent(requestedUrl), /redirect_to=https:\/\/vexusn-staging\.test\/auth\/callback/);
    assert.match(res.headers['set-cookie'], /HttpOnly/);
    assert.match(res.headers['set-cookie'], /SameSite=Strict/);
    assert.match(res.headers['set-cookie'], /Secure/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('password recovery reports provider outages instead of falsely claiming an email was sent', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ msg: 'mail provider unavailable' }), { status: 500 });
  try {
    const req = jsonRequest('/api/auth/recover', 'POST', { email: 'pilot@example.test' });
    const res = responseRecorder();
    await handler(req, res);
    assert.equal(res.status, 502);
    assert.match(JSON.parse(res.body).error, /temporarily unavailable/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('campaign studio is explicitly text-only until a media provider is approved', async () => {
  const req = request('/api/handler?__vexusn_path=%2Fcampaigns');
  const res = responseRecorder();
  await handler(req, res);
  assert.equal(res.status, 200);
  assert.match(res.body, /text drafts only/i);
  assert.match(res.body, /does not publish posts or generate image\/video files/i);
});

test('sign-in page uses the VEXUSN brand consistently', async () => {
  const req = request('/api/handler?__vexusn_path=%2Flogin');
  const res = responseRecorder();
  await handler(req, res);
  assert.equal(res.status, 200);
  assert.match(res.body, /VEXUSN/);
  assert.doesNotMatch(res.body, /FlowForge/i);
});

test('campaign studio serves its no-cost local template generator', async () => {
  const req = request('/api/handler?__vexusn_path=%2Fcampaigns.js');
  const res = responseRecorder();
  await handler(req, res);
  assert.equal(res.status, 200);
  assert.match(res.body, /buildTemplateCampaign/);
  assert.match(res.body, /No external AI call was made/);
});

test('public storefront orders use the server-only RPC and secret API key', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    calls.push({ url: target, headers: options.headers || {} });
    if (target.includes('/storefronts?')) {
      return new Response(JSON.stringify([{ workspace_id: '11111111-1111-4111-8111-111111111111' }]), {
        status: 200, headers: { 'content-type': 'application/json' }
      });
    }
    if (target.includes('/rpc/create_vexusn_public_store_order')) {
      return new Response(JSON.stringify({
        id: '33333333-3333-4333-8333-333333333333',
        order_number: 'VX-TEST-ORDER',
        status: 'pending',
        currency: 'KES',
        total_minor: 12500
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    throw new Error('Unexpected Supabase request in public checkout test: ' + target);
  };
  try {
    const req = jsonRequest('/api/public/store/checkout', 'POST', {
      storeSlug: 'pilot-store',
      buyerLabel: 'Test Buyer',
      buyerContact: 'buyer@example.test',
      requestId: '22222222-2222-4222-8222-222222222222',
      items: [{ productId: '44444444-4444-4444-8444-444444444444', quantity: 1 }]
    });
    const res = responseRecorder();
    await handler(req, res);
    assert.equal(res.status, 201);
    assert.equal(JSON.parse(res.body).paymentRequired, false);
    const rpc = calls.find(call => call.url.includes('/rpc/create_vexusn_public_store_order'));
    assert.ok(rpc, 'public checkout must use its dedicated server-only RPC');
    assert.equal(rpc.headers.apikey, 'sb_secret_test_key');
    assert.equal(rpc.headers.Authorization, undefined);
    assert.equal(calls.some(call => call.url.includes('/rpc/create_vexusn_store_order')), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('guest customer chat page is served without requiring a VEXUSN account', async () => {
  const req = request('/chat/abcdefghijklmnopqrstuvwxyz1234567890ABCDEFG');
  const res = responseRecorder();
  await handler(req, res);
  assert.equal(res.status, 200);
  assert.match(res.body, /VEXUSN customer chat/);
  assert.match(res.body, /no-referrer/);
});

test('guest customer chat resolves only a SHA-256 token hash and returns isolated messages', async () => {
  const { createHash } = await import('node:crypto');
  const originalFetch = globalThis.fetch;
  const token = 'abcdefghijklmnopqrstuvwxyz1234567890ABCDEFG';
  const requested = [];
  globalThis.fetch = async url => {
    const target = String(url);
    requested.push(target);
    if (target.includes('/customer_chat_links?')) return new Response(JSON.stringify([{
      id: '55555555-5555-4555-8555-555555555555',
      customer_name: 'Guest',
      status: 'open',
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      workspace_id: '11111111-1111-4111-8111-111111111111'
    }]), { status: 200, headers: { 'content-type': 'application/json' } });
    if (target.includes('/customer_chat_messages?')) return new Response(JSON.stringify([{
      id: '66666666-6666-4666-8666-666666666666',
      sender_type: 'customer', sender_name: 'Guest', body: 'Hello', created_at: new Date().toISOString()
    }]), { status: 200, headers: { 'content-type': 'application/json' } });
    throw new Error('Unexpected request: ' + target);
  };
  try {
    const req = request('/api/public/customer-chat/' + token);
    const res = responseRecorder();
    await handler(req, res);
    assert.equal(res.status, 200);
    const tokenHash = createHash('sha256').update(token).digest('hex');
    assert.ok(requested.some(url => url.includes(tokenHash)), 'the lookup must use the SHA-256 token hash');
    assert.ok(requested.every(url => !url.includes(token)), 'the plaintext invitation token must never be sent to Supabase');
    assert.equal(JSON.parse(res.body).messages[0].body, 'Hello');
  } finally { globalThis.fetch = originalFetch; }
});


test('Meetings dashboard and private room shell are served by the Vercel handler', async () => {
  const dashboard = responseRecorder();
  await handler(request('/api/handler?__vexusn_path=%2Fmeetings'), dashboard);
  assert.equal(dashboard.status, 200);
  assert.match(dashboard.body, /VEXUSN MEETINGS/);
  assert.match(dashboard.body, /create-form/);
  const room = responseRecorder();
  await handler(request('/api/handler?__vexusn_path=%2Fmeeting%2FAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'), room);
  assert.equal(room.status, 200);
  assert.match(room.body, /Join the meeting/);
  assert.match(room.body, /meeting-room.js/);
});
