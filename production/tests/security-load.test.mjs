import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer as createNetServer } from "node:net";
import { fileURLToPath } from "node:url";

const serverPath = fileURLToPath(new URL("../server.mjs", import.meta.url));
let child;
let baseUrl;

async function freePort() {
  const server = createNetServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

before(async () => {
  const port = await freePort();
  baseUrl = "http://127.0.0.1:" + port;
  child = spawn(process.execPath, [serverPath], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      NODE_ENV: "test",
      SUPABASE_URL: "https://auth-test.invalid",
      SUPABASE_ANON_KEY: "test-publishable-key",
      VEXUSN_SESSION_SECRET: "test-session-secret-with-at-least-32-characters",
      OPENAI_API_KEY: "",
      AI_GATEWAY_API_KEY: ""
    },
    stdio: "ignore"
  });

  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    if (child.exitCode !== null) throw new Error("VEXUSN test server exited before startup.");
    try {
      const response = await fetch(baseUrl + "/api/health", { signal: AbortSignal.timeout(1000) });
      if (response.ok) { ready = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  if (!ready) {
    child.kill();
    throw new Error("VEXUSN test server did not become ready.");
  }
});

after(() => {
  if (child && child.exitCode === null) child.kill();
});

test("security headers are present on API responses", async () => {
  const response = await fetch(baseUrl + "/api/health");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.match(response.headers.get("content-security-policy") || "", /default-src 'self'/);
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("private workspace and media endpoints fail closed for anonymous visitors", async () => {
  const data = await fetch(baseUrl + "/api/data", { method: "PUT", headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal(data.status, 401, "private workspace writes must require an authenticated session");
  const media = await fetch(baseUrl + "/api/media/start", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "image", prompt: "test" }) });
  assert.equal(media.status, 401);
  const status = await fetch(baseUrl + "/api/media/status");
  assert.equal(status.status, 401);
});

test("AI chat and document generation reject anonymous requests before provider access", async () => {
  const chat = await fetch(baseUrl + "/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "hello" }] })
  });
  assert.equal(chat.status, 401);
  assert.match((await chat.json()).error, /sign in|authentication/i);

  const generate = await fetch(baseUrl + "/api/generate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client: "Test", project: "Test", service: "Test", goal: "Test" })
  });
  assert.equal(generate.status, 401);
  assert.match((await generate.json()).error, /sign in|authentication/i);
});

test("static file allowlist does not expose environment or package files", async () => {
  for (const path of ["/.env", "/package.json", "/server.mjs", "/api/handler.mjs", "/../../etc/passwd"]) {
    const response = await fetch(baseUrl + path);
    assert.equal(response.status, 404, path + " must not be served");
  }
});

test("bounded concurrent health traffic remains responsive", async () => {
  const rounds = 4;
  const batchSize = 25;
  for (let round = 0; round < rounds; round++) {
    const responses = await Promise.all(Array.from({ length: batchSize }, () =>
      fetch(baseUrl + "/api/health", { signal: AbortSignal.timeout(5000) })
    ));
    assert.equal(responses.length, batchSize);
    for (const response of responses) assert.equal(response.status, 200);
  }
});
