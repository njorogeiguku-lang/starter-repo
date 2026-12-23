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
