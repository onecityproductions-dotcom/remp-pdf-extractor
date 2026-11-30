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

/**
 * Push extracted records to Supabase in chunks of 100 rows.
 */
export async function pushRecordsToSupabase(records, extractionProfile, onProgress) {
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
    const { error } = await supabase
      .from('remp_extracted_records')
      .insert(chunk);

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
