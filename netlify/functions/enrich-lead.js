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

function isBusinessEntity(name) {
  if (!name) return false;
  return /\b(llc|l\.l\.c\.|inc|corp|corporation|ltd|lp|llp|trust|holdings|properties|partners|investments|enterprises|group)\b/i.test(
    name
  );
}

function isGovernmentOrNonPerson(name) {
  if (!name) return false;
  return /\b(county|city of|state of|school board|dept of|department of|water management|authority|district|municipality|church|diocese|cemetery|united states|usa|fdic|hud|fannie mae|freddie mac)\b/i.test(
    name
  );
}

/**
 * Attempt to resolve a Florida LLC/Corp's Registered Agent or Officer name from Sunbiz.
 * Gracefully returns null if Sunbiz is unreachable, times out, or returns no match.
 */
async function resolveFloridaSunbizAgent(entityName) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);

    const searchUrl = `https://search.sunbiz.org/Inquiry/CorporationSearch/SearchResults?inquiryType=EntityName&searchNameOrder=&searchTerm=${encodeURIComponent(entityName)}`;
    const searchRes = await fetch(searchUrl, {
      headers: { 'User-Agent': 'REMP-Lead-Enricher/1.0' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!searchRes.ok) return null;

    const searchHtml = await searchRes.text();
    const detailMatch = searchHtml.match(/href="(\/Inquiry\/CorporationSearch\/SearchResultDetail[^"]+)"/i);
    if (!detailMatch) return null;

    const detailController = new AbortController();
    const detailTimer = setTimeout(() => detailController.abort(), 4500);
    const detailRes = await fetch(`https://search.sunbiz.org${detailMatch[1].replace(/&amp;/g, '&')}`, {
      headers: { 'User-Agent': 'REMP-Lead-Enricher/1.0' },
      signal: detailController.signal,
    });
    clearTimeout(detailTimer);
    if (!detailRes.ok) return null;

    const detailHtml = await detailRes.text();
    // Look for Registered Agent Name or Officer/Director Name block
    const agentMatch =
      detailHtml.match(/Registered Agent Name &amp; Address<\/span>\s*<span>([^<]+)<\/span>/i) ||
      detailHtml.match(/Registered Agent Name & Address<\/span>\s*<span>([^<]+)<\/span>/i) ||
      detailHtml.match(/Officer\/Director Detail[\s\S]{0,600}?<span>([A-Z][A-Za-z\s,.'-]+)<\/span>/i);

    if (!agentMatch) return null;
    const rawAgent = asString(agentMatch[1]).replace(/\s+/g, ' ');
    if (!rawAgent || isBusinessEntity(rawAgent)) return null;

    // Sunbiz often formats as "LAST, FIRST M" -> flip to "FIRST M LAST"
    if (rawAgent.includes(',')) {
      const [last, first] = rawAgent.split(',').map((s) => s.trim());
      if (first && last) return `${first} ${last}`;
    }
    return rawAgent;
  } catch {
    return null;
  }
}

function splitName(fullName) {
  const parts = asString(fullName).split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: '', lastName: '' };
  if (parts.length === 1) return { firstName: parts[0], lastName: '' };
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(' '),
  };
}

function getSupabaseAdmin() {
  const url = getEnv('SUPABASE_URL') || getEnv('VITE_SUPABASE_URL');
  const key =
    getEnv('SUPABASE_SECRET_KEY') ||
    getEnv('SUPABASE_SERVICE_ROLE_KEY') ||
    getEnv('SUPABASE_PUBLISHABLE_KEY') ||
    getEnv('VITE_SUPABASE_ANON_KEY');

  if (!url || !key) {
    throw new Error(
      'Missing Supabase credentials. Set SUPABASE_URL and SUPABASE_SECRET_KEY in Netlify environment variables.'
    );
  }
  return createClient(url, key);
}

/**
 * Call Tracerfy single-address skip-trace lookup and filter out DNC/TCPA-flagged numbers.
 */
async function traceWithTracerfy({ fullName, streetAddress, city, state, zipCode }) {
  const apiKey = getEnv('TRACERFY_API_KEY');
  if (!apiKey) throw new Error('TRACERFY_API_KEY is not configured.');

  const endpoint = getEnv('TRACERFY_API_URL') || 'https://tracerfy.com/v1/api/trace/lookup/';
  const { firstName, lastName } = splitName(fullName);

  const payload = {
    address: streetAddress,
    city,
    state,
    zip: zipCode,
    find_owner: !firstName,
  };
  if (firstName) payload.first_name = firstName;
  if (lastName) payload.last_name = lastName;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'REMP-Lead-Command-Center/1.0',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Tracerfy API error (${response.status}): ${errText}`);
  }

  const data = await response.json();
  const persons = Array.isArray(data?.persons)
    ? data.persons
    : Array.isArray(data?.results)
      ? data.results
      : [data?.result || data].filter(Boolean);

  const rawPhones = persons.flatMap((person) =>
    Array.isArray(person?.phones) ? person.phones : []
  );
  const cleanPhones = rawPhones.filter((p) => {
    const isDnc = Boolean(p?.dnc || p?.is_dnc || p?.tcpa_dnc || p?.federal_dnc);
    return !isDnc && asString(p?.number || p?.phone || p);
  });

  // Prefer mobile numbers over landlines, then lower rank number
  const rankedPhones = [...cleanPhones].sort((a, b) => {
    const aMobile = /mobile|cell|wireless/i.test(asString(a?.type || a?.line_type)) ? 0 : 1;
    const bMobile = /mobile|cell|wireless/i.test(asString(b?.type || b?.line_type)) ? 0 : 1;
    if (aMobile !== bMobile) return aMobile - bMobile;
    return (Number(a?.rank) || 99) - (Number(b?.rank) || 99);
  });

  const topPhoneObj = rankedPhones[0];
  const topPhone =
    typeof topPhoneObj === 'string'
      ? topPhoneObj
      : asString(topPhoneObj?.number || topPhoneObj?.phone);

  const rawEmails = persons.flatMap((person) =>
    Array.isArray(person?.emails) ? person.emails : []
  );
  const firstEmailObj = rawEmails[0];
  const topEmail =
    typeof firstEmailObj === 'string'
      ? firstEmailObj
      : asString(firstEmailObj?.email || firstEmailObj?.address);

  const hadOnlyDnc = rawPhones.length > 0 && cleanPhones.length === 0;

  return {
    provider: 'tracerfy',
    email: topEmail,
    phone: topPhone,
    dncStatus: hadOnlyDnc ? 'dnc_blocked' : topPhone ? 'clear' : 'none',
    raw: data,
  };
}

/**
 * Call BatchData Skip Tracing API and filter out DNC/litigator-flagged numbers.
 */
async function traceWithBatchData({ fullName, streetAddress, city, state, zipCode }) {
  const apiKey = getEnv('BATCHDATA_API_KEY');
  if (!apiKey) throw new Error('BATCHDATA_API_KEY is not configured.');

  const endpoint =
    getEnv('BATCHDATA_API_URL') || 'https://api.batchdata.com/api/v1/property/skip-trace';
  const { firstName, lastName } = splitName(fullName);

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'REMP-Lead-Command-Center/1.0',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      requests: [
        {
          propertyAddress: {
            street: streetAddress,
            city,
            state,
            zip: zipCode,
          },
          name: fullName
            ? {
                first: firstName,
                last: lastName,
              }
            : undefined,
        },
      ],
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`BatchData API error (${response.status}): ${errText}`);
  }

  const data = await response.json();
  const person =
    data?.results?.persons?.[0] ||
    data?.results?.[0]?.persons?.[0] ||
    data?.results?.[0] ||
    {};

  const rawPhones = Array.isArray(person?.phoneNumbers) ? person.phoneNumbers : [];
  const cleanPhones = rawPhones.filter((p) => {
    const isDnc = Boolean(p?.dnc || p?.litigator || p?.tcpa);
    return !isDnc && asString(p?.number);
  });

  const rankedPhones = [...cleanPhones].sort((a, b) => {
    const aMobile = /mobile|cell/i.test(asString(a?.type)) ? 0 : 1;
    const bMobile = /mobile|cell/i.test(asString(b?.type)) ? 0 : 1;
    return aMobile - bMobile;
  });

  const topPhone = asString(rankedPhones[0]?.number);
  const rawEmails = Array.isArray(person?.emails) ? person.emails : [];
  const topEmail = asString(rawEmails[0]?.email || rawEmails[0]);
  const hadOnlyDnc = rawPhones.length > 0 && cleanPhones.length === 0;

  return {
    provider: 'batchdata',
    email: topEmail,
    phone: topPhone,
    dncStatus: hadOnlyDnc ? 'dnc_blocked' : topPhone ? 'clear' : 'none',
    raw: data,
  };
}

async function runSkipTrace(lead) {
  const preferred = (getEnv('SKIP_TRACE_PROVIDER') || '').toLowerCase();
  const hasTracerfy = Boolean(getEnv('TRACERFY_API_KEY'));
  const hasBatchData = Boolean(getEnv('BATCHDATA_API_KEY'));

  if (preferred === 'batchdata' && hasBatchData) {
    return traceWithBatchData(lead);
  }
  if (preferred === 'tracerfy' && hasTracerfy) {
    return traceWithTracerfy(lead);
  }
  if (hasTracerfy) {
    return traceWithTracerfy(lead);
  }
  if (hasBatchData) {
    return traceWithBatchData(lead);
  }

  throw new Error(
    'No skip-trace API key configured. Set TRACERFY_API_KEY or BATCHDATA_API_KEY in Netlify environment variables.'
  );
}

export default async (req) => {
  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed. Use POST.' }, { status: 405 });
  }

  const expectedSecret = getEnv('SUPABASE_WEBHOOK_SECRET');
  if (expectedSecret) {
    const incomingSecret = req.headers.get('x-webhook-secret');
    if (incomingSecret !== expectedSecret) {
      return Response.json({ error: 'Unauthorized webhook request.' }, { status: 401 });
    }
  }

  try {
    const payload = await req.json();

    // Supports both Supabase Database Webhook shape ({ type: 'INSERT', table, record })
    // and direct manual/UI calls ({ id, full_name, street_address, city, state, zip_code })
    const record = payload?.record ?? payload;
    const targetTable = asString(payload?.table) || asString(payload?.targetTable) || 'scraped_leads';

    const leadId = asString(record?.id);
    const fullName = asString(record?.full_name || record?.target_full_name);
    const streetAddress = asString(record?.street_address || record?.property_street_address);
    const city = asString(record?.city || record?.property_city);
    const state = asString(record?.state || record?.property_state);
    const zipCode = asString(record?.zip_code || record?.property_zip_code);

    if (!streetAddress) {
      return Response.json(
        { error: 'street_address is required for skip-trace enrichment.' },
        { status: 400 }
      );
    }

    if (isGovernmentOrNonPerson(fullName)) {
      if (leadId) {
        const supabase = getSupabaseAdmin();
        await supabase
          .from(targetTable)
          .update({
            enrichment_status: 'skipped_government',
            campaign_status: 'skipped_non_person',
            enriched_at: new Date().toISOString(),
          })
          .eq('id', leadId);
      }
      return Response.json({
        id: leadId || null,
        table: targetTable,
        provider: 'pre_filter',
        email: '',
        phone: '',
        dnc_status: 'none',
        enrichment_status: 'skipped_government',
        campaign_status: 'skipped_non_person',
        notes: [`Skipped government/non-person entity "${fullName}" to save skip-trace credits.`],
      });
    }

    const notes = [];
    let lookupName = fullName;
    if (isBusinessEntity(fullName)) {
      if (!state || state.toUpperCase() === 'FL') {
        const resolvedAgent = await resolveFloridaSunbizAgent(fullName);
        if (resolvedAgent) {
          lookupName = resolvedAgent;
          notes.push(`Resolved FL Sunbiz Registered Agent/Officer: "${resolvedAgent}" for "${fullName}".`);
        } else {
          notes.push(
            `Entity "${fullName}" detected as corporate/LLC. Sunbiz auto-lookup found no individual agent; verify manually if needed.`
          );
        }
      } else {
        notes.push(`Entity "${fullName}" detected as corporate/LLC.`);
      }
    }

    const traceResult = await runSkipTrace({
      fullName: lookupName,
      streetAddress,
      city,
      state,
      zipCode,
    });

    const hasContact = Boolean(traceResult.email || traceResult.phone);
    const enrichmentStatus = hasContact
      ? 'enriched'
      : traceResult.dncStatus === 'dnc_blocked'
        ? 'dnc_blocked'
        : 'no_match';

    const campaignStatus = traceResult.email ? 'pending' : 'skipped_no_email';

    if (leadId) {
      const supabase = getSupabaseAdmin();
      const updatePayload =
        targetTable === 'remp_extracted_records'
          ? {
              target_email: traceResult.email || record?.target_email || '',
              target_phone: traceResult.phone || record?.target_phone || '',
              dnc_status: traceResult.dncStatus,
              enrichment_status: enrichmentStatus,
              campaign_status: campaignStatus,
              enriched_at: new Date().toISOString(),
            }
          : {
              email: traceResult.email || record?.email || null,
              phone: traceResult.phone || record?.phone || null,
              dnc_status: traceResult.dncStatus,
              enrichment_provider: traceResult.provider,
              enrichment_status: enrichmentStatus,
              enrichment_notes: notes.join(' '),
              campaign_status: campaignStatus,
              raw_enrichment: traceResult.raw,
              enriched_at: new Date().toISOString(),
            };

      const { error: updateErr } = await supabase
        .from(targetTable)
        .update(updatePayload)
        .eq('id', leadId);

      if (updateErr) {
        throw new Error(`Supabase update failed on ${targetTable}: ${updateErr.message}`);
      }
    }

    return Response.json({
      id: leadId || null,
      table: targetTable,
      provider: traceResult.provider,
      email: traceResult.email,
      phone: traceResult.phone,
      dnc_status: traceResult.dncStatus,
      enrichment_status: enrichmentStatus,
      campaign_status: campaignStatus,
      notes,
    });
  } catch (err) {
    return Response.json(
      {
        error: err instanceof Error ? err.message : 'Unexpected skip-trace enrichment error.',
      },
      { status: 500 }
    );
  }
};
