import { randomUUID } from 'node:crypto';

function fail(code, message) {
  throw Object.assign(new Error(message), { code });
}

// Stage new rows and arrays. The caller publishes the snapshot after persistence succeeds.
export function stageInventory(store, operation, id, facility, patch, catalog) {
  const now = new Date().toISOString();
  const existing = operation === 'create' ? null : store.inventory.find(row => row.id === id);
  if (operation !== 'create' && (!existing || (facility && existing.facility_id !== facility))) {
    fail('P0002', 'Inventory batch not found.');
  }
  let batch;
  let type;
  let reason;
  let quantity = patch.quantity;
  let requested = 0;
  let dispensed = 0;
  if (operation === 'create') {
    if (facility && facility !== patch.facility_id) fail('42501', 'Facility access denied.');
    batch = { ...patch, id: randomUUID(), created_at: now, updated_at: now };
    type = 'receipt';
    reason = 'Initial batch created';
  } else if (operation === 'edit') {
    batch = { ...existing, ...patch, updated_at: now };
    quantity = Math.abs(batch.quantity - existing.quantity);
    type = quantity ? 'adjustment' : null;
    requested = dispensed = Math.max(existing.quantity - batch.quantity, 0);
    reason = 'Manual inventory edit';
  } else if (operation === 'adjust') {
    type = patch.type;
    reason = patch.reason;
    if (type === 'issue') {
      requested = quantity;
      dispensed = Math.min(existing.quantity, requested);
    }
    batch = { ...existing, updated_at: now,
      quantity: type === 'issue' ? existing.quantity - dispensed : existing.quantity + quantity };
  } else {
    fail('22023', 'Invalid inventory operation.');
  }
  if (!Number.isInteger(batch.quantity) || batch.quantity < 0 || batch.quantity > 2147483647) {
    fail('22003', 'Resulting stock exceeds the database range.');
  }
  if (store.inventory.some(row => row.id !== batch.id && row.facility_id === batch.facility_id &&
      row.medicine_id === batch.medicine_id && row.lot_number === batch.lot_number)) {
    fail('23505', 'Batch already exists.');
  }
  let medicines = store.medicines;
  const medicine = medicines.find(row => row.code === batch.medicine_id);
  if (catalog && !facility) {
    const updated = { ...(medicine || { id: randomUUID(), code: batch.medicine_id, created_at: now }),
      ...catalog, updated_at: now };
    medicines = medicine ? medicines.map(row => row === medicine ? updated : row) : [...medicines, updated];
  } else if (!medicine && operation === 'create') {
    fail('42501', 'New catalog items require a network administrator.');
  }
  const inventory = existing ? store.inventory.map(row => row === existing ? batch : row) : [...store.inventory, batch];
  const transactions = type ? [...store.transactions, {
    id: randomUUID(), facility_id: batch.facility_id, medicine_id: batch.medicine_id, inventory_id: batch.id,
    type, quantity, requested_qty: requested, dispensed_qty: dispensed, closing_stock: batch.quantity,
    reason, transaction_date: now.slice(0, 10), created_at: now,
  }] : store.transactions;
  return { batch, snapshot: { ...store, medicines, inventory, transactions } };
}
