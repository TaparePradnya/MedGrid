import { buildSeedData, isSupabaseConfigured, supabase } from './db.js';

async function seedSupabase() {
  if (!isSupabaseConfigured || !supabase) {
    console.log('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set. Local JSON store auto-seeds on startup.');
    return;
  }

  const seed = buildSeedData();
  console.log(`Seeding Supabase: ${seed.medicines.length} medicines, ${seed.inventory.length} inventory batches, ${seed.forecasts.length} forecasts...`);

  const { error: medErr } = await supabase.from('medicines').upsert(
    seed.medicines.map(({ id, ...rest }) => rest),
    { onConflict: 'code' }
  );
  if (medErr) throw medErr;

  const { error: invErr } = await supabase.from('inventory').upsert(
    seed.inventory.map(({ id, ...rest }) => rest),
    { onConflict: 'facility_id,medicine_id,lot_number' }
  );
  if (invErr) throw invErr;

  // Insert forecasts in chunks of 500
  for (let i = 0; i < seed.forecasts.length; i += 500) {
    const chunk = seed.forecasts.slice(i, i + 500).map(({ id, ...rest }) => rest);
    const { error } = await supabase
      .from('forecasts')
      .upsert(chunk, { onConflict: 'facility_id,medicine_id,as_of_date,forecast_date,model_version' });
    if (error) throw error;
  }

  // Insert recent transactions in chunks of 500
  const { count } = await supabase.from('transactions').select('*', { count: 'exact', head: true });
  if (!count || count === 0) {
    for (let i = 0; i < seed.transactions.length; i += 500) {
      const chunk = seed.transactions.slice(i, i + 500).map(({ id, ...rest }) => rest);
      const { error } = await supabase.from('transactions').insert(chunk);
      if (error) throw error;
    }
  }

  console.log('Supabase seed complete.');
}

seedSupabase().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
