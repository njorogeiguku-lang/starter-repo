# VEXUSN

A standalone agency workflow and document automation app, independent from Taxion.

## Two versions in this folder

- The **local demo** is served by the files at this folder's root. Start it with `npm start`, then open <http://127.0.0.1:4173>. It keeps drafts in the current browser and uses the local invite-only phone mode for same-Wi-Fi access.
- The **production deployment** is in `production/`. It adds individual email accounts, cloud-backed Supabase storage, encrypted server sessions, tenant-scoped database policies, audit events, and a sandbox-only Pesapal storefront payment path.

## Deploy the production version

Follow [production/README.md](production/README.md). The Vercel project uses `production/` as its Root Directory. Keep testing on the `build/commerce-foundation` Preview branch with the isolated Supabase staging project. Do not enable paid hosting or promote to Production until account creation, email confirmation, password reset, cross-account isolation, Pesapal sandbox checkout and callbacks, and mobile layouts are verified.

The Vercel Preview deployment is configured, but the full customer journey is not yet verified. The staging Pesapal IPN ID and server-only Supabase secret API key (`sb_secret_...`) are still required for payment testing. AI provider access is also disabled until API usage costs are approved. Do not commit `.env.local` or paste API keys into chat.

## Production readiness boundary

This is a production-oriented foundation, not a compliance certification or a fully verified commercial service. Paystack has been removed. Platform subscription checkout is disabled, and Pesapal storefront checkout remains sandbox-only until the real callback and settlement flow is verified. AI API calls are disabled by default and require explicit `VEXUSN_AI_ENABLED=true`; image/video generation is not implemented in this text-first build. Team invitations, enterprise SSO, formal privacy/legal documents, and independent security review are still required before handling sensitive client records. Each account gets its own workspace; team sharing is not implemented yet. OpenAI drafting uses `store: false`, which is not a zero-retention guarantee.

See [PRODUCT_PLAN.md](PRODUCT_PLAN.md) for the product and revenue plan.


## Free public VEXUSN demo

A static GitHub Pages deployment is prepared by `.github/workflows/pages-demo.yml`. After this branch is merged to `main` and GitHub Pages is enabled with **GitHub Actions** as the source, the workflow publishes the root VEXUSN demo at `https://njorogeiguku-lang.github.io/starter-repo/`. Visitors can use the local template workflow and give feedback through GitHub Issues. Browser drafts stay in that visitor's local storage. This demo has no sign-in, cloud sync, hosted AI generation, or payments; those require the production backend and configured provider accounts.
