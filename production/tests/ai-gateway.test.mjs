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


test("Higgsfield stays unavailable without both server-side credential parts", async () => {
  const previousId = process.env.HIGGSFIELD_API_KEY_ID;
  const previousSecret = process.env.HIGGSFIELD_API_KEY_SECRET;
  delete process.env.HIGGSFIELD_API_KEY_ID;
  delete process.env.HIGGSFIELD_API_KEY_SECRET;
  try {
    assert.equal(providerStatus().higgsfield.configured, false);
    await assert.rejects(startMedia("test prompt", "image", "user-123"), error => error.status === 503);
  } finally {
    if (previousId === undefined) delete process.env.HIGGSFIELD_API_KEY_ID; else process.env.HIGGSFIELD_API_KEY_ID = previousId;
    if (previousSecret === undefined) delete process.env.HIGGSFIELD_API_KEY_SECRET; else process.env.HIGGSFIELD_API_KEY_SECRET = previousSecret;
  }
});

test("Higgsfield image submission and status polling use documented key-pair auth", async () => {
  const originalFetch = globalThis.fetch;
  const previous = {
    id: process.env.HIGGSFIELD_API_KEY_ID,
    secret: process.env.HIGGSFIELD_API_KEY_SECRET,
    session: process.env.VEXUSN_SESSION_SECRET
  };
  process.env.HIGGSFIELD_API_KEY_ID = "test-key-id";
  process.env.HIGGSFIELD_API_KEY_SECRET = "test-key-secret";
  process.env.VEXUSN_SESSION_SECRET = "test-session-secret-with-at-least-32-characters";
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url: String(url), authorization: options.headers.Authorization, idempotency: options.headers["Idempotency-Key"] });
    const payload = requests.length === 1
      ? { request_id: "12345678-abcd-1234-abcd-123456789abc", status: "queued", status_url: "https://api.higgsfield.ai/requests/12345678-abcd-1234-abcd-123456789abc/status" }
      : { status: "completed", images: [{ url: "https://cdn.example.test/result.png" }] };
    return new Response(JSON.stringify(payload), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    assert.equal(providerStatus().higgsfield.configured, true);
    const started = await startMedia("A blue geometric abstract illustration", "image", "user-123");
    assert.equal(requests[0].url, "https://api.higgsfield.ai/higgsfield-ai/soul/v2/standard");
    assert.equal(requests[0].authorization, "Key test-key-id:test-key-secret");
    assert.ok(requests[0].idempotency);
    const status = await mediaStatus(started.job, "user-123");
    assert.equal(requests[1].url, "https://api.higgsfield.ai/requests/12345678-abcd-1234-abcd-123456789abc/status");
    assert.equal(requests[1].authorization, "Key test-key-id:test-key-secret");
    assert.equal(status.status, "completed");
    assert.deepEqual(status.images, ["https://cdn.example.test/result.png"]);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries({ HIGGSFIELD_API_KEY_ID: previous.id, HIGGSFIELD_API_KEY_SECRET: previous.secret, VEXUSN_SESSION_SECRET: previous.session })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});
