import test from "node:test";
import assert from "node:assert/strict";

process.env.AI_GATEWAY_API_KEY = "test-gateway-token";
process.env.AI_GATEWAY_OPENAI_MODEL = "openai/gpt-6-sol";
process.env.AI_GATEWAY_CLAUDE_MODEL = "anthropic/claude-opus-4.8";
process.env.AI_GATEWAY_GEMINI_MODEL = "google/gemini-3.8-flash";

const { providerStatus, generateText } = await import("../ai-providers.mjs?gateway-test");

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
