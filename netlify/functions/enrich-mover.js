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

function computeVerticalTags(mover) {
  const tags = new Set(['internet_telecom', 'home_services']);
  if (mover.has_pool) tags.add('pool_service');
  if (Number(mover.lot_size) >= 0.2) tags.add('landscaping');
  if (
    String(mover.transaction_type || 'sale').toLowerCase() === 'sale' &&
    Number(mover.sale_price) >= 450000
  ) {
    tags.add('home_security');
    tags.add('solar_roofing');
  }
  if (mover.closing_date) {
    const daysSince = (Date.now() - new Date(mover.closing_date).getTime()) / (1000 * 60 * 60 * 24);
    if (daysSince >= -7 && daysSince <= 7) {
      tags.add('moving_cleaning');
    }
  }
  return Array.from(tags);
}

async function skipTraceWithBatchData(mover, apiKey) {
  const parts = asString(mover.resident_name).split(/\s+/);
  const firstName = parts[0] || '';
  const lastName = parts.slice(1).join(' ') || '';

  const res = await fetch('https://api.batchdata.com/api/v1/property/skip-trace', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      requests: [
        {
          propertyAddress: {
            street: asString(mover.property_address),
            city: asString(mover.city),
            state: asString(mover.state) || 'FL',
            zip: asString(mover.zip_code),
          },
          name: firstName ? { first: firstName, last: lastName } : undefined,
        },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Skip-trace API error (${res.status}): ${errText}`);
  }

  const data = await res.json();
  const person =
    data?.results?.persons?.[0] ||
    data?.results?.[0]?.persons?.[0] ||
    data?.results?.[0] ||
    {};

  const rawPhones = Array.isArray(person?.phoneNumbers) ? person.phoneNumbers : [];
  const cleanPhones = rawPhones.filter(
    (p) => !p?.dnc && !p?.litigator && !p?.tcpa && asString(p?.number)
  );
  const topPhone = asString(cleanPhones[0]?.number);
  const rawEmails = Array.isArray(person?.emails) ? person.emails : [];
  const topEmail = asString(rawEmails[0]?.email || rawEmails[0]);
  const hadOnlyDnc = rawPhones.length > 0 && cleanPhones.length === 0;

  return {
    phone: topPhone,
    email: topEmail,
    dnc_status: hadOnlyDnc ? 'dnc_blocked' : topPhone ? 'clear' : 'none',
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
    return { statusCode: 500, body: JSON.stringify({ error: 'Supabase credentials not configured.' }) };
  }

  try {
    const body = JSON.parse(event.body || '{}');
    const supabase = createClient(supabaseUrl, supabaseKey);

    // Supports Supabase Database Webhook payload ({ record }) or direct UI call ({ moverId })
    let mover = body.record || body.mover || null;
    if (!mover && body.moverId) {
      const { data, error } = await supabase
        .from('new_movers')
        .select('*')
        .eq('id', body.moverId)
        .single();
      if (error) throw new Error(error.message);
      mover = data;
    }

    if (!mover?.id) {
      return { statusCode: 400, body: JSON.stringify({ error: 'Missing new_movers record or moverId.' }) };
    }

    const verticalTags = computeVerticalTags(mover);
    let phone = asString(mover.phone);
    let email = asString(mover.email);
    let dncStatus = mover.dnc_status || (phone ? 'clear' : 'pending');

    const apiKey = getEnv('SKIPTRACE_API_KEY') || getEnv('BATCHDATA_API_KEY');
    if (apiKey && (!phone || !email)) {
      const trace = await skipTraceWithBatchData(mover, apiKey);
      phone = phone || trace.phone;
      email = email || trace.email;
      dncStatus = trace.dnc_status;
    }

    const { data: updated, error: updateError } = await supabase
      .from('new_movers')
      .update({
        phone: phone || null,
        email: email || null,
        dnc_status: dncStatus,
        vertical_tags: verticalTags,
        routing_status: 'enriched',
        updated_at: new Date().toISOString(),
      })
      .eq('id', mover.id)
      .select()
      .single();

    if (updateError) {
      throw new Error(updateError.message);
    }

    return {
      statusCode: 200,
      body: JSON.stringify({ ok: true, mover: updated }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      body: JSON.stringify({ error: err instanceof Error ? err.message : 'Enrichment failed.' }),
    };
  }
}
