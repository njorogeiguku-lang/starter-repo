# VEXUSN + Pesapal sandbox

This integration is **sandbox-only**. The server refuses to use a live Pesapal environment. Storefront payments remain disabled until the staging callback credentials and IPN are configured.

## Required staging configuration

Set these only in the Vercel Preview environment for `build/commerce-foundation`:

- `PESAPAL_ENV=sandbox`
- `PESAPAL_CONSUMER_KEY` and `PESAPAL_CONSUMER_SECRET` from the Pesapal sandbox.
- `VEXUSN_SITE_URL` to the stable public HTTPS staging origin.
- `PESAPAL_IPN_ID` returned by IPN registration.
- `SUPABASE_SECRET_KEY` (`sb_secret_...`) for the isolated staging Supabase project only. It must remain server-side and is sent only in the `apikey` header. A legacy `SUPABASE_SERVICE_ROLE_KEY` is supported as a fallback.

Do not use Production credentials, commit secrets, or send credentials in chat.

## Register the IPN once

After the Preview deployment is publicly reachable and the Supabase service-role secret is set, run from the `production` directory:

```sh
npm run pesapal:register-ipn
```

The script registers `/api/public/store/pesapal/ipn` as a GET notification endpoint and prints the resulting IPN ID. Save that ID as `PESAPAL_IPN_ID` in the Vercel Preview environment, scoped to the staging branch, then redeploy Preview.

Do not register an IPN against an ephemeral deployment URL that will change. Use the stable staging origin assigned to this branch/project.

## Storefront checkout flow

1. The storefront sends product IDs and quantities; the server reads current prices and stock from Supabase.
2. The server creates an idempotent pending order through the authenticated database function.
3. A server-only payment attempt is created and stock is reserved for 20 minutes.
4. Pesapal returns a sandbox-hosted checkout URL.
5. The browser return and Pesapal IPN both trigger server-side transaction-status verification.
6. The settlement function checks tracking ID, merchant reference, amount, currency, and provider status before marking an order paid.
7. Only a verified successful transaction can commit stock and settle the order. Failed, reversed, duplicate, expired, mismatched, or late payments do not silently fulfil an order.

## Current limitations

- Platform subscription billing is disabled. No Paystack code path or Paystack checkout remains in the production server.
- This integration does not implement recurring VEXUSN subscription billing.
- The staging service-role secret and IPN ID are currently required before end-to-end verification.
- A Vercel deployment marked `READY` does not prove a sandbox payment works.
- Do not enable live payments or accept real customer orders until the sandbox payment lifecycle and security checks pass.
