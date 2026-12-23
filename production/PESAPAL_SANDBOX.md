# VEXUSN + Pesapal sandbox

This integration is intentionally **sandbox-only**. The server refuses to initialize Pesapal when `PESAPAL_ENV` is not `sandbox`; no live API URL or production credential path is enabled by this change.

## Configuration

Copy the keys from `.env.pesapal.example` into the server's private environment configuration. Set:

- `PESAPAL_ENV=sandbox`
- `PESAPAL_CONSUMER_KEY` and `PESAPAL_CONSUMER_SECRET` from Pesapal's sandbox
- `VEXUSN_SITE_URL` to the public HTTPS staging URL
- `PESAPAL_IPN_ID` after registering the notification URL

Never put provider credentials in browser code, commit real credentials, or send them in chat.

## Register the IPN once

From the `production` directory, with sandbox variables loaded:

```sh
npm run pesapal:register-ipn
```

The script registers `/api/public/store/pesapal/ipn` as a GET notification endpoint and prints the resulting IPN ID. Set that ID as `PESAPAL_IPN_ID` in the private server environment and restart the staging server.

## Checkout flow

1. The storefront sends product IDs and quantities; the server re-reads current product prices and stock.
2. The server creates an idempotent pending order through the existing database RPC.
3. A server-only payment attempt is created before calling Pesapal.
4. Pesapal returns a sandbox-hosted checkout URL; the browser is redirected there.
5. The return URL and IPN endpoint both call Pesapal's transaction-status API.
6. The database settlement RPC checks tracking ID, merchant reference, amount, currency and provider status before changing the order.
7. Only `status_code = 1` can mark the order paid and deduct stock. Failed payments remain unpaid. Reversals restore tracked stock and reverse affiliate commission entries. Duplicate notifications are idempotent.
8. Stock is reserved atomically for 20 minutes before redirecting to Pesapal. Failed payments and definite checkout failures release the reservation; expired reservations are released during storefront visits or the next reservation attempt. If payment arrives after expiry or a product becomes unavailable, the attempt is placed in `review`; the system does not silently fulfil an oversold order.

The existing Paystack **platform subscription** billing endpoints are unchanged and remain separate from customer storefront checkout.

## Migration and test gates

Apply `202612230004_pesapal_payments.sql` only to an isolated staging database after reviewing the SQL and verifying the preceding commerce migrations are present. This repository change does not apply any migration to the connected production database.

CI runs:
- JavaScript syntax checks on Node 20 and 22
- Existing API and commerce regression tests
- 1,000 local health requests in five concurrent waves
- 1,000 concurrent mocked Pesapal transaction-status calls, with a single shared token refresh
- Parallel invalid-input tests and checks that payment endpoints stay disabled without sandbox configuration

These tests do not replace a real sandbox payment, database integration test, or sustained production load test. Do not enable live payments from this sandbox implementation.
