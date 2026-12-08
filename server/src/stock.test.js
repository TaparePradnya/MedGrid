import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { usableUnits, stockTotals } from './stock.js';

describe('stock helpers', () => {
  it('excludes expired lots from usableUnits', () => {
    assert.equal(usableUnits({ quantity: 50, expiry_date: '2026-12-01' }, '2026-12-08'), 0);
    assert.equal(usableUnits({ quantity: 50, expiry_date: '2026-12-08' }, '2026-12-08'), 50);
    assert.equal(usableUnits({ quantity: 50, expiry_date: '2026-12-20' }, '2026-12-08'), 50);
  });

  it('aggregates usable units per facility and medicine', () => {
    const totals = stockTotals(
      [
        { facility_id: 'F001', medicine_id: 'M001', quantity: 30, expiry_date: '2026-12-20' },
        { facility_id: 'F001', medicine_id: 'M001', quantity: 100, expiry_date: '2026-11-01' },
        { facility_id: 'F001', medicine_id: 'M001', quantity: 20, expiry_date: '2026-12-15' },
        { facility_id: 'F002', medicine_id: 'M001', quantity: 15, expiry_date: '2026-12-15' },
      ],
      '2026-12-08'
    );
    assert.equal(totals.get('F001::M001'), 50);
    assert.equal(totals.get('F002::M001'), 15);
  });
});
