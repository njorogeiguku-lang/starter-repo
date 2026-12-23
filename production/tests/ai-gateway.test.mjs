import test from "node:test";
import assert from "node:assert/strict";

process.env.AI_GATEWAY_API_KEY = "test-gateway-token";
process.env.AI_GATEWAY_OPENAI_MODEL = "openai/gpt-6-sol";
process.env.AI_GATEWAY_CLAUDE_MODEL = "anthropic/claude-opus-4.8";
process.env.AI_GATEWAY_GEMINI_MODEL = "google/gemini-3.8-flash";

const { providerStatus, generateText, startMedia, mediaStatus } = await import("../ai-providers.mjs?gateway-test");

test("one gateway credential exposes all three text model choices", () => {
  const status = providerStatus();
  assert.equal(status.openai.configured, true);
  assert.equal(status.claude.configured, true);
  assert.equal(status.gemini.configured, true);
  assert.equal(status.openai.via, "vercel-ai-gateway");
  assert.equal(status.claude.model, "anthropic/claude-opus-4.8");
  assert.equal(status.gemini.model, "google/gemini-3.8-flash");
});

test("selected Claude model is routed through the authenticated Gateway Responses API", async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url: String(url), authorization: options.headers.Authorization, body: JSON.parse(options.body) };
    return new Response(JSON.stringify({ output_text: "Gateway test response" }), {
      status: 200, headers: { "content-type": "application/json" }
    });
  };
  try {
    const result = await generateText([{ role: "user", content: "Reply with a short test." }], "claude");
    assert.equal(request.url, "https://ai-gateway.vercel.sh/v1/responses");
    assert.equal(request.authorization, "Bearer test-gateway-token");
    assert.equal(request.body.model, "anthropic/claude-opus-4.8");
    assert.equal(request.body.store, false);
    assert.equal(result.reply, "Gateway test response");
    assert.equal(result.provider, "claude");
    assert.equal(result.gateway, "vercel");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Gateway credit exhaustion is returned as a safe service-unavailable response", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: "insufficient credits" } }), {
    status: 402, headers: { "content-type": "application/json" }
  });
  try {
    await assert.rejects(
      generateText([{ role: "user", content: "Test." }], "gemini"),
      error => error.status === 503 && /credits|budget/i.test(error.message)
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("VEXUSN Media Engine is unavailable until its private worker is configured", async () => {
  const previousUrl = process.env.VEXUSN_GENERATION_API_URL;
  const previousToken = process.env.VEXUSN_GENERATION_API_TOKEN;
  delete process.env.VEXUSN_GENERATION_API_URL;
  delete process.env.VEXUSN_GENERATION_API_TOKEN;
  try {
    assert.equal(providerStatus().vexusnMedia.configured, false);
    await assert.rejects(startMedia("test prompt", "image", "user-123"), error => error.status === 503 && /VEXUSN Media Engine/i.test(error.message));
  } finally {
    if (previousUrl === undefined) delete process.env.VEXUSN_GENERATION_API_URL; else process.env.VEXUSN_GENERATION_API_URL = previousUrl;
    if (previousToken === undefined) delete process.env.VEXUSN_GENERATION_API_TOKEN; else process.env.VEXUSN_GENERATION_API_TOKEN = previousToken;
  }
});

test("VEXUSN Media Engine submits a model job and polls same-origin generated assets", async () => {
  const originalFetch = globalThis.fetch;
  const previous = {
    url: process.env.VEXUSN_GENERATION_API_URL,
    token: process.env.VEXUSN_GENERATION_API_TOKEN,
    session: process.env.VEXUSN_SESSION_SECRET
  };
  process.env.VEXUSN_GENERATION_API_URL = "https://media.vexusn.test";
  process.env.VEXUSN_GENERATION_API_TOKEN = "test-worker-token";
  process.env.VEXUSN_SESSION_SECRET = "test-session-secret-with-at-least-32-characters";
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url: String(url), authorization: options.headers.Authorization, body: options.body ? JSON.parse(options.body) : null });
    const payload = requests.length === 1
      ? { id: "job-12345678", status: "queued" }
      : { id: "job-12345678", status: "completed", images: ["https://media.vexusn.test/v1/assets/job-12345678/output.png"], video: null };
    return new Response(JSON.stringify(payload), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const providers = providerStatus();
    assert.equal(providers.vexusnMedia.configured, true);
    assert.equal(providers.vexusnMedia.via, "self-hosted-diffusers");
    const started = await startMedia("A blue geometric abstract illustration", "image", "user-123");
    assert.equal(requests[0].url, "https://media.vexusn.test/v1/generations");
    assert.equal(requests[0].authorization, "Bearer test-worker-token");
    assert.equal(requests[0].body.task, "text-to-image");
    assert.equal(requests[0].body.model, "stabilityai/stable-diffusion-xl-base-1.0");
    const status = await mediaStatus(started.job, "user-123");
    assert.equal(requests[1].url, "https://media.vexusn.test/v1/generations/job-12345678");
    assert.equal(requests[1].authorization, "Bearer test-worker-token");
    assert.equal(status.status, "completed");
    assert.deepEqual(status.images, ["https://media.vexusn.test/v1/assets/job-12345678/output.png"]);
    assert.equal(status.video, null);
    await assert.rejects(mediaStatus(started.job, "another-user"), error => error.status === 403);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries({ VEXUSN_GENERATION_API_URL: previous.url, VEXUSN_GENERATION_API_TOKEN: previous.token, VEXUSN_SESSION_SECRET: previous.session })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test("VEXUSN Media Engine rejects asset URLs outside its configured origin", async () => {
  const originalFetch = globalThis.fetch;
  const previous = {
    url: process.env.VEXUSN_GENERATION_API_URL,
    token: process.env.VEXUSN_GENERATION_API_TOKEN,
    session: process.env.VEXUSN_SESSION_SECRET
  };
  process.env.VEXUSN_GENERATION_API_URL = "https://media.vexusn.test";
  process.env.VEXUSN_GENERATION_API_TOKEN = "test-worker-token";
  process.env.VEXUSN_SESSION_SECRET = "test-session-secret-with-at-least-32-characters";
  globalThis.fetch = async () => new Response(JSON.stringify({
    status: "completed",
    images: ["https://untrusted.example.test/output.png", "http://media.vexusn.test/insecure.png"]
  }), { status: 200, headers: { "content-type": "application/json" } });
  try {
    const started = { job: "" };
    const { startMedia: start } = await import("../ai-providers.mjs?gateway-test");
    globalThis.fetch = async () => new Response(JSON.stringify({ id: "job-87654321", status: "queued" }), { status: 202, headers: { "content-type": "application/json" } });
    started.job = (await start("A landscape", "image", "user-456")).job;
    globalThis.fetch = async () => new Response(JSON.stringify({
      status: "completed",
      images: ["https://untrusted.example.test/output.png", "http://media.vexusn.test/insecure.png"]
    }), { status: 200, headers: { "content-type": "application/json" } });
    const result = await mediaStatus(started.job, "user-456");
    assert.deepEqual(result.images, []);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries({ VEXUSN_GENERATION_API_URL: previous.url, VEXUSN_GENERATION_API_TOKEN: previous.token, VEXUSN_SESSION_SECRET: previous.session })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});
