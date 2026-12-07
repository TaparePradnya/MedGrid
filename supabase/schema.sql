-- MedGrid Smart Medicine Inventory Management System
-- Supabase PostgreSQL Schema & Realtime Configuration

create extension if not exists "pgcrypto";

-- 1. Medicines master catalog
create table if not exists public.medicines (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  category text not null default 'General',
  unit text not null default 'units',
  min_stock_limit integer not null default 20 check (min_stock_limit >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Inventory batches per facility & medicine
create table if not exists public.inventory (
  id uuid primary key default gen_random_uuid(),
  facility_id text not null default 'F001',
  medicine_id text not null references public.medicines(code) on delete cascade,
  lot_number text not null,
  quantity integer not null default 0 check (quantity >= 0),
  expiry_date date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (facility_id, medicine_id, lot_number)
);

-- 3. Stock transactions (receipts, issues, daily consumption history for ML)
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  facility_id text not null default 'F001',
  medicine_id text not null references public.medicines(code) on delete cascade,
  inventory_id uuid references public.inventory(id) on delete set null,
  type text not null check (type in ('receipt', 'issue', 'adjustment', 'consumption')),
  quantity integer not null check (quantity >= 0),
  requested_qty integer not null default 0 check (requested_qty >= 0),
  dispensed_qty integer not null default 0 check (dispensed_qty >= 0),
  closing_stock integer not null default 0 check (closing_stock >= 0),
  reason text not null default '',
  transaction_date date not null default current_date,
  created_at timestamptz not null default now()
);

-- 4. ML demand forecasts (populated exclusively by Python ML inference service via Express)
create table if not exists public.forecasts (
  id uuid primary key default gen_random_uuid(),
  facility_id text not null default 'F001',
  medicine_id text not null references public.medicines(code) on delete cascade,
  as_of_date date not null,
  forecast_date date not null,
  predicted_demand double precision not null check (predicted_demand >= 0),
  projected_stock double precision not null check (projected_stock >= 0),
  projected_unmet_demand double precision not null check (projected_unmet_demand >= 0),
  stockout_predicted boolean not null default false,
  model_version text not null default 'lightgbm-v1',
  created_at timestamptz not null default now(),
  unique (facility_id, medicine_id, as_of_date, forecast_date, model_version)
);

-- 5. Automated alerts & email notification log (with deduplication key)
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  facility_id text not null default 'F001',
  medicine_id text not null references public.medicines(code) on delete cascade,
  alert_type text not null check (alert_type in ('low_stock', 'predicted_shortage', 'expiring_soon')),
  severity text not null default 'warning' check (severity in ('info', 'warning', 'critical')),
  title text not null,
  message text not null,
  status text not null default 'open' check (status in ('open', 'acknowledged', 'resolved')),
  dedupe_key text not null,
  email_sent boolean not null default false,
  email_status text not null default 'pending' check (email_status in ('pending', 'sent', 'skipped', 'failed')),
  email_provider_id text,
  created_at timestamptz not null default now(),
  acknowledged_at timestamptz
);

create index if not exists idx_inventory_facility_med on public.inventory (facility_id, medicine_id);
create index if not exists idx_transactions_facility_med_date on public.transactions (facility_id, medicine_id, transaction_date desc);
create index if not exists idx_forecasts_facility_med_date on public.forecasts (facility_id, medicine_id, forecast_date);
create index if not exists idx_notifications_status on public.notifications (status, created_at desc);
create unique index if not exists idx_notifications_open_dedupe on public.notifications (dedupe_key) where status = 'open';

-- Enable Row Level Security (read-only for authenticated/anon dashboard realtime, writes via backend service_role)
alter table public.medicines enable row level security;
alter table public.inventory enable row level security;
alter table public.transactions enable row level security;
alter table public.forecasts enable row level security;
alter table public.notifications enable row level security;

create policy "Allow read medicines" on public.medicines for select using (true);
create policy "Allow read inventory" on public.inventory for select using (true);
create policy "Allow read transactions" on public.transactions for select using (true);
create policy "Allow read forecasts" on public.forecasts for select using (true);
create policy "Allow read notifications" on public.notifications for select using (true);

-- Enable Supabase Realtime for live dashboard updates
alter publication supabase_realtime add table public.medicines;
alter publication supabase_realtime add table public.inventory;
alter publication supabase_realtime add table public.forecasts;
alter publication supabase_realtime add table public.notifications;
