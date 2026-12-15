-- One-time copy of legacy leads into the new contacts/properties model.
-- Old tables are left untouched. Safe to re-run (legacy_ref + dedupe keep it idempotent).
-- Only real-estate-relevant legacy segments get a vertical tag; everything else is stored but never emailed.

create or replace function public.legacy_verticals(p_industry text, p_profile text)
returns jsonb language sql immutable as $$
  select case
    when p_industry = 'real_estate' and p_profile ilike '%absentee%' then '["property_management"]'
    when p_industry = 'real_estate' and (p_profile ilike '%stale%' or p_profile ilike '%realtor%') then '["property_management"]'
    when p_industry = 'real_estate' and (p_profile ilike '%probate%' or p_profile ilike '%foreclos%' or p_profile ilike '%tax%') then '["selling"]'
    when p_industry = 'real_estate' and p_profile ilike '%commercial%' then '["property_management"]'
    when p_industry = 'loans' and (p_profile ilike '%refi%' or p_profile ilike '%dscr%' or p_profile ilike '%mortgage%' or p_profile ilike '%investor%') then '["loans"]'
    when p_industry = 'home_services' and p_profile ilike '%roof%' then '["roofing"]'
    when p_industry = 'home_services' and p_profile ilike '%plumb%' then '["plumbing"]'
    when p_industry = 'solar' then '["solar"]'
    else '[]' end::jsonb
$$;

-- remp_extracted_records
select public.ingest_leads(jsonb_agg(jsonb_build_object(
  'legacy_ref', 'rer:' || r.id,
  'full_name', r.target_full_name, 'email', r.target_email, 'phone', r.target_phone,
  'company_or_brokerage', r.affiliation_entity,
  'role', case when r.extraction_profile ilike '%realtor%' or r.affiliation_role ilike '%agent%' or r.affiliation_role ilike '%broker%'
               then 'listing_agent' when r.extraction_profile ilike '%commercial%' then 'commercial_owner' else null end,
  'street_address', r.property_street_address, 'city', r.property_city, 'state', r.property_state, 'zip_code', r.property_zip_code,
  'days_on_market', r.custom_fields->>'days_on_market', 'year_built', r.custom_fields->>'year_built',
  'mailing_address', r.custom_fields->>'mailing_address',
  'source_tag', 'legacy:' || coalesce(r.raw_payload->'meta_data'->>'industry_id', 'unknown') || '/' || r.extraction_profile,
  'source_file', r.source_file,
  'verticals', public.legacy_verticals(r.raw_payload->'meta_data'->>'industry_id', r.extraction_profile))))
from public.remp_extracted_records r;

-- scraped_leads
select public.ingest_leads(jsonb_agg(jsonb_build_object(
  'legacy_ref', 'sl:' || s.id,
  'full_name', s.full_name, 'email', s.email, 'phone', s.phone, 'company_or_brokerage', s.entity_name,
  'street_address', s.street_address, 'city', s.city, 'state', s.state, 'zip_code', s.zip_code,
  'mailing_address', s.mailing_address,
  'source_tag', 'legacy:' || coalesce(s.raw_payload->'meta_data'->>'industry_id', 'unknown') || '/' || coalesce(s.raw_payload->'meta_data'->>'profile_id', ''),
  'source_file', s.source_file,
  'verticals', public.legacy_verticals(s.raw_payload->'meta_data'->>'industry_id', s.raw_payload->'meta_data'->>'profile_id'))))
from public.scraped_leads s;

-- open_house_leads (listing agents; untagged until you pick a campaign)
select public.ingest_leads(jsonb_agg(jsonb_build_object(
  'legacy_ref', 'oh:' || o.id,
  'full_name', o.agent_full_name, 'email', o.agent_email, 'phone', o.agent_phone, 'company_or_brokerage', o.brokerage,
  'role', 'listing_agent', 'street_address', o.property_address, 'city', o.city, 'zip_code', o.zip_code,
  'source_tag', 'legacy:open_house', 'notes', o.notes)))
from public.open_house_leads o;
