export function usableUnits(lot, day) {
  return lot.expiry_date && lot.expiry_date < day ? 0 : Number(lot.quantity || 0);
}

export function stockTotals(lots, day) {
  const result = new Map();
  for (const lot of lots) {
    const key = `${lot.facility_id}::${lot.medicine_id}`;
    result.set(key, (result.get(key) || 0) + usableUnits(lot, day));
  }
  return result;
}
