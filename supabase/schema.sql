-- Run this SQL in your Supabase project's SQL Editor.

-- 1. Core extracted PDF records table
create table if not exists public.remp_extracted_records (
  id uuid primary key default gen_random_uuid(),
  document_type text not null,
  extraction_profile text not null default 'Realtor / Stale Listing',
  target_full_name text not null default '',
  target_email text not null default '',
  target_phone text not null default '',
  property_street_address text not null default '',
  property_city text not null default '',
  property_state text not null default '',
  property_zip_code text not null default '',
  affiliation_entity text not null default '',
  affiliation_role text not null default '',
  custom_fields jsonb not null default '{}'::jsonb,
  raw_payload jsonb not null,
  source_file text not null,
  dnc_status text not null default 'pending',
  enrichment_status text not null default 'pending',
  campaign_status text not null default 'pending',
  enriched_at timestamptz,
  processing_timestamp timestamptz not null default now(),
  created_at timestamptz not null default now()
);

alter table public.remp_extracted_records
  add column if not exists dnc_status text not null default 'pending',
  add column if not exists enrichment_status text not null default 'pending',
  add column if not exists campaign_status text not null default 'pending',
  add column if not exists enriched_at timestamptz;

create index if not exists idx_remp_records_source_file
  on public.remp_extracted_records (source_file);

create index if not exists idx_remp_records_state_city
  on public.remp_extracted_records (property_state, property_city);

alter table public.remp_extracted_records enable row level security;

drop policy if exists "Allow anon insert and select for REMP extractor" on public.remp_extracted_records;
create policy "Allow anon insert and select for REMP extractor"
  on public.remp_extracted_records
  for all
  to anon, authenticated
  using (true)
  with check (true);

-- 2. Absentee / Skip-Trace Enrichment Leads table (for Supabase Database Webhook -> netlify/functions/enrich-lead)
create table if not exists public.scraped_leads (
  id uuid primary key default gen_random_uuid(),
  full_name text not null default '',
  email text,
  phone text,
  street_address text not null default '',
  city text not null default '',
  state text not null default '',
  zip_code text not null default '',
  mailing_address text not null default '',
  mailing_state text not null default '',
  entity_name text not null default '',
  dnc_status text not null default 'pending',
  enrichment_provider text not null default '',
  enrichment_status text not null default 'pending',
  enrichment_notes text not null default '',
  campaign_status text not null default 'pending',
  source_file text not null default '',
  raw_payload jsonb not null default '{}'::jsonb,
  raw_enrichment jsonb not null default '{}'::jsonb,
  enriched_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_scraped_leads_campaign
  on public.scraped_leads (campaign_status)
  where email is not null;

create index if not exists idx_scraped_leads_state_city
  on public.scraped_leads (state, city);

alter table public.scraped_leads enable row level security;

drop policy if exists "Allow anon access for scraped_leads" on public.scraped_leads;
create policy "Allow anon access for scraped_leads"
  on public.scraped_leads
  for all
  to anon, authenticated
  using (true)
  with check (true);

-- Webhook setup in Supabase Dashboard -> Database -> Webhooks:
--   Name: enrich_missing_lead_contact
--   Table: scraped_leads
--   Events: INSERT
--   URL: https://remp-pdf-extractor.netlify.app/.netlify/functions/enrich-lead
--   Optional Header: x-webhook-secret: <your SUPABASE_WEBHOOK_SECRET>

-- 3. Exported / Sold Tracking Columns
alter table public.scraped_leads
  add column if not exists exported_at timestamptz,
  add column if not exists sold_to text not null default '',
  add column if not exists sold_at timestamptz;

alter table public.remp_extracted_records
  add column if not exists exported_at timestamptz,
  add column if not exists sold_to text not null default '',
  add column if not exists sold_at timestamptz;

-- 4. Hillsborough County Sales Comps Table (for REMP BPO Worksheet)
create table if not exists public.hcpa_sales_comps (
  id uuid primary key default gen_random_uuid(),
  folio text not null default '',
  street_address text not null,
  city text not null default 'Tampa',
  zip_code text not null default '',
  sale_date text not null default '',
  sale_amount numeric not null default 0,
  sqft integer not null default 0,
  year_built integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_hcpa_sales_comps_zip
  on public.hcpa_sales_comps (zip_code);

alter table public.hcpa_sales_comps enable row level security;

drop policy if exists "Allow anon access for hcpa_sales_comps" on public.hcpa_sales_comps;
create policy "Allow anon access for hcpa_sales_comps"
  on public.hcpa_sales_comps
  for all
  to anon, authenticated
  using (true)
  with check (true);


-- 5. Unified Multi-Vertical & Verizon Telecom Tracking Columns
alter table public.scraped_leads
  add column if not exists eligible_verticals text[] not null default '{}',
  add column if not exists telecom_status text not null default 'unpitched',
  add column if not exists telecom_audit_data jsonb not null default '{}'::jsonb,
  add column if not exists telecom_consent_at timestamptz;

alter table public.remp_extracted_records
  add column if not exists eligible_verticals text[] not null default '{}',
  add column if not exists telecom_status text not null default 'unpitched',
  add column if not exists telecom_audit_data jsonb not null default '{}'::jsonb,
  add column if not exists telecom_consent_at timestamptz;


-- 6. New-Mover Trigger Engine & Multi-Vertical Routing (Separated Tables)
create table if not exists public.new_movers (
  id uuid primary key default gen_random_uuid(),
  property_address text not null,
  city text default '',
  state text default 'FL',
  zip_code text default '',
  county text default '',
  resident_name text default '',
  closing_date date not null,
  transaction_type text not null default 'sale',
  sale_price numeric default 0,
  sq_ft integer default 0,
  lot_size numeric default 0,
  has_pool boolean not null default false,
  phone text,
  email text,
  dnc_status text not null default 'pending',
  vertical_tags text[] not null default '{}',
  routing_status text not null default 'raw',
  source_file text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (property_address, closing_date)
);

alter table public.new_movers enable row level security;

drop policy if exists "Allow anon read/write on new_movers" on public.new_movers;
create policy "Allow anon read/write on new_movers"
  on public.new_movers
  for all
  to anon, authenticated
  using (true)
  with check (true);

create table if not exists public.vertical_buyers (
  id uuid primary key default gen_random_uuid(),
  buyer_name text not null,
  vertical_tag text not null,
  zip_codes text[] not null default '{}',
  webhook_url text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.vertical_buyers enable row level security;

drop policy if exists "Allow anon read/write on vertical_buyers" on public.vertical_buyers;
create policy "Allow anon read/write on vertical_buyers"
  on public.vertical_buyers
  for all
  to anon, authenticated
  using (true)
  with check (true);

create table if not exists public.lead_deliveries (
  id uuid primary key default gen_random_uuid(),
  mover_id uuid references public.new_movers(id) on delete cascade,
  buyer_id uuid references public.vertical_buyers(id) on delete set null,
  destination_name text not null,
  vertical_tag text not null default '',
  delivery_status text not null default 'sent',
  response_code integer,
  delivered_at timestamptz not null default now()
);

alter table public.lead_deliveries enable row level security;

drop policy if exists "Allow anon read/write on lead_deliveries" on public.lead_deliveries;
create policy "Allow anon read/write on lead_deliveries"
  on public.lead_deliveries
  for all
  to anon, authenticated
  using (true)
  with check (true);


-- 7. Pillar 6: Open House Hospitality (The Jacqui Cakes)
create table if not exists public.open_house_leads (
  id uuid default gen_random_uuid() primary key,
  mls_number text,
  agent_first_name text not null,
  agent_full_name text not null,
  agent_email text not null,
  agent_phone text,
  brokerage text,
  property_address text not null,
  city text default 'Tampa',
  zip_code text,
  open_house_day text,
  open_house_date date not null,
  start_time text,
  end_time text,
  distance_tier text default 'Core South Tampa',
  outreach_status text default 'new',
  booking_url text,
  notes text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  unique(agent_email, property_address, open_house_date)
);

create index if not exists idx_open_house_date on public.open_house_leads(open_house_date);
create index if not exists idx_open_house_status on public.open_house_leads(outreach_status);

alter table public.open_house_leads enable row level security;

drop policy if exists "Allow anon read/write on open_house_leads" on public.open_house_leads;
create policy "Allow anon read/write on open_house_leads"
  on public.open_house_leads
  for all
  to anon, authenticated
  using (true)
  with check (true);
