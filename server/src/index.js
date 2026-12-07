import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { db, isSupabaseConfigured } from './db.js';
import { runStockMonitor } from './monitor.js';
import { sendAlertEmail } from './brevo.js';

const app = express();
app.use(cors({
  origin: config.frontendOrigin === '*'
    ? true
    : [
        config.frontendOrigin,
        'http://localhost:3000',
        'http://127.0.0.1:3000',
        'http://localhost:3100',
        'http://127.0.0.1:3100',
      ],
}));
app.use(express.json());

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
    database: isSupabaseConfigured ? 'supabase-postgres' : 'local-seeded-store',
    ml_service: mlStatus,
    brevo_configured: Boolean(config.brevoApiKey && config.brevoAlertRecipient),
  });
});

// 1. Dashboard Overview Endpoint
app.get('/api/dashboard', async (req, res) => {
  try {
    const facilityFilter = String(req.query.facility_id || '');
    const [medicines, inventory, forecasts, notifications] = await Promise.all([
      db.getMedicines(),
      db.getInventory(),
      db.getForecasts(facilityFilter || undefined, undefined),
      db.getNotifications(),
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
    const expiryCutoff = new Date(Date.now() + config.expiryWarningDays * 86400000).toISOString().slice(0, 10);

    for (const item of filteredInv) {
      const qty = Number(item.quantity || 0);
      availableStock += qty;
      stockByMed.set(item.medicine_id, (stockByMed.get(item.medicine_id) || 0) + qty);
      const pairKey = `${item.facility_id}::${item.medicine_id}`;
      stockByPair.set(pairKey, (stockByPair.get(pairKey) || 0) + qty);
      if (qty > 0 && item.expiry_date && item.expiry_date <= expiryCutoff) {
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

    const facilities = Array.from(new Set(inventory.map((i) => i.facility_id))).sort();

    res.json({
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
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Inventory CRUD & Search/Filter
app.get('/api/inventory', async (req, res) => {
  try {
    const search = String(req.query.search || '').trim().toLowerCase();
    const facilityFilter = String(req.query.facility_id || '');
    const statusFilter = String(req.query.status || 'all');

    const [medicines, inventory] = await Promise.all([db.getMedicines(), db.getInventory()]);
    const medMap = new Map(medicines.map((m) => [m.code, m]));
    const todayIso = new Date().toISOString().slice(0, 10);
    const expiryCutoff = new Date(Date.now() + config.expiryWarningDays * 86400000).toISOString().slice(0, 10);

    let rows = inventory.map((item) => {
      const med = medMap.get(item.medicine_id);
      const minLimit = Number(med?.min_stock_limit ?? 20);
      const qty = Number(item.quantity || 0);
      const isLowStock = qty < minLimit;
      const isExpired = Boolean(item.expiry_date && item.expiry_date < todayIso);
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
    const limit = Math.min(200, Math.max(1, Number(req.query.limit || 50)));
    const offset = Math.max(0, Number(req.query.offset || 0));
    const paged = rows.slice(offset, offset + limit);

    const facilities = Array.from(new Set(inventory.map((i) => i.facility_id))).sort();
    res.json({ items: paged, totalCount, limit, offset, medicines, facilities });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/inventory', async (req, res) => {
  try {
    const {
      facility_id = 'F001',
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

    await db.upsertMedicine({
      code: String(medicine_code).trim().toUpperCase(),
      name: String(medicine_name).trim(),
      category: String(category).trim(),
      unit: String(unit).trim(),
      min_stock_limit: Number(min_stock_limit),
    });

    const created = await db.insertInventory({
      facility_id: String(facility_id).trim(),
      medicine_id: String(medicine_code).trim().toUpperCase(),
      lot_number: String(lot_number).trim(),
      quantity: Math.max(0, Number(quantity)),
      expiry_date: String(expiry_date).slice(0, 10),
    });

    await db.insertTransaction({
      facility_id: created.facility_id,
      medicine_id: created.medicine_id,
      inventory_id: created.id,
      type: 'receipt',
      quantity: created.quantity,
      requested_qty: 0,
      dispensed_qty: 0,
      closing_stock: created.quantity,
      reason: 'Initial batch created',
    });

    const monitorResult = await runStockMonitor();
    res.status(201).json({ item: created, newAlerts: monitorResult.created });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/inventory/:id', async (req, res) => {
  try {
    const existing = await db.getInventoryById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Inventory batch not found.' });

    const { medicine_name, category, min_stock_limit, quantity, expiry_date, lot_number } = req.body || {};

    if (medicine_name !== undefined || min_stock_limit !== undefined || category !== undefined) {
      const meds = await db.getMedicines();
      const med = meds.find((m) => m.code === existing.medicine_id);
      await db.upsertMedicine({
        code: existing.medicine_id,
        name: medicine_name ?? med?.name ?? existing.medicine_id,
        category: category ?? med?.category ?? 'General',
        unit: med?.unit ?? 'units',
        min_stock_limit: min_stock_limit !== undefined ? Number(min_stock_limit) : med?.min_stock_limit ?? 20,
      });
    }

    const nextQty = quantity !== undefined ? Math.max(0, Number(quantity)) : existing.quantity;
    const updated = await db.updateInventory(req.params.id, {
      quantity: nextQty,
      expiry_date: expiry_date ? String(expiry_date).slice(0, 10) : existing.expiry_date,
      lot_number: lot_number ? String(lot_number).trim() : existing.lot_number,
    });

    if (nextQty !== existing.quantity) {
      await db.insertTransaction({
        facility_id: updated.facility_id,
        medicine_id: updated.medicine_id,
        inventory_id: updated.id,
        type: 'adjustment',
        quantity: Math.abs(nextQty - existing.quantity),
        requested_qty: nextQty < existing.quantity ? existing.quantity - nextQty : 0,
        dispensed_qty: nextQty < existing.quantity ? existing.quantity - nextQty : 0,
        closing_stock: nextQty,
        reason: 'Manual inventory edit',
      });
    }

    const monitorResult = await runStockMonitor();
    res.json({ item: updated, newAlerts: monitorResult.created });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/inventory/:id/adjust', async (req, res) => {
  try {
    const existing = await db.getInventoryById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Inventory batch not found.' });

    const { type, quantity, reason = '' } = req.body || {};
    const delta = Number(quantity);
    if (!['receipt', 'issue'].includes(type) || !Number.isFinite(delta) || delta <= 0) {
      return res.status(400).json({ error: 'Valid type (receipt|issue) and positive quantity are required.' });
    }

    const nextQty = type === 'receipt' ? existing.quantity + delta : Math.max(0, existing.quantity - delta);
    const updated = await db.updateInventory(req.params.id, { quantity: nextQty });

    await db.insertTransaction({
      facility_id: updated.facility_id,
      medicine_id: updated.medicine_id,
      inventory_id: updated.id,
      type,
      quantity: delta,
      requested_qty: type === 'issue' ? delta : 0,
      dispensed_qty: type === 'issue' ? Math.min(existing.quantity, delta) : 0,
      closing_stock: nextQty,
      reason: reason || (type === 'receipt' ? 'Stock receipt' : 'Dispensed / issued'),
    });

    const monitorResult = await runStockMonitor();
    res.json({ item: updated, newAlerts: monitorResult.created });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/inventory/:id', async (req, res) => {
  try {
    await db.deleteInventory(req.params.id);
    const monitorResult = await runStockMonitor();
    res.json({ deleted: true, newAlerts: monitorResult.created });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. ML Demand Forecasting (Python Inference Service)
app.get('/api/forecasting', async (req, res) => {
  try {
    const facilityId = String(req.query.facility_id || 'F001');
    const medicineId = String(req.query.medicine_id || 'M001');
    const horizon = Math.min(90, Math.max(1, Number(req.query.horizon || 14)));

    const [medicines, inventory, forecasts, history] = await Promise.all([
      db.getMedicines(),
      db.getInventory(),
      db.getForecasts(facilityId, medicineId),
      db.getTransactions(facilityId, medicineId, 30),
    ]);

    const currentStock = inventory
      .filter((i) => i.facility_id === facilityId && i.medicine_id === medicineId)
      .reduce((sum, i) => sum + Number(i.quantity || 0), 0);

    const sliced = forecasts.slice(0, horizon);
    const firstShortage = sliced.find((f) => f.stockout_predicted)?.forecast_date || null;
    const facilities = Array.from(new Set(inventory.map((i) => i.facility_id))).sort();

    res.json({
      facility_id: facilityId,
      medicine_id: medicineId,
      horizon,
      current_stock: currentStock,
      model_version: sliced[0]?.model_version || 'lightgbm-colab-v1',
      as_of_date: sliced[0]?.as_of_date || new Date().toISOString().slice(0, 10),
      first_shortage_on: firstShortage,
      predictions: sliced,
      history,
      medicines,
      facilities,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/forecasting/run', async (req, res) => {
  try {
    const { facility_id = 'F001', medicine_id = 'M001', horizon = 14 } = req.body || {};
    const [inventory, history] = await Promise.all([
      db.getInventory(),
      db.getTransactions(facility_id, medicine_id, 45),
    ]);

    const currentStock = inventory
      .filter((i) => i.facility_id === facility_id && i.medicine_id === medicine_id)
      .reduce((sum, i) => sum + Number(i.quantity || 0), 0);

    const mlHistory =
      history.length > 0
        ? history.map((h) => ({
            date: h.transaction_date,
            requested_qty: Number(h.requested_qty || h.quantity || 5),
            closing_stock: Number(h.closing_stock ?? currentStock),
          }))
        : [{ date: new Date().toISOString().slice(0, 10), requested_qty: 5, closing_stock: currentStock }];

    const mlResponse = await fetch(`${config.mlServiceUrl}/predict`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        facility_id,
        medicine_id,
        horizon: Number(horizon),
        current_stock: currentStock,
        history: mlHistory,
      }),
    });

    if (!mlResponse.ok) {
      const errBody = await mlResponse.text();
      return res.status(502).json({ error: `ML inference service error: ${errBody}` });
    }

    const mlResult = await mlResponse.json();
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
    const monitorResult = await runStockMonitor();

    res.json({
      ...mlResult,
      current_stock: currentStock,
      newAlerts: monitorResult.created,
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
    const all = await db.getNotifications();

    const filtered = all.filter((n) => {
      if (status !== 'all' && n.status !== status) return false;
      if (alertType !== 'all' && n.alert_type !== alertType) return false;
      return true;
    });

    const limit = Math.min(200, Math.max(1, Number(req.query.limit || 50)));
    const offset = Math.max(0, Number(req.query.offset || 0));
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
    const updated = await db.updateNotification(req.params.id, {
      status: 'acknowledged',
      acknowledged_at: new Date().toISOString(),
    });
    res.json({ item: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/alerts/check', async (_req, res) => {
  try {
    const result = await runStockMonitor();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const emailHits = new Map();
function checkEmailRateLimit(req, res) {
  const ip = req.ip || 'local';
  const now = Date.now();
  const recent = (emailHits.get(ip) || []).filter((t) => now - t < 60000);
  if (recent.length >= 15) {
    res.status(429).json({ error: 'Too many email requests. Please wait a minute.' });
    return false;
  }
  recent.push(now);
  emailHits.set(ip, recent);
  return true;
}

app.post('/api/alerts/:id/send-email', async (req, res) => {
  if (!checkEmailRateLimit(req, res)) return;
  try {
    const all = await db.getNotifications();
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

app.post('/api/email/send', async (req, res) => {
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
async function runBackgroundForecastCycle() {
  if (mlBgRunning) return;
  mlBgRunning = true;
  try {
    const [inventory, allTx] = await Promise.all([
      db.getInventory(),
      db.getAllRecentTransactions(45),
    ]);
    const pairs = new Map();
    for (const item of inventory) {
      const k = `${item.facility_id}::${item.medicine_id}`;
      pairs.set(k, (pairs.get(k) || 0) + Number(item.quantity || 0));
    }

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
              requested_qty: Number(h.requested_qty || h.quantity || 5),
              closing_stock: Number(h.closing_stock ?? currentStock),
            }))
          : [{ date: new Date().toISOString().slice(0, 10), requested_qty: 5, closing_stock: currentStock }];

      batchItems.push({ facility_id, medicine_id, horizon: 14, current_stock: currentStock, history: mlHistory });
    }

    if (batchItems.length > 0) {
      const mlRes = await fetch(`${config.mlServiceUrl}/predict-batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: batchItems }),
        signal: AbortSignal.timeout(15000),
      });
      if (mlRes.ok) {
        const { results } = await mlRes.json();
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
    }
    await runStockMonitor();
  } catch {
    // ML service may still be booting
  } finally {
    mlBgRunning = false;
  }
}

app.listen(config.port, () => {
  console.log(`MedGrid Express API listening on http://localhost:${config.port}`);
  console.log(`Database mode: ${isSupabaseConfigured ? 'Supabase PostgreSQL' : 'Local seeded store (consumption.csv)'}`);
  // Initial stock check & continuous background ML + monitoring loops
  void runStockMonitor();
  setTimeout(() => void runBackgroundForecastCycle(), 4000);
  setInterval(() => {
    void runStockMonitor();
  }, config.monitorIntervalMs);
  setInterval(() => {
    void runBackgroundForecastCycle();
  }, 120000);
});
