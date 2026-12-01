import { GoogleGenAI } from '@google/genai';
import { createClient } from '@supabase/supabase-js';

function getEnv(name) {
  if (typeof Netlify !== 'undefined' && Netlify.env && typeof Netlify.env.get === 'function') {
    return Netlify.env.get(name);
  }
  return process.env[name];
}

function asString(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function normalizeAddressKey(streetAddress) {
  return asString(streetAddress)
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, '')
    .replace(/\s+/g, ' ');
}

function getSupabaseAdmin() {
  const url = getEnv('SUPABASE_URL') || getEnv('VITE_SUPABASE_URL');
  const key =
    getEnv('SUPABASE_SECRET_KEY') ||
    getEnv('SUPABASE_SERVICE_ROLE_KEY') ||
    getEnv('SUPABASE_PUBLISHABLE_KEY') ||
    getEnv('VITE_SUPABASE_ANON_KEY');

  if (!url || !key) {
    throw new Error('Missing Supabase credentials in Netlify environment variables.');
  }
  return createClient(url, key);
}

async function extractFromRawText(rawText, profile = 'Inbound Lead') {
  const apiKey = getEnv('GEMINI_API_KEY');
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is required to parse unstructured rawText.');
  }

  const ai = new GoogleGenAI({ apiKey });
  const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['full_name', 'email', 'phone', 'street_address', 'city', 'state', 'zip_code', 'entity_name'],
    properties: {
      full_name: { type: 'string' },
      email: { type: 'string' },
      phone: { type: 'string' },
      street_address: { type: 'string' },
      city: { type: 'string' },
      state: { type: 'string' },
      zip_code: { type: 'string' },
      entity_name: { type: 'string' },
    },
  };

  const interaction = await ai.interactions.create({
    model: getEnv('GEMINI_MODEL') || 'gemini-3.5-flash-lite',
    store: false,
    input: [
      `Extract structured lead contact & address info for profile "${profile}".`,
      'Return ONLY JSON. Use "" for missing fields.',
      '',
      rawText.slice(0, 20000),
    ].join('\n'),
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema,
    },
  });

  const cleaned = String(interaction.output_text || '{}')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '');
  return JSON.parse(cleaned);
}

function mapOpenDataRow(row, sourceUrl) {
  // Handle FDIC BankFind shape ({ data: { NAME, ADDRESS, CITY, STALP, ZIP, WEBADDR } })
  if (row?.data && row.data.NAME && row.data.ADDRESS) {
    const d = row.data;
    return {
      full_name: asString(d.NAME),
      email: null,
      phone: null,
      street_address: asString(d.ADDRESS),
      city: asString(d.CITY),
      state: asString(d.STALP) || 'FL',
      zip_code: asString(d.ZIP).slice(0, 5),
      entity_name: asString(d.NAME),
      source_file: sourceUrl,
    };
  }

  // Handle NPPES NPI Registry shape ({ number, basic, addresses })
  if (row?.basic && Array.isArray(row?.addresses)) {
    const basic = row.basic;
    const locAddr = row.addresses.find((a) => a.address_purpose === 'LOCATION') || row.addresses[0] || {};
    const first = asString(basic.authorized_official_first_name || basic.first_name);
    const last = asString(basic.authorized_official_last_name || basic.last_name);
    const fullName = [first, last].filter(Boolean).join(' ');
    return {
      full_name: fullName || asString(basic.organization_name),
      email: null,
      phone: asString(basic.authorized_official_telephone_number || locAddr.telephone_number) || null,
      street_address: asString(locAddr.address_1),
      city: asString(locAddr.city) || 'Tampa',
      state: asString(locAddr.state) || 'FL',
      zip_code: asString(locAddr.postal_code).slice(0, 5),
      entity_name: asString(basic.organization_name),
      source_file: sourceUrl,
    };
  }

  const getAny = (keys) => {
    for (const k of Object.keys(row || {})) {
      const norm = k.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (keys.includes(norm) && asString(row[k])) return asString(row[k]);
    }
    return '';
  };

  let city = getAny(['city', 'sitecity', 'phycity', 'physcity', 'msag', 'postalcomm', 'city1', 'contactcitystate']);
  let zip = getAny(['zip', 'zipcode', 'sitezip', 'phyzip', 'contactzipcode']);

  // PermitsPlus often packs "TPA 33610" into CITY_1; HOANOA packs "Tampa FL" into Contact_City_State
  if (city) {
    const zipMatch = city.match(/\b(\d{5})\b/);
    if (zipMatch && !zip) {
      zip = zipMatch[1];
      city = city.replace(zipMatch[1], '').trim();
    }
    city = city.replace(/\s+FL$/i, '').trim();
    if (city.toUpperCase() === 'TPA') city = 'Tampa';
  }

  return {
    full_name: getAny(['fullname', 'ownername', 'owner', 'name', 'applicantname', 'contractor', 'legalname', 'dbaname', 'nadname1', 'contactname', 'prezname']),
    email: getAny(['email', 'emailaddress', 'contactemail', 'prezemail']) || null,
    phone: getAny(['phone', 'phonenumber', 'telephone', 'mobile', 'contactwork', 'contacthome', 'prezwork']) || null,
    street_address: getAny(['streetaddress', 'siteaddress', 'address', 'propertyaddress', 'location', 'phystreet', 'physstreet', 'fulladdr', 'contactaddress', 'prezaddress', 'siteaddr']),
    city,
    state: getAny(['state', 'sitestate', 'phystate', 'physstate']) || 'FL',
    zip_code: zip || getAny(['physzip', 'sitezip']),
    mailing_address: getAny(['mailingaddress', 'mailaddress', 'nadadd1']),
    mailing_state: getAny(['mailingstate', 'mailstate', 'nadstate']),
    entity_name: getAny(['entityname', 'company', 'llc', 'dbaname', 'legalname', 'occclassdesc', 'organizationname']),
    source_file: sourceUrl,
  };
}

export async function ingestLeadsIntoSupabase(leads, sourceLabel = 'inbound_webhook') {
  const supabase = getSupabaseAdmin();

  const { data: existingRows } = await supabase
    .from('scraped_leads')
    .select('street_address')
    .limit(5000);

  const existingSet = new Set(
    (existingRows || []).map((r) => normalizeAddressKey(r.street_address)).filter(Boolean)
  );

  const toInsert = [];
  let skippedDuplicates = 0;

  for (const lead of leads) {
    const addr = asString(lead.street_address);
    const key = normalizeAddressKey(addr);
    if (key && existingSet.has(key)) {
      skippedDuplicates += 1;
      continue;
    }
    if (key) existingSet.add(key);

    toInsert.push({
      full_name: asString(lead.full_name),
      email: asString(lead.email) || null,
      phone: asString(lead.phone) || null,
      street_address: addr,
      city: asString(lead.city),
      state: asString(lead.state) || 'FL',
      zip_code: asString(lead.zip_code),
      mailing_address: asString(lead.mailing_address),
      mailing_state: asString(lead.mailing_state),
      entity_name: asString(lead.entity_name),
      enrichment_status: lead.email && lead.phone ? 'complete' : 'pending',
      campaign_status: lead.email ? 'pending' : 'awaiting_enrichment',
      source_file: asString(lead.source_file) || sourceLabel,
      raw_payload: lead,
    });
  }

  if (toInsert.length > 0) {
    const CHUNK_SIZE = 100;
    for (let i = 0; i < toInsert.length; i += CHUNK_SIZE) {
      const chunk = toInsert.slice(i, i + CHUNK_SIZE);
      const { error } = await supabase.from('scraped_leads').insert(chunk);
      if (error) {
        throw new Error(`Supabase insert failed: ${error.message}`);
      }
    }
  }

  return {
    inserted: toInsert.length,
    skippedDuplicates,
  };
}

export default async (req) => {
  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed. Use POST.' }, { status: 405 });
  }

  const expectedSecret = getEnv('INGEST_WEBHOOK_SECRET');
  if (expectedSecret) {
    const url = new URL(req.url);
    const incoming = req.headers.get('x-ingest-secret') || url.searchParams.get('secret');
    if (incoming !== expectedSecret) {
      return Response.json({ error: 'Unauthorized ingest request.' }, { status: 401 });
    }
  }

  try {
    const body = await req.json();
    let leads = [];

    if (body?.feedUrl) {
      const feedRes = await fetch(asString(body.feedUrl));
      if (!feedRes.ok) {
        throw new Error(`Feed fetch failed (${feedRes.status})`);
      }
      const data = await feedRes.json();
      const rows = Array.isArray(data)
        ? data
        : Array.isArray(data?.data)
          ? data.data
          : Array.isArray(data?.results)
            ? data.results
            : Array.isArray(data?.features)
              ? data.features.map((f) => f.attributes || f.properties || f)
              : [];
      leads = rows.slice(0, 100).map((r) => mapOpenDataRow(r, asString(body.feedUrl))).filter((l) => l.street_address);
    } else if (body?.rawText) {
      const profile = asString(body.profile) || 'Inbound Lead';
      const extracted = await extractFromRawText(asString(body.rawText), profile);
      leads = [
        {
          ...extracted,
          source_file: asString(body.sourceName) || 'Inbound Email / Text',
          meta_data: {
            industry_id: 'real_estate',
            profile_id: profile,
          },
        },
      ];
    } else if (Array.isArray(body?.leads)) {
      leads = body.leads;
    } else if (body && typeof body === 'object') {
      leads = [body];
    }

    if (leads.length === 0) {
      return Response.json({ error: 'No valid leads found in payload.' }, { status: 400 });
    }

    const summary = await ingestLeadsIntoSupabase(leads, asString(body?.sourceName) || 'inbound_webhook');
    return Response.json({
      status: 'ok',
      ...summary,
    });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : 'Unexpected ingest error.' },
      { status: 500 }
    );
  }
};
