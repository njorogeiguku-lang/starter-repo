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


## All-inclusive subscription promise

A customer's agreed subscription price is the complete VEXUSN subscription charge for that billing period. It includes platform access, the AI allowance listed for the plan, and provider/model costs incurred within that allowance. VEXUSN absorbs payment-processing costs; they are not added as customer surcharges. Before checkout, the customer must see the complete payable amount, including any legally required taxes, and explicitly confirm it.

The billing contract must enforce all of the following:

- No usage overages, automatic top-ups, pay-as-you-go fallback, provider-cost pass-through, or paid add-ons.
- No extra line items at subscription checkout or renewal.
- When an included allowance is exhausted, pause the affected AI feature until the allowance renews or the customer explicitly approves a plan change. Never continue metered usage and bill later.
- A plan upgrade or change requires a clear display of the new total and affirmative customer consent before any new amount is charged.
- Cancellation prevents future renewals; the customer keeps access through the already-paid period according to the published cancellation terms.
- Durable monthly usage metering, concurrency-safe allowance enforcement, and billing-provider webhook reconciliation are mandatory before checkout can be enabled.

This is a product and engineering requirement, not an assertion that checkout is currently available. Subscription checkout and AI remain disabled until the complete enforcement path is implemented and tested.
