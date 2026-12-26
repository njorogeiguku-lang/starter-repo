import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';

test('Supabase migration version prefixes are unique', async () => {
  const files = (await readdir('production/supabase/migrations')).filter(name => name.endsWith('.sql'));
  const versions = files.map(name => ({ name, version: name.match(/^(\d{12,14})_/)?.[1] }));
  assert.ok(versions.every(item => item.version), 'every migration must use a 12–14 digit numeric version prefix');
  const seen = new Map();
  for (const item of versions) {
    assert.equal(seen.has(item.version), false, `duplicate migration version ${item.version}: ${seen.get(item.version)} and ${item.name}`);
    seen.set(item.version, item.name);
  }
});

test('inventory controls and server validation are wired together', async () => {
  const { readFile } = await import('node:fs/promises');
  const app = await readFile('production/app.js', 'utf8');
  const server = await readFile('production/server.mjs', 'utf8');
  assert.match(app, /data-product-stock-save/);
  assert.match(app, /JSON\.stringify\(\{inventoryCount\}\)/);
  assert.match(server, /body\.inventoryCount !== undefined/);
  assert.match(server, /Number\.isSafeInteger\(body\.inventoryCount\)/);
});

test('public storefront order requests are rate-limited and server-priced', async () => {
  const { readFile } = await import('node:fs/promises');
  const server = await readFile('production/server.mjs', 'utf8');
  const migration = await readFile('production/supabase/migrations/202612230003_store_orders.sql', 'utf8');
  const storefront = await readFile('production/store.js', 'utf8');
  assert.match(server, /path === '\/api\/public\/store\/checkout'/);
  assert.match(server, /limited\(publicCheckoutAttempts, req, 5, 60_000\)/);
  assert.match(server, /p_checkout_request_id: requestId/);
  assert.match(server, /p_affiliate_id: affiliateId/);
  assert.match(migration, /pg_advisory_xact_lock\(hashtextextended\(p_checkout_request_id::text, 0\)\)/);
  assert.match(migration, /create unique index if not exists store_orders_checkout_request_unique/);
  assert.match(storefront, /items:\[\.\.\.cart\.values\(\)\]/);
  assert.match(storefront, /No payment has been collected/);
});

test('seller order requests can be accepted without being marked paid', async () => {
  const { readFile } = await import('node:fs/promises');
  const server = await readFile('production/server.mjs', 'utf8');
  const app = await readFile('production/app.js', 'utf8');
  const migration = await readFile('production/supabase/migrations/202612230003_store_orders.sql', 'utf8');
  assert.match(server, /\['accepted','cancelled'\]\.includes\(body\.status\)/);
  assert.match(app, /Accept request/);
  assert.match(migration, /status in \('pending','accepted','paid','cancelled','refunded'\)/);
  assert.match(migration, /status in \('accepted','cancelled'\)/);
});

test('Pesapal payment migration is server-only, idempotent, and inventory-aware', async () => {
  const { readFile } = await import('node:fs/promises');
  const migration = await readFile('production/supabase/migrations/202612230004_pesapal_payments.sql', 'utf8');
  assert.match(migration, /create table if not exists public\.store_payment_attempts/);
  assert.match(migration, /create table if not exists public\.store_stock_reservations/);
  assert.match(migration, /grant select, insert, update, delete on public\.store_stock_reservations to service_role/);
  assert.match(migration, /status in \('active','committed','released','expired','reversed'\)/);
  assert.match(migration, /reserve_vexusn_store_order_stock/);
  assert.match(migration, /interval '20 minutes'/);
  assert.match(migration, /release_vexusn_expired_stock_reservations/);
  assert.match(migration, /alter table public\.store_payment_attempts enable row level security/);
  assert.match(migration, /revoke all on public\.store_payment_attempts from public, anon, authenticated/);
  assert.match(migration, /grant select, insert, update, delete on public\.store_payment_attempts to service_role/);
  assert.match(migration, /create or replace function public\.apply_vexusn_pesapal_status/);
  assert.match(migration, /p_status_code = 1/);
  assert.match(migration, /p_status_code = 3/);
  assert.match(migration, /expected_amount_minor <> round\(p_amount \* 100\)::bigint/);
  assert.match(migration, /inventory_count = inventory_count - v_item\.quantity/);
  assert.match(migration, /on conflict \(order_id, affiliate_id\) do nothing/);
  assert.doesNotMatch(migration, /security definer/i);
});

test('Pesapal checkout and notification routes verify provider status before order settlement', async () => {
  const { readFile } = await import('node:fs/promises');
  const server = await readFile('production/server.mjs', 'utf8');
  const storefront = await readFile('production/store.js', 'utf8');
  assert.match(server, /path === '\/api\/public\/store\/pay'/);
  assert.match(server, /path === '\/api\/public\/store\/pesapal\/ipn'/);
  assert.match(server, /getTransactionStatus\(trackingId\)/);
  assert.match(server, /rpc\/apply_vexusn_pesapal_status/);
  assert.match(server, /rpc\/reserve_vexusn_store_order_stock/);
  assert.match(server, /rpc\/release_vexusn_store_order_stock/);
  assert.match(server, /verified\.merchantReference !== attempt\.merchant_reference/);
  assert.match(server, /PESAPAL_ENV === 'sandbox'/);
  assert.match(storefront, /paymentEnabled\?['\"]\/api\/public\/store\/pay['\"]:/);
  assert.ok(storefront.includes('cybqa\\.pesapal\\.com\\/pesapaliframe'));
});
