-- =====================================================================
-- REMP Lead Command Center — core schema
-- Daily Lead Collection & Icebreaker Warm-Up Engine (Tampa Bay, FL)
-- Builds on the existing staff / suppression_list / normalize_* helpers.
-- =====================================================================

create extension if not exists "uuid-ossp" with schema extensions;
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- ---------- Enums ----------
do $$ begin
  create type public.remp_vertical as enum (
    'property_management', 'buying', 'selling', 'loans',
    'roofing', 'plumbing', 'solar', 'home_security');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.contact_role as enum (
    'listing_agent', 'property_owner', 'investor', 'buyer', 'commercial_owner');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.lead_pipeline_status as enum (
    'raw', 'needs_enrichment', 'ready', 'warming', 'replied', 'converted_owners_deck', 'dnc');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.tampa_bay_county as enum ('Hillsborough', 'Pinellas', 'Pasco', 'Other');
exception when duplicate_object then null; end $$;

-- ---------- Singleton master switch & pacing ----------
create table if not exists public.system_settings (
  id integer primary key default 1 check (id = 1),
  icebreaker_active boolean not null default false,
  daily_send_limit integer not null default 40 check (daily_send_limit between 0 and 100),
  sends_today_count integer not null default 0,
  last_counter_reset_date date not null default (now() at time zone 'America/New_York')::date,
  send_window_start time not null default '08:30',
  send_window_end time not null default '16:30',
  timezone text not null default 'America/New_York',
  cooldown_days integer not null default 45 check (cooldown_days >= 1),
  -- Compliance + sender identity
  business_postal_address text not null default '',
  sender_name text not null default 'Noah Bressack',
  reply_to_email text not null default 'remprentals@gmail.com',
  site_url text not null default 'https://remp-pdf-extractor.netlify.app',
  owners_deck_url text not null default 'https://owners-deck-remp.netlify.app',
  -- When set, every icebreaker is delivered to this inbox instead of the lead (safe testing)
  test_recipient text,
  last_run_at timestamptz,
  last_run_status text,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
insert into public.system_settings (id) values (1) on conflict (id) do nothing;

-- ---------- Contacts (deduplicated) ----------
create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  normalized_name text generated always as (lower(regexp_replace(trim(full_name), '\s+', ' ', 'g'))) stored,
  company_or_brokerage text,
  role public.contact_role not null default 'property_owner',
  email text,
  email_normalized text generated always as (nullif(lower(trim(coalesce(email, ''))), '')) stored,
  email_bounced boolean not null default false,
  phone text,
  phone_digits text generated always as (
    case when length(regexp_replace(coalesce(phone, ''), '\D', '', 'g')) >= 10
         then right(regexp_replace(phone, '\D', '', 'g'), 10) end) stored,
  mailing_address text,
  status public.lead_pipeline_status not null default 'raw',
  do_not_contact boolean not null default false,
  notes text,
  source_tags text[] not null default '{}',
  unsubscribe_token uuid not null default gen_random_uuid() unique,
  claimed_at timestamptz,
  last_contacted_at timestamptz,
  replied_at timestamptz,
  handed_off_at timestamptz,
  legacy_ref text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists contacts_email_unique on public.contacts (email_normalized) where email_normalized is not null;
create index if not exists idx_contacts_status_dnc on public.contacts (status, do_not_contact);
create index if not exists idx_contacts_phone on public.contacts (phone_digits);
create index if not exists idx_contacts_name on public.contacts (normalized_name);

-- ---------- Properties (1-to-many per contact) ----------
create table if not exists public.properties (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.contacts(id) on delete cascade,
  street_address text not null,
  normalized_address text generated always as (
    upper(regexp_replace(regexp_replace(trim(street_address), '[^A-Za-z0-9 ]', '', 'g'), '\s+', ' ', 'g'))) stored,
  city text,
  state text default 'FL',
  county public.tampa_bay_county not null default 'Other',
  zip_code text,
  property_type text,
  days_on_market integer,
  list_or_est_value numeric(12, 2),
  year_built integer,
  last_sale_date date,
  source_tag text,
  source_file text,
  pushed_to_owners_deck boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint unique_contact_property unique (contact_id, normalized_address)
);
create index if not exists idx_properties_contact_id on public.properties (contact_id);
create index if not exists idx_properties_county on public.properties (county);
create index if not exists idx_properties_address on public.properties (normalized_address);

-- ---------- Multi-vertical routing tags ----------
create table if not exists public.property_verticals (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  vertical public.remp_vertical not null,
  route_status text not null default 'queued'
    check (route_status in ('queued', 'sent', 'replied', 'handed_off', 'skipped')),
  assigned_partner text default 'REMP_INTERNAL',
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  constraint unique_property_vertical unique (property_id, vertical)
);
create index if not exists idx_property_verticals_status on public.property_verticals (vertical, route_status);

-- ---------- Outreach audit log ----------
create table if not exists public.outreach_logs (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.contacts(id) on delete cascade,
  vertical public.remp_vertical not null,
  template_key text,
  properties_included jsonb not null default '[]'::jsonb,
  subject_line text not null,
  body_preview text,
  recipient_email text,
  delivery_channel text not null default 'sheets_gmail_merge',
  delivery_status text not null default 'sent'
    check (delivery_status in ('queued', 'sent', 'delivered', 'bounced', 'replied', 'failed')),
  error_message text,
  is_test boolean not null default false,
  sent_at timestamptz not null default now(),
  reply_detected_at timestamptz
);
create index if not exists idx_outreach_logs_contact on public.outreach_logs (contact_id, sent_at desc);
create index if not exists idx_outreach_logs_sent on public.outreach_logs (sent_at desc);

-- ---------- Editable icebreaker templates ----------
create table if not exists public.email_templates (
  key text primary key,
  vertical public.remp_vertical not null,
  label text not null,
  applies_to_role public.contact_role,   -- null = any role
  subject text not null,
  body text not null,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

-- =====================================================================
-- Helpers
-- =====================================================================

create or replace function public.tampa_bay_county_for(p_city text, p_zip text, p_county text default null)
returns public.tampa_bay_county language plpgsql immutable set search_path = public as $$
declare c text := lower(regexp_replace(coalesce(p_city, ''), '[^a-zA-Z ]', '', 'g'));
        z text := left(regexp_replace(coalesce(p_zip, ''), '\D', '', 'g'), 5);
        k text := lower(coalesce(p_county, ''));
begin
  if k like '%hillsborough%' then return 'Hillsborough'; end if;
  if k like '%pinellas%' then return 'Pinellas'; end if;
  if k like '%pasco%' then return 'Pasco'; end if;
  c := trim(regexp_replace(c, '\s+', ' ', 'g'));
  if c in ('tampa','brandon','riverview','plant city','valrico','seffner','lutz','apollo beach','ruskin',
           'sun city center','temple terrace','thonotosassa','gibsonton','dover','lithia','wimauma',
           'mango','balm','fish hawk','fishhawk','westchase','carrollwood','town n country','citrus park',
           'keystone','northdale','egypt lake') then return 'Hillsborough'; end if;
  if c in ('st petersburg','saint petersburg','st pete','clearwater','largo','pinellas park','dunedin',
           'palm harbor','tarpon springs','seminole','oldsmar','safety harbor','gulfport','kenneth city',
           'treasure island','madeira beach','st pete beach','saint pete beach','indian rocks beach',
           'belleair','belleair bluffs','clearwater beach','redington shores','north redington beach',
           'south pasadena','east lake') then return 'Pinellas'; end if;
  if c in ('new port richey','port richey','wesley chapel','zephyrhills','dade city','land o lakes',
           'holiday','hudson','trinity','san antonio','lacoochee','saint leo','st leo','shady hills',
           'aripeka','elfers','odessa') then return 'Pasco'; end if;
  if length(z) = 5 then
    if z in ('33523','33524','33525','33526','33537','33539','33540','33541','33542','33543','33544','33545','33576','33593')
       or (z between '34652' and '34669') or z in ('34690','34691','34610','34637','34638','34639','34679')
      then return 'Pasco'; end if;
    if left(z, 3) = '337' or z in ('34677','34681','34682','34683','34684','34685','34688','34689','34695','34697','34698')
      then return 'Pinellas'; end if;
    if left(z, 3) in ('335','336') then return 'Hillsborough'; end if;
  end if;
  return 'Other';
end $$;

create or replace function public.first_name_of(p_full_name text)
returns text language sql immutable set search_path = public as $$
  select case
    when p_full_name is null or trim(p_full_name) = '' then 'there'
    when p_full_name ~* '\m(llc|inc|corp|trust|ltd|lp|llp|company|co|holdings|properties|group|estate|bank|realty|partners)\M' then 'there'
    else initcap(split_part(regexp_replace(trim(case when p_full_name like '%,%'
                                                      then split_part(p_full_name, ',', 2) else p_full_name end), '\s+', ' ', 'g'), ' ', 1))
  end
$$;

-- =====================================================================
-- Triggers
-- =====================================================================

-- Readiness: recomputed whenever the contact is in a pre-outreach state
create or replace function public.classify_contact_readiness()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.do_not_contact then
    new.status := 'dnc';
  elsif new.status in ('raw', 'needs_enrichment', 'ready')
        or (tg_op = 'UPDATE' and old.status = 'dnc' and new.status = 'dnc') then
    if nullif(lower(trim(coalesce(new.email, ''))), '') is null or new.email_bounced then
      new.status := 'needs_enrichment';
    else
      new.status := 'ready';
    end if;
  end if;
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end $$;

drop trigger if exists auto_classify_contact on public.contacts;
create trigger auto_classify_contact before insert or update on public.contacts
  for each row execute function public.classify_contact_readiness();

-- DNC lock: mirror every DNC contact into the global suppression list
create or replace function public.sync_dnc_to_suppression()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.do_not_contact and (tg_op = 'INSERT' or not old.do_not_contact) then
    if public.normalize_email(new.email) is not null then
      insert into public.suppression_list (channel, value, reason, source)
      values ('email', public.normalize_email(new.email), 'Contact marked Do-Not-Contact', 'remp_command_center')
      on conflict (channel, value) do nothing;
    end if;
    if public.normalize_phone(new.phone) is not null then
      insert into public.suppression_list (channel, value, reason, source)
      values ('all', public.normalize_phone(new.phone), 'Contact marked Do-Not-Contact', 'remp_command_center')
      on conflict (channel, value) do nothing;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trigger_sync_dnc on public.contacts;
create trigger trigger_sync_dnc after insert or update of do_not_contact on public.contacts
  for each row execute function public.sync_dnc_to_suppression();

-- Instant reply kill-switch
create or replace function public.halt_on_reply()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.delivery_status = 'replied' and old.delivery_status is distinct from 'replied' then
    update public.contacts
       set status = case when status in ('dnc', 'converted_owners_deck') then status else 'replied' end,
           replied_at = coalesce(replied_at, now()),
           claimed_at = null
     where id = new.contact_id;
  end if;
  return new;
end $$;

drop trigger if exists trigger_halt_on_reply on public.outreach_logs;
create trigger trigger_halt_on_reply after update on public.outreach_logs
  for each row execute function public.halt_on_reply();

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin new.updated_at := now(); return new; end $$;

drop trigger if exists trigger_touch_properties on public.properties;
create trigger trigger_touch_properties before update on public.properties
  for each row execute function public.touch_updated_at();

-- =====================================================================
-- Ingest: dedupe contacts, group properties, tag verticals
-- =====================================================================
create or replace function public.ingest_leads(p_records jsonb, p_default_verticals text[] default '{}')
returns jsonb language plpgsql set search_path = public as $$
declare
  r jsonb;
  v_contact_id uuid;
  v_property_id uuid;
  v_name text; v_company text; v_email text; v_phone text; v_addr text;
  v_city text; v_zip text; v_county public.tampa_bay_county;
  v_role public.contact_role;
  v_dom int; v_year int; v_sale date; v_value numeric;
  v_verticals text[];
  v_vert text;
  v_created int := 0; v_merged int := 0; v_skipped int := 0;
  v_props_new int := 0; v_props_existing int := 0; v_tags int := 0; v_n int; v_inserted boolean;
  v_legacy text;
begin
  if not public.is_active_staff() and coalesce(current_setting('request.jwt.claims', true)::jsonb->>'role', '') <> 'service_role'
     and current_user not in ('postgres', 'supabase_admin') then
    raise exception 'Only active REMP staff can ingest leads';
  end if;

  for r in select * from jsonb_array_elements(coalesce(p_records, '[]'::jsonb)) loop
    v_name    := nullif(trim(coalesce(r->>'full_name', '')), '');
    v_company := nullif(trim(coalesce(r->>'company_or_brokerage', '')), '');
    v_email   := public.normalize_email(r->>'email');
    if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then v_email := null; end if;
    v_phone   := nullif(trim(coalesce(r->>'phone', '')), '');
    v_addr    := nullif(trim(coalesce(r->>'street_address', '')), '');
    v_legacy  := nullif(r->>'legacy_ref', '');

    if v_name is null and v_company is null and v_email is null and public.normalize_phone(v_phone) is null then
      v_skipped := v_skipped + 1; continue;
    end if;
    v_name := coalesce(v_name, v_company, v_email, 'Unknown Owner');

    begin v_role := (r->>'role')::public.contact_role; exception when others then v_role := null; end;

    -- Dedupe: email -> phone -> normalized name (+ same company or same property)
    v_contact_id := null;
    if v_email is not null then
      select id into v_contact_id from contacts where email_normalized = v_email limit 1;
    end if;
    if v_contact_id is null and public.normalize_phone(v_phone) is not null then
      select id into v_contact_id from contacts where phone_digits = public.normalize_phone(v_phone) limit 1;
    end if;
    if v_contact_id is null then
      select c.id into v_contact_id from contacts c
       where c.normalized_name = lower(regexp_replace(trim(v_name), '\s+', ' ', 'g'))
         and ((v_company is not null and lower(trim(coalesce(c.company_or_brokerage, ''))) = lower(v_company))
              or (v_addr is not null and exists (
                    select 1 from properties p where p.contact_id = c.id
                       and p.normalized_address = upper(regexp_replace(regexp_replace(v_addr, '[^A-Za-z0-9 ]', '', 'g'), '\s+', ' ', 'g')))))
       limit 1;
    end if;

    if v_contact_id is null then
      insert into contacts (full_name, company_or_brokerage, role, email, phone, mailing_address, notes, source_tags, legacy_ref)
      values (v_name, v_company, coalesce(v_role, 'property_owner'), v_email, v_phone,
              nullif(trim(coalesce(r->>'mailing_address', '')), ''), nullif(trim(coalesce(r->>'notes', '')), ''),
              array_remove(array[nullif(r->>'source_tag', '')], null), v_legacy)
      on conflict (legacy_ref) do nothing
      returning id into v_contact_id;
      if v_contact_id is null then v_skipped := v_skipped + 1; continue; end if;
      v_created := v_created + 1;
    else
      -- Merge: fill gaps only, never overwrite existing verified fields
      update contacts set
        email = coalesce(email_normalized, case when v_email is not null and not exists
                   (select 1 from contacts x where x.email_normalized = v_email) then v_email end),
        phone = coalesce(nullif(phone, ''), v_phone),
        company_or_brokerage = coalesce(nullif(company_or_brokerage, ''), v_company),
        mailing_address = coalesce(nullif(mailing_address, ''), nullif(trim(coalesce(r->>'mailing_address', '')), '')),
        role = case when role = 'property_owner' and v_role is not null then v_role else role end,
        source_tags = case when nullif(r->>'source_tag', '') is null or (r->>'source_tag') = any(source_tags)
                           then source_tags else source_tags || (r->>'source_tag') end
      where id = v_contact_id;
      v_merged := v_merged + 1;
    end if;

    if v_addr is null then continue; end if;

    v_city := nullif(trim(coalesce(r->>'city', '')), '');
    v_zip := nullif(trim(coalesce(r->>'zip_code', '')), '');
    v_county := public.tampa_bay_county_for(v_city, v_zip, r->>'county');
    v_dom := case when (r->>'days_on_market') ~ '^\d+$' then (r->>'days_on_market')::int end;
    v_year := case when (r->>'year_built') ~ '^\d{4}$' then (r->>'year_built')::int end;
    v_value := case when regexp_replace(coalesce(r->>'list_or_est_value', ''), '[^0-9.]', '', 'g') ~ '^\d+(\.\d+)?$'
                    then regexp_replace(r->>'list_or_est_value', '[^0-9.]', '', 'g')::numeric end;
    begin v_sale := nullif(r->>'last_sale_date', '')::date; exception when others then v_sale := null; end;

    insert into properties (contact_id, street_address, city, state, county, zip_code, property_type,
                            days_on_market, list_or_est_value, year_built, last_sale_date, source_tag, source_file)
    values (v_contact_id, v_addr, v_city, coalesce(nullif(r->>'state', ''), 'FL'), v_county, v_zip,
            nullif(r->>'property_type', ''), v_dom, v_value, v_year, v_sale,
            nullif(r->>'source_tag', ''), nullif(r->>'source_file', ''))
    on conflict (contact_id, normalized_address) do update set
      days_on_market = coalesce(excluded.days_on_market, properties.days_on_market),
      list_or_est_value = coalesce(properties.list_or_est_value, excluded.list_or_est_value),
      year_built = coalesce(properties.year_built, excluded.year_built),
      last_sale_date = coalesce(excluded.last_sale_date, properties.last_sale_date),
      zip_code = coalesce(properties.zip_code, excluded.zip_code),
      city = coalesce(properties.city, excluded.city)
    returning id, (xmax = 0) into v_property_id, v_inserted;
    if v_inserted then v_props_new := v_props_new + 1; else v_props_existing := v_props_existing + 1; end if;

    -- Vertical tags: explicit (record + batch default) plus data-driven triggers
    v_verticals := coalesce(p_default_verticals, '{}')
      || coalesce(array(select jsonb_array_elements_text(case when jsonb_typeof(r->'verticals') = 'array' then r->'verticals' else '[]'::jsonb end)), '{}');
    if v_dom is not null and v_dom >= 90 then v_verticals := v_verticals || 'property_management'::text; end if;
    if v_year is not null and v_year < 1990 then v_verticals := v_verticals || 'plumbing'::text; end if;
    if v_sale is not null and v_sale >= current_date - 180 then
      v_verticals := v_verticals || array['home_security', 'solar'];
    end if;

    foreach v_vert in array v_verticals loop
      if v_vert = any(enum_range(null::public.remp_vertical)::text[]) then
        insert into property_verticals (property_id, vertical)
        values (v_property_id, v_vert::public.remp_vertical)
        on conflict (property_id, vertical) do nothing;
        get diagnostics v_n = row_count;
        v_tags := v_tags + v_n;
      end if;
    end loop;
  end loop;

  return jsonb_build_object(
    'contacts_created', v_created, 'contacts_merged', v_merged, 'skipped', v_skipped,
    'properties_added', v_props_new, 'properties_updated', v_props_existing, 'vertical_tags_added', v_tags);
end $$;

-- =====================================================================
-- Icebreaker engine RPCs
-- =====================================================================

-- Claim the next batch, grouped by contact. p_preview = true returns the same rows without locking.
create or replace function public.claim_icebreaker_batch(p_batch_size integer default 10, p_preview boolean default false)
returns table (
  contact_id uuid, full_name text, first_name text, company_or_brokerage text, role public.contact_role,
  email text, unsubscribe_token uuid, primary_vertical public.remp_vertical, grouped_properties jsonb)
language plpgsql security definer set search_path = public as $$
declare v_cooldown integer; v_ids uuid[];
begin
  select cooldown_days into v_cooldown from system_settings where id = 1;

  select array_agg(e.id) into v_ids from (
    select c.id from contacts c
     where c.status in ('ready', 'warming')
       and not c.do_not_contact and not c.email_bounced
       and c.email_normalized is not null
       and (c.claimed_at is null or c.claimed_at < now() - interval '30 minutes')
       and (c.last_contacted_at is null or c.last_contacted_at < now() - make_interval(days => v_cooldown))
       and not public.is_suppressed(c.email, c.phone)
       and exists (select 1 from properties p join property_verticals pv on pv.property_id = p.id
                    where p.contact_id = c.id and pv.route_status = 'queued'
                      and p.county in ('Hillsborough', 'Pinellas', 'Pasco'))
     order by c.created_at asc
     limit greatest(p_batch_size, 0)
     for update of c skip locked
  ) e;

  if v_ids is null then return; end if;
  if not p_preview then
    update contacts set claimed_at = now() where id = any(v_ids);
  end if;

  return query
  with pv_first as (
    select distinct on (p.contact_id) p.contact_id, pv.vertical
      from properties p join property_verticals pv on pv.property_id = p.id
     where p.contact_id = any(v_ids) and pv.route_status = 'queued'
       and p.county in ('Hillsborough', 'Pinellas', 'Pasco')
     order by p.contact_id, pv.created_at, pv.vertical
  )
  select c.id, c.full_name, public.first_name_of(c.full_name), c.company_or_brokerage, c.role,
         c.email_normalized, c.unsubscribe_token, f.vertical,
         (select jsonb_agg(jsonb_build_object(
                    'property_id', p.id, 'street_address', p.street_address, 'city', p.city,
                    'county', p.county, 'zip_code', p.zip_code, 'days_on_market', p.days_on_market,
                    'year_built', p.year_built, 'source_tag', p.source_tag)
                  order by p.days_on_market desc nulls last, p.created_at)
            from properties p join property_verticals pv on pv.property_id = p.id
           where p.contact_id = c.id and pv.vertical = f.vertical and pv.route_status = 'queued'
             and p.county in ('Hillsborough', 'Pinellas', 'Pasco'))
    from contacts c join pv_first f on f.contact_id = c.id;
end $$;

-- Record a send (or failure) atomically
create or replace function public.record_icebreaker_send(
  p_contact_id uuid, p_vertical public.remp_vertical, p_property_ids uuid[], p_template_key text,
  p_subject text, p_body text, p_recipient text, p_success boolean, p_error text default null, p_is_test boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into outreach_logs (contact_id, vertical, template_key, properties_included, subject_line, body_preview,
                             recipient_email, delivery_status, error_message, is_test)
  values (p_contact_id, p_vertical, p_template_key,
          coalesce((select jsonb_agg(jsonb_build_object('property_id', p.id, 'street_address', p.street_address, 'city', p.city))
                      from properties p where p.id = any(p_property_ids)), '[]'::jsonb),
          p_subject, left(p_body, 4000), p_recipient,
          case when p_success then 'sent' else 'failed' end, p_error, p_is_test);

  if p_success then
    update property_verticals set route_status = 'sent', sent_at = now()
     where property_id = any(p_property_ids) and vertical = p_vertical and route_status = 'queued';
    update contacts set last_contacted_at = now(), claimed_at = null,
           status = case when status in ('ready', 'warming') then 'warming' else status end
     where id = p_contact_id;
    update system_settings set sends_today_count = sends_today_count + 1 where id = 1;
  else
    update contacts set claimed_at = null where id = p_contact_id;
  end if;
end $$;

-- Reply / bounce / unsubscribe events coming back from Gmail (Apps Script)
create or replace function public.apply_mail_event(p_type text, p_email text, p_detail text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_contact contacts%rowtype; v_log uuid;
begin
  select * into v_contact from contacts where email_normalized = public.normalize_email(p_email) limit 1;
  if not found then return jsonb_build_object('matched', false); end if;

  select id into v_log from outreach_logs where contact_id = v_contact.id order by sent_at desc limit 1;

  if p_type = 'reply' then
    if v_log is not null then
      update outreach_logs set delivery_status = 'replied', reply_detected_at = now() where id = v_log;
    else
      update contacts set status = 'replied', replied_at = now() where id = v_contact.id
        and status not in ('dnc', 'converted_owners_deck');
    end if;
    update property_verticals pv set route_status = 'replied'
      from properties p where p.id = pv.property_id and p.contact_id = v_contact.id and pv.route_status = 'sent';
  elsif p_type = 'bounce' then
    if v_log is not null then update outreach_logs set delivery_status = 'bounced', error_message = left(p_detail, 500) where id = v_log; end if;
    update contacts set email_bounced = true, claimed_at = null,
           status = case when status in ('ready', 'warming') then 'needs_enrichment' else status end,
           notes = concat_ws(E'\n', notes, 'Email bounced ' || to_char(now(), 'YYYY-MM-DD'))
     where id = v_contact.id;
  elsif p_type = 'unsubscribe' then
    update contacts set do_not_contact = true, claimed_at = null where id = v_contact.id;
  else
    raise exception 'Unknown mail event type %', p_type;
  end if;
  return jsonb_build_object('matched', true, 'contact_id', v_contact.id);
end $$;

-- Public unsubscribe link (token only, no login)
create or replace function public.unsubscribe_by_token(p_token uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_email text;
begin
  update contacts set do_not_contact = true, claimed_at = null
   where unsubscribe_token = p_token returning id, email_normalized into v_id, v_email;
  if v_id is null then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'email_hint',
    case when v_email is null then null else left(v_email, 2) || '***@' || split_part(v_email, '@', 2) end);
end $$;

-- Daily counter reset (called by the worker before each run)
create or replace function public.reset_daily_counter_if_needed()
returns void language sql security definer set search_path = public as $$
  update system_settings
     set sends_today_count = 0,
         last_counter_reset_date = (now() at time zone timezone)::date
   where id = 1 and last_counter_reset_date < (now() at time zone timezone)::date;
$$;

-- Secrets for the mail pipeline live in Vault, never in the browser
create or replace function public.set_remp_secret(p_name text, p_value text)
returns void language plpgsql security definer set search_path = public, vault as $$
declare v_id uuid;
begin
  if not public.is_admin_or_manager() then raise exception 'Admins/managers only'; end if;
  if p_name not in ('remp_apps_script_url', 'remp_apps_script_secret') then raise exception 'Unknown secret %', p_name; end if;
  select id into v_id from vault.secrets where name = p_name;
  if v_id is null then perform vault.create_secret(p_value, p_name);
  else perform vault.update_secret(v_id, p_value); end if;
end $$;

create or replace function public.remp_secret_status()
returns jsonb language sql security definer set search_path = public, vault as $$
  select case when public.is_active_staff() then jsonb_build_object(
    'apps_script_url', exists (select 1 from vault.decrypted_secrets where name = 'remp_apps_script_url' and coalesce(decrypted_secret, '') <> ''),
    'apps_script_secret', exists (select 1 from vault.decrypted_secrets where name = 'remp_apps_script_secret' and coalesce(decrypted_secret, '') <> ''))
  else null end;
$$;

create or replace function public.get_remp_secret(p_name text)
returns text language sql security definer set search_path = public, vault as $$
  select decrypted_secret from vault.decrypted_secrets where name = p_name limit 1;
$$;

-- Dashboard counts
create or replace function public.remp_dashboard_stats()
returns jsonb language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'contacts', (select count(*) from contacts),
    'by_status', (select jsonb_object_agg(status, n) from (select status, count(*) n from contacts group by status) s),
    'queued_ready', (select count(distinct c.id) from contacts c join properties p on p.contact_id = c.id
                       join property_verticals pv on pv.property_id = p.id
                      where c.status in ('ready', 'warming') and pv.route_status = 'queued'
                        and p.county in ('Hillsborough', 'Pinellas', 'Pasco')),
    'by_vertical', (select jsonb_object_agg(vertical, n) from (select vertical, count(*) n from property_verticals group by vertical) v),
    'sent_today', (select count(*) from outreach_logs where delivery_status <> 'failed' and not is_test
                     and sent_at >= date_trunc('day', now() at time zone 'America/New_York') at time zone 'America/New_York'),
    'replies_open', (select count(*) from contacts where status = 'replied'));
$$;

-- =====================================================================
-- Security: staff-only access (re-uses existing staff helpers)
-- =====================================================================
alter table public.system_settings enable row level security;
alter table public.contacts enable row level security;
alter table public.properties enable row level security;
alter table public.property_verticals enable row level security;
alter table public.outreach_logs enable row level security;
alter table public.email_templates enable row level security;

do $$ declare t text; begin
  foreach t in array array['contacts', 'properties', 'property_verticals', 'outreach_logs', 'email_templates'] loop
    execute format('drop policy if exists "staff read %1$s" on public.%1$I', t);
    execute format('create policy "staff read %1$s" on public.%1$I for select to authenticated using (public.is_active_staff())', t);
    execute format('drop policy if exists "staff insert %1$s" on public.%1$I', t);
    execute format('create policy "staff insert %1$s" on public.%1$I for insert to authenticated with check (public.is_active_staff())', t);
    execute format('drop policy if exists "staff update %1$s" on public.%1$I', t);
    execute format('create policy "staff update %1$s" on public.%1$I for update to authenticated using (public.is_active_staff()) with check (public.is_active_staff())', t);
    execute format('drop policy if exists "managers delete %1$s" on public.%1$I', t);
    execute format('create policy "managers delete %1$s" on public.%1$I for delete to authenticated using (public.is_admin_or_manager())', t);
  end loop;
end $$;

drop policy if exists "staff read settings" on public.system_settings;
create policy "staff read settings" on public.system_settings for select to authenticated using (public.is_active_staff());
drop policy if exists "managers update settings" on public.system_settings;
create policy "managers update settings" on public.system_settings for update to authenticated
  using (public.is_admin_or_manager()) with check (public.is_admin_or_manager());

-- Function grants: lock down engine internals to the service role
revoke all on function public.claim_icebreaker_batch(integer, boolean) from public, anon, authenticated;
revoke all on function public.record_icebreaker_send(uuid, public.remp_vertical, uuid[], text, text, text, text, boolean, text, boolean) from public, anon, authenticated;
revoke all on function public.apply_mail_event(text, text, text) from public, anon, authenticated;
revoke all on function public.get_remp_secret(text) from public, anon, authenticated;
revoke all on function public.reset_daily_counter_if_needed() from public, anon, authenticated;
revoke all on function public.set_remp_secret(text, text) from public, anon;
revoke all on function public.ingest_leads(jsonb, text[]) from public, anon;
revoke all on function public.remp_secret_status() from public, anon;
revoke all on function public.remp_dashboard_stats() from public, anon;
grant execute on function public.claim_icebreaker_batch(integer, boolean) to service_role;
grant execute on function public.record_icebreaker_send(uuid, public.remp_vertical, uuid[], text, text, text, text, boolean, text, boolean) to service_role;
grant execute on function public.apply_mail_event(text, text, text) to service_role;
grant execute on function public.get_remp_secret(text) to service_role;
grant execute on function public.reset_daily_counter_if_needed() to service_role;
grant execute on function public.set_remp_secret(text, text) to authenticated;
grant execute on function public.ingest_leads(jsonb, text[]) to authenticated, service_role;
grant execute on function public.remp_secret_status() to authenticated;
grant execute on function public.remp_dashboard_stats() to authenticated;
revoke all on function public.unsubscribe_by_token(uuid) from public;
grant execute on function public.unsubscribe_by_token(uuid) to anon, authenticated;
