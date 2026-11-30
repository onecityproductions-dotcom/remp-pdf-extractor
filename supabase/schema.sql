-- Run this SQL in your Supabase project's SQL Editor to create the target table.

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
  processing_timestamp timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_remp_records_source_file
  on public.remp_extracted_records (source_file);

create index if not exists idx_remp_records_state_city
  on public.remp_extracted_records (property_state, property_city);

-- Enable Row Level Security (adjust policies for your auth model)
alter table public.remp_extracted_records enable row level security;

create policy "Allow anon insert and select for REMP extractor"
  on public.remp_extracted_records
  for all
  to anon, authenticated
  using (true)
  with check (true);
