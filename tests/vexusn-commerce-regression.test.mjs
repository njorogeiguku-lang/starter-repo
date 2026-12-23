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
