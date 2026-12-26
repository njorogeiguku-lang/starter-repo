# VEXUSN production release checklist

This checklist is the release gate for the hosted VEXUSN application. A green CI run or a Vercel deployment marked READY is not, by itself, authorization to accept customers.

## 1. Cost and environment controls

- [ ] Confirm Vercel and Supabase remain within their free allowances; do not enable paid add-ons, usage upgrades, or recurring commitments without explicit owner approval.
- [ ] Keep the production Git branch and production environment unchanged while staging verification is in progress.
- [ ] Keep `VEXUSN_AI_ENABLED=false` and omit the AI provider key until AI usage costs are separately approved.
- [ ] Keep `PESAPAL_ENV=sandbox` for staging. Never place production payment credentials in Preview.
- [ ] Confirm Preview variables are scoped only to the staging branch and secrets are not exposed to browser code, build logs, source control, or chat.

## 2. Authentication and account lifecycle

- [ ] Verify signup, email confirmation, sign-in, sign-out, session refresh, password recovery, and password reset using real staging email delivery.
- [ ] Confirm Supabase Auth redirect allow-list and email templates use the stable HTTPS staging origin.
- [ ] Confirm SMTP sender authentication, delivery, bounce handling, and recovery-email deliverability.
- [ ] Verify a newly registered account receives only its own workspace and cannot read or mutate another account's records.
- [ ] Verify workspace owner/editor/viewer permissions through real authenticated browser sessions, not only SQL/RLS tests.
- [ ] Decide whether team invitations and multi-user workspace sharing are required for the first release; current product documentation says they are not implemented.

## 3. Data security and recovery

- [ ] Review every public table, RLS policy, grant, SECURITY DEFINER function, and server-only endpoint against the least-privilege model.
- [ ] Resolve or explicitly accept documented Supabase security advisor warnings before real customer data is stored.
- [ ] Confirm private/server-managed tables have no unintended client grants or policies.
- [ ] Verify cross-account isolation for documents, workflows, Studio drafts, products, orders, affiliate records, and audit events.
- [ ] Test backup availability and perform a restore rehearsal before relying on customer records.
- [ ] Define retention, export, deletion, incident response, and support-access procedures.
- [ ] Obtain an independent security review before storing sensitive client records.

## 4. Storefront and payment lifecycle

- [ ] Configure sandbox-only Pesapal consumer credentials in Vercel Preview.
- [ ] Configure the isolated staging Supabase server-only secret key; never use the production project's key in Preview.
- [ ] Register the stable HTTPS staging IPN URL and set the returned `PESAPAL_IPN_ID`.
- [ ] Redeploy Preview after changing environment variables.
- [ ] Complete a real Pesapal sandbox transaction and verify browser return, IPN delivery, server-side transaction-status verification, amount/currency/reference matching, idempotency, stock reservation, success, failure, cancellation, duplicate notification, and late callback behavior.
- [ ] Confirm a pending or failed payment never marks an order paid or fulfils it.
- [ ] Confirm platform subscription billing remains disabled and the app does not imply that subscription checkout is available.
- [ ] Do not enable live payment credentials until sandbox verification and a separate owner approval are complete.

## 5. Application and device verification

- [ ] Run the full production test suite and require all CI checks to pass on the exact release commit.
- [ ] Verify signup/login, workspace, document creation, workflow persistence, Studio save/reopen/delete, storefront, order management, and account recovery on desktop and mobile.
- [ ] Test slow networks, expired sessions, provider timeouts, malformed input, request limits, and service quota exhaustion.
- [ ] Confirm errors fail safely without leaking credentials, personal data, stack traces, or internal provider responses.
- [ ] Confirm health/readiness output reports configuration state without returning secret values.

## 6. Legal, operational, and owner approval

- [ ] Publish reviewed Terms of Service, Privacy Notice, cookie/session disclosures, refund/payment terms, and support contact details.
- [ ] Identify the legal business/operator, payment merchant, customer-support owner, and data-controller responsibilities for the launch jurisdiction.
- [ ] Define how customers contact support, report security issues, request account/data deletion, and receive incident notices.
- [ ] Confirm service limits, uptime expectations, data-processing providers, and any third-party AI disclosures are accurate.
- [ ] Record owner approval for the release commit, environment, payment mode, and any non-zero recurring or usage-based costs.

## Release decision

The application is **not production-approved** while any required gate above remains unchecked. The staging configuration readiness endpoint is a configuration diagnostic only; it does not certify email deliverability, cross-account browser behavior, payment settlement, legal compliance, security review, backups, or owner approval.

Current policy: keep Preview isolated, production untouched, AI disabled, and Pesapal in sandbox until the owner has reviewed and approved the release.
