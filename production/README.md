# VEXUSN production app

This directory contains the hosted VEXUSN workspace: Supabase email authentication, encrypted HttpOnly sessions, tenant-scoped PostgreSQL storage, audit events, agency workflows, storefront management, and a sandbox-only Pesapal storefront checkout.

The GitHub Pages/local demo in the repository root is separate. The Vercel project must use **Root Directory: `production`**. The staging branch is `build/commerce-foundation`.

## No-cost operating policy

- Keep development on Vercel's free/Hobby allowance and Supabase's free allowance while available.
- Do not create a paid Render service or enable paid add-ons, usage upgrades, or recurring commitments before customer revenue and explicit approval.
- Platform subscription checkout is currently disabled. The `/billing` page explicitly says no payment will be requested.
- Tiered AI foundations are implemented in `AI_PLANS.md`: Starter, Plus, Professional, and Enterprise entitlements, server-side model routing, and per-plan request/output ceilings. All workspaces default to Starter until a trusted subscription billing process exists.
- Pesapal is sandbox-only for storefront checkout. No live merchant payment route is enabled.
- AI API calls are disabled by default. The server requires `VEXUSN_AI_ENABLED=true` as an explicit opt-in before it will use `OPENAI_API_KEY`; keep the flag unset or `false` until usage costs are approved. The local template-based client-pack and campaign workflows remain available.
- Free-tier limits and service availability are not guaranteed. Reaching a free quota should stop or degrade the feature safely, not trigger paid usage.

## Workspace persistence and draft safety

- Signed-in documents, workflows, storefront records, orders, and Studio drafts use workspace-scoped cloud APIs. Preview deployments intended to show the same workspace data must use the same staging Supabase project and compatible authentication configuration.
- A successful cloud write is the only state labelled as saved to the workspace. Studio no longer silently converts a failed cloud save into a local-only save for signed-in users. It keeps the generated draft visible and reports that it was not saved so it can be copied/exported or retried.
- Local Studio drafts are migrated to cloud storage only after a follow-up read verifies every migrated draft ID. The local copy is retained if verification fails.
- Unauthenticated demo mode is not durable storage. Browser-local drafts cannot follow a user to another Vercel preview hostname or device. Sign in before treating a draft as workspace material.
- Assistant conversation history is stored per signed-in user in the workspace database, protected by row-level security, and verified with a follow-up read after each save. A device-local copy is retained as a recovery aid. Guest/demo conversations remain browser-local.
- Cloud storage is not a substitute for backups. Before production/customer use, configure and test database backups and point-in-time recovery within the approved cost policy. No system can promise zero data loss without verified backup and restore procedures.

## Security and recovery status

- Vercel Firewall is enabled. A custom deny rule blocks common secret-file, repository-metadata, and CMS scanner paths on Preview deployments only; it does not alter Production.
- The project-wide generic, RCE, SQL injection, and XSS managed rules are still configured in log mode. Do not treat those detections as blocks. Changing them project-wide requires a separate Production-impact review.
- Application request limits use Vercel's platform-provided client IP header when deployed on Vercel. The in-memory limiter is per function instance and is only a secondary safeguard, not distributed DDoS protection.
- No file-upload API exists in this build, so no antivirus scanner is active. If uploads are introduced, quarantine and scan files before making them available; do not treat MIME checks as antivirus.
- Supabase Free projects do not include automatic daily database backups. Use a regular off-site logical export and test restoration; automatic daily backups require a paid plan. No automatic backup or restore rehearsal is currently configured.

## Tiered AI plans

Read [AI_PLANS.md](./AI_PLANS.md) for the plan matrix, entitlement rules, model-routing environment variables, and cost safeguards. Apply migration `202612260004_workspace_ai_subscriptions.sql` to staging before enabling AI plan lookups. The `/api/ai/plan` endpoint is authenticated. No plan checkout, paid entitlements, or AI provider calls are enabled by this change.

## Vercel staging configuration

Set the Vercel project Root Directory to `production`, keep the Git production branch unchanged, and test only the Preview deployment for `build/commerce-foundation`. Do not promote this Preview build to Production until all launch gates pass.

Required Preview variables, scoped only to `build/commerce-foundation`:

- `SUPABASE_URL`: URL for the isolated staging project.
- `SUPABASE_ANON_KEY`: staging publishable/anon key.
- `VEXUSN_SESSION_SECRET`: random secret with at least 32 characters.
- `VEXUSN_SITE_URL`: stable HTTPS staging origin used in email links and Pesapal callbacks.
- `PESAPAL_ENV=sandbox`.
- `PESAPAL_CONSUMER_KEY` and `PESAPAL_CONSUMER_SECRET`: sandbox credentials only.
- `PESAPAL_IPN_ID`: generated by registering the public staging IPN URL.
- `SUPABASE_SECRET_KEY`: the staging project's server-only `sb_secret_...` key, required for verified Pesapal callbacks and privileged payment-ledger operations. The server sends this key only in the `apikey` header. A legacy `SUPABASE_SERVICE_ROLE_KEY` is supported as a fallback, but never use the Production project's key here.

Optional AI variables:

- `VEXUSN_AI_ENABLED`: must be exactly `true` before the server will make billable AI requests; otherwise AI stays disabled.
- `OPENAI_API_KEY`: server-only sensitive key. The key is not used unless `VEXUSN_AI_ENABLED=true`.
- `OPENAI_MODEL`: optional override; the default is the lower-cost `gpt-6-luna` model. Check current model availability and pricing before enabling API usage.

Never put secrets in browser variables, source control, screenshots, or chat. Do not use Production Supabase credentials in Preview.

## Supabase Auth setup

In the staging Supabase project's Authentication URL Configuration, add these redirect URLs using the stable staging origin:

- `https://YOUR-STAGING-ORIGIN/auth/callback`
- `https://YOUR-STAGING-ORIGIN/auth/reset`

Enable email confirmation. Configure the Confirm signup template to use:

```text
{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email
```

Configure the Reset password template to use:

```text
{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery
```

The app verifies the one-time token server-side and stores the resulting session in an encrypted HttpOnly cookie. Confirm the SMTP sender and deliverability before inviting real customers.

Apply the repository migrations to the isolated staging project in order. Recent staging migrations retire Paystack as a storefront provider, harden the SECURITY DEFINER order function with an empty search path, move workspace authorization lookups behind private-schema helpers, and restrict referral events to server-side access. Historical billing tables are retained for data safety but are not connected to a live checkout route.

## Pesapal sandbox setup

Read [PESAPAL_SANDBOX.md](./PESAPAL_SANDBOX.md).

The IPN cannot be registered until the stable public staging origin is known. Register `/api/public/store/pesapal/ipn` once, then add the returned ID as `PESAPAL_IPN_ID` in Vercel Preview. Keep the consumer credentials sandbox-only.

The payment server verifies the provider's transaction status independently before settling an order. The IPN and browser return are notifications, not proof of payment by themselves. Stock reservation, duplicate notifications, amount/currency matching, and settlement are covered by regression tests, but a real sandbox transaction is still required before enabling checkout.

## Final production release gate

Use [PRODUCTION_RELEASE_CHECKLIST.md](./PRODUCTION_RELEASE_CHECKLIST.md) as the authoritative pre-launch checklist. The `/api/health` response includes a non-secret `readiness` object showing whether authentication, the session secret, the public HTTPS site URL, sandbox payment credentials/IPN, and the privileged database key are configured. Its `configurationReady` value is only an environment-configuration check; it is not a launch approval or proof of email delivery, cross-account isolation, payment settlement, legal compliance, backups, or independent security review.

Keep Production untouched until all required checklist items are verified and the owner explicitly approves the release. Keep AI disabled and Pesapal sandbox-only under the current zero-cost policy.

## Tests

From this directory:

```sh
npm test
```

GitHub Actions runs syntax, request-handler, API smoke, concurrency, migration, storefront asset, and schema checks on changes to `production/**`.

A passing CI run and Vercel's `READY` state do not prove real email delivery, account registration, AI provider access, a Pesapal sandbox payment, or production security. Keep customer onboarding closed until those flows are verified.
