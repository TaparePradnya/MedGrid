import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { config } from './config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.MEDGRID_DATA_DIR || path.resolve(__dirname, '../data');
const LOCAL_DB_PATH = path.join(DATA_DIR, 'local_db.json');
const ROOT_DIR = path.resolve(__dirname, '../..');

export const isSupabaseConfigured = Boolean(
  /^https?:\/\//i.test(config.supabaseUrl) && config.supabaseServiceRoleKey
);

export const supabase = isSupabaseConfigured
  ? createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;

const MEDICINE_NAMES = {
  M001: ['Paracetamol 500mg', 'Analgesic'],
  M002: ['Amoxicillin 500mg', 'Antibiotic'],
  M003: ['Azithromycin 250mg', 'Antibiotic'],
  M004: ['Metformin 500mg', 'Antidiabetic'],
  M005: ['Amlodipine 5mg', 'Antihypertensive'],
  M006: ['Omeprazole 20mg', 'Gastrointestinal'],
  M007: ['Atorvastatin 10mg', 'Cardiovascular'],
  M008: ['Losartan 50mg', 'Antihypertensive'],
  M009: ['Cetirizine 10mg', 'Antihistamine'],
  M010: ['Ibuprofen 400mg', 'Analgesic'],
  M011: ['Ciprofloxacin 500mg', 'Antibiotic'],
  M012: ['Insulin Glargine 100U', 'Antidiabetic'],
  M013: ['Salbutamol Inhaler', 'Respiratory'],
  M014: ['Pantoprazole 40mg', 'Gastrointestinal'],
  M015: ['Ceftriaxone 1g Inj', 'Antibiotic'],
  M016: ['Furosemide 40mg', 'Diuretic'],
  M017: ['Clopidogrel 75mg', 'Cardiovascular'],
  M018: ['Doxycycline 100mg', 'Antibiotic'],
  M019: ['Ondansetron 4mg', 'Antiemetic'],
  M020: ['Oral Rehydration Salts', 'Electrolyte'],
};

function parseCsv(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8').trim();
  const lines = raw.split(/\r?\n/);
  const headers = lines[0].split(',').map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const cols = line.split(',');
    const row = {};
    headers.forEach((h, i) => {
      row[h] = (cols[i] ?? '').trim();
    });
    return row;
  });
}

export function buildSeedData() {
  const consumptionPath = path.join(ROOT_DIR, 'consumption.csv');
  const predictionsPath = path.join(ROOT_DIR, 'predictions.csv');

  const consumptionRows = fs.existsSync(consumptionPath) ? parseCsv(consumptionPath) : [];
  const predictionRows = fs.existsSync(predictionsPath) ? parseCsv(predictionsPath) : [];

  const medCodes = new Set();
  const latestByPair = new Map();
  const recentHistory = [];

  for (const r of consumptionRows) {
    medCodes.add(r.medicine_id);
    const key = `${r.facility_id}::${r.medicine_id}`;
    const prev = latestByPair.get(key);
    if (!prev || r.date >= prev.date) {
      latestByPair.set(key, r);
    }
  }

  // Keep last 45 days of consumption history per pair for fast local ML inference
  const cutoffDate = new Date();
  let maxDateStr = '2026-01-01';
  for (const row of consumptionRows) {
    if (row.date > maxDateStr) maxDateStr = row.date;
  }
  const maxDate = new Date(maxDateStr);
  cutoffDate.setTime(maxDate.getTime() - 45 * 86400000);
  const cutoffIso = cutoffDate.toISOString().slice(0, 10);

  for (const r of consumptionRows) {
    if (r.date >= cutoffIso) {
      recentHistory.push({
        id: crypto.randomUUID(),
        facility_id: r.facility_id,
        medicine_id: r.medicine_id,
        inventory_id: null,
        type: 'consumption',
        quantity: Number(r.dispensed_qty || 0),
        requested_qty: Number(r.requested_qty || 0),
        dispensed_qty: Number(r.dispensed_qty || 0),
        closing_stock: Number(r.closing_stock || 0),
        reason: 'Daily consumption record',
        transaction_date: r.date,
        created_at: new Date().toISOString(),
      });
    }
  }

  const medicines = Array.from(medCodes)
    .sort()
    .map((code) => {
      const [name, category] = MEDICINE_NAMES[code] || [`Medicine ${code}`, 'General'];
      return {
        id: crypto.randomUUID(),
        code,
        name,
        category,
        unit: 'units',
        min_stock_limit: 20,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
    });

  const today = new Date();
  const inventory = [];
  let idx = 0;
  for (const [, r] of latestByPair.entries()) {
    idx += 1;
    const expiryOffsetDays = idx % 7 === 0 ? 12 : idx % 5 === 0 ? 25 : 90 + (idx % 180);
    const exp = new Date(today.getTime() + expiryOffsetDays * 86400000);
    inventory.push({
      id: crypto.randomUUID(),
      facility_id: r.facility_id,
      medicine_id: r.medicine_id,
      lot_number: `LOT-${r.facility_id}-${r.medicine_id}`,
      quantity: Number(r.closing_stock || 0),
      expiry_date: exp.toISOString().slice(0, 10),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
  }

  const forecasts = predictionRows.map((r) => ({
    id: crypto.randomUUID(),
    facility_id: r.facility_id,
    medicine_id: r.medicine_id,
    as_of_date: r.as_of_date,
    forecast_date: r.forecast_date,
    predicted_demand: Number(r.predicted_demand || 0),
    projected_stock: Number(r.projected_stock || 0),
    projected_unmet_demand: Number(r.projected_unmet_demand || 0),
    stockout_predicted: String(r.stockout_predicted).toLowerCase() === 'true',
    model_version: r.model_version || 'lightgbm-colab-v1',
    created_at: new Date().toISOString(),
  }));

  return {
    medicines,
    inventory,
    transactions: recentHistory,
    forecasts,
    notifications: [],
  };
}

let localCache = null;
let saveTimer = null;
let writeInFlight = Promise.resolve();

function loadLocalDb() {
  if (localCache) return localCache;
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(LOCAL_DB_PATH)) {
    localCache = buildSeedData();
    fs.writeFileSync(LOCAL_DB_PATH, JSON.stringify(localCache));
  } else {
    localCache = JSON.parse(fs.readFileSync(LOCAL_DB_PATH, 'utf8'));
  }
  return localCache;
}

function saveLocalDb() {
  if (!localCache) return;
  if (localCache.transactions.length > 10000) {
    localCache.transactions = localCache.transactions
      .sort((a, b) => (a.transaction_date || '').localeCompare(b.transaction_date || ''))
      .slice(-8000);
  }
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const snapshot = JSON.stringify(localCache);
    writeInFlight = writeInFlight
      .then(() => fs.promises.mkdir(DATA_DIR, { recursive: true }))
      .then(() => fs.promises.writeFile(`${LOCAL_DB_PATH}.tmp`, snapshot))
      .then(() => fs.promises.rename(`${LOCAL_DB_PATH}.tmp`, LOCAL_DB_PATH))
      .catch((err) => console.error('Failed to persist local_db.json:', err.message));
  }, 100);
}

// Request bounded pages in a stable order, including when the provider caps a page.
async function readAllPages(queryForPage) {
  const rows = [];
  const size = 500;
  while (true) {
    const { data, error } = await queryForPage().range(rows.length, rows.length + size - 1);
    if (error?.code === 'PGRST103' && rows.length) return rows;
    if (error) throw error;
    if (!data?.length) return rows;
    rows.push(...data);
  }
}

export const db = {
  async transferLot(args) {
    if (supabase) {
      const { error } = await supabase.rpc('transfer_lot', args);
      if (error) throw error;
      return;
    }
    const { source, destination, medicine, lot, units } = args;
    const store = loadLocalDb();
    const batch = facility => store.inventory.find(row => row.facility_id === facility && row.medicine_id === medicine && row.lot_number === lot);
    const donor = batch(source);
    let recipient = batch(destination);
    const now = new Date().toISOString();
    if (!donor || donor.quantity < units || donor.expiry_date < now.slice(0, 10) || (recipient && recipient.expiry_date !== donor.expiry_date)) {
      throw Object.assign(new Error('Batch unavailable or expiry mismatch.'), { code: 'P0001' });
    }
    if (!recipient) {
      recipient = { ...donor, id: crypto.randomUUID(), facility_id: destination, quantity: 0, created_at: now };
      store.inventory.push(recipient);
    }
    donor.quantity -= units;
    recipient.quantity += units;
    for (const row of [donor, recipient]) {
      row.updated_at = now;
      store.transactions.unshift({
        id: crypto.randomUUID(), facility_id: row.facility_id, medicine_id: medicine, inventory_id: row.id,
        type: row === donor ? 'issue' : 'receipt', quantity: units, requested_qty: 0, dispensed_qty: 0,
        closing_stock: row.quantity, reason: `Transfer ${source} to ${destination}`,
        transaction_date: now.slice(0, 10), created_at: now
      });
    }
    saveLocalDb();
  },

  async getMedicines() {
    if (supabase) {
      const { data, error } = await supabase.from('medicines').select('*').order('code');
      if (error) throw error;
      return data || [];
    }
    return [...loadLocalDb().medicines].sort((a, b) => a.code.localeCompare(b.code));
  },

  async upsertMedicine(med) {
    if (supabase) {
      const { data, error } = await supabase
        .from('medicines')
        .upsert(
          {
            code: med.code,
            name: med.name,
            category: med.category || 'General',
            unit: med.unit || 'units',
            min_stock_limit: Number(med.min_stock_limit ?? 20),
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'code' }
        )
        .select()
        .single();
      if (error) throw error;
      return data;
    }
    const store = loadLocalDb();
    const existing = store.medicines.find((m) => m.code === med.code);
    if (existing) {
      Object.assign(existing, {
        name: med.name ?? existing.name,
        category: med.category ?? existing.category,
        unit: med.unit ?? existing.unit,
        min_stock_limit: Number(med.min_stock_limit ?? existing.min_stock_limit),
        updated_at: new Date().toISOString(),
      });
      saveLocalDb();
      return existing;
    }
    const created = {
      id: crypto.randomUUID(),
      code: med.code,
      name: med.name,
      category: med.category || 'General',
      unit: med.unit || 'units',
      min_stock_limit: Number(med.min_stock_limit ?? 20),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    store.medicines.push(created);
    saveLocalDb();
    return created;
  },

  async getInventory() {
    if (supabase) {
      const { data, error } = await supabase.from('inventory').select('*').order('facility_id').order('medicine_id');
      if (error) throw error;
      return data || [];
    }
    return [...loadLocalDb().inventory];
  },

  async getInventoryById(id) {
    if (supabase) {
      const { data, error } = await supabase.from('inventory').select('*').eq('id', id).maybeSingle();
      if (error) throw error;
      return data;
    }
    return loadLocalDb().inventory.find((r) => r.id === id) || null;
  },

  async insertInventory(row) {
    if (supabase) {
      const { data, error } = await supabase.from('inventory').insert(row).select().single();
      if (error) throw error;
      return data;
    }
    const store = loadLocalDb();
    const created = {
      id: crypto.randomUUID(),
      ...row,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    store.inventory.push(created);
    saveLocalDb();
    return created;
  },

  async updateInventory(id, patch) {
    const nextPatch = { ...patch, updated_at: new Date().toISOString() };
    if (supabase) {
      const { data, error } = await supabase.from('inventory').update(nextPatch).eq('id', id).select().single();
      if (error) throw error;
      return data;
    }
    const store = loadLocalDb();
    const item = store.inventory.find((r) => r.id === id);
    if (!item) throw new Error('Inventory item not found');
    Object.assign(item, nextPatch);
    saveLocalDb();
    return item;
  },

  async deleteInventory(id) {
    if (supabase) {
      const { error } = await supabase.from('inventory').delete().eq('id', id);
      if (error) throw error;
      return true;
    }
    const store = loadLocalDb();
    store.inventory = store.inventory.filter((r) => r.id !== id);
    saveLocalDb();
    return true;
  },

  async insertTransaction(tx) {
    const record = {
      id: crypto.randomUUID(),
      facility_id: tx.facility_id,
      medicine_id: tx.medicine_id,
      inventory_id: tx.inventory_id || null,
      type: tx.type,
      quantity: Number(tx.quantity || 0),
      requested_qty: Number(tx.requested_qty || 0),
      dispensed_qty: Number(tx.dispensed_qty || 0),
      closing_stock: Number(tx.closing_stock || 0),
      reason: tx.reason || '',
      transaction_date: tx.transaction_date || new Date().toISOString().slice(0, 10),
      created_at: new Date().toISOString(),
    };
    if (supabase) {
      const { data, error } = await supabase.from('transactions').insert(record).select().single();
      if (error) throw error;
      return data;
    }
    const store = loadLocalDb();
    store.transactions.push(record);
    saveLocalDb();
    return record;
  },

  async getTransactions(facilityId, medicineId, limit = 60) {
    if (supabase) {
      const query = supabase
        .from('transactions')
        .select('*')
        .eq('facility_id', facilityId)
        .eq('medicine_id', medicineId)
        .order('transaction_date', { ascending: false })
        .limit(limit);
      const { data, error } = await query;
      if (error) throw error;
      return (data || []).reverse();
    }
    return loadLocalDb()
      .transactions.filter((t) => t.facility_id === facilityId && t.medicine_id === medicineId)
      .sort((a, b) => a.transaction_date.localeCompare(b.transaction_date))
      .slice(-limit);
  },

  async getAllRecentTransactions(days = 45) {
    const cutoff = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    if (supabase) {
      return readAllPages(() => supabase.from('transactions')
        .select('facility_id,medicine_id,requested_qty,quantity,closing_stock,transaction_date')
        .gte('transaction_date', cutoff)
        .order('transaction_date').order('id'));
    }
    const byPair = new Map();
    for (const t of loadLocalDb().transactions) {
      const k = `${t.facility_id}::${t.medicine_id}`;
      if (!byPair.has(k)) byPair.set(k, []);
      byPair.get(k).push(t);
    }
    const recent = [];
    for (const list of byPair.values()) {
      list.sort((a, b) => a.transaction_date.localeCompare(b.transaction_date));
      recent.push(...list.slice(-days));
    }
    return recent;
  },

  async getForecasts(facilityId, medicineId) {
    if (supabase) {
      const {data,error} = await supabase.rpc('current_forecasts', {
        facility:facilityId || null, medicine:medicineId || null});
      if (error) throw error;
      return data || [];
    }
    return loadLocalDb()
      .forecasts.filter(
        (f) => (!facilityId || f.facility_id === facilityId) && (!medicineId || f.medicine_id === medicineId)
      )
      .sort((a, b) => a.forecast_date.localeCompare(b.forecast_date));
  },

  async replaceForecasts(facilityId, medicineId, rows) {
    if (!rows.length) throw new Error('Empty forecast run');
    if (supabase) {
      const {error} = await supabase.rpc('publish_forecasts', {payload:rows, facility:facilityId, medicine:medicineId});
      if (error) throw error;
      return rows;
    }
    const store = loadLocalDb();
    store.forecasts = store.forecasts.filter(
      (f) => !(f.facility_id === facilityId && f.medicine_id === medicineId)
    );
    const inserted = rows.map((r) => ({ id: crypto.randomUUID(), ...r, created_at: new Date().toISOString() }));
    store.forecasts.push(...inserted);
    saveLocalDb();
    return inserted;
  },

  async replaceAllForecasts(rows) {
    if (!rows.length) throw new Error('Empty forecast run');
    if (supabase) {
      const {error} = await supabase.rpc('publish_forecasts', {payload:rows, facility:null, medicine:null});
      if (error) throw error;
      return rows;
    }
    const store = loadLocalDb();
    store.forecasts = rows.map((r) => ({ id: crypto.randomUUID(), ...r, created_at: new Date().toISOString() }));
    saveLocalDb();
    return store.forecasts;
  },

  async getNotifications() {
    if (supabase) {
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data || [];
    }
    return [...loadLocalDb().notifications].sort((a, b) => b.created_at.localeCompare(a.created_at));
  },

  async createNotificationIfNew(notif) {
    if (supabase) {
      const { data: existing } = await supabase
        .from('notifications')
        .select('*')
        .eq('dedupe_key', notif.dedupe_key)
        .in('status', ['open','acknowledged']).limit(1)
        .maybeSingle();
      if (existing) return { created: false, notification: existing };

      const { data, error } = await supabase.from('notifications').insert(notif).select().single();
      if (error) {
        // Unique index conflict means another concurrent check created it
        return { created: false, notification: null };
      }
      return { created: true, notification: data };
    }
    const store = loadLocalDb();
    const existing = store.notifications.find(
      (n) => n.dedupe_key === notif.dedupe_key && n.status !== 'resolved'
    );
    if (existing) return { created: false, notification: existing };
    const created = {
      id: crypto.randomUUID(),
      ...notif,
      created_at: new Date().toISOString(),
      acknowledged_at: null,
    };
    store.notifications.unshift(created);
    saveLocalDb();
    return { created: true, notification: created };
  },

  async updateNotification(id, patch) {
    if (supabase) {
      const { data, error } = await supabase.from('notifications').update(patch).eq('id', id).select().single();
      if (error) throw error;
      return data;
    }
    const store = loadLocalDb();
    const item = store.notifications.find((n) => n.id === id);
    if (!item) throw new Error('Notification not found');
    Object.assign(item, patch);
    saveLocalDb();
    return item;
  },

  async resolveNotificationsByDedupeKeys(keys) {
    if (!keys.length) return;
    const timestamp = new Date().toISOString();
    if (supabase) {
      for (let i = 0; i < keys.length; i += 100) {
        const { error } = await supabase.from('notifications')
          .update({ status: 'resolved', resolved_at: timestamp })
          .in('dedupe_key', keys.slice(i, i + 100))
          .in('status', ['open','acknowledged']);
        if (error) throw error;
      }
      return;
    }
    const healthy = new Set(keys);
    let changed = false;
    for (const n of loadLocalDb().notifications) {
      if (n.status !== 'resolved' && healthy.has(n.dedupe_key)) {
        n.status = 'resolved';
        n.resolved_at = timestamp;
        changed = true;
      }
    }
    if (changed) saveLocalDb();
  },
};
