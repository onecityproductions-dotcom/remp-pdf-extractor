import { createClient } from '@supabase/supabase-js';

function getEnv(name) {
  if (typeof Netlify !== 'undefined' && Netlify.env && typeof Netlify.env.get === 'function') {
    return Netlify.env.get(name);
  }
  return process.env[name];
}

function getSupabaseAdmin() {
  const url = getEnv('SUPABASE_URL') || getEnv('VITE_SUPABASE_URL');
  const key =
    getEnv('SUPABASE_SECRET_KEY') ||
    getEnv('SUPABASE_SERVICE_ROLE_KEY') ||
    getEnv('SUPABASE_PUBLISHABLE_KEY') ||
    getEnv('VITE_SUPABASE_ANON_KEY');

  if (!url || !key) return null;
  return createClient(url, key);
}

export default async (req) => {
  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed. Use POST.' }, { status: 405 });
  }

  try {
    const body = await req.json();
    const webhookUrl = String(body?.webhookUrl || '').trim();
    const buyerName = String(body?.buyerName || 'CRM Destination').trim();
    const leads = Array.isArray(body?.leads) ? body.leads : [];
    const markAsSold = body?.markAsSold !== false;

    if (!webhookUrl || !/^https?:\/\//i.test(webhookUrl)) {
      return Response.json(
        { error: 'A valid http(s) CRM webhookUrl is required (GoHighLevel, HubSpot, or Zapier).' },
        { status: 400 }
      );
    }

    if (leads.length === 0) {
      return Response.json({ error: 'No leads provided to deliver.' }, { status: 400 });
    }

    let delivered = 0;
    let failed = 0;
    const deliveredSupabaseIds = [];

    for (const lead of leads) {
      const person = lead.extracted_entities?.target_person ?? {};
      const prop = lead.extracted_entities?.associated_property ?? {};
      const aff = lead.extracted_entities?.professional_affiliation ?? {};
      const meta = lead.meta_data ?? {};

      const payload = {
        buyer: buyerName,
        industry: meta.industry_id || '',
        profile: meta.profile_id || '',
        lead_score: meta.lead_score ?? 50,
        distress_signals: meta.distress_signals || [],
        full_name: person.full_name || '',
        email: person.email || '',
        phone: person.phone || '',
        street_address: prop.street_address || '',
        city: prop.city || '',
        state: prop.state || '',
        zip_code: prop.zip_code || '',
        entity_or_brokerage: aff.brokerage_or_entity || '',
        role: aff.role || '',
        custom_fields: lead.extracted_entities?.custom_fields || {},
        source_file: meta.source_file || '',
        delivered_at: new Date().toISOString(),
      };

      try {
        const res = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          delivered += 1;
          if (meta.from_supabase && meta.lead_uid) {
            deliveredSupabaseIds.push(meta.lead_uid);
          }
        } else {
          failed += 1;
        }
      } catch {
        failed += 1;
      }
    }

    if (markAsSold && deliveredSupabaseIds.length > 0) {
      const supabase = getSupabaseAdmin();
      if (supabase) {
        const now = new Date().toISOString();
        await supabase
          .from('scraped_leads')
          .update({
            sold_to: buyerName,
            sold_at: now,
            exported_at: now,
            campaign_status: 'sold',
          })
          .in('id', deliveredSupabaseIds);
      }
    }

    return Response.json({
      status: 'ok',
      buyer: buyerName,
      delivered,
      failed,
      markedSoldInSupabase: deliveredSupabaseIds.length,
    });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : 'CRM delivery failed.' },
      { status: 500 }
    );
  }
};
