import { transitDemo } from './transit-demo.js';
import { explainInsight } from './briefing.js';
import express from 'express';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const backtest = JSON.parse(readFileSync(new URL('../../ml_service/backtest.json', import.meta.url), 'utf8'));
import cors from 'cors';
import { config } from './config.js';
import { db, supabase, isSupabaseConfigured, flushLocalDb } from './db.js';
import { runStockMonitor } from './monitor.js';
import { sendAlertEmail } from './brevo.js';

import { authenticate, visible } from './access.js';
import { usableUnits, stockTotals } from './stock.js';
import { computeRedistributionPlan, summarizePlan } from './redistribution.js';
import { todayIso, cutoffIso, isValidIsoDate, parsePagination, mlHeaders, createRateLimiter } from './helpers.js';
import { buildPlanningAndQuality } from './planning-summary.js';

export const app = express();
app.set('trust proxy', 1);
const allowedOrigins = [
  ...config.frontendOrigin.split(',').map((s) => s.trim()).filter(Boolean),
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:3100',
  'http://127.0.0.1:3100',
];
app.use(cors({
  origin: config.frontendOrigin === '*'
    ? true
    : (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
        if (process.env.RENDER && /^https:\/\/medgrid-frontend(?:-[a-z0-9]+)?\.onrender\.com$/i.test(origin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
}));
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});
app.use(express.json({ limit: '256kb' }));

app.get('/health', async (_req, res) => {
  let mlStatus = 'unreachable';
  try {
    const mlRes = await fetch(`${config.mlServiceUrl}/health`, { signal: AbortSignal.timeout(2000) });
    if (mlRes.ok) {
      const mlJson = await mlRes.json();
      mlStatus = mlJson.model_loaded ? 'ready' : 'fallback';
    }
  } catch {
    mlStatus = 'unreachable';
  }
  res.json({
    status: 'ok',
    revision: process.env.RENDER_GIT_COMMIT || null,
    database: isSupabaseConfigured ? 'supabase-postgres' : 'local-seeded-store',
    ml_service: mlStatus,
    brevo_configured: Boolean(config.brevoApiKey && config.brevoAlertRecipient),
  });
});

const allowDemo = process.env.MEDGRID_DEMO !== '0';
app.use('/api', authenticate(supabase, allowDemo));
app.get('/api/me', (req, res) => res.json({ facility_id: req.facility, network_admin: !req.facility }));

// 1. Dashboard Overview Endpoint
app.get('/api/dashboard', async (req, res) => {
  try {
    const facilityFilter = String(req.query.facility_id || req.facility || '');
    const cacheKey = `${req.facility || 'network'}::${facilityFilter}`;
    const cached = dashboardCache.get(cacheKey);
    if (cached && cached.until > Date.now()) {
      return res.json(cached.payload);
    }
    const [medicines, inventory, forecasts, notifications, redist] = await Promise.all([
      db.getMedicines(),
      db.getInventory(),
      db.getForecasts(facilityFilter || undefined, undefined),
      db.getNotifications(),
      loadRedistributionPlan(1),
    ]);

    const medMap = new Map(medicines.map((m) => [m.code, m]));
    const filteredInv = facilityFilter ? inventory.filter((i) => i.facility_id === facilityFilter) : inventory;
    const filteredNotifs = facilityFilter
      ? notifications.filter((n) => n.facility_id === facilityFilter)
      : notifications;

    // Aggregate stock per medicine
    const stockByMed = new Map();
    const stockByPair = new Map();
    let availableStock = 0;
    let expiringSoonCount = 0;
    const today = todayIso();
    const expiryCutoff = cutoffIso(config.expiryWarningDays);

    for (const item of filteredInv) {
      const qty = usableUnits(item, today);
      availableStock += qty;
      stockByMed.set(item.medicine_id, (stockByMed.get(item.medicine_id) || 0) + qty);
      const pairKey = `${item.facility_id}::${item.medicine_id}`;
      stockByPair.set(pairKey, (stockByPair.get(pairKey) || 0) + qty);
      if (item.quantity > 0 && item.expiry_date && item.expiry_date <= expiryCutoff) {
        expiringSoonCount += 1;
      }
    }

    let lowStockCount = 0;
    for (const [pairKey, qty] of stockByPair.entries()) {
      const medCode = pairKey.split('::')[1];
      const limit = Number(medMap.get(medCode)?.min_stock_limit ?? 20);
      if (qty < limit) lowStockCount += 1;
    }

    const predictedShortagePairs = new Set();
    const demandByDate = new Map();
    for (const f of forecasts) {
      if (f.stockout_predicted) {
        predictedShortagePairs.add(`${f.facility_id}::${f.medicine_id}`);
      }
      const prev = demandByDate.get(f.forecast_date) || { date: f.forecast_date, predicted_demand: 0, projected_stock: 0 };
      prev.predicted_demand += Number(f.predicted_demand || 0);
      prev.projected_stock += Number(f.projected_stock || 0);
      demandByDate.set(f.forecast_date, prev);
    }

    const stockByMedicineChart = medicines.slice(0, 12).map((m) => ({
      code: m.code,
      name: m.name,
      stock: stockByMed.get(m.code) || 0,
      min_stock_limit: m.min_stock_limit,
    }));

    const demandVsStockChart = Array.from(demandByDate.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 14)
      .map((d) => ({
        date: d.date,
        predicted_demand: Math.round(d.predicted_demand),
        projected_stock: Math.round(d.projected_stock),
      }));

    const facilities = Array.from(new Set(visible(req, inventory).map((i) => i.facility_id))).sort();

    const { planning, quality } = buildPlanningAndQuality(filteredInv, forecasts, medMap, backtest);
    const scopedProposals = req.facility
      ? redist.proposals.filter((p) => p.from_facility === req.facility || p.to_facility === req.facility)
      : redist.proposals;

    const payload = {
      planning,
      quality,
      redistributionSummary: summarizePlan(scopedProposals, visible(req, redist.insights)),
      redistributionProposals: scopedProposals.slice(0, 5),
      kpis: {
        totalMedicines: medicines.length,
        availableStock,
        lowStockCount,
        predictedShortagesCount: predictedShortagePairs.size,
        expiringSoonCount,
        openAlertsCount: filteredNotifs.filter((n) => n.status === 'open').length,
      },
      facilities,
      stockByMedicineChart,
      demandVsStockChart,
      recentAlerts: filteredNotifs.slice(0, 8),
    };
    if (dashboardCache.size >= 64) dashboardCache.clear();
    dashboardCache.set(cacheKey, { payload, until: Date.now() + 3000 });
    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Inventory CRUD & Search/Filter
app.get('/api/inventory', async (req, res) => {
  try {
    const search = String(req.query.search || '').trim().toLowerCase();
    const facilityFilter = String(req.query.facility_id || req.facility || '');
    const statusFilter = String(req.query.status || 'all');

    const [medicines, inventory] = await Promise.all([db.getMedicines(), db.getInventory()]);
    const medMap = new Map(medicines.map((m) => [m.code, m]));
    const today = todayIso();
    const expiryCutoff = cutoffIso(config.expiryWarningDays);

    const totals = stockTotals(inventory, today);
    let rows = inventory.map((item) => {
      const med = medMap.get(item.medicine_id);
      const minLimit = Number(med?.min_stock_limit ?? 20);
      const isLowStock = totals.get(`${item.facility_id}::${item.medicine_id}`) < minLimit;
      const isExpired = Boolean(item.expiry_date && item.expiry_date < today);
      const isExpiringSoon = Boolean(item.expiry_date && item.expiry_date <= expiryCutoff);
      return {
        ...item,
        medicine_name: med?.name || item.medicine_id,
        category: med?.category || 'General',
        unit: med?.unit || 'units',
        min_stock_limit: minLimit,
        is_low_stock: isLowStock,
        is_expired: isExpired,
        is_expiring_soon: isExpiringSoon,
      };
    });

    if (facilityFilter) {
      rows = rows.filter((r) => r.facility_id === facilityFilter);
    }
    if (search) {
      rows = rows.filter(
        (r) =>
          r.medicine_id.toLowerCase().includes(search) ||
          r.medicine_name.toLowerCase().includes(search) ||
          r.lot_number.toLowerCase().includes(search) ||
          r.category.toLowerCase().includes(search)
      );
    }
    if (statusFilter === 'low_stock') {
      rows = rows.filter((r) => r.is_low_stock);
    } else if (statusFilter === 'expiring_soon') {
      rows = rows.filter((r) => r.is_expiring_soon);
    } else if (statusFilter === 'healthy') {
      rows = rows.filter((r) => !r.is_low_stock && !r.is_expiring_soon);
    }

    const totalCount = rows.length;
    const { limit, offset } = parsePagination(req.query);
    const paged = rows.slice(offset, offset + limit);

    const facilities = Array.from(new Set(visible(req, inventory).map((i) => i.facility_id))).sort();
    res.json({ items: paged, totalCount, limit, offset, medicines, facilities });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

async function monitorCommittedInventory() {
  try {
    return await runStockMonitor();
  } catch (err) {
    console.error('Stock monitor failed after inventory commit:', err.message);
    return { created: [] };
  }
}

function inventoryError(res, err) {
  const status = { P0002: 404, '42501': 403, '23505': 409, '22003': 400, '22P02': 400 };
  res.status(status[err.code] || 500).json({ error: err.message });
}

app.post('/api/inventory', async (req, res) => {
  try {
    const {
      facility_id = req.facility || 'F001',
      medicine_code,
      medicine_name,
      category = 'General',
      unit = 'units',
      min_stock_limit = 20,
      lot_number,
      quantity,
      expiry_date,
    } = req.body || {};

    if (!medicine_code || !medicine_name || !lot_number || quantity == null || !expiry_date) {
      return res.status(400).json({ error: 'medicine_code, medicine_name, lot_number, quantity, and expiry_date are required.' });
    }
    const parsedQty = Number(quantity);
    const parsedMinLimit = Number(min_stock_limit);
    const expiryIso = String(expiry_date).slice(0, 10);
    if (!Number.isSafeInteger(parsedQty) || parsedQty < 0 || parsedQty > 2147483647) {
      return res.status(400).json({ error: 'quantity must be a non-negative integer.' });
    }
    if (!Number.isFinite(parsedMinLimit) || parsedMinLimit < 0 || parsedMinLimit > 2147483647) {
      return res.status(400).json({ error: 'min_stock_limit must be a non-negative number.' });
    }
    if (!isValidIsoDate(expiryIso)) {
      return res.status(400).json({ error: 'expiry_date must be a valid YYYY-MM-DD date.' });
    }

    const created = await db.mutateInventory('create', null, req.facility, {
      facility_id: String(facility_id).trim(), medicine_id: String(medicine_code).trim().toUpperCase(),
      lot_number: String(lot_number).trim(), quantity: parsedQty, expiry_date: expiryIso,
    }, req.facility ? null : {
      name: String(medicine_name).trim(), category: String(category).trim(), unit: String(unit).trim(),
      min_stock_limit: Math.trunc(parsedMinLimit),
    });

    invalidateCaches();
    forecastsDirty = true;
    const monitorResult = await monitorCommittedInventory();
    res.status(201).json({ item: created, newAlerts: visible(req, monitorResult.created) });
  } catch (err) {
    inventoryError(res, err);
  }
});

app.put('/api/inventory/:id', async (req, res) => {
  try {
    const { medicine_name, category, min_stock_limit, quantity, expiry_date, lot_number } = req.body || {};
    if (quantity !== undefined) {
      const parsedQty = Number(quantity);
      if (!Number.isSafeInteger(parsedQty) || parsedQty < 0 || parsedQty > 2147483647) {
        return res.status(400).json({ error: 'quantity must be a non-negative integer.' });
      }
    }
    if (min_stock_limit !== undefined) {
      const parsedLimit = Number(min_stock_limit);
      if (!Number.isFinite(parsedLimit) || parsedLimit < 0 || parsedLimit > 2147483647) {
        return res.status(400).json({ error: 'min_stock_limit must be a non-negative number.' });
      }
    }
    if (expiry_date !== undefined && !isValidIsoDate(String(expiry_date).slice(0, 10))) {
      return res.status(400).json({ error: 'expiry_date must be a valid YYYY-MM-DD date.' });
    }

    const patch = {};
    if (quantity !== undefined) patch.quantity = Number(quantity);
    if (expiry_date) patch.expiry_date = String(expiry_date).slice(0, 10);
    if (lot_number) patch.lot_number = String(lot_number).trim();
    const catalog = {};
    if (medicine_name != null) catalog.name = medicine_name;
    if (category != null) catalog.category = category;
    if (min_stock_limit !== undefined) catalog.min_stock_limit = Math.trunc(Number(min_stock_limit));
    const updated = await db.mutateInventory('edit', req.params.id, req.facility, patch,
      !req.facility && Object.keys(catalog).length ? catalog : null);

    invalidateCaches();
    forecastsDirty = true;
    const monitorResult = await monitorCommittedInventory();
    res.json({ item: updated, newAlerts: visible(req, monitorResult.created) });
  } catch (err) {
    inventoryError(res, err);
  }
});

app.post('/api/inventory/:id/adjust', async (req, res) => {
  try {
    const { type, quantity, reason = '' } = req.body || {};
    const delta = Number(quantity);
    if (!['receipt', 'issue'].includes(type) || !Number.isSafeInteger(delta) || delta <= 0 || delta > 2147483647) {
      return res.status(400).json({ error: 'Valid type (receipt|issue) and positive integer quantity within the database range are required.' });
    }

    const updated = await db.mutateInventory('adjust', req.params.id, req.facility, {
      type, quantity: delta, reason: reason || (type === 'receipt' ? 'Stock receipt' : 'Dispensed / issued'),
    });

    invalidateCaches();
    forecastsDirty = true;
    const monitorResult = await monitorCommittedInventory();
    res.json({ item: updated, newAlerts: visible(req, monitorResult.created) });
  } catch (err) {
    inventoryError(res, err);
  }
});

app.delete('/api/inventory/:id', async (req, res) => {
  try {
    const item = await db.getInventoryById(req.params.id);
    if (!item || (req.facility && item.facility_id !== req.facility)) return res.sendStatus(404);
    await db.deleteInventory(req.params.id);
    invalidateCaches();
    forecastsDirty = true;
    const monitorResult = await runStockMonitor();
    res.json({ deleted: true, newAlerts: visible(req, monitorResult.created) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. ML Demand Forecasting (Python Inference Service)
app.get('/api/forecasting', async (req, res) => {
  try {
    const facilityId = String(req.query.facility_id || req.facility || 'F001');
    const medicineId = String(req.query.medicine_id || 'M001');
    const rawHorizon = Number(req.query.horizon ?? 14);
    const horizon = Number.isFinite(rawHorizon) ? Math.min(90, Math.max(1, Math.trunc(rawHorizon))) : 14;

    const [medicines, inventory, allForecasts, history] = await Promise.all([
      db.getMedicines(),
      db.getInventory(),
      db.getForecasts(req.facility || undefined, undefined),
      db.getTransactions(facilityId, medicineId, 30),
    ]);
    const forecasts = allForecasts.filter((f) => f.facility_id === facilityId && f.medicine_id === medicineId);

    const medMap = new Map(medicines.map((m) => [m.code, m]));
    const scopedInv = visible(req, inventory);
    const { planning, quality } = buildPlanningAndQuality(scopedInv, allForecasts, medMap, backtest);

    const today = todayIso();
    const currentStock = inventory
      .filter((i) => i.facility_id === facilityId && i.medicine_id === medicineId)
      .reduce((sum, i) => sum + usableUnits(i, today), 0);

    const sliced = forecasts.slice(0, horizon);
    const firstShortage = sliced.find((f) => f.stockout_predicted)?.forecast_date || null;
    const facilities = Array.from(new Set(scopedInv.map((i) => i.facility_id))).sort();

    res.json({
      facility_id: facilityId,
      medicine_id: medicineId,
      horizon,
      current_stock: currentStock,
      model_version: sliced[0]?.model_version || 'lightgbm-colab-v2',
      as_of_date: sliced[0]?.as_of_date || today,
      first_shortage_on: firstShortage,
      predictions: sliced,
      history,
      medicines,
      facilities,
      planning,
      quality,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/forecasting/run', async (req, res) => {
  try {
    const { facility_id = req.facility || 'F001', medicine_id = 'M001', horizon = 14 } = req.body || {};
    const parsedHorizon = Number(horizon);
    if (!facility_id || !medicine_id || !Number.isInteger(parsedHorizon) || parsedHorizon < 1 || parsedHorizon > 90) {
      return res.status(400).json({ error: 'Valid facility_id, medicine_id, and integer horizon (1..90) are required.' });
    }
    const [inventory, history] = await Promise.all([
      db.getInventory(),
      db.getTransactions(facility_id, medicine_id, 45),
    ]);

    const today = todayIso();
    const currentStock = inventory
      .filter((i) => i.facility_id === facility_id && i.medicine_id === medicine_id)
      .reduce((sum, i) => sum + usableUnits(i, today), 0);

    const mlHistory =
      history.length > 0
        ? history.map((h) => ({
            date: h.transaction_date,
            requested_qty: Number(h.requested_qty ?? h.quantity ?? 0),
            closing_stock: Number(h.closing_stock ?? currentStock),
          }))
        : [{ date: today, requested_qty: 5, closing_stock: currentStock }];

    const mlResponse = await fetch(`${config.mlServiceUrl}/predict`, {
      method: 'POST',
      headers: mlHeaders(config.mlServiceSecret),
      body: JSON.stringify({
        facility_id,
        medicine_id,
        horizon: parsedHorizon,
        current_stock: currentStock,
        history: mlHistory,
      }),
    });

    if (!mlResponse.ok) {
      const errBody = await mlResponse.text();
      return res.status(502).json({ error: `ML inference service error: ${errBody}` });
    }

    const mlResult = await mlResponse.json();
    if (mlResult.predictions?.length !== parsedHorizon || new Set(mlResult.predictions.map(p=>p.forecast_date)).size !== parsedHorizon) throw new Error("Incomplete forecast series");
    const rowsToSave = mlResult.predictions.map((p) => ({
      facility_id,
      medicine_id,
      as_of_date: mlResult.as_of_date,
      forecast_date: p.forecast_date,
      predicted_demand: p.predicted_demand,
      projected_stock: p.projected_stock,
      projected_unmet_demand: p.projected_unmet_demand,
      stockout_predicted: p.stockout_predicted,
      model_version: mlResult.model_version,
    }));

    await db.replaceForecasts(facility_id, medicine_id, rowsToSave);
    invalidateCaches();
    const monitorResult = await runStockMonitor();

    res.json({
      ...mlResult,
      current_stock: currentStock,
      newAlerts: visible(req, monitorResult.created),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Alerts & Notifications
app.get('/api/alerts', async (req, res) => {
  try {
    const status = String(req.query.status || 'all');
    const alertType = String(req.query.alert_type || 'all');
    const all = visible(req, await db.getNotifications());

    const filtered = all.filter((n) => {
      if (status !== 'all' && n.status !== status) return false;
      if (alertType !== 'all' && n.alert_type !== alertType) return false;
      return true;
    });

    const { limit, offset } = parsePagination(req.query);
    const paged = filtered.slice(offset, offset + limit);

    res.json({
      items: paged,
      openCount: all.filter((n) => n.status === 'open').length,
      totalCount: filtered.length,
      limit,
      offset,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/alerts/:id/acknowledge', async (req, res) => {
  try {
    const notif = visible(req, await db.getNotifications()).find((n) => n.id === req.params.id);
    if (!notif) return res.sendStatus(404);
    if (notif.status === 'resolved') {
      return res.status(409).json({ error: 'Resolved alerts cannot be acknowledged.' });
    }
    const updated = await db.updateNotification(req.params.id, {
      status: 'acknowledged',
      acknowledged_at: notif.acknowledged_at || new Date().toISOString(),
    });
    invalidateCaches(true);
    res.json({ item: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/alerts/check', async (req, res) => {
  try {
    const result = await runStockMonitor();
    invalidateCaches(true);
    result.created = visible(req, result.created);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const checkEmailRateLimit = createRateLimiter(15, 60000, 'Too many email requests. Please wait a minute.');
const checkExplainRateLimit = createRateLimiter(
  Number(process.env.EXPLAIN_RATE_LIMIT || 30),
  60000,
  'Too many explanation requests. Please wait a minute.'
);

app.post('/api/alerts/:id/send-email', async (req, res) => {
  if (!checkEmailRateLimit(req, res)) return;
  try {
    const all = visible(req, await db.getNotifications());
    const notif = all.find((n) => n.id === req.params.id);
    if (!notif) return res.status(404).json({ error: 'Alert not found.' });

    const recipient = String(req.body?.recipient || config.brevoAlertRecipient || '').trim();
    if (!recipient) {
      return res.status(400).json({ error: 'Please enter a recipient email address.' });
    }

    const mailResult = await sendAlertEmail(notif, recipient, req.body?.subject, req.body?.message);
    const updated = await db.updateNotification(notif.id, {
      email_sent: mailResult.sent,
      email_status: mailResult.status,
      email_provider_id: mailResult.providerId,
    });

    res.json({ item: updated, mailResult });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/alerts/deliver', async (req, res) => {
  if (!checkEmailRateLimit(req, res)) return;
  try {
    const openAlerts = visible(req, await db.getNotifications()).filter((n) => n.status === 'open');
    const pending = openAlerts.filter((n) => !n.email_sent);
    const scope = req.facility || 'Network';
    const recipient = String(req.body?.recipient || config.brevoAlertRecipient || '').trim();
    if (!recipient) {
      return res.status(400).json({ error: 'No recipient email configured (BREVO_ALERT_RECIPIENT).' });
    }

    const sorted = [...(pending.length ? pending : openAlerts)].sort((a, b) =>
      (a.severity === 'critical' ? 0 : 1) - (b.severity === 'critical' ? 0 : 1)
    );
    const criticalCount = openAlerts.filter((n) => n.severity === 'critical').length;
    const preview = sorted
      .slice(0, 10)
      .map((n, i) => `${i + 1}. [${String(n.severity || 'warning').toUpperCase()}] ${n.facility_id} · ${n.medicine_id}: ${n.message}`)
      .join('\n');
    const summaryText = openAlerts.length
      ? `Live Alert Delivery (${scope})\n• Open alerts: ${openAlerts.length} (${criticalCount} critical, ${pending.length} pending email)\n\nTop priority items:\n${preview}${sorted.length > 10 ? `\n…and ${sorted.length - 10} more open alerts in MedGrid.` : ''}`
      : `Live Alert Delivery (${scope})\n• Open alerts: 0\n\nAll monitored facilities are currently within healthy thresholds.`;

    const mailResult = await sendAlertEmail(
      {
        alert_type: sorted[0]?.alert_type || 'low_stock',
        severity: criticalCount > 0 ? 'critical' : openAlerts.length > 0 ? 'warning' : 'info',
        facility_id: scope,
        medicine_id: `${openAlerts.length} Open`,
        message: summaryText,
      },
      recipient,
      `[MedGrid · LIVE] ${scope} Alert Digest (${openAlerts.length} Open)`,
      summaryText
    );

    if (mailResult.sent && pending.length) {
      await Promise.all(
        pending.map((n) =>
          db.updateNotification(n.id, {
            email_sent: true,
            email_status: mailResult.status,
            email_provider_id: mailResult.providerId,
          })
        )
      );
      invalidateCaches(true);
    }

    res.json({
      mailResult,
      openCount: openAlerts.length,
      deliveredCount: mailResult.sent ? pending.length : 0,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/email/send', async (req, res) => {
  if (req.facility) return res.sendStatus(403);
  if (!checkEmailRateLimit(req, res)) return;
  try {
    const { recipient, subject, message } = req.body || {};
    if (!recipient || !subject || !message) {
      return res.status(400).json({ error: 'Recipient, subject, and message are required.' });
    }
    const mailResult = await sendAlertEmail(
      { alert_type: 'low_stock', severity: 'info', facility_id: 'Network', medicine_id: 'Summary', message },
      String(recipient).trim(),
      String(subject).trim(),
      String(message).trim()
    );
    res.json({ mailResult });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

let mlBgRunning = false;
let forecastsDirty = true;
async function runBackgroundForecastCycle() {
  if (mlBgRunning || !forecastsDirty) return;
  mlBgRunning = true;
  try {
    const [inventory, allTx] = await Promise.all([
      db.getInventory(),
      db.getAllRecentTransactions(45),
    ]);
    const today = todayIso();
    const pairs = stockTotals(inventory, today);

    const txByPair = new Map();
    for (const t of allTx) {
      const k = `${t.facility_id}::${t.medicine_id}`;
      if (!txByPair.has(k)) txByPair.set(k, []);
      txByPair.get(k).push(t);
    }

    const batchItems = [];
    for (const [key, currentStock] of pairs.entries()) {
      const [facility_id, medicine_id] = key.split('::');
      const history = (txByPair.get(key) || []).slice(-45);
      const mlHistory =
        history.length > 0
          ? history.map((h) => ({
              date: h.transaction_date,
              requested_qty: Number(h.requested_qty ?? h.quantity ?? 0),
              closing_stock: Number(h.closing_stock ?? currentStock),
            }))
          : [{ date: today, requested_qty: 5, closing_stock: currentStock }];

      batchItems.push({ facility_id, medicine_id, horizon: 14, current_stock: currentStock, history: mlHistory });
    }

    if (batchItems.length > 0) {
      const mlRes = await fetch(`${config.mlServiceUrl}/predict-batch`, {
        method: 'POST',
        headers: mlHeaders(config.mlServiceSecret),
        body: JSON.stringify({ items: batchItems }),
        signal: AbortSignal.timeout(15000),
      });
      if (!mlRes.ok) throw new Error(`Prediction service returned HTTP ${mlRes.status}`);
      const { results } = await mlRes.json();
      const expected = new Map(batchItems.map(item => [`${item.facility_id}::${item.medicine_id}`, item.horizon]));
      for (const r of results || []) {
        const key = `${r.facility_id}::${r.medicine_id}`;
        if (!expected.has(key) || r.predictions?.length !== expected.get(key) ||
            new Set(r.predictions.map(p=>p.forecast_date)).size !== r.predictions.length)
          throw new Error('Incomplete batch prediction');
        expected.delete(key);
      }
      if (expected.size) throw new Error('Missing forecast series');
      const allRows = [];
      for (const r of results || []) {
        for (const p of r.predictions || []) {
          allRows.push({
            facility_id: r.facility_id,
            medicine_id: r.medicine_id,
            as_of_date: r.as_of_date,
            forecast_date: p.forecast_date,
            predicted_demand: p.predicted_demand,
            projected_stock: p.projected_stock,
            projected_unmet_demand: p.projected_unmet_demand,
            stockout_predicted: p.stockout_predicted,
            model_version: r.model_version,
          });
        }
      }
      await db.replaceAllForecasts(allRows);
    }
    invalidateCaches();
    forecastsDirty = false;
    await runStockMonitor();
  } catch (err) {
    console.error('Background forecast cycle failed:', err.message);
  } finally {
    mlBgRunning = false;
  }
}

// 5. Smart Resource Redistribution & AI Decision Intelligence
let planCache = new Map();
let dashboardCache = new Map();
function invalidateCaches(onlyDashboard = false) {
  dashboardCache = new Map();
  if (!onlyDashboard) planCache = new Map();
}
async function loadRedistributionPlan(transitDays) {
  const cache = planCache;
  const cached = cache.get(transitDays);
  if (cached && cached.until > Date.now()) return cached.plan;
  const [medicines, inventory, forecasts, transactions] = await Promise.all([
    db.getMedicines(),
    db.getInventory(),
    db.getForecasts(),
    db.getAllRecentTransactions(30),
  ]);

  const plan = computeRedistributionPlan({
    medicines,
    inventory,
    forecasts,
    transactions,
    todayIso: todayIso(),
    expiryWarningDays: config.expiryWarningDays,
    transitDays,
  });
  plan.facilities = [...new Set(inventory.map(row => row.facility_id))].sort();
  cache.set(transitDays, { plan, until: Date.now() + 3000 });
  return plan;
}

app.post('/api/redistribution/explain', async (req, res) => {
  if (!checkExplainRateLimit(req, res)) return;
  try {
    const days = Number(req.body?.transit_days ?? 1);
    if (!Number.isInteger(days) || days < 0 || days > 14) return res.status(400).json({ error: 'Invalid transit time.' });
    const plan = await loadRedistributionPlan(days);
    const insight = visible(req, plan.insights).find(item => item.id === req.body?.id);
    if (!insight) return res.status(404).json({ error: 'Planning insight no longer available.' });
    res.json(await explainInsight(insight));
  } catch (err) {
    console.error('Gemini explanation failed:', err?.message || err);
    res.status(503).json({ error: 'Gemini explanation unavailable. See the planner recommendation.' });
  }
});

app.get('/api/redistribution', async (req, res) => {
  try {
    const transitDays = Number(req.query.transit_days ?? 1);
    if (!Number.isInteger(transitDays) || transitDays < 0 || transitDays > 14) return res.status(400).json({ error: 'Invalid transit time.' });
    const plan = await loadRedistributionPlan(transitDays);
    const proposals = req.facility
      ? plan.proposals.filter((p) => p.from_facility === req.facility || p.to_facility === req.facility)
      : plan.proposals;
    const insights = req.facility
      ? plan.insights.filter((i) => i.facility_id === req.facility)
      : plan.insights;
    const facilities = req.facility ? [req.facility] : plan.facilities;

    res.json({
      summary: summarizePlan(proposals, insights),
      proposals,
      insights,
      facilities,
      transit_days: transitDays,
      transitDemo,
      forecastTiming: backtest.horizons[14],
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/redistribution/execute', async (req, res) => {
  try {
    const { from_facility, to_facility, medicine_id, lot_number, quantity } = req.body || {};
    const qty = Number(quantity);
    if (!from_facility || !to_facility || !medicine_id || !lot_number || !Number.isSafeInteger(qty) || qty <= 0) {
      return res.status(400).json({ error: 'from_facility, to_facility, medicine_id, lot_number, and positive quantity are required.' });
    }
    if (from_facility === to_facility) {
      return res.status(400).json({ error: 'Source and destination facilities must differ.' });
    }
    if (req.facility && req.facility !== from_facility) {
      return res.status(403).json({ error: 'Only network administrators or the source facility can dispatch transfers.' });
    }

    await db.transferLot({ source: from_facility, destination: to_facility, medicine: medicine_id, lot: lot_number, units: qty });

    invalidateCaches();
    forecastsDirty = true;
    const monitorResult = await runStockMonitor().catch(() => ({ created: [] }));
    res.json({
      executed: true,
      transfer: { from_facility, to_facility, medicine_id, lot_number, quantity: qty },
      newAlerts: visible(req, monitorResult.created),
    });
  } catch (err) {
    res.status(err.code === 'P0001' ? 409 : 500).json({ error: err.message });
  }
});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const httpServer = app.listen(config.port, () => {
    console.log(`MedGrid Express API listening on http://localhost:${config.port}`);
    console.log(`Database mode: ${isSupabaseConfigured ? 'Supabase PostgreSQL' : 'Local seeded store (consumption.csv)'}`);
    // Initial stock check & continuous background ML + monitoring loops
    void runStockMonitor().catch((err) => console.error('Stock monitor failed:', err.message));
    setTimeout(() => void runBackgroundForecastCycle(), 4000);
    setInterval(() => {
      void runStockMonitor().catch((err) => console.error('Stock monitor failed:', err.message));
    }, config.monitorIntervalMs);
    setInterval(() => {
      void runBackgroundForecastCycle();
    }, 120000);
  });

  const shutdown = () => {
    flushLocalDb();
    httpServer.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
