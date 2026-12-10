import { usableUnits } from './stock.js';
import { todayIso } from './helpers.js';

export function buildPlanningAndQuality(inventory, forecasts, medMap, backtest) {
  const today = todayIso();
  const planning = new Map();
  for (const lot of inventory) {
    const id = `${lot.facility_id}::${lot.medicine_id}`;
    if (!planning.has(id)) {
      planning.set(id, {
        facility: lot.facility_id,
        medicine: lot.medicine_id,
        limit: medMap.get(lot.medicine_id)?.min_stock_limit ?? 20,
        lots: [],
        days: [],
      });
    }
    planning.get(id).lots.push({ expiry: lot.expiry_date, quantity: usableUnits(lot, today) });
  }
  let published = null;
  let oldestOrigin = null;
  let fallback = false;
  for (const row of forecasts) {
    planning.get(`${row.facility_id}::${row.medicine_id}`)?.days.push({
      date: row.forecast_date,
      demand: row.predicted_demand,
    });
    if (!published || row.created_at > published) published = row.created_at;
    if (!oldestOrigin || row.as_of_date < oldestOrigin) oldestOrigin = row.as_of_date;
    fallback ||= row.model_version?.includes('fallback');
  }
  return {
    planning: [...planning.values()].filter((s) => s.days.length),
    quality: { published, oldestOrigin, fallback, backtest },
  };
}
