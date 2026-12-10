import { usableUnits } from './stock.js';

function addDays(isoDate, days) {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function diffDays(startIso, endIso) {
  const a = new Date(`${startIso}T00:00:00Z`).getTime();
  const b = new Date(`${endIso}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86400000);
}

/**
 * Compute AI-informed inter-facility redistribution proposals and decision insights.
 * Balances predicted stockout urgency, minimum safety buffers, and FEFO expiry avoidance.
 */
export function computeRedistributionPlan({
  medicines = [],
  inventory = [],
  forecasts = [],
  transactions = [],
  todayIso = new Date().toISOString().slice(0, 10),
  expiryWarningDays = 30,
  transitDays = 1,
}) {
  const medMap = new Map(medicines.map((m) => [m.code, m]));
  const expiryCutoff = addDays(todayIso, expiryWarningDays);
  const minUsableExpiryAfterTransit = addDays(todayIso, transitDays + 2);

  // Group usable lots per (facility, medicine), ordered FEFO (earliest expiry first)
  const lotsByPair = new Map();
  const facilitySet = new Set();
  for (const lot of inventory) {
    facilitySet.add(lot.facility_id);
    const units = usableUnits(lot, todayIso);
    if (units <= 0) continue;
    const key = `${lot.facility_id}::${lot.medicine_id}`;
    if (!lotsByPair.has(key)) lotsByPair.set(key, []);
    lotsByPair.get(key).push({
      id: lot.id,
      lot_number: lot.lot_number,
      expiry_date: lot.expiry_date,
      quantity: units,
    });
  }
  for (const list of lotsByPair.values()) {
    list.sort((a, b) => (a.expiry_date || '9999-12-31').localeCompare(b.expiry_date || '9999-12-31'));
  }

  // Group forecasts per (facility, medicine)
  const forecastByPair = new Map();
  for (const f of forecasts) {
    facilitySet.add(f.facility_id);
    const key = `${f.facility_id}::${f.medicine_id}`;
    if (!forecastByPair.has(key)) forecastByPair.set(key, []);
    forecastByPair.get(key).push(f);
  }
  for (const list of forecastByPair.values()) {
    list.sort((a, b) => a.forecast_date.localeCompare(b.forecast_date));
  }

  // Recent consumption trend per (facility, medicine) for explainable decision intelligence
  const txByPair = new Map();
  for (const tx of transactions) {
    const key = `${tx.facility_id}::${tx.medicine_id}`;
    if (!txByPair.has(key)) txByPair.set(key, []);
    txByPair.get(key).push(tx);
  }
  for (const list of txByPair.values()) {
    list.sort((a, b) => a.transaction_date.localeCompare(b.transaction_date));
  }

  const facilities = Array.from(facilitySet).sort();
  const medicineCodes = Array.from(
    new Set([
      ...medicines.map((m) => m.code),
      ...inventory.map((i) => i.medicine_id),
      ...forecasts.map((f) => f.medicine_id),
    ])
  ).sort();

  const proposals = [];
  const insights = [];

  for (const medCode of medicineCodes) {
    const med = medMap.get(medCode);
    const medName = med?.name || medCode;
    const category = med?.category || 'General';
    const unit = med?.unit || 'units';
    const minLimit = Number(med?.min_stock_limit ?? 20);

    const positions = [];
    for (const fac of facilities) {
      const key = `${fac}::${medCode}`;
      const lots = (lotsByPair.get(key) || []).map((l) => ({ ...l }));
      const fRows = forecastByPair.get(key) || [];
      const usableStock = lots.reduce((s, l) => s + l.quantity, 0);

      // Only evaluate pairs that either hold inventory or have forecast activity
      if (usableStock === 0 && fRows.length === 0) continue;

      const f14 = fRows.slice(0, 14);
      const f7 = fRows.slice(0, 7);
      const demand7d = f7.reduce((s, r) => s + Number(r.predicted_demand || 0), 0);
      const demand14d = f14.reduce((s, r) => s + Number(r.predicted_demand || 0), 0);
      const avgDailyDemand = f14.length > 0 ? demand14d / f14.length : 0;
      const firstShortageRow = f14.find((r) => r.stockout_predicted) || fRows.find((r) => r.stockout_predicted) || null;
      const totalUnmet = f14.reduce((s, r) => s + Number(r.projected_unmet_demand || 0), 0);

      // Calculate recent 7d vs 28d demand shift from transactions if available
      const pairTx = txByPair.get(key) || [];
      const recent7 = pairTx.slice(-7);
      const recent28 = pairTx.slice(-28);
      const avgRecent7 = recent7.length ? recent7.reduce((s, t) => s + Number(t.requested_qty || 0), 0) / recent7.length : avgDailyDemand;
      const avgRecent28 = recent28.length ? recent28.reduce((s, t) => s + Number(t.requested_qty || 0), 0) / recent28.length : avgDailyDemand;
      const trendPct = avgRecent28 > 0 ? Math.round(((avgRecent7 - avgRecent28) / avgRecent28) * 100) : 0;

      // Donor must retain 7-day demand + minimum safety threshold
      const safetyFloor = minLimit + Math.ceil(demand7d);

      // Identify expiring-soon units that exceed local demand before expiry
      let expiringRiskUnits = 0;
      let allocatedDemand = 0;
      for (const lot of lots) {
        if (lot.expiry_date && lot.expiry_date <= expiryCutoff) {
          const daysLeft = Math.max(0, diffDays(todayIso, lot.expiry_date));
          const localUseBeforeExpiry = Math.max(0, Math.floor(avgDailyDemand * daysLeft) - allocatedDemand);
          allocatedDemand += Math.min(lot.quantity, localUseBeforeExpiry);
          const wasteRisk = Math.max(0, lot.quantity - localUseBeforeExpiry);
          lot.wasteRisk = wasteRisk;
          expiringRiskUnits += wasteRisk;
        } else {
          lot.wasteRisk = 0;
        }
      }

      const daysToShortage = firstShortageRow ? Math.max(0, diffDays(todayIso, firstShortageRow.forecast_date)) : null;
      const isDeficit = Boolean(firstShortageRow) || usableStock < minLimit;
      const deficitQty = isDeficit
        ? Math.ceil(
            Math.max(
              minLimit - usableStock,
              totalUnmet + Math.max(0, minLimit - Math.max(0, usableStock - demand7d))
            )
          )
        : 0;
      const surplusQty = Math.max(0, Math.floor(usableStock - safetyFloor));

      const arrivalDate = addDays(todayIso, transitDays);
      const uncovered = f14.filter(row => row.forecast_date < arrivalDate && row.projected_unmet_demand > 0);
      const bridgeQty = Math.ceil(uncovered.reduce((sum, row) => sum + Number(row.projected_unmet_demand), 0));
      positions.push({
        bridgeQty, uncoveredDays: uncovered.length, arrivalDate,
        facility_id: fac,
        usableStock,
        lots,
        demand7d,
        demand14d,
        avgDailyDemand,
        firstShortageDate: firstShortageRow?.forecast_date || null,
        daysToShortage,
        totalUnmet,
        safetyFloor,
        isDeficit,
        deficitQty,
        remainingDeficit: Math.max(0, deficitQty - bridgeQty),
        surplusQty,
        remainingSurplus: surplusQty,
        expiringRiskUnits,
        trendPct,
      });
    }

    const recipients = positions
      .filter((p) => p.isDeficit && p.deficitQty > 0)
      .sort((a, b) => {
        if (a.usableStock === 0 && b.usableStock > 0) return -1;
        if (b.usableStock === 0 && a.usableStock > 0) return 1;
        const aDays = a.daysToShortage ?? 999;
        const bDays = b.daysToShortage ?? 999;
        if (aDays !== bDays) return aDays - bDays;
        return b.deficitQty - a.deficitQty;
      });

    const donors = positions
      .filter((p) => p.surplusQty > 0)
      .sort((a, b) => {
        if (b.expiringRiskUnits !== a.expiringRiskUnits) return b.expiringRiskUnits - a.expiringRiskUnits;
        return b.surplusQty - a.surplusQty;
      });
    for (const donor of donors) {
      donor.eligibleLots = donor.lots.filter(
        (l) => l.quantity > 0 && (!l.expiry_date || l.expiry_date >= minUsableExpiryAfterTransit)
      );
    }

    for (const rec of recipients) {
      let coveredByTransfers = 0;
      for (const donor of donors) {
        if (rec.remainingDeficit <= 0) break;
        if (donor.facility_id === rec.facility_id || donor.remainingSurplus <= 0) continue;

        // Pick eligible lots from donor (FEFO: expiring-soon excess first, avoiding already-stale lots)
        for (const lot of donor.eligibleLots) {
          if (rec.remainingDeficit <= 0 || donor.remainingSurplus <= 0) break;
          const sendQty = Math.min(rec.remainingDeficit, donor.remainingSurplus, lot.quantity);
          if (sendQty <= 0) continue;

          const expirySaved = Math.min(sendQty, lot.wasteRisk || 0);
          const donorBefore = donor.usableStock;
          const donorAfter = donorBefore - sendQty;
          const recBefore = rec.usableStock + coveredByTransfers;
          const recAfter = recBefore + sendQty;
          const unmetBefore = Math.round(Math.max(Math.min(rec.bridgeQty, rec.totalUnmet), rec.totalUnmet - coveredByTransfers) * 10) / 10;
          const unmetAfter = Math.round(Math.max(Math.min(rec.bridgeQty, rec.totalUnmet), unmetBefore - sendQty) * 10) / 10;

          const priority =
            rec.usableStock === 0 || (rec.daysToShortage !== null && rec.daysToShortage <= 4)
              ? 'critical'
              : expirySaved > 0 || (rec.daysToShortage !== null && rec.daysToShortage <= 7)
              ? 'high'
              : 'moderate';

          const shortageClause = rec.firstShortageDate
            ? `faces a predicted stockout on ${rec.firstShortageDate} (${Math.round(rec.demand7d)} units 7-day demand, ${Math.round(rec.totalUnmet)} projected unmet)`
            : `is below its ${minLimit}-unit minimum threshold (${rec.usableStock} units on hand)`;

          const trendClause =
            rec.trendPct >= 15
              ? ` Recent 7-day consumption rose ${rec.trendPct}% vs. 28-day baseline.`
              : '';

          const expiryClause =
            expirySaved > 0
              ? ` Lot ${lot.lot_number} (expires ${lot.expiry_date}) has ${expirySaved} units projected to expire before local use.`
              : '';

          const rationale =
            `${rec.facility_id} ${shortageClause}.${trendClause} ` +
            `${donor.facility_id} holds ${donor.usableStock} usable units (${donor.surplusQty} surplus above its ${donor.safetyFloor}-unit 7-day + safety reserve).${expiryClause} ` +
            `Transferring ${sendQty} units eliminates ${Math.max(0, Math.round((unmetBefore - unmetAfter) * 10) / 10)} unmet units` +
            (expirySaved > 0 ? ` and prevents ${expirySaved} units of expiry waste.` : '.');

          proposals.push({
            id: `transfer:${donor.facility_id}:${rec.facility_id}:${medCode}:${lot.lot_number}`,
            medicine_id: medCode,
            medicine_name: medName,
            category,
            unit,
            from_facility: donor.facility_id,
            to_facility: rec.facility_id,
            lot_id: lot.id,
            lot_number: lot.lot_number,
            expiry_date: lot.expiry_date,
            recommended_qty: sendQty,
            donor_stock_before: donorBefore,
            donor_stock_after: donorAfter,
            recipient_stock_before: recBefore,
            recipient_stock_after: recAfter,
            recipient_shortage_date: rec.firstShortageDate,
            unmet_before: unmetBefore,
            unmet_after: unmetAfter,
            expiry_waste_avoided: expirySaved,
            transit_days: transitDays,
            priority,
            rationale: rationale + (rec.bridgeQty ? ` Arrange ${rec.bridgeQty} bridge units for ${rec.uncoveredDays} days before arrival.` : ''),
          });

          lot.quantity -= sendQty;
          lot.wasteRisk = Math.max(0, (lot.wasteRisk || 0) - expirySaved);
          donor.usableStock = donorAfter;
          donor.remainingSurplus -= sendQty;
          rec.remainingDeficit -= sendQty;
          coveredByTransfers += sendQty;
        }
      }

      // Generate AI Decision Intelligence insight for every at-risk (facility, medicine)
      const actionType =
        coveredByTransfers >= rec.deficitQty
          ? 'redistribution'
          : coveredByTransfers > 0
          ? 'hybrid'
          : 'procurement';

      const drivers = [];
      if (rec.usableStock < minLimit) {
        drivers.push(`Current usable stock (${rec.usableStock}) is ${minLimit - rec.usableStock} units below minimum limit (${minLimit})`);
      }
      if (rec.firstShortageDate) {
        drivers.push(`ML forecasts ${Math.round(rec.demand14d)} units of 14-day demand with stockout starting ${rec.firstShortageDate}`);
      }
      if (rec.trendPct >= 10) {
        drivers.push(`7-day demand is up ${rec.trendPct}% over the 28-day rolling baseline`);
      } else if (rec.trendPct <= -10) {
        drivers.push(`7-day demand is ${Math.abs(rec.trendPct)}% below the 28-day baseline`);
      }

      const recommendedAction =
        actionType === 'redistribution'
          ? `Transfer ${coveredByTransfers} units from network surplus facilities (covers 100% of deficit without new procurement).`
          : actionType === 'hybrid'
          ? `Transfer ${coveredByTransfers} units from network surplus and procure ${rec.deficitQty - coveredByTransfers} additional units.`
          : `No safe network surplus available; issue a purchase order for ${rec.deficitQty} units via Procurement Planning.`;

      insights.push({
        id: `insight:${rec.facility_id}:${medCode}`,
        facility_id: rec.facility_id,
        medicine_id: medCode,
        medicine_name: medName,
        severity: rec.usableStock === 0 || (rec.daysToShortage !== null && rec.daysToShortage <= 4) ? 'critical' : 'warning',
        action_type: actionType,
        current_stock: rec.usableStock,
        min_stock_limit: minLimit,
        predicted_demand_7d: Math.round(rec.demand7d),
        predicted_demand_14d: Math.round(rec.demand14d),
        first_shortage_on: rec.firstShortageDate,
        deficit_qty: rec.deficitQty,
        transferable_qty: coveredByTransfers,
        procurement_qty: Math.max(0, rec.deficitQty - coveredByTransfers),
        drivers,
        arrival_date: rec.arrivalDate,
        uncovered_days: rec.uncoveredDays,
        bridge_qty: rec.bridgeQty,
        recommended_action: recommendedAction + (rec.bridgeQty ? ` Secure ${rec.bridgeQty} of the procurement units before the transfer arrives on ${rec.arrivalDate}.` : ''),
      });
    }
  }

  const priorityRank = { critical: 0, high: 1, moderate: 2 };
  proposals.sort((a, b) => {
    const pDiff = (priorityRank[a.priority] ?? 3) - (priorityRank[b.priority] ?? 3);
    if (pDiff !== 0) return pDiff;
    if (b.expiry_waste_avoided !== a.expiry_waste_avoided) return b.expiry_waste_avoided - a.expiry_waste_avoided;
    return b.recommended_qty - a.recommended_qty;
  });

  insights.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
    return b.deficit_qty - a.deficit_qty;
  });

  return { summary: summarizePlan(proposals, insights), proposals, insights };
}

export function summarizePlan(proposals, insights) {
  return {
    totalProposals: proposals.length,
    totalUnitsToTransfer: proposals.reduce((s, p) => s + p.recommended_qty, 0),
    shortagesMitigated: new Set(proposals.map((p) => `${p.to_facility}::${p.medicine_id}`)).size,
    expiryWasteAvoided: proposals.reduce((s, p) => s + p.expiry_waste_avoided, 0),
    atRiskItemsCount: insights.length,
    procurementOnlyCount: insights.filter((i) => i.action_type === 'procurement').length,
  };

}
