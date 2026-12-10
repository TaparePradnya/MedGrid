import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeRedistributionPlan } from './redistribution.js';

describe('redistribution engine', () => {
  const medicines = [{ code: 'M001', name: 'Paracetamol 500mg', category: 'Analgesic', unit: 'units', min_stock_limit: 20 }];

  it('matches surplus expiring-soon facility to predicted-shortage facility while preserving donor safety floor', () => {
    const inventory = [
      { id: '1', facility_id: 'F001', medicine_id: 'M001', lot_number: 'LOT-A1', quantity: 5, expiry_date: '2026-12-30' },
      { id: '2', facility_id: 'F002', medicine_id: 'M001', lot_number: 'LOT-B1', quantity: 100, expiry_date: '2026-12-16' },
      { id: '3', facility_id: 'F002', medicine_id: 'M001', lot_number: 'LOT-B2', quantity: 50, expiry_date: '2027-03-01' },
    ];
    const forecasts = [
      ...Array.from({ length: 7 }, (_, i) => ({
        facility_id: 'F001',
        medicine_id: 'M001',
        forecast_date: `2026-12-${String(9 + i).padStart(2, '0')}`,
        predicted_demand: 10,
        projected_unmet_demand: i === 0 ? 5 : 10,
        stockout_predicted: true,
      })),
      ...Array.from({ length: 7 }, (_, i) => ({
        facility_id: 'F002',
        medicine_id: 'M001',
        forecast_date: `2026-12-${String(9 + i).padStart(2, '0')}`,
        predicted_demand: 5,
        projected_unmet_demand: 0,
        stockout_predicted: false,
      })),
    ];

    const plan = computeRedistributionPlan({
      medicines,
      inventory,
      forecasts,
      todayIso: '2026-12-08',
      expiryWarningDays: 30,
      transitDays: 1,
    });

    assert.equal(plan.proposals.length, 1);
    const p = plan.proposals[0];
    assert.equal(p.from_facility, 'F002');
    assert.equal(p.to_facility, 'F001');
    assert.equal(p.lot_number, 'LOT-B1');
    assert.equal(p.recommended_qty, 85);
    assert.equal(p.donor_stock_after, 65);
    assert.ok(p.expiry_waste_avoided > 0);
    assert.equal(plan.insights[0].action_type, 'redistribution');
  });

  it('skips lots that expire before transit and recommends procurement when no surplus exists', () => {
    const inventory = [
      { id: '1', facility_id: 'F001', medicine_id: 'M001', lot_number: 'LOT-A1', quantity: 2, expiry_date: '2026-12-30' },
      { id: '2', facility_id: 'F002', medicine_id: 'M001', lot_number: 'LOT-B1', quantity: 100, expiry_date: '2026-12-09' },
    ];
    const forecasts = [
      {
        facility_id: 'F001',
        medicine_id: 'M001',
        forecast_date: '2026-12-09',
        predicted_demand: 15,
        projected_unmet_demand: 13,
        stockout_predicted: true,
      },
    ];

    const plan = computeRedistributionPlan({
      medicines,
      inventory,
      forecasts,
      todayIso: '2026-12-08',
      transitDays: 1,
    });

    assert.equal(plan.proposals.length, 0);
    assert.equal(plan.insights.length, 1);
    assert.equal(plan.insights[0].action_type, 'procurement');
  });
});

it('reserves a bridge only for demand strictly before arrival', async () => {
  const { transitDemo } = await import('./transit-demo.js');
  assert.deepEqual(transitDemo.map(({ insight, proposal }) => [
    insight.first_shortage_on, insight.uncovered_days, insight.bridge_qty,
    proposal.recommended_qty, proposal.donor_stock_after, proposal.unmet_after
  ]), [
    ['2026-01-05', 0, 0, 13, 87, 0],
    ['2026-01-05', 2, 4, 9, 91, 4]
  ]);
});

it('allocates local demand once across two lots sharing an expiry', () => {
  const inventory = [
    ['A', 'A1', 1, '2027-01-01'], ['B', 'B1', 10, '2026-01-06'],
    ['B', 'B2', 10, '2026-01-06'], ['B', 'B3', 100, '2027-01-01']
  ].map(([facility_id, lot_number, quantity, expiry_date]) => ({facility_id, lot_number, quantity, expiry_date, medicine_id:'X'}));
  const plan = computeRedistributionPlan({
    todayIso:'2026-01-01', medicines:[{code:'X', min_stock_limit:15}], inventory,
    forecasts:[{facility_id:'B', medicine_id:'X', forecast_date:'2026-01-02', predicted_demand:2}]
  });
  const second = plan.proposals.find(row => row.lot_number === 'B2');
  assert.equal(second.expiry_waste_avoided, 4);
  assert.equal(second.priority, 'high');
});
