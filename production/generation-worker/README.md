# VEXUSN Media Engine

This directory contains the private inference service used by VEXUSN. It is deliberately separate from the Vercel/Node application: serverless web functions should authenticate users, create jobs, and poll results, while a GPU worker loads and runs diffusion checkpoints.

## Initial model pair

- **Image:** `stabilityai/stable-diffusion-xl-base-1.0` through Hugging Face Diffusers.
- **Video:** `Wan-AI/Wan2.2-TI2V-5B-Diffusers` through Hugging Face Diffusers.

Both are pretrained starting points, not VEXUSN-trained foundation models. VEXUSN owns the orchestration, API, job lifecycle, storage contract, safety controls, and future fine-tuning process. The checkpoints can later be fine-tuned or replaced with VEXUSN-owned weights.

Check the [Diffusers documentation](https://huggingface.co/docs/diffusers/en/index), [SDXL model card and license](https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0), and [Wan2.2 model card and license](https://huggingface.co/Wan-AI/Wan2.2-TI2V-5B-Diffusers) before deploying. SDXL uses CreativeML Open RAIL++-M terms; Wan2.2 TI2V-5B is listed as Apache-2.0. Commercial use must comply with each license.

## Hardware and cost boundary

The worker needs a compatible GPU and persistent storage for model weights and generated files. Wan2.2 TI2V-5B is a substantial model; its model card describes 720p output on a single RTX 4090-class GPU. Do not run this on Vercel Functions or a normal CPU-only web instance. Do not provision a paid GPU service until an adult account holder approves the provider and an explicit maximum spend.

## Required worker API contract

The VEXUSN app server calls the worker server-to-server. Browser clients never receive the worker bearer token.

- `POST /v1/generations` — bearer-authenticated JSON body: `{ "task": "text-to-image" | "text-to-video", "prompt": "...", "model": "..." }`. Return `{ "id": "job_...", "status": "queued" }`.
- `GET /v1/generations/{id}` — bearer-authenticated. Return `{ "id": "job_...", "status": "queued" | "processing" | "completed" | "failed", "images": ["https://worker-origin/v1/assets/..."], "video": "https://worker-origin/v1/assets/..." | null }`.
- `GET /v1/assets/{job}/{file}?expires=...&signature=...` — short-lived signed read-only asset URL. Only the worker origin may be returned in `images` or `video`.
- `GET /health` — non-sensitive readiness status; do not expose credentials, file paths, or prompts.

## Security and reliability requirements before public use

1. Require HTTPS and a high-entropy bearer token between the VEXUSN app server and worker.
2. Allowlist task names and model IDs; reject arbitrary model paths and oversized prompts.
3. Keep jobs private to the authenticated VEXUSN user. The app already signs job references to the user ID.
4. Use short-lived signed asset URLs, random job IDs, and same-origin asset validation.
5. Add prompt and output moderation before enabling public generation. Add request quotas, queue limits, cancellation, and automatic file expiry.
6. Persist job metadata and outputs in a private bucket; do not rely on in-memory job state for production.
7. Test image and video generation on the actual GPU host, including OOM, timeout, retry, and cleanup behavior.

## Run the private worker

The implementation is in `app.py`. Use a GPU host with CUDA, persistent disk mounted at `/data`, and an HTTPS reverse proxy. Install dependencies with `pip install -r requirements.txt`, then start it with `uvicorn app:app --host 0.0.0.0 --port 8000`.

Set these values in the worker host's secret/environment settings:
- `WORKER_BEARER_TOKEN`: high-entropy private token shared with Vercel's `VEXUSN_GENERATION_API_TOKEN`.
- `ASSET_SIGNING_SECRET`: independent high-entropy signing secret.
- `PUBLIC_BASE_URL`: the worker's public HTTPS origin, matching Vercel's `VEXUSN_GENERATION_API_URL`.
- `MEDIA_ROOT`: persistent output directory, default `/data/vexusn-media`.
- Optional `VEXUSN_IMAGE_MODEL`, `VEXUSN_VIDEO_MODEL`, and `MAX_QUEUE`.

The first implementation deliberately runs one GPU job at a time and caches only the most recently used pipeline. It uses an in-memory job registry: queued jobs and idempotency records are lost if the worker restarts. It does not yet implement prompt/output moderation, persistent job metadata, automatic output expiry, or cancellation. **Do not expose it to public users or configure the Vercel app to use it until those production safeguards are implemented and the actual GPU lifecycle has been tested.**

The VEXUSN app adapter is in `../ai-providers.mjs`. Until a private worker is deployed, configured, and verified with real image and video outputs, the app must report media generation as unavailable.