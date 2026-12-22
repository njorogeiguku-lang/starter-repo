# VEXUSN — General-Purpose AI Workspace Expansion

Status: staged implementation plan  
Baseline branch: `main`  
Working branch: `vexusn-workspace-expansion`  
Baseline commit inspected: `2d57a06b0648fd8464e4dc234f2e13f27289d2f1`

## Product direction

Expand VEXUSN from an agency-first workflow tool into a general-purpose AI workspace while retaining the existing agency client-pack and onboarding workflows as a first-class workspace module.

The product should help an individual or team think, write, learn, research, organize information, and complete repeatable work. It must not imply that integrations or capabilities are live until they are configured and tested.

## Repository inspection findings

- The repository is a dependency-light Node.js application using native HTML, CSS, and browser JavaScript.
- The hosted application lives under `production/`; the root folder is a separate local demo. The Render Blueprint uses `production/` as its root directory.
- Production authentication is based on Supabase Auth with encrypted HttpOnly sessions.
- Workspace data is stored through Supabase REST and tenant-scoped database policies.
- Billing has Paystack card-trial and bank-payment flows, but requires merchant credentials, plan codes, migrations, and end-to-end verification.
- The server already has a server-side OpenAI Responses API adapter, an authenticated chat route, AI document generation, rate limits, and a health endpoint.
- The current assistant UI stores conversation history in browser local storage, scoped by account on that browser; history is not cloud-synced.
- The existing agency workflows, editable client documents, document library, and onboarding tracker must remain intact.
- The repository documentation explicitly says the production service is not yet deployed and that provider setup and security/payment verification remain outstanding.

## Staged delivery

### Stage 0 — Baseline and safe working lane

- Preserve `main` unchanged.
- Work on `vexusn-workspace-expansion`.
- Keep changes scoped to the hosted app in `production/` unless a root-demo change is deliberately required.
- Inspect existing APIs, schema, auth/billing gates, UI navigation, and deployment configuration before each feature.
- Never commit provider credentials, user data, or local environment files.

**Exit criteria:** branch exists; baseline and current limitations are documented.

### Stage 1 — General workspace foundation

- Introduce a clear workspace navigation model for Chat, Writing, Research, Files, and Tools while keeping Overview, Documents, and Client workflows accessible.
- Refresh the overview around general-purpose work rather than agency-only messaging.
- Keep the current conversational assistant route and its account/billing protections.
- Add reliable loading, empty, error, and mobile states for new workspace views.
- Make feature availability explicit; do not present placeholder integrations as working.

**Exit criteria:** all navigation works on desktop and mobile; existing agency flows remain reachable and regression-checked.

### Stage 2 — Writing and reusable work

- Add a focused writing workspace for drafting, rewriting, summarizing, and structured documents.
- Save user-created workspace documents through authenticated, workspace-scoped persistence.
- Reuse the existing safe document rendering/export patterns where appropriate.
- Keep agency client-pack generation available as a specialized workflow.

**Exit criteria:** users can create, edit, save, reopen, search, and export writing artifacts without losing existing agency documents.

### Stage 3 — Files and knowledge

- Add secure file upload, listing, download, and deletion with explicit size/type limits.
- Store file metadata and object references in tenant-scoped tables; use private object storage and signed access, not public buckets.
- Add document extraction and retrieval only after file isolation, retention, and deletion behavior are tested.
- Treat uploaded content as untrusted input to the AI.

**Exit criteria:** cross-account isolation, upload limits, deletion, signed access, and extraction error paths pass tests.

### Stage 4 — Research and connected tools

- Add web research with source attribution and clear distinction between retrieved facts and model synthesis.
- Add useful workspace tools such as notes, task lists, and lightweight project planning.
- Add external integrations only after OAuth scopes, token storage, revocation, rate limits, and user consent are designed.
- Keep WhatsApp support as a separately configured support channel, not an assumed live integration.

**Exit criteria:** research responses show sources; user data remains tenant-scoped; integrations are clearly marked unavailable until configured.

### Stage 5 — Production hardening and launch

- Add automated unit/integration checks and a repeatable production build/smoke-test workflow.
- Review auth, session expiry, CSRF/origin checks, tenant isolation, file handling, AI prompt injection, rate limits, billing webhooks, and audit events.
- Verify Supabase migrations, Paystack sandbox lifecycle, email confirmation/recovery, and Render health checks.
- Add privacy/terms, retention/deletion controls, support process, backups/recovery, and independent security review before confidential or regulated use.
- Deploy only after explicit owner approval and provider credentials are configured in the hosting dashboard.

**Exit criteria:** launch checklist has fresh evidence for each item; no secret is committed; production deployment is explicitly approved.

## Non-negotiable invariants

1. Do not replace or remove the agency client-pack, document editor, document library, or onboarding tracker.
2. Do not weaken authentication, billing gates, tenant isolation, or existing request validation to make a feature appear to work.
3. Never expose OpenAI, Supabase service-role, Paystack, or other provider secrets to browser code.
4. Do not claim that AI output is guaranteed correct or that the product provides legal, medical, tax, or financial professional advice.
5. Do not claim cloud-synced assistant history, file intelligence, web research, WhatsApp, or third-party integrations until implemented and tested.
6. Do not deploy, publish, charge real customers, or change live provider settings without explicit approval.

## First implementation slice

Implement Stage 1 as a small, reviewable vertical slice. Prefer reusing the existing assistant and agency modules, and avoid schema changes until a feature genuinely needs persistence beyond the existing document model. Verify syntax, navigation targets, mobile layout, and existing agency workflows before starting Stage 2.
