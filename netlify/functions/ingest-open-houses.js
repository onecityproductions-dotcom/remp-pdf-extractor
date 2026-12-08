import { createClient } from '@supabase/supabase-js';

const CORE_SOUTH_TAMPA_ZIPS = new Set(['33611', '33616', '33629', '33609', '33606', '33621']);

function getEnv(name) {
  if (typeof Netlify !== 'undefined' && Netlify.env && typeof Netlify.env.get === 'function') {
    return Netlify.env.get(name);
  }
  return process.env[name];
}

function asString(val) {
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

function normalizePhone(raw) {
  const digits = asString(raw).replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) return digits.slice(1);
  if (digits.length === 10) return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  return asString(raw);
}

function normalizeDate(raw) {
  const s = asString(raw);
  if (!s) return new Date().toISOString().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const parsed = Date.parse(s);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

function getDayName(isoDate) {
  const d = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return 'Saturday';
  return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getUTCDay()];
}

export function normalizeOpenHouseRow(raw) {
  const ext = raw.extracted_entities || {};
  const person = ext.target_person || {};
  const prop = ext.associated_property || {};
  const aff = ext.professional_affiliation || {};
  const custom = ext.custom_fields || {};

  const agentFullName = asString(
    raw.agent_full_name || raw.agent_name || raw.listing_agent || person.full_name
  );
  const agentFirstName =
    asString(raw.agent_first_name) || agentFullName.split(/\s+/)[0] || 'Agent';
  const agentEmail = asString(
    raw.agent_email || raw.email || raw.listing_agent_email || person.email
  ).toLowerCase();
  const agentPhone = normalizePhone(
    raw.agent_phone || raw.phone || raw.listing_agent_phone || person.phone
  );
  const brokerage = asString(
    raw.brokerage || raw.office_name || aff.brokerage_or_entity
  );
  const propertyAddress = asString(
    raw.property_address || raw.address || raw.street_address || prop.street_address
  );
  const city = asString(raw.city || prop.city) || 'Tampa';
  const zipCode = asString(raw.zip_code || raw.zip || prop.zip_code).slice(0, 5);
  const openHouseDate = normalizeDate(
    raw.open_house_date || raw.date || custom.open_house_date
  );
  const openHouseDay = asString(raw.open_house_day) || getDayName(openHouseDate);
  const startTime = asString(raw.start_time || custom.start_time || '1:00 PM');
  const endTime = asString(raw.end_time || custom.end_time || '4:00 PM');
  const mlsNumber = asString(raw.mls_number || raw.mls || custom.mls_number);

  if (!agentEmail || !propertyAddress) {
    return null;
  }

  const distanceTier = CORE_SOUTH_TAMPA_ZIPS.has(zipCode)
    ? 'Core South Tampa'
    : 'Extended Tampa Bay';

  const bookingUrl = `https://jacquicakes.netlify.app/?agent=${encodeURIComponent(
    agentFullName || agentFirstName
  )}&email=${encodeURIComponent(agentEmail)}&address=${encodeURIComponent(
    propertyAddress
  )}&date=${encodeURIComponent(openHouseDate)}`;

  return {
    mls_number: mlsNumber || null,
    agent_first_name: agentFirstName,
    agent_full_name: agentFullName || agentFirstName,
    agent_email: agentEmail,
    agent_phone: agentPhone || null,
    brokerage: brokerage || null,
    property_address: propertyAddress,
    city,
    zip_code: zipCode || null,
    open_house_day: openHouseDay,
    open_house_date: openHouseDate,
    start_time: startTime,
    end_time: endTime,
    distance_tier: distanceTier,
    outreach_status: asString(raw.outreach_status) || 'new',
    booking_url: bookingUrl,
    notes: asString(raw.notes) || null,
  };
}

export async function handler(event) {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed' }) };
  }

  const supabaseUrl = getEnv('SUPABASE_URL') || getEnv('VITE_SUPABASE_URL');
  const supabaseKey =
    getEnv('SUPABASE_SERVICE_ROLE_KEY') ||
    getEnv('SUPABASE_ANON_KEY') ||
    getEnv('VITE_SUPABASE_ANON_KEY');

  if (!supabaseUrl || !supabaseKey) {
    return {
      statusCode: 500,
      body: JSON.stringify({ error: 'Supabase credentials not configured.' }),
    };
  }

  try {
    const body = JSON.parse(event.body || '{}');
    const rawItems = Array.isArray(body.records)
      ? body.records
      : Array.isArray(body.results)
      ? body.results
      : Array.isArray(body)
      ? body
      : [body];

    const normalized = rawItems.map(normalizeOpenHouseRow).filter(Boolean);
    if (normalized.length === 0) {
      return {
        statusCode: 400,
        body: JSON.stringify({
          error: 'No valid rows found (each row requires agent_email and property_address).',
        }),
      };
    }

    const supabase = createClient(supabaseUrl, supabaseKey);
    const CHUNK = 200;
    const upserted = [];

    for (let i = 0; i < normalized.length; i += CHUNK) {
      const { data, error } = await supabase
        .from('open_house_leads')
        .upsert(normalized.slice(i, i + CHUNK), {
          onConflict: 'agent_email,property_address,open_house_date',
          ignoreDuplicates: false,
        })
        .select();
      if (error) throw new Error(error.message);
      if (data) upserted.push(...data);
    }

    return {
      statusCode: 200,
      body: JSON.stringify({
        ok: true,
        ingestedCount: upserted.length,
        leads: upserted,
      }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      body: JSON.stringify({
        error: err instanceof Error ? err.message : 'Open house ingestion failed.',
      }),
    };
  }
}
