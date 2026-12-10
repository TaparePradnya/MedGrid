import { config } from './config.js';
import { db } from './db.js';
import { sendAlertEmail } from './brevo.js';

import { stockTotals } from './stock.js';

let isRunning = false;

async function triggerAlert(payload) {
  const { created, notification } = await db.createNotificationIfNew({
    ...payload,
    status: 'open',
    email_sent: false,
    email_status: 'pending',
    email_provider_id: null,
  });

  if (!created || !notification) {
    return null;
  }

  // Dispatch Brevo email asynchronously so inventory mutations return immediately
  void sendAlertEmail(notification)
    .then((mailResult) =>
      db.updateNotification(notification.id, {
        email_sent: mailResult.sent,
        email_status: mailResult.status,
        email_provider_id: mailResult.providerId,
      })
    )
    .catch((err) => console.error('Async email dispatch error:', err.message));

  return notification;
}

export async function runStockMonitor() {
  if (isRunning) return { skipped: true, created: [] };
  isRunning = true;
  const createdAlerts = [];

  try {
    const [medicines, inventory, forecasts] = await Promise.all([
      db.getMedicines(),
      db.getInventory(),
      db.getForecasts(),
    ]);

    const medMap = new Map(medicines.map((m) => [m.code, m]));

    // 1. Aggregate stock per (facility_id, medicine_id) and check min_stock_limit
    const today = new Date();
    const todayIso = today.toISOString().slice(0, 10);
    const stockByPair = stockTotals(inventory, todayIso);
    const expiryCutoff = new Date(today.getTime() + config.expiryWarningDays * 86400000)
      .toISOString()
      .slice(0, 10);

    const alertPromises = [];

    for (const item of inventory) {
      // 2. Check upcoming expiry dates
      if (Number(item.quantity) > 0 && item.expiry_date && item.expiry_date <= expiryCutoff) {
        const med = medMap.get(item.medicine_id);
        const dedupeKey = `expiring_soon:${item.facility_id}:${item.medicine_id}:${item.lot_number}`;
        const isExpired = item.expiry_date < todayIso;
        alertPromises.push(
          triggerAlert({
            facility_id: item.facility_id,
            medicine_id: item.medicine_id,
            alert_type: 'expiring_soon',
            severity: isExpired ? 'critical' : 'warning',
            title: isExpired
              ? `Expired Batch: ${med?.name || item.medicine_id}`
              : `Expiring Soon: ${med?.name || item.medicine_id}`,
            message: `Lot ${item.lot_number} at ${item.facility_id} (${item.quantity} units) ${
              isExpired ? 'expired on' : 'expires on'
            } ${item.expiry_date}.`,
            dedupe_key: dedupeKey,
          })
        );
      }
    }

    const healthyKeys = [];
    for (const [key, totalStock] of stockByPair.entries()) {
      const [facilityId, medicineId] = key.split('::');
      const med = medMap.get(medicineId);
      const minLimit = Number(med?.min_stock_limit ?? 20);
      const dedupeKey = `low_stock:${facilityId}:${medicineId}`;

      if (totalStock < minLimit) {
        const deficit = minLimit - totalStock;
        alertPromises.push(
          triggerAlert({
            facility_id: facilityId,
            medicine_id: medicineId,
            alert_type: 'low_stock',
            severity: totalStock <= Math.max(5, Math.floor(minLimit * 0.35)) ? 'critical' : 'warning',
            title: `${med?.name || medicineId} stock is ${totalStock === 0 ? 'depleted' : 'critically low'}!`,
            message: `Only ${totalStock} units remaining at ${facilityId}. Minimum required stock is ${minLimit} units. (${deficit} units below limit)`,
            dedupe_key: dedupeKey,
          })
        );
      } else {
        healthyKeys.push(dedupeKey);
      }
    }

    await db.resolveNotificationsByDedupeKeys(healthyKeys);

    // 3. Check ML-predicted shortages from forecasts table
    const shortageByPair = new Map();
    const allForecastPairs = new Set();
    for (const f of forecasts) {
      const key = `${f.facility_id}::${f.medicine_id}`;
      allForecastPairs.add(key);
      if (f.stockout_predicted) {
        const prev = shortageByPair.get(key);
        if (!prev || f.forecast_date < prev.forecast_date) {
          shortageByPair.set(key, f);
        }
      }
    }

    const healthyForecastKeys = [];
    for (const key of allForecastPairs) {
      if (!shortageByPair.has(key)) {
        const [facilityId, medicineId] = key.split('::');
        healthyForecastKeys.push(`predicted_shortage:${facilityId}:${medicineId}`);
      }
    }
    await db.resolveNotificationsByDedupeKeys(healthyForecastKeys);

    for (const [key, f] of shortageByPair.entries()) {
      const [facilityId, medicineId] = key.split('::');
      const med = medMap.get(medicineId);
      const dedupeKey = `predicted_shortage:${facilityId}:${medicineId}`;
      alertPromises.push(
        triggerAlert({
          facility_id: facilityId,
          medicine_id: medicineId,
          alert_type: 'predicted_shortage',
          severity: 'critical',
          title: `Predicted Shortage: ${med?.name || medicineId}`,
          message: `ML model (${f.model_version}) predicts stockout at ${facilityId} starting ${f.forecast_date} (projected unmet demand: ${Math.round(
            f.projected_unmet_demand
          )} units).`,
          dedupe_key: dedupeKey,
        })
      );
    }

    const settledAlerts = await Promise.all(alertPromises);
    for (const alert of settledAlerts) {
      if (alert) createdAlerts.push(alert);
    }

    return { skipped: false, created: createdAlerts };
  } finally {
    isRunning = false;
  }
}
