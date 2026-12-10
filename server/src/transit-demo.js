import { computeRedistributionPlan } from './redistribution.js';

function scenario(transitDays) {
  // A consumes its five units over three days. The fourth day starts with no stock.
  const demand = [1, 2, 2, 2, 2, 2, 2];
  let stock = 5;
  const forecasts = demand.map((quantity, index) => {
    const unmet = Math.max(0, quantity - stock);
    stock = Math.max(0, stock - quantity);
    return { facility_id: 'A', medicine_id: 'X', forecast_date: '2026-01-0' + (index + 2),
      predicted_demand: quantity, projected_unmet_demand: unmet, stockout_predicted: unmet > 0 };
  });
  const inventory = [['A', 5], ['B', 100]].map(([facility_id, quantity]) => ({
    facility_id, quantity, medicine_id: 'X', lot_number: 'X1', expiry_date: '2026-01-20'
  }));
  const plan = computeRedistributionPlan({ medicines: [{code:'X', min_stock_limit: 5}], inventory,
    forecasts, todayIso: '2026-01-01', transitDays });
  return { transitDays, insight: plan.insights[0], proposal: plan.proposals[0] };
}
export const transitDemo = [scenario(2), scenario(6)];
