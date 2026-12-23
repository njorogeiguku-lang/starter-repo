# VEXUSN — production deployment

This folder is the hosted version of VEXUSN. It adds individual email accounts, encrypted HttpOnly sessions, Supabase Postgres storage, workspace-scoped row security, and append-only application audit records. The browser never receives the OpenAI key or a Supabase service-role key. The local demo remains in the parent folder.

## Provider setup required before first deployment

### 1. Supabase project

Create a Supabase project in the region appropriate for your users and contractual requirements. This app is not validated for HIPAA, GDPR, or other regulated data.

1. In **SQL Editor**, apply migrations in numeric order: `202610300001_initial_production.sql`, `202610300002_billing_trial.sql`, `202610300003_bank_payments.sql`, then `202612230004_remove_legacy_payment_provider.sql`.
2. In **Authentication → URL Configuration**, set the site URL to the Render service URL after the first deploy. Add `https://YOUR-SERVICE.onrender.com/auth/callback` and `https://YOUR-SERVICE.onrender.com/auth/reset` to allowed redirect URLs. For local development, add the matching `http://127.0.0.1:4174/...` URLs.
3. Enable email confirmation and configure a production SMTP provider. In **Authentication → Email Templates**, set the confirmation link to send its one-time token hash back to this server: update the **Confirm signup** template link to `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email`. Update the **Reset password** template link to `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery`. These routes verify the one-time code server-side and then set the encrypted HttpOnly session. The redirect target is supplied by VEXUSN for each flow (`/auth/callback` for confirmation and `/auth/reset` for recovery).
4. Copy the project URL and the public/publishable (anon) key. The service-role key is not currently required by this app and should not be added to Render.

### 2. GitHub and Render

The previous payment provider has been removed. VEXUSN is moving to Pesapal; do not add payment credentials until the sandbox flow is implemented and verified. The billing page currently displays a no-payment status and does not accept checkout requests.

Push this production app and the root `render.yaml` to a private GitHub repository. Do not commit `.env.local` or any provider credentials. The Render Blueprint points its service root at `production/` and selects the paid `starter` instance so the service does not use the free sleep behavior. Review the current price and approve billing in your Render account before deploying.

In Render, create a Blueprint from the repository. Enter these environment values when prompted:

- `SUPABASE_URL` and `SUPABASE_ANON_KEY`: required together to enable account registration, sign-in, and private cloud storage. If both are omitted, the public demo workspace still starts, but account and cloud-storage features stay unavailable. A partial Supabase configuration intentionally prevents public startup.
- `OPENAI_API_KEY`: required for live AI generation; set it only in Render's secret settings. AI requests are sent from this server and API usage may incur separate charges. Without it, the workspace remains visible in template/demo mode.
- `VEXUSN_SESSION_SECRET`: Render generates this value from the Blueprint; it is required when Supabase authentication is enabled.
- `NODE_ENV`, `HOST`, and `OPENAI_MODEL` are provided by `render.yaml`.

Render exposes `RENDER_EXTERNAL_URL` for verification and email links. After the service URL exists, add it to Supabase's allowed auth redirect URLs and site URL, then redeploy. Do not publish until the health check passes and all authentication flows work.

The configured model is `gpt-6-astra` by default. It can be changed using Render's `OPENAI_MODEL` environment setting. The model name is not secret; the API key is.

### 3. Payment provider transition

The previous payment provider has been removed from the application code, billing page, and Render environment blueprint. VEXUSN is preparing a Pesapal sandbox integration. Checkout is disabled: the app does not create payment orders, redirect customers to a provider, or accept payment notifications until the sandbox lifecycle is implemented and verified. Planned test coverage includes order creation, callback validation, server-to-server status verification, duplicate notification handling, amount/currency matching, entitlement updates, and failed-payment recovery. M-Pesa and card methods will only be offered if the merchant account and Pesapal configuration support them.


## Vercel preview deployment

The Vercel project uses `production/` as its Root Directory, no framework preset, and Node.js 22. The `api/handler.mjs` serverless entry point delegates to the same request handler used by Render; the rewrite preserves the requested route, while the HTML, CSS, and browser JavaScript are served from this production directory. The server retains its normal HTTP listener when running on Render or locally.

For the VEXUSN preview branch, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and a unique `VEXUSN_SESSION_SECRET` are configured as branch-scoped Preview environment variables. They are not configured for Production. Account endpoints report authentication as required, but a real email-confirmation and password sign-in flow still needs an approved test mailbox and confirmation that Supabase email delivery/SMTP is configured. Text-model routing is configured through Vercel AI Gateway using the deployment's OIDC token; the live provider request and available Gateway credits still need a small end-to-end test. Do not add payment credentials: Pesapal checkout remains disabled.

Do not promote the preview to Production until real registration, email confirmation, sign-in, sign-out, private workspace persistence, AI responses, and mobile browser behavior have been tested. Keep the existing Render service unchanged until that checklist passes.

## Zero-cost launch protection

Paid AI and media generation are disabled by default on every host. The server only permits calls to the AI Gateway, direct model providers, or the VEXUSN media worker when the server-side environment variable `VEXUSN_PAID_SERVICES_ENABLED` is exactly `true`. Missing, empty, malformed, or differently cased values keep the gate closed. Health reporting also marks paid AI/media as unavailable while the gate is closed, even if credentials are present.

Keep this variable unset or set to `false` for the pre-customer launch. Do not set it to `true` until the account owner explicitly approves a funding source and spending ceiling. This application-level gate does not make Vercel, Supabase, domains, email delivery, or any other external account free; review each provider's plan, usage, and billing settings separately. When paid services are paused, manual workspace features and local templates can remain available.

## Unified AI gateway and creative media

The Vercel deployment routes text-model requests through Vercel AI Gateway. Vercel Functions authenticate with the project's OIDC token, so the deployed Vercel app does not need separate OpenAI, Anthropic, and Google API keys just to select those text models. A Gateway credential is still required for requests, and usage depends on the Vercel team’s access, available credits, provider capacity, and budgets. A successful health check only confirms that a Gateway credential is present; it does not prove that a paid generation request will succeed.

The default model IDs are taken from the live Gateway catalog and can be overridden with encrypted Vercel environment variables:

- `AI_GATEWAY_OPENAI_MODEL`: `openai/gpt-6-sol`
- `AI_GATEWAY_CLAUDE_MODEL`: `anthropic/claude-opus-4.8`
- `AI_GATEWAY_GEMINI_MODEL`: `google/gemini-3.8-flash`

For local or non-Vercel hosting, configure `AI_GATEWAY_API_KEY` or the relevant direct provider credentials. Gateway API keys and provider credentials must remain server-side and must never be pasted into chat or committed to Git. Check the Vercel AI Gateway usage and budget controls before enabling customer-facing paid generation.

Image and video generation is being moved to the **VEXUSN Media Engine**, a private GPU worker running open-source Diffusers pipelines. The first model pair is Stable Diffusion XL (SDXL) for text-to-image and Wan2.2 TI2V-5B for text-to-video. The app talks only to VEXUSN's own worker API; it does not call Higgsfield or another hosted media-generation vendor. Model weights remain replaceable so VEXUSN can fine-tune or train its own checkpoints later.

Configure these encrypted server-side Vercel environment variables only after a private worker has been provisioned and tested:
- `VEXUSN_GENERATION_API_URL`: HTTPS base URL of the VEXUSN GPU worker.
- `VEXUSN_GENERATION_API_TOKEN`: a long random bearer token shared only by the app server and worker.
- Optional model overrides: `VEXUSN_IMAGE_MODEL` and `VEXUSN_VIDEO_MODEL`.

The worker API contract is documented in `generation-worker/README.md`. It accepts `POST /v1/generations` with a task, prompt, and allowlisted model; returns a job ID; supports authenticated status polling at `GET /v1/generations/{id}`; and serves short-lived signed media assets from the same HTTPS origin. The app signs job references to the signed-in user and rejects asset URLs from any other origin.

The worker requires a compatible NVIDIA GPU. The Wan2.2 5B model card describes 720p video generation on a single RTX 4090-class GPU; this is not a free or lightweight Vercel Function workload. Do not provision GPU hosting, download large model weights, or enable paid inference until the account holder has approved the provider and an explicit spending cap. Until the worker is deployed and configured, image/video generation correctly reports as unavailable rather than pretending to work. Review each model's license before commercial use: [SDXL OpenRAIL++ terms](https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0) and [Wan2.2 Apache 2.0 model card](https://huggingface.co/Wan-AI/Wan2.2-TI2V-5B-Diffusers).

The browser receives provider availability and model labels only. Auto selects OpenAI through the Gateway when Gateway authentication is available; it does not blend or compare model answers. External publishing, affiliate enrolment/payouts, and autonomous agent execution still require separate integrations and explicit approval controls.
