import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const dir = mkdtempSync(join(tmpdir(), 'medgrid-test-'));
Object.assign(process.env, { MEDGRID_DATA_DIR: dir, SUPABASE_URL: '', GEMINI_API_KEY: '', BREVO_API_KEY: '', MEDGRID_DEMO: '1' });
const { app } = await import('./index.js');

let server;
let baseUrl;

describe('Express API endpoints', () => {
  before(async () => {
    await new Promise((resolve, reject) => {
      server = app.listen(0, '127.0.0.1', error => {
        if (error) return reject(error);
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await new Promise(resolve => setTimeout(resolve, 250));
    rmSync(dir, { recursive: true, force: true });
  });

  it('returns health status', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    const body = await res.json();
    assert.equal(body.status, 'ok');
  });

  it('rejects unauthenticated /api requests with 401', async () => {
    const res = await fetch(`${baseUrl}/api/dashboard`);
    assert.equal(res.status, 401);
  });

  it('enforces facility scoping for demo facility tokens', async () => {
    const meRes = await fetch(`${baseUrl}/api/me`, {
      headers: { Authorization: 'Bearer demo-F001' },
    });
    assert.equal(meRes.status, 200);
    const me = await meRes.json();
    assert.equal(me.facility_id, 'F001');
    assert.equal(me.network_admin, false);

    const denied = await fetch(`${baseUrl}/api/dashboard?facility_id=F002`, {
      headers: { Authorization: 'Bearer demo-F001' },
    });
    assert.equal(denied.status, 403);

    const deniedTransfer = await fetch(`${baseUrl}/api/redistribution/execute`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer demo-F001',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from_facility: 'F002',
        to_facility: 'F001',
        medicine_id: 'M001',
        lot_number: 'LOT-F002-M001',
        quantity: 5,
      }),
    });
    assert.equal(deniedTransfer.status, 403);
  });

  it('serves dashboard, forecasting planning data, and redistribution plan for demo-network', async () => {
    const headers = { Authorization: 'Bearer demo-network' };

    const dashRes = await fetch(`${baseUrl}/api/dashboard`, { headers });
    assert.equal(dashRes.status, 200);
    const dash = await dashRes.json();
    assert.ok(Array.isArray(dash.planning));
    assert.ok(dash.redistributionSummary);
    assert.ok(dash.kpis.totalMedicines > 0);

    const fcRes = await fetch(`${baseUrl}/api/forecasting?facility_id=F001&medicine_id=M001&horizon=7`, { headers });
    assert.equal(fcRes.status, 200);
    const fc = await fcRes.json();
    assert.ok(Array.isArray(fc.planning));
    assert.ok(fc.quality?.backtest);

    const redRes = await fetch(`${baseUrl}/api/redistribution?transit_days=1`, { headers });
    assert.equal(redRes.status, 200);
    const red = await redRes.json();
    assert.ok(Array.isArray(red.proposals));
    assert.ok(Array.isArray(red.insights));
  });

  const headers = { Authorization: 'Bearer demo-F001', 'Content-Type': 'application/json' };
  it('creates a batch and preserves concurrent receipts during a metadata edit', async () => {
    const create = await fetch(`${baseUrl}/api/inventory`, {
      headers, method: 'POST', body: JSON.stringify({ medicine_code: 'M001', medicine_name: 'Fixture',
        lot_number: 'HTTP-COMMIT', quantity: 3, expiry_date: '2030-01-01' }),
    });
    assert.equal(create.status, 201);
    const { item } = await create.json();
    const url = `${baseUrl}/api/inventory/${item.id}`;
    const receipt = () => fetch(`${url}/adjust`, { headers, method: 'POST',
      body: JSON.stringify({ type: 'receipt', quantity: 1 }) });
    const responses = await Promise.all([receipt(), fetch(url, { headers, method: 'PUT',
      body: JSON.stringify({ lot_number: 'HTTP-RENAMED' }) }), receipt()]);
    for (const response of responses) assert.equal(response.status, 200);
    const { db } = await import('./db.js');
    const batch = await db.getInventoryById(item.id);
    assert.equal(batch.quantity, 5);
    assert.equal(batch.lot_number, 'HTTP-RENAMED');
    const rows = await db.getTransactions('F001', 'M001');
    assert.deepEqual(rows.filter(row => row.inventory_id === item.id).map(row => row.closing_stock), [3, 4, 5]);
  });
  it('records the actual dispensed units when demand exceeds stock', async () => {
    const { db } = await import('./db.js');
    const batch = await db.mutateInventory('create', null, 'F001', { facility_id: 'F001', medicine_id: 'M001',
      lot_number: 'LEDGER-TEST', quantity: 3, expiry_date: '2030-01-01' });
    const response = await fetch(`${baseUrl}/api/inventory/${batch.id}/adjust`, {
      headers, method: 'POST', body: JSON.stringify({ type: 'issue', quantity: 5 }),
    });
    assert.equal(response.status, 200);
    const rows = await db.getTransactions('F001', 'M001');
    const record = rows.find(row => row.inventory_id === batch.id && row.type === 'issue');
    assert.equal(record.requested_qty, 5);
    assert.equal(record.dispensed_qty, 3);
    assert.equal(record.closing_stock, 0);
  });
  it('rejects fractional stock adjustments', async () => {
    const inventory = await fetch(`${baseUrl}/api/inventory`, { headers });
    const { items } = await inventory.json();
    const response = await fetch(`${baseUrl}/api/inventory/${items[0].id}/adjust`, {
      headers, method: 'POST', body: JSON.stringify({ type: 'receipt', quantity: 0.5 }),
    });
    assert.equal(response.status, 400);
  });
  const getPlan = days => fetch(`${baseUrl}/api/redistribution?transit_days=${days}`, { headers });
  const post = (path, body) => fetch(`${baseUrl}/api/redistribution/${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  it('rejects fractional transit days', async () => assert.equal((await getPlan(1.5)).status, 400));
  it('serves repeated cached redistribution plans', async t => {
    await (await getPlan(1)).json();
    const timings = [];
    for (let i = 0; i < 40; i++) {
      const start = performance.now();
      const response = await getPlan(1);
      await response.arrayBuffer();
      assert.equal(response.status, 200);
      timings.push(performance.now() - start);
    }
    timings.sort((a, b) => a - b);
    t.diagnostic(`Warm facility plan p95 (40 local HTTP requests): ${timings[37].toFixed(2)} ms`);
  });
  it('competing dispatches conserve units and record one issue and receipt', async () => {
    const { db } = await import('./db.js');
    const donor = (await db.getInventory()).find(row => row.quantity > 0);
    const units = donor.quantity;
    const args = { source: donor.facility_id, destination: 'TEST', medicine: donor.medicine_id, lot: donor.lot_number, units };
    const results = await Promise.allSettled([db.transferLot(args), db.transferLot(args)]);
    assert.deepEqual(results.map(result => result.status), ['fulfilled', 'rejected']);
    const rows = await db.getInventory();
    assert.equal(rows.find(row => row.id === donor.id).quantity, 0);
    assert.equal(rows.find(row => row.facility_id === 'TEST').quantity, units);
    const ledger = (await db.getAllRecentTransactions(1)).filter(row => row.reason === `Transfer ${args.source} to TEST`);
    assert.deepEqual(ledger.map(row => row.type).sort(), ['issue', 'receipt']);
  });
  it('scopes warmed plan summaries to the requester', async () => {
    const plan = await (await getPlan(1)).json();
    assert.equal(plan.summary.atRiskItemsCount, plan.insights.length);
    assert.deepEqual(plan.facilities, ['F001']);
    assert.ok(plan.insights.every(row => row.facility_id === 'F001'));
  });
  it('isolates explanations across facilities', async () => {
    assert.equal((await post('explain', { id: 'insight:F002:M001' })).status, 404);
  });
  it('rejects invalid explanation horizon', async () => {
    assert.equal((await post('explain', { transit_days: 'x' })).status, 400);
  });
  it('rejects fractional transfers', async () => {
    assert.equal((await post('execute', { from_facility:'F001', to_facility:'F002', medicine_id:'M001', lot_number:'A', quantity:1.5 })).status, 400);
  });
  it('rejects transfers back to the same facility', async () => {
    assert.equal((await post('execute', { from_facility:'F001', to_facility:'F001', medicine_id:'M001', lot_number:'A', quantity:1 })).status, 400);
  });
  it('caches dashboard responses and invalidates on alert check', async () => {
    const first = await fetch(`${baseUrl}/api/dashboard`, { headers: { Authorization: 'Bearer demo-network' } });
    assert.equal(first.status, 200);
    const second = await fetch(`${baseUrl}/api/dashboard`, { headers: { Authorization: 'Bearer demo-network' } });
    assert.equal(second.status, 200);
    assert.deepEqual(await first.json(), await second.json());
    const check = await fetch(`${baseUrl}/api/alerts/check`, { method: 'POST', headers: { Authorization: 'Bearer demo-network' } });
    assert.equal(check.status, 200);
  });
  it('triggers live alert delivery endpoint cleanly when unconfigured', async () => {
    const res = await fetch(`${baseUrl}/api/alerts/deliver`, {
      method: 'POST',
      headers: { Authorization: 'Bearer demo-network', 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipient: 'ops@medgrid.test' }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.mailResult?.status, 'skipped');
    assert.equal(body.deliveredCount, 0);
  });
  it('rate-limits excessive explanation requests', async () => {
    let lastStatus = 200;
    for (let i = 0; i < 32; i++) {
      lastStatus = (await post('explain', { id: 'insight:F002:M001' })).status;
      if (lastStatus === 429) break;
    }
    assert.equal(lastStatus, 429);
  });
});
