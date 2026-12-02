import { createClient } from '@supabase/supabase-js';
import enrichHandler from './enrich-lead.js';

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

  if (!url || !key) {
    throw new Error('Missing Supabase credentials.');
  }
  return createClient(url, key);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export default async (req) => {
  if (req.method !== 'POST') {
    return Response.json({ error: 'Use POST.' }, { status: 405 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const limit = Math.max(1, Math.min(500, Number(body?.limit) || 50));
    const industryFilter = body?.industry_id || null;

    const supabase = getSupabaseAdmin();
    const { data: pendingRows, error } = await supabase
      .from('scraped_leads')
      .select('*')
      .eq('enrichment_status', 'pending')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      throw new Error(`Supabase fetch failed: ${error.message}`);
    }

    const targets = (pendingRows || []).filter((row) => {
      if (!row.street_address) return false;
      if (industryFilter && row.raw_payload?.meta_data?.industry_id !== industryFilter) {
        return false;
      }
      return true;
    });

    let enriched = 0;
    let skipped = 0;
    let failed = 0;

    for (const row of targets) {
      let attempt = 0;
      let done = false;

      while (attempt < 2 && !done) {
        attempt += 1;
        try {
          const mockReq = new Request(req.url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              table: 'scraped_leads',
              record: row,
            }),
          });
          const res = await enrichHandler(mockReq);
          const result = await res.json().catch(() => ({}));

          if (res.status === 429 && attempt < 2) {
            await sleep(2500);
            continue;
          }

          if (!res.ok) {
            failed += 1;
            // Stop early if Tracerfy credits run out
            if (String(result?.error || '').includes('402')) {
              console.error('Background batch stopped early: Insufficient Tracerfy credits (402).');
              return;
            }
          } else if (result.enrichment_status === 'skipped_government') {
            skipped += 1;
          } else if (result.email || result.phone) {
            enriched += 1;
          }
          done = true;
        } catch {
          if (attempt >= 2) failed += 1;
          await sleep(1000);
        }
      }

      // Gentle 350ms pacing to avoid Tracerfy rate limits
      await sleep(350);
    }

    console.log(
      `Background enrichment finished: total=${targets.length}, enriched=${enriched}, skipped=${skipped}, failed=${failed}`
    );
  } catch (err) {
    console.error('batch-enrich-background error:', err);
  }
};

export const config = {
  background: true,
};
