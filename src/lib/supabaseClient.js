import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    !supabaseUrl.includes('your-project-ref') &&
    !supabaseAnonKey.includes('your-supabase-anon-key')
);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

export function normalizeAddressKey(streetAddress) {
  return String(streetAddress || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, '')
    .replace(/\s+/g, ' ');
}

/**
 * Fetch normalized street addresses already stored in Supabase for deduplication.
 */
export async function fetchExistingPropertyAddresses() {
  if (!supabase) return new Set();

  const existing = new Set();
  const [rempRes, scrapedRes] = await Promise.all([
    supabase.from('remp_extracted_records').select('property_street_address').limit(5000),
    supabase.from('scraped_leads').select('street_address').limit(5000),
  ]);

  for (const row of rempRes.data || []) {
    const key = normalizeAddressKey(row.property_street_address);
    if (key) existing.add(key);
  }
  for (const row of scrapedRes.data || []) {
    const key = normalizeAddressKey(row.street_address);
    if (key) existing.add(key);
  }

  return existing;
}

/**
 * Fetch leads from Supabase `scraped_leads` (paginated in 1,000-row pages)
 * and map them into strict REMP records preserving `industry_id` and `profile_id`.
 */
export async function fetchLeadsFromSupabase(limit = 2000) {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }

  const allRows = [];
  const pageSize = 1000;
  for (let offset = 0; offset < limit; offset += pageSize) {
    const end = Math.min(offset + pageSize - 1, limit - 1);
    const { data, error } = await supabase
      .from('scraped_leads')
      .select('*')
      .order('created_at', { ascending: false })
      .range(offset, end);

    if (error) {
      throw new Error(`Failed to load leads from Supabase: ${error.message}`);
    }
    if (!data || data.length === 0) break;
    allRows.push(...data);
    if (data.length < pageSize) break;
  }

  return allRows.map((row) => {
    const rawMeta = row.raw_payload?.meta_data ?? {};
    return {
      document_type: row.raw_payload?.document_type || 'Auto-Fed Lead',
      extracted_entities: {
        target_person: {
          full_name: row.full_name || '',
          email: row.email || '',
          phone: row.phone || '',
        },
        associated_property: {
          street_address: row.street_address || '',
          city: row.city || '',
          state: row.state || '',
          zip_code: row.zip_code || '',
        },
        professional_affiliation: {
          brokerage_or_entity: row.entity_name || '',
          role: row.enrichment_status || 'Lead',
        },
      },
      meta_data: {
        lead_uid: row.id || crypto.randomUUID(),
        from_supabase: Boolean(row.id),
        industry_id: rawMeta.industry_id || 'real_estate',
        profile_id: rawMeta.profile_id || 'Absentee Homeowner',
        source_file: row.source_file || 'Supabase Auto-Feeder',
        processing_timestamp: row.enriched_at || row.created_at || new Date().toISOString(),
        lead_score: rawMeta.lead_score || (row.email && row.phone ? 85 : 55),
        distress_signals: Array.isArray(rawMeta.distress_signals) ? rawMeta.distress_signals : [],
        dnc_status: row.dnc_status || 'pending',
        enrichment_provider: row.enrichment_provider || '',
        exported_at: row.exported_at || null,
        sold_to: row.sold_to || '',
        sold_at: row.sold_at || null,
        eligible_verticals: Array.isArray(row.eligible_verticals)
          ? row.eligible_verticals
          : Array.isArray(rawMeta.eligible_verticals)
          ? rawMeta.eligible_verticals
          : [],
        telecom_status: row.telecom_status || rawMeta.telecom_status || 'unpitched',
        telecom_audit_data:
          row.telecom_audit_data && Object.keys(row.telecom_audit_data).length > 0
            ? row.telecom_audit_data
            : rawMeta.telecom_audit_data || {},
        telecom_consent_at: row.telecom_consent_at || rawMeta.telecom_consent_at || null,
      },
    };
  });
}

/**
 * Mark leads in Supabase `scraped_leads` as exported (or sold) so you never double-sell.
 */
export async function markSupabaseLeadsExported(leadIds, soldTo = '') {
  if (!supabase || !Array.isArray(leadIds) || leadIds.length === 0) return 0;
  const now = new Date().toISOString();
  const payload = soldTo
    ? { exported_at: now, sold_to: soldTo, sold_at: now, campaign_status: 'sold' }
    : { exported_at: now };

  const CHUNK = 100;
  for (let i = 0; i < leadIds.length; i += CHUNK) {
    await supabase.from('scraped_leads').update(payload).in('id', leadIds.slice(i, i + CHUNK));
  }
  return leadIds.length;
}

/**
 * Update Verizon / Telecom pipeline status and assigned team rep in `scraped_leads`.
 */
export async function updateTelecomLeadsInSupabase(leadIds, { telecomStatus, assignedRep } = {}) {
  if (!supabase || !Array.isArray(leadIds) || leadIds.length === 0) return 0;
  const payload = {};
  if (telecomStatus) payload.telecom_status = telecomStatus;
  if (typeof assignedRep === 'string' && assignedRep.trim()) {
    payload.sold_to = assignedRep.trim();
    payload.sold_at = new Date().toISOString();
  }
  if (Object.keys(payload).length === 0) return 0;

  const CHUNK = 100;
  for (let i = 0; i < leadIds.length; i += CHUNK) {
    const { error } = await supabase
      .from('scraped_leads')
      .update(payload)
      .in('id', leadIds.slice(i, i + CHUNK));
    if (error) {
      throw new Error(`Failed to update telecom leads: ${error.message}`);
    }
  }
  return leadIds.length;
}

/**
 * Update a lead's phone and/or email in `scraped_leads` after manual lookup / enrichment.
 */
export async function updateLeadContactInSupabase(leadId, { phone, email } = {}) {
  if (!supabase || !leadId) return false;
  const cleanPhone = typeof phone === 'string' ? phone.trim() : '';
  const cleanEmail = typeof email === 'string' ? email.trim() : '';
  const payload = {
    phone: cleanPhone || null,
    email: cleanEmail || null,
    enriched_at: new Date().toISOString(),
  };
  if (cleanPhone && cleanEmail) {
    payload.enrichment_status = 'Enriched';
  } else if (cleanPhone || cleanEmail) {
    payload.enrichment_status = 'Partial';
  }
  const { error } = await supabase.from('scraped_leads').update(payload).eq('id', leadId);
  if (error) {
    throw new Error(`Failed to update lead contact: ${error.message}`);
  }
  return true;
}

/**
 * Bulk-insert Hillsborough County sales comps (from downloads.hcpafl.org CSV) into `hcpa_sales_comps`.
 */
export async function importHcpaCompsToSupabase(rows) {
  if (!supabase) throw new Error('Supabase is not configured.');
  if (!Array.isArray(rows) || rows.length === 0) return 0;

  const CHUNK = 200;
  let inserted = 0;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    const { error } = await supabase.from('hcpa_sales_comps').insert(chunk);
    if (error) throw new Error(`HCPA comps import failed: ${error.message}`);
    inserted += chunk.length;
  }
  return inserted;
}

/**
 * Push extracted records to either `remp_extracted_records` or `scraped_leads` in chunks of 100 rows.
 */
export async function pushRecordsToSupabase(
  records,
  extractionProfile,
  onProgress,
  targetTable = 'remp_extracted_records'
) {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file.'
    );
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new Error('No extracted records available to sync.');
  }

  const rows = records.map((record) => {
    const person = record.extracted_entities?.target_person ?? {};
    const property = record.extracted_entities?.associated_property ?? {};
    const affiliation = record.extracted_entities?.professional_affiliation ?? {};
    const customFields = record.extracted_entities?.custom_fields ?? {};

    if (targetTable === 'scraped_leads') {
      return {
        full_name: person.full_name || '',
        email: person.email || null,
        phone: person.phone || null,
        street_address: property.street_address || '',
        city: property.city || '',
        state: property.state || '',
        zip_code: property.zip_code || '',
        mailing_address: customFields.mailing_address || '',
        mailing_state: customFields.mailing_state || '',
        entity_name: affiliation.brokerage_or_entity || '',
        enrichment_status: person.email && person.phone ? 'complete' : 'pending',
        campaign_status: person.email ? 'pending' : 'awaiting_enrichment',
        source_file: record.meta_data?.source_file || '',
        raw_payload: record,
      };
    }

    return {
      document_type: record.document_type || 'Unknown Document',
      extraction_profile: extractionProfile,
      target_full_name: person.full_name || '',
      target_email: person.email || '',
      target_phone: person.phone || '',
      property_street_address: property.street_address || '',
      property_city: property.city || '',
      property_state: property.state || '',
      property_zip_code: property.zip_code || '',
      affiliation_entity: affiliation.brokerage_or_entity || '',
      affiliation_role: affiliation.role || '',
      custom_fields: customFields,
      raw_payload: record,
      source_file: record.meta_data?.source_file || '',
      processing_timestamp:
        record.meta_data?.processing_timestamp || new Date().toISOString(),
    };
  });

  const CHUNK_SIZE = 100;
  let synced = 0;

  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE);
    const { error } = await supabase.from(targetTable).insert(chunk);

    if (error) {
      throw new Error(`Supabase sync failed at row ${i + 1}: ${error.message}`);
    }

    synced += chunk.length;
    if (onProgress) {
      onProgress(synced, rows.length);
    }
  }

  return synced;
}
