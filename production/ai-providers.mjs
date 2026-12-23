import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";

const OPENAI_MODEL = process.env.OPENAI_MODEL || "gpt-6-sol";
const GATEWAY_MODELS = {
  openai: process.env.AI_GATEWAY_OPENAI_MODEL || "openai/gpt-6-sol",
  claude: process.env.AI_GATEWAY_CLAUDE_MODEL || "anthropic/claude-opus-4.8",
  gemini: process.env.AI_GATEWAY_GEMINI_MODEL || "google/gemini-3.8-flash"
};
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";
const ANTHROPIC_MODEL = process.env.ANTHROPIC_MODEL || "";
const VEXUSN_IMAGE_MODEL = process.env.VEXUSN_IMAGE_MODEL || "stabilityai/stable-diffusion-xl-base-1.0";
const VEXUSN_VIDEO_MODEL = process.env.VEXUSN_VIDEO_MODEL || "Wan-AI/Wan2.2-TI2V-5B-Diffusers";

function mediaServiceConfig() {
  const rawUrl = process.env.VEXUSN_GENERATION_API_URL || "";
  const token = process.env.VEXUSN_GENERATION_API_TOKEN || "";
  if (!rawUrl || !token) return null;
  try {
    const base = new URL(rawUrl);
    if (!["https:", ...(process.env.NODE_ENV === "production" ? [] : ["http:"])].includes(base.protocol)) return null;
    return { base, token };
  } catch { return null; }
}

function gatewayAuthToken(requestToken = "") {
  return process.env.AI_GATEWAY_API_KEY || requestToken || process.env.VERCEL_OIDC_TOKEN || "";
}

export function providerStatus(requestToken = "") {
  const gateway = Boolean(gatewayAuthToken(requestToken));
  return {
    openai: { configured: gateway || Boolean(process.env.OPENAI_API_KEY), model: gateway ? GATEWAY_MODELS.openai : OPENAI_MODEL, via: gateway ? "vercel-ai-gateway" : "direct" },
    claude: { configured: gateway || Boolean(process.env.ANTHROPIC_API_KEY && ANTHROPIC_MODEL), needsModel: !gateway && Boolean(process.env.ANTHROPIC_API_KEY && !ANTHROPIC_MODEL), model: gateway ? GATEWAY_MODELS.claude : ANTHROPIC_MODEL || null, via: gateway ? "vercel-ai-gateway" : "direct" },
    gemini: { configured: gateway || Boolean(process.env.GEMINI_API_KEY), model: gateway ? GATEWAY_MODELS.gemini : GEMINI_MODEL, via: gateway ? "vercel-ai-gateway" : "direct" },
    vexusnMedia: { configured: Boolean(mediaServiceConfig()), imageModel: VEXUSN_IMAGE_MODEL, videoModel: VEXUSN_VIDEO_MODEL, via: "self-hosted-diffusers" }
  };
}
function providerError(status, data, name) {
  const code = String(data?.error?.code || data?.error?.type || data?.error?.status || "").toLowerCase();
  if (status === 401 || status === 403) return Object.assign(new Error(name + " could not authenticate. Check its server-side credentials."), { status: 502 });
  if (status === 402) return Object.assign(new Error(name + " has no available credits or its usage budget has been reached. Review billing and limits."), { status: 503 });
  if (status === 429 || code.includes("quota") || code.includes("rate")) return Object.assign(new Error(name + " is rate-limited or has no available API quota. Check usage limits."), { status: 429 });
  return Object.assign(new Error(name + " rejected the request. Check the selected model and provider configuration."), { status: status >= 500 ? 502 : 400 });
}
async function requestJson(url, options, timeoutMs = 45000) {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const data = await response.json().catch(() => ({}));
    return { response, data };
  } finally { clearTimeout(timer); }
}
function outputText(data) {
  return data.output_text || (data.output || []).flatMap(item => item.type === "message" ? (item.content || []).filter(part => part.type === "output_text").map(part => part.text) : []).join("");
}
async function gatewayGenerate(messages, provider, model, token) {
  const result = await requestJson("https://ai-gateway.vercel.sh/v1/responses", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({
      model, store: false, max_output_tokens: 3000,
      instructions: "You are VEXUSN, a capable AI workspace assistant. Be accurate, useful and transparent about limitations. Never claim external actions occurred unless a connected tool confirms success.",
      input: messages
    })
  });
  if (!result.response.ok) throw providerError(result.response.status, result.data, "Vercel AI Gateway");
  const reply = outputText(result.data);
  if (!reply.trim()) throw Object.assign(new Error("The selected AI model returned an empty response. Try again."), { status: 502 });
  return { reply, provider, model, gateway: "vercel" };
}
async function openAi(messages, token) {
  if (token) return gatewayGenerate(messages, "openai", GATEWAY_MODELS.openai, token);
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw Object.assign(new Error("OpenAI is not connected. Configure Vercel AI Gateway or an OpenAI API key."), { status: 503 });
  const result = await requestJson("https://api.openai.com/v1/responses", {
    method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ model: OPENAI_MODEL, store: false, max_output_tokens: 3000, instructions: "You are VEXUSN, a capable AI workspace assistant. Be accurate, useful and transparent about limitations. Never claim external actions occurred unless a connected tool confirms success.", input: messages })
  });
  if (!result.response.ok) throw providerError(result.response.status, result.data, "OpenAI");
  const reply = outputText(result.data);
  if (!reply.trim()) throw Object.assign(new Error("OpenAI returned an empty response. Try again."), { status: 502 });
  return { reply, provider: "openai", model: OPENAI_MODEL };
}
async function claude(messages, token) {
  if (token) return gatewayGenerate(messages, "claude", GATEWAY_MODELS.claude, token);
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key || !ANTHROPIC_MODEL) throw Object.assign(new Error("Claude is not connected yet. Configure Vercel AI Gateway or its server-side API credentials."), { status: 503 });
  const system = "You are VEXUSN, a capable AI workspace assistant. Be accurate, useful and transparent about limitations. Never claim external actions occurred without confirmation.";
  const result = await requestJson("https://api.anthropic.com/v1/messages", {
    method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: ANTHROPIC_MODEL, max_tokens: 3000, system, messages: messages.map(item => ({ role: item.role, content: item.content })) })
  });
  if (!result.response.ok) throw providerError(result.response.status, result.data, "Claude");
  const reply = (result.data.content || []).filter(item => item.type === "text").map(item => item.text).join("\n");
  if (!reply.trim()) throw Object.assign(new Error("Claude returned an empty response. Try again."), { status: 502 });
  return { reply, provider: "claude", model: ANTHROPIC_MODEL };
}
async function gemini(messages, token) {
  if (token) return gatewayGenerate(messages, "gemini", GATEWAY_MODELS.gemini, token);
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw Object.assign(new Error("Gemini is not connected. Configure Vercel AI Gateway or its server-side API credentials."), { status: 503 });
  const systemInstruction = messages.find(item => item.role === "system")?.content || "You are VEXUSN, a capable AI workspace assistant. Be accurate, useful and transparent about limitations. Never claim external actions occurred without confirmation.";
  const turns = messages.filter(item => item.role !== "system").map(item => ({ role: item.role === "assistant" ? "model" : "user", parts: [{ text: item.content }] }));
  const result = await requestJson("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(GEMINI_MODEL) + ":generateContent", {
    method: "POST", headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: systemInstruction }] }, contents: turns, generationConfig: { maxOutputTokens: 3000 } })
  });
  if (!result.response.ok) throw providerError(result.response.status, result.data, "Gemini");
  const reply = (result.data.candidates?.[0]?.content?.parts || []).map(item => item.text || "").join("");
  if (!reply.trim()) throw Object.assign(new Error("Gemini returned an empty response. Try again."), { status: 502 });
  return { reply, provider: "gemini", model: GEMINI_MODEL };
}
export async function generateText(messages, requested = "auto", requestToken = "") {
  const token = gatewayAuthToken(requestToken);
  const status = providerStatus(token);
  const provider = requested === "auto" ? (status.openai.configured ? "openai" : status.claude.configured ? "claude" : status.gemini.configured ? "gemini" : "") : requested;
  if (!["openai", "claude", "gemini"].includes(provider)) throw Object.assign(new Error("Choose OpenAI, Claude, or Gemini."), { status: 400 });
  if (!status[provider]?.configured) throw Object.assign(new Error((provider === "openai" ? "OpenAI" : provider === "claude" ? "Claude" : "Gemini") + " is not configured on this server yet."), { status: 503 });
  if (provider === "openai") return openAi(messages, token);
  if (provider === "claude") return claude(messages, token);
  return gemini(messages, token);
}
function signJob(payload) {
  const secret = process.env.VEXUSN_SESSION_SECRET;
  if (!secret || secret.length < 32) throw Object.assign(new Error("Secure media jobs require VEXUSN_SESSION_SECRET."), { status: 503 });
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", secret).update(encoded).digest("base64url");
  return encoded + "." + signature;
}
function readJob(token, ownerId) {
  const secret = process.env.VEXUSN_SESSION_SECRET;
  if (!secret || typeof token !== "string" || token.length > 2048) return null;
  const parts = token.split("."), encoded = parts[0], signature = parts[1];
  if (!encoded || !signature) return null;
  const expected = createHmac("sha256", secret).update(encoded).digest();
  let supplied;
  try { supplied = Buffer.from(signature, "base64url"); } catch { return null; }
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (payload.owner !== ownerId || payload.expiresAt < Date.now() || !/^[a-zA-Z0-9-]{8,100}$/.test(payload.requestId)) return null;
    return payload;
  } catch { return null; }
}
export async function startMedia(prompt, kind, ownerId) {
  const service = mediaServiceConfig();
  if (!service) throw Object.assign(new Error("VEXUSN Media Engine is not connected yet. Its private GPU worker must be configured on the server."), { status: 503 });
  if (!["image", "video"].includes(kind) || typeof prompt !== "string" || !prompt.trim() || prompt.length > 4000) {
    throw Object.assign(new Error("Enter a prompt up to 4,000 characters and choose image or video."), { status: 400 });
  }
  const model = kind === "image" ? VEXUSN_IMAGE_MODEL : VEXUSN_VIDEO_MODEL;
  const task = kind === "image" ? "text-to-image" : "text-to-video";
  const result = await requestJson(new URL("/v1/generations", service.base).toString(), {
    method: "POST",
    headers: { Authorization: "Bearer " + service.token, "Content-Type": "application/json", "Idempotency-Key": randomUUID() },
    body: JSON.stringify({ task, prompt: prompt.trim(), model })
  }, 30000);
  if (!result.response.ok) throw providerError(result.response.status, result.data, "VEXUSN Media Engine");
  const requestId = result.data.id || result.data.job_id;
  if (typeof requestId !== "string" || !/^[a-zA-Z0-9_-]{8,128}$/.test(requestId)) {
    throw Object.assign(new Error("VEXUSN Media Engine returned an invalid job identifier."), { status: 502 });
  }
  return {
    job: signJob({ requestId, owner: ownerId, kind, expiresAt: Date.now() + 6 * 60 * 60 * 1000 }),
    status: result.data.status || "queued",
    provider: "vexusn",
    kind,
    model
  };
}
export async function mediaStatus(token, ownerId) {
  const job = readJob(token, ownerId);
  if (!job) throw Object.assign(new Error("This media job is invalid or has expired. Start a new generation."), { status: 403 });
  const service = mediaServiceConfig();
  if (!service) throw Object.assign(new Error("VEXUSN Media Engine is not connected yet."), { status: 503 });
  const result = await requestJson(new URL("/v1/generations/" + encodeURIComponent(job.requestId), service.base).toString(), {
    method: "GET", headers: { Authorization: "Bearer " + service.token }
  }, 20000);
  if (!result.response.ok) throw providerError(result.response.status, result.data, "VEXUSN Media Engine");
  const status = String(result.data.status || "processing").toLowerCase();
  const assetOrigin = service.base.origin;
  const safeAssetUrl = value => {
    if (typeof value !== "string") return null;
    try {
      const parsed = new URL(value);
      return parsed.protocol === "https:" && parsed.origin === assetOrigin ? parsed.toString() : null;
    } catch { return null; }
  };
  const images = (Array.isArray(result.data.images) ? result.data.images : [])
    .map(item => safeAssetUrl(typeof item === "string" ? item : item?.url)).filter(Boolean);
  const videoValue = typeof result.data.video === "string" ? result.data.video : result.data.video?.url;
  const video = safeAssetUrl(videoValue);
  return {
    status,
    kind: job.kind,
    images,
    video,
    model: job.kind === "image" ? VEXUSN_IMAGE_MODEL : VEXUSN_VIDEO_MODEL,
    error: ["failed", "canceled", "cancelled"].includes(status)
      ? "Generation did not complete. Review the prompt and try again."
      : null
  };
}
