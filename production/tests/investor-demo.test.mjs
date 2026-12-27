import test from 'node:test';
import assert from 'node:assert/strict';

process.env.VERCEL = '1';
process.env.NODE_ENV = 'production';
process.env.SUPABASE_URL = 'https://vexusn-test.supabase.co';
process.env.SUPABASE_ANON_KEY = 'public-test-key';
process.env.SUPABASE_SECRET_KEY = 'sb_secret_test_key';
process.env.VEXUSN_SESSION_SECRET = 'test-session-secret-with-more-than-thirty-two-characters';
process.env.VEXUSN_SITE_URL = 'https://vexusn-staging.test';
process.env.VEXUSN_AI_ENABLED = 'false';

const { default: handler } = await import('../api/handler.mjs');

function responseRecorder() {
  return {
    headers: {}, status: 0, body: '', headersSent: false,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    writeHead(status, headers = {}) {
      this.status = status;
      for (const [name, value] of Object.entries(headers)) this.headers[name.toLowerCase()] = value;
    },
    end(body = '') { this.body = Buffer.isBuffer(body) ? body.toString('utf8') : String(body); this.headersSent = true; },
    destroy() { this.destroyed = true; }
  };
}
function request(path) {
  return {
    method: 'GET', url: '/api/handler?__vexusn_path=' + encodeURIComponent(path),
    headers: { host: 'vexusn-preview.vercel.app', 'x-forwarded-proto': 'https' },
    socket: { encrypted: true, remoteAddress: '127.0.0.1' },
    async *[Symbol.asyncIterator]() {}
  };
}

test('public investor preview is served without requiring a workspace session', async () => {
  const res = responseRecorder();
  await handler(request('/investor-demo'), res);
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'], /text\/html/);
  assert.match(res.body, /One workspace/);
  assert.match(res.body, /Sample information only/);
  assert.match(res.body, /AI generation paused/);
  assert.match(res.body, /Early prototype/);
});

test('investor preview assets are served with the correct content types', async () => {
  const css = responseRecorder();
  await handler(request('/investor-demo.css'), css);
  assert.equal(css.status, 200);
  assert.match(css.headers['content-type'], /text\/css/);
  assert.match(css.body, /prefers-reduced-motion/);

  const js = responseRecorder();
  await handler(request('/investor-demo.js'), js);
  assert.equal(js.status, 200);
  assert.match(js.headers['content-type'], /javascript/);
  assert.match(js.body, /activateTab/);
});
