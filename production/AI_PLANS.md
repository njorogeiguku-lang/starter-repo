# VEXUSN AI plans and model routing

VEXUSN uses one unified workspace with server-enforced AI capability tiers:

| Plan | Capabilities | Requests/minute | Max output tokens/request |
| --- | --- | ---: | ---: |
| Starter | Everyday assistance and basic drafting | 5 | 800 |
| Plus | Longer conversations, deeper writing and planning | 12 | 1,600 |
| Professional | Advanced analysis and complex document generation | 24 | 3,000 |
| Enterprise | Highest configured reasoning tier and organization controls | 40 | 5,000 |

## Entitlement source

Plan assignments live in `public.workspace_subscriptions`. The table has RLS enabled and no grants for browser roles. Only the server's privileged Supabase key can read or maintain assignments. A plan is active only when its status is `active` and its period has not expired. Missing, inactive, canceled, or expired assignments resolve to Starter. If the entitlement lookup fails, AI requests fail closed rather than assuming a paid plan.

The initial migration does not activate subscriptions, charge customers, or expose a plan-management endpoint. All workspaces remain Starter until a trusted billing process is separately implemented and verified.

## Model configuration

The server may be configured with these server-only environment variables:

- `VEXUSN_AI_MODEL_STARTER`
- `VEXUSN_AI_MODEL_PLUS`
- `VEXUSN_AI_MODEL_PROFESSIONAL`
- `VEXUSN_AI_MODEL_ENTERPRISE`

If a plan-specific model is absent, routing falls back to `OPENAI_MODEL`, then the existing application default. This avoids silently selecting an unverified or more expensive model. Model names are not exposed to customers.

The `/api/ai/plan` endpoint returns the signed-in workspace's plan, feature summary, limits, and whether AI is enabled. It never returns model identifiers or secrets.

## Cost and launch safeguards

- Keep `VEXUSN_AI_ENABLED=false` and do not configure a provider key until the owner approves a budget.
- No subscription checkout, billing provider integration, prices, or paid entitlements are enabled by this foundation.
- Per-minute request limits and output-token ceilings are applied server-side to the AI endpoints.
- The current in-memory rate limiter is per application instance/IP, not a durable monthly quota or billing meter. Add durable usage metering and budget enforcement before selling AI allowances.
- Configure and test each model identifier and provider pricing before enabling a tier.
- The feature matrix is product positioning, not a promise that every model has identical capabilities or latency.
