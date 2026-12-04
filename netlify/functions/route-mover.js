import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

function getEnv(name) {
  if (typeof Netlify !== 'undefined' && Netlify.env && typeof Netlify.env.get === 'function') {
    return Netlify.env.get(name);
  }
  return process.env[name];
}

function sha256(val) {
  return crypto.createHash('sha256').update(String(val || '').trim().toLowerCase()).digest('hex');
}

async function postJson(url, payload) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.status;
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

    // Only auto-route when enriched (unless called explicitly via UI)
    if (body.record && mover.routing_status !== 'enriched') {
      return { statusCode: 200, body: JSON.stringify({ skipped: true, status: mover.routing_status }) };
    }

    const deliveries = [];
    const moverTags = Array.isArray(mover.vertical_tags) ? mover.vertical_tags : [];

    // Route 1: Internal Verizon Pipeline
    const verizonWebhook = getEnv('VERIZON_LEAD_WEBHOOK_URL');
    if (verizonWebhook && mover.dnc_status !== 'dnc_blocked') {
      const code = await postJson(verizonWebhook, {
        source: 'new_movers_engine',
        vertical: 'internet_telecom',
        mover,
      }).catch(() => 0);
      deliveries.push({
        mover_id: mover.id,
        buyer_id: null,
        destination_name: 'Verizon Internal Pipeline',
        vertical_tag: 'internet_telecom',
        delivery_status: code >= 200 && code < 300 ? 'sent' : 'failed',
        response_code: code,
      });
    }

    // Route 2: Active Vertical Buyers / GoHighLevel matching zip_code & vertical_tags
    const { data: buyers } = await supabase
      .from('vertical_buyers')
      .select('*')
      .eq('is_active', true);

    for (const buyer of buyers || []) {
      const tagMatch = moverTags.includes(buyer.vertical_tag);
      const zipList = Array.isArray(buyer.zip_codes) ? buyer.zip_codes : [];
      const zipMatch = zipList.length === 0 || zipList.includes(String(mover.zip_code || '').trim());
      if (!tagMatch || !zipMatch) continue;

      const code = await postJson(buyer.webhook_url, {
        source: 'new_movers_engine',
        buyer_name: buyer.buyer_name,
        vertical_tag: buyer.vertical_tag,
        mover,
      }).catch(() => 0);

      deliveries.push({
        mover_id: mover.id,
        buyer_id: buyer.id,
        destination_name: buyer.buyer_name,
        vertical_tag: buyer.vertical_tag,
        delivery_status: code >= 200 && code < 300 ? 'sent' : 'failed',
        response_code: code,
      });
    }

    // Route 3: Meta Custom Audience (CAPI)
    const metaToken = getEnv('META_CAPI_TOKEN');
    const metaAudienceId = getEnv('META_AUDIENCE_ID');
    if (metaToken && metaAudienceId && (mover.email || mover.phone)) {
      const schema = [];
      const rowData = [];
      if (mover.email) {
        schema.push('EMAIL');
        rowData.push(sha256(mover.email));
      }
      if (mover.phone) {
        schema.push('PHONE');
        rowData.push(sha256(String(mover.phone).replace(/\D/g, '')));
      }
      const metaUrl = `https://graph.facebook.com/v19.0/${metaAudienceId}/users?access_token=${encodeURIComponent(
        metaToken
      )}`;
      const code = await postJson(metaUrl, {
        payload: { schema, data: [rowData] },
      }).catch(() => 0);

      deliveries.push({
        mover_id: mover.id,
        buyer_id: null,
        destination_name: 'Meta Custom Audience (30-Day)',
        vertical_tag: 'meta_capi',
        delivery_status: code >= 200 && code < 300 ? 'sent' : 'failed',
        response_code: code,
      });
    }

    if (deliveries.length > 0) {
      await supabase.from('lead_deliveries').insert(deliveries);
    }

    const { data: updated, error: updateError } = await supabase
      .from('new_movers')
      .update({
        routing_status: 'routed',
        updated_at: new Date().toISOString(),
      })
      .eq('id', mover.id)
      .select()
      .single();

    if (updateError) throw new Error(updateError.message);

    return {
      statusCode: 200,
      body: JSON.stringify({
        ok: true,
        mover: updated,
        deliveriesCount: deliveries.length,
      }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      body: JSON.stringify({ error: err instanceof Error ? err.message : 'Routing failed.' }),
    };
  }
}
