# VEXUSN GitHub Copilot instructions

## Project boundaries

- VEXUSN is separate from Taxion.
- The hosted application is in `production/`; the repository-root demo is separate.
- Preserve the existing Node.js ESM and vanilla JavaScript architecture unless a reviewed specification explicitly approves a change.
- Read `README.md`, `production/README.md`, the relevant product plan, and nearby code before changing behavior.
- The Vercel project uses `production/` as its root directory. Do not change deployment settings as part of ordinary code work.
- Keep all work on a feature branch and use a reviewable pull request. Never push changes to `main` or a production branch as a shortcut.

## Non-negotiable operating policy

- No paid infrastructure, subscriptions, recurring commitments, or billable provider usage without the owner's explicit approval after customer revenue and an approved budget.
- Keep AI disabled unless the owner explicitly approves a costed activation plan. Never enable `VEXUSN_AI_ENABLED` or add billable AI calls by default.
- Keep Pesapal in sandbox mode. Never enable live payments or treat a browser redirect/IPN notification alone as proof of payment.
- Never use production credentials, production databases, or production customer data for development or tests.
- Never put secrets in source control, prompts, logs, screenshots, or client-side configuration.
- Do not deploy, promote, merge, rotate credentials, run migrations against a hosted database, or change external account settings without explicit approval.
- Preserve existing user work. Inspect `git status` and the diff before editing; do not discard or overwrite unrelated changes.

## Engineering workflow

1. Establish the requested outcome, acceptance criteria, scope, invariants, and rollback path before editing.
2. Inspect repository instructions, manifests, tests, and CI workflows. Confirm the active branch and working tree.
3. For a substantial feature, use a spec-first workflow: clarify requirements, write a bounded specification, plan against the existing architecture, create tasks, analyze consistency, then implement.
4. For bugs, reproduce the issue and identify the cause before changing code.
5. Make the smallest coherent change. Avoid new runtime dependencies and broad refactors unless required.
6. Add or update focused regression tests. Run checks from the relevant package and CI configuration.
7. Review the final diff for security, data isolation, accessibility, performance, licensing, secrets, and unrelated changes.
8. Report exact commands and results. Label anything not tested as unverified.

## Use the five development tools appropriately

- **Superpowers**: use its brainstorming, planning, test-driven development, debugging, and review workflows when available. Do not let an agent make external or destructive changes without owner approval.
- **GitHub Spec Kit**: use for bounded feature specifications and plans in this existing codebase. Do not regenerate or overwrite managed files without reviewing the diff.
- **Context7**: consult version-specific official documentation before relying on uncertain or changing APIs, especially Node.js, Supabase, Vercel, and browser automation APIs.
- **Playwright**: use for browser-level regression checks of user-visible flows. Prefer isolated Preview/staging accounts and test data; do not use production accounts or payment credentials.
- **UI UX Pro Max**: use as design guidance when changing UI. Preserve VEXUSN's established visual language, responsive behavior, accessibility, and existing user flows. Treat generated suggestions as proposals, not authority.

## VEXUSN-specific verification

- Run the relevant tests from `production/` with `npm test` when production application code changes.
- Run repository-level tests and the relevant GitHub Actions checks when shared code or workflows change.
- Syntax checks alone do not establish end-to-end correctness.
- For authentication, messaging, calls, meetings, persistence, and payments, distinguish unit/smoke checks from real multi-account browser verification.
- Do not claim a flow works end-to-end unless it was exercised in the target Preview environment with appropriate test accounts.
- Keep changes additive and backward-compatible where practical. Database changes require staging-only validation and an explicit migration/rollback review.
