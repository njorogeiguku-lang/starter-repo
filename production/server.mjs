Warning: truncated output (original token count: 19442)
Total output lines: 797

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash, createHmac, createCipheriv, createDecipheriv, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '127.0.0.1';
const IS_PUBLIC = !['127.0.0.1', '::1', 'localhost'].includes(HOST);
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const SESSION_SECRET = process.env.VEXUSN_SESSION_SECRET || '';
const BILLING_SECRET = process.env.VEXUSN_BILLING_SECRET || '';
const AUTH_CONFIGURED = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY && SESSION_SECRET);
const BILLING_REQUIRED = process.env.BILLING_REQUIRED === 'true';
const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY || '';
const PAYSTACK_PLAN_CODES = { solo: process.env.PAYSTACK_PLAN_CODE_SOLO || '', studio: process.env.PAYSTACK_PLAN_CODE_STUDIO || '', agency: process.env.PAYSTACK_PLAN_CODE_AGENCY || '' };
const BILLING_CONFIGURED = Boolean(SUPABASE_SERVICE_ROLE_KEY && PAYSTACK_SECRET_KEY && BILLING_SECRET && Object.values(PAYSTACK_PLAN_CODES).every(Boolean));
const API_KEY = process.env.OPENAI_API_KEY || '';
const MODEL = process.env.OPENAI_MODEL || 'gpt-6-luna';
const COOKIE = process.env.NODE_ENV === 'production' ? '__Host-vexusn_session' : 'vexusn_session';
const SESSION_KEY = SESSION_SECRET ? createHash('sha256').update(SESSION_SECRET).digest() : null;
const BILLING_KEY = BILLING_SECRET ? createHash('sha256').update(BILLING_SECRET).digest() : null;
const MAX_BODY = 1_000_000;
const ALLOWED_FILES = new Set(['index.html', 'app.js', 'styles.css', 'login.html', 'login.css', 'login.js', 'billing.html', 'billing.js', 'billing.css', 'client.html', 'client.js', 'client.css', 'studio.html', 'studio.js', 'studio.css']);
const authAttempts = new Map();
const generationAttempts = new Map();
const chatAttempts = new Map();
const portalAttempts = new Map();

if (IS_PUBLIC && !AUTH_CONFIGURED) throw new Error('Refusing public startup: configure Supabase Auth and VEXUSN_SESSION_SECRET first.');
if (AUTH_CONFIGURED && SESSION_SECRET.length < 32) throw new Error('VEXUSN_SESSION_SECRET must contain at least 32 characters.');
if (IS_PUBLIC && !SUPABASE_URL.startsWith('https://')) throw new Error('Refusing public startup: SUPABASE_URL must use HTTPS.');
if (IS_PUBLIC && BILLING_REQUIRED && (!BILLING_CONFIGURED || !AUTH_CONFIGURED || !BILLING_KEY)) throw new Error('Refusing public startup: complete Supabase billing and Paystack production configuration first.');

const documentSchema = {
  type: 'object', additionalProperties: false,
  properties: { proposal: { type: 'string' }, brief: { type: 'string' }, kickoff: { type: 'string' } },
  required: ['proposal', 'brief', 'kickoff']
};

function responseHeaders(res, type = 'application/json; charset=utf-8') {
  res.setHeader('Content-Type', type);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-src https://www.youtube-nocookie.com https://player.vimeo.com; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  if (process.env.NODE_ENV === 'production') res.setHeader('Strict-Transport-Security', 'max-age=31536000');
}
function json(res, status, value) { responseHeaders(res); res.writeHead(status); res.end(JSON.stringify(value)); }
function cookieValue(req) {
  const escaped = COOKIE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return (req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${escaped}=([A-Za-z0-9_.-]+)`))?.[1] || '';
}
function seal(value) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', SESSION_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}
function unseal(value) {
  if (!SESSION_KEY || !value || value.length > 8192) return null;
  try {
    const data = Buffer.from(value, 'base64url');
    if (data.length < 29) return null;
    const decipher = createDecipheriv('aes-256-gcm', SESSION_KEY, data.subarray(0, 12));
    decipher.setAuthTag(data.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8'));
  } catch { return null; }
}
function sealBilling(value) {
  if (!BILLING_KEY) throw new Error('Billing encryption is not configured.');
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', BILLING_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}
function unsealBilling(value) {
  if (!BILLING_KEY || !value || value.length > 4096) return null;
  try {
    const data = Buffer.from(value, 'base64url'); if (data.length < 29) return null;
    const decipher = createDecipheriv('aes-256-gcm', BILLING_KEY, data.subarray(0, 12));
    decipher.setAuthTag(data.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8'));
  } catch { return null; }
}
function setSessionCookie(req, res, session) {
  const secure = process.env.NODE_ENV === 'production' || req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https';
  res.setHeader('Set-Cookie', `${COOKIE}=${seal(session)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${secure ? '; Secure' : ''}`);
}
function clearSessionCookie(req, res) {
  const secure = process.env.NODE_ENV === 'production' || req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https';
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure ? '; Secure' : ''}`);
}
function checkOrigin(req) {
  if (process.env.NODE_ENV !== 'production' && !IS_PUBLIC) return true;
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    const expectedHost = req.headers.host;
    const expectedProtocol = req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http');
    return parsed.host === expectedHost && parsed.protocol === `${expectedProtocol}:`;
  } catch { return false; }
}
async function readJson(req) {
  let size = 0, text = '';
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error('Request too large.'), { status: 413 });
    text += chunk;
  }
  try { return JSON.parse(text || '{}'); } catch { throw Object.assign(new Error('Invalid request.'), { status: 400 }); }
}
function limited(map, req, limit, duration) {
  const forwardedIp = req.headers['cf-connecting-ip'];
  const clientIp = IS_PUBLIC && process.env.NODE_ENV === 'production' && typeof forwardedIp === 'string' && isIP(forwardedIp.trim())
    ? forwardedIp.trim()
    : req.socket.remoteAddress || 'unknown';
  const key = clientIp, now = Date.now(), recent = (map.get(key) || []).filter(time => time > now - duration);
  if (recent.length >= limit) { map.set(key, recent); return false; }
  recent.push(now); map.set(key, recent);
  if (map.size > 5000) for (const [ip, times] of map) if (!times.some(time => time > now - duration)) map.delete(ip);
  return true;
}
function authUrl(path, query = {}) {
  const url = new URL(`/auth/v1/${path}`, SUPABASE_URL);
  for (const [key, value] of Object.entries(query)) if (value) url.searchParams.set(key, value);
  return url;
}
async function supabaseAuth(path, { method = 'GET', body, accessToken, query } = {}) {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const headers = { apikey: SUPABASE_ANON_KEY };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    const result = await fetch(authUrl(path, query), { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal });
    const data = await result.json().catch(() => ({}));
    return { ok: result.ok, status: result.status, data };
  } finally { clearTimeout(timer); }
}
async function supabaseRest(path, session, { method = 'GET', body, prefer } = {}) {
  const headers = { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${session.access_token}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (prefer) headers.Prefer = prefer;
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const result = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal });
    const text = await result.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch {}
    return { ok: result.ok, status: result.status, data };
  } finally { clearTimeout(timer); }
}
async function supabaseAdminRest(path, { method = 'GET', body, prefer } = {}) {
  if (!SUPABASE_SERVICE_ROLE_KEY) throw new Error('Billing storage is not configured.');
  const headers = { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (prefer) headers.Prefer = prefer;
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const result = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal });
    const text = await result.text(); let data = null;
    try { data = text ? JSON.parse(text) : null; } catch {}
    return { ok: result.ok, status: result.status, data };
  } finally { clearTimeout(timer); }
}
async function paystackRequest(path, { method = 'GET', body } = {}) {
  if (!PAYSTACK_SECRET_KEY) throw new Error('Paystack is not configured.');
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const result = await fetch(`https://api.paystack.co/${path}`, { method, headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal });
    const data = await result.json().catch(() => ({}));
    return { ok: result.ok && data.status === true, status: result.status, data };
  } finally { clearTimeout(timer); }
}
async function getBillingSubscription(userId) {
  if (!SUPABASE_SERVICE_ROLE_KEY) return null;
  const result = await supabaseAdminRest(`billing_subscriptions?select=tier,status,amount,currency,trial_started_at,trial_ends_at,current_period_end,provider_subscription_code,provider_email_token_ciphertext,checkout_reference,payment_method,auto_renew&user_id=eq.${encodeURIComponent(userId)}&limit=1`);
  if (!result.ok || !Array.isArray(result.data)) throw new Error('Billing status is temporarily unavailable.');
  return result.data[0] || nul…13442 tokens truncated…ROLE_KEY) return json(res, 503, { error: 'Client sharing is not configured on this server.' });
      const workspaceId = await workspaceFor(currentSession), shareResult = await supabaseAdminRest(`client_shares?select=id,workspace_id,client_name,active,expires_at&id=eq.${encodeURIComponent(ownerShareMatch[1])}&workspace_id=eq.${encodeURIComponent(workspaceId)}&limit=1`), share = shareResult.data?.[0];
      if (!share || !share.active || Date.parse(share.expires_at) <= Date.now()) return json(res, 404, { error: 'This client link has expired or was turned off.' });
      if (req.method === 'GET') {
        const result = await supabaseAdminRest(`client_messages?select=id,sender,sender_name,body,created_at&share_id=eq.${encodeURIComponent(share.id)}&order=created_at.asc&limit=100`);
        return result.ok ? json(res, 200, { messages: result.data || [] }) : json(res, 502, { error: 'Could not load this conversation.' });
      }
      try {
        const message = clientMessageInput(await readJson(req)), result = await supabaseAdminRest('client_messages', { method: 'POST', prefer: 'return=minimal', body: { share_id: share.id, workspace_id: workspaceId, sender: 'agency', sender_name: currentSession.user.email || 'Agency', body: message } });
        return result.ok ? json(res, 201, { sent: true }) : json(res, 502, { error: 'Could not send your reply.' });
      } catch (error) { return json(res, error.status || 400, { error: error.status ? error.message : 'Could not send your reply.' }); }
    }
    if (path.startsWith('/api/studio/')) {
      if (!currentSession) return json(res, 401, { error: 'Sign in to use Client Studio.' });
      const workspaceId = await workspaceFor(currentSession);
      if (path === '/api/studio/call-room' && req.method === 'POST') {
        const room = `vexusn-${randomBytes(18).toString('hex')}`;
        return json(res, 201, { url: `https://meet.jit.si/${room}` });
      }
      if (path === '/api/studio/videos' && req.method === 'GET') {
        const result = await supabaseRest(`studio_videos?select=id,title,description,video_url,created_at&workspace_id=eq.${encodeURIComponent(workspaceId)}&order=created_at.desc&limit=100`, currentSession);
        return result.ok ? json(res, 200, { videos: result.data || [] }) : json(res, 502, { error: 'Could not load service videos. Apply the latest database migration and retry.' });
      }
      if (path === '/api/studio/videos' && req.method === 'POST') {
        try {
          const body = await readJson(req), title = typeof body.title === 'string' ? body.title.trim() : '', description = typeof body.description === 'string' ? body.description.trim() : '', videoUrl = typeof body.url === 'string' ? body.url.trim() : '';
          let parsed;
          try { parsed = new URL(videoUrl); } catch { return json(res, 400, { error: 'Enter a valid YouTube or Vimeo link.' }); }
          const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
          if (!['youtube.com', 'youtu.be', 'vimeo.com'].includes(host) || parsed.protocol !== 'https:' || !title || title.length > 100 || !description || description.length > 220) return json(res, 400, { error: 'Use a valid HTTPS YouTube or Vimeo link, a title up to 100 characters, and a description up to 220 characters.' });
          const safeUrl = parsed.toString();
          const result = await supabaseRest('studio_videos', currentSession, { method: 'POST', prefer: 'return=representation', body: { workspace_id: workspaceId, created_by: currentSession.user.id, title, description, video_url: safeUrl } });
          return result.ok ? json(res, 201, { video: result.data?.[0] }) : json(res, 502, { error: 'Could not save this video. Apply the latest database migration and retry.' });
        } catch (error) { return json(res, error.status || 400, { error: error.status ? error.message : 'Could not save this video.' }); }
      }
      const videoMatch = path.match(/^\/api\/studio\/videos\/([0-9a-f-]{36})$/i);
      if (videoMatch && req.method === 'DELETE') {
        const result = await supabaseRest(`studio_videos?id=eq.${encodeURIComponent(videoMatch[1])}&workspace_id=eq.${encodeURIComponent(workspaceId)}`, currentSession, { method: 'DELETE', prefer: 'return=minimal' });
        return result.ok ? json(res, 200, { deleted: true }) : json(res, 502, { error: 'Could not remove this video.' });
      }
      if (path === '/api/studio/ads' && req.method === 'GET') {
        const result = await supabaseRest(`ad_drafts?select=id,platform,service,audience,daily_budget,headline,body,created_at&workspace_id=eq.${encodeURIComponent(workspaceId)}&order=created_at.desc&limit=100`, currentSession);
        return result.ok ? json(res, 200, { drafts: result.data || [] }) : json(res, 502, { error: 'Could not load ad drafts. Apply the latest database migration and retry.' });
      }
      if (path === '/api/studio/ads' && req.method === 'POST') {
        try {
          const body = await readJson(req), platform = body.platform, service = typeof body.service === 'string' ? body.service.trim() : '', audience = typeof body.audience === 'string' ? body.audience.trim() : '', budget = typeof body.budget === 'string' ? body.budget.trim() : '';
          if (!['meta', 'google', 'tiktok', 'linkedin'].includes(platform) || !service || service.length > 120 || !audience || audience.length > 160 || budget.length > 40) return json(res, 400, { error: 'Complete the platform, service, audience, and optional budget fields.' });
          const headline = service.length > 65 ? `${service.slice(0, 62)}…` : service;
          const copy = `Looking for ${service.toLowerCase()}?\n\nWe help ${audience.toLowerCase()} get clear, thoughtful results. Tell us what you’re working on and we’ll help you plan the next step.\n\nGet in touch today.`;
          const result = await supabaseRest('ad_drafts', currentSession, { method: 'POST', prefer: 'return=representation', body: { workspace_id: workspaceId, created_by: currentSession.user.id, platform, service, audience, daily_budget: budget, headline, body: copy } });
          return result.ok ? json(res, 201, { draft: result.data?.[0] }) : json(res, 502, { error: 'Could not save this ad draft. Apply the latest database migration and retry.' });
        } catch (error) { return json(res, error.status || 400, { error: error.status ? error.message : 'Could not save this ad draft.' }); }
      }
      const adMatch = path.match(/^\/api\/studio\/ads\/([0-9a-f-]{36})$/i);
      if (adMatch && req.method === 'DELETE') {
        const result = await supabaseRest(`ad_drafts?id=eq.${encodeURIComponent(adMatch[1])}&workspace_id=eq.${encodeURIComponent(workspaceId)}`, currentSession, { method: 'DELETE', prefer: 'return=minimal' });
        return result.ok ? json(res, 200, { deleted: true }) : json(res, 502, { error: 'Could not remove this ad draft.' });
      }
    }
    if (req.method === 'POST' && path === '/api/chat') {
      if (!API_KEY) return json(res, 503, { error: 'The VEXUSN assistant is not configured yet. Add OPENAI_API_KEY to the server environment.' });
      if (AUTH_CONFIGURED && !currentSession) return json(res, 401, { error: 'Sign in to use the assistant.' });
      if (!limited(chatAttempts, req, 6, 60_000)) return json(res, 429, { error: 'Assistant usage is temporarily limited. Try again in a minute.' });
      try {
        const body = await readJson(req);
        if (!Array.isArray(body.messages) || body.messages.length < 1 || body.messages.length > 40) return json(res, 400, { error: 'Send between 1 and 40 conversation messages.' });
        const messages = body.messages.map(item => {
          if (!item || !['user', 'assistant'].includes(item.role) || typeof item.content !== 'string' || !item.content.trim() || item.content.length > 6000) throw Object.assign(new Error('Each message must contain text up to 6,000 characters.'), { status: 400 });
          return { role: item.role, content: item.content.trim() };
        });
        if (messages.at(-1).role !== 'user' || messages.reduce((sum, item) => sum + item.content.length, 0) > 48_000) return json(res, 400, { error: 'The latest message must be from you, and the conversation must be under 48,000 characters.' });
        const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 45_000);
        try {
          const result = await fetch('https://api.openai.com/v1/responses', { method: 'POST', signal: controller.signal, headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: MODEL, store: false, max_output_tokens: 1600, instructions: 'You are VEXUSN, a clear and helpful AI workspace assistant. Help with research, writing, summaries, planning, math, coding, business questions, and everyday work. Be accurate, state uncertainty, and do not claim to have accessed files or integrations unless the user supplied their contents. Keep responses readable in plain text.', input: messages }) });
          const response = await result.json().catch(() => ({}));
          if (!result.ok) { console.warn('Assistant provider request failed', result.status, response.error?.code || 'no_code'); return json(res, result.status === 429 ? 429 : 502, { error: result.status === 429 ? 'AI usage is temporarily limited. Try again shortly.' : 'The assistant is temporarily unavailable. Please try again.' }); }
          const reply = response.output_text || (response.output || []).flatMap(item => item.type === 'message' ? (item.content || []).filter(part => part.type === 'output_text').map(part => part.text) : []).join('');
          if (typeof reply !== 'string' || !reply.trim() || reply.length > 24_000) throw new Error('Invalid assistant response.');
          return json(res, 200, { reply, usage: Number(response.usage?.total_tokens) || 0 });
        } finally { clearTimeout(timer); }
      } catch (error) { console.warn('Assistant request failed', error.name || 'Error', error.status || 'no_status'); return json(res, error.status || 502, { error: error.status ? error.message : 'The assistant could not respond. Please try again.' }); }
    }
    if (req.method === 'POST' && path === '/api/generate') {
      if (!API_KEY) return json(res, 503, { error: 'AI drafting is not configured.' });
      if (AUTH_CONFIGURED && !currentSession) return json(res, 401, { error: 'Sign in to continue.' });
      if (!limited(generationAttempts, req, 5, 60_000)) return json(res, 429, { error: 'Drafting limit reached. Try again in a minute.' });
      try { return json(res, 200, { documents: await generateDocuments(validateIntake(await readJson(req))) }); }
      catch (error) { console.warn('Draft generation failed', error.name || 'Error', error.status || 'no_status'); return json(res, error.status || 502, { error: error.status ? error.message : 'Draft generation failed. Please try again.' }); }
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed.' });
    let file;
    try { file = path === '/' ? 'index.html' : decodeURIComponent(path.slice(1)); } catch { return json(res, 400, { error: 'Invalid path.' }); }
    if (!ALLOWED_FILES.has(file)) return json(res, 404, { error: 'Not found.' });
    return await sendFile(res, file);
  } catch (error) {
    console.error('Request failed', error.name || 'Error', error.status || 'no_status');
    if (!res.headersSent) return json(res, error.status || 500, { error: error.status ? error.message : 'The request could not be completed.' });
    res.destroy();
  }
});

server.requestTimeout = 30_000;
server.headersTimeout = 35_000;
server.keepAliveTimeout = 5_000;
server.listen(PORT, HOST, () => console.log(`VEXUSN AI production app listening on ${HOST}:${PORT}${AUTH_CONFIGURED ? ' with managed authentication configured' : ' in local demo mode'}`));

