import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer as createNetServer } from 'node:net';

let child;
let baseUrl;

async function freePort() {
  const server = createNetServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

before(async () => {
  const port = await freePort();
  baseUrl = `http://127.0.0.1:${port}`;
  const source = `import { createServer } from 'node:http';
import handler from './production/api/handler.mjs';
const server = createServer(handler);
server.listen(Number(process.env.PORT), '127.0.0.1');`;
  child = spawn(process.execPath, ['--input-type=module', '-e', source], {
    cwd: new URL('../..', import.meta.url),
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', VERCEL: '1', NODE_ENV: 'test', SUPABASE_URL: '', SUPABASE_ANON_KEY: '', VEXUSN_SESSION_SECRET: '', OPENAI_API_KEY: '' },
    stdio: 'ignore'
  });
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    if (child.exitCode !== null) throw new Error(`Vercel adapter process exited with ${child.exitCode}`);
    try {
      const response = await fetch(`${baseUrl}/api/handler?__vexusn_path=%2Fapi%2Fhealth`, { signal: AbortSignal.timeout(1000) });
      if (response.ok) { ready = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  if (!ready) throw new Error('Vercel adapter did not become ready.');
});

after(() => { if (child && child.exitCode === null) child.kill(); });

test('Vercel adapter preserves API paths and health response', async () => {
  const response = await fetch(`${baseUrl}/api/handler?__vexusn_path=%2Fapi%2Fhealth`);
  assert.equal(response.status, 200);
  const health = await response.json();
  assert.equal(health.ok, true);
  assert.equal(health.authRequired, false);
});

test('Vercel adapter serves the prompt-first workspace and its static assets', async () => {
  const home = await fetch(`${baseUrl}/api/handler?__vexusn_path=%2F`);
  assert.equal(home.status, 200);
  const html = await home.text();
  assert.match(html, /What are we building today/);
  assert.match(html, /studio-prompt/);
  const css = await fetch(`${baseUrl}/api/handler?__vexusn_path=%2Fstyles.css`);
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type') || '', /text\/css/);
});

test('Vercel adapter serves the separate account page', async () => {
  const response = await fetch(`${baseUrl}/api/handler?__vexusn_path=%2Faccount`);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Welcome back/);
});
