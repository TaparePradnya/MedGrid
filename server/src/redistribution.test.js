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
