import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test('local inventory serializes competing writes and rolls back failed snapshot commits', async t => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'medgrid-atomic-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  Object.assign(process.env, { MEDGRID_DATA_DIR: dir, SUPABASE_URL: '' });
  const { db } = await import('./db.js');
  const file = join(dir, 'local_db.json');
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  const lot = { facility_id: 'F001', medicine_id: 'ATOMIC', lot_number: 'test',
    quantity: 5, expiry_date: '2030-11-11' };
  const catalog = { name: 'Fixture', category: 'General', unit: 'units', min_stock_limit: 1 };
  const create = () => db.mutateInventory('create', null, null, lot, catalog);
  const creations = await Promise.allSettled([create(), create()]);
  assert.deepEqual(creations.map(r => r.status), ['fulfilled', 'rejected']);
  const id = creations[0].value.id;
  const adjust = () => db.mutateInventory('adjust', id, 'F001', { type: 'receipt', quantity: 1, reason: 'test' });
  const edit = (patch, med = null) => db.mutateInventory('edit', id, null, patch, med);
  await Promise.all([adjust(), edit({ lot_number: 'renamed' }), adjust(), edit({ quantity: 4 }), adjust()]);
  const before = read();
  const ledger = before.transactions.filter(row => row.inventory_id === id);
  assert.deepEqual(ledger.map(row => row.closing_stock), [5, 6, 7, 4, 5]);
  assert.equal(ledger[3].dispensed_qty, 3);
  assert.equal((await db.getInventoryById(id)).lot_number, 'renamed');

  // A directory at the staging path forces a real filesystem failure before rename.
  fs.mkdirSync(`${file}.tmp`);
  const newLot = { ...lot, medicine_id: 'FAILED' };
  for (const write of [
    () => db.mutateInventory('create', null, null, newLot, catalog),
    () => edit({ quantity: 100 }, { name: 'Failed edit' }),
    adjust,
  ]) {
    await assert.rejects(write, { code: 'EISDIR' });
    assert.deepEqual(read(), before);
    assert.deepEqual(await db.getInventoryById(id), before.inventory.find(row => row.id === id));
    assert.equal((await db.getMedicines()).find(row => row.code === 'ATOMIC').name, 'Fixture');
    assert.ok(!(await db.getMedicines()).some(row => row.code === 'FAILED'));
  }
  fs.rmdirSync(`${file}.tmp`);
  await adjust();
  assert.equal(read().transactions.filter(row => row.inventory_id === id).length, 6);
  assert.equal((await db.getInventoryById(id)).quantity, 6);
});
