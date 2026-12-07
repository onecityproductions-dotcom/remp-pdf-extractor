import { createClient } from '@supabase/supabase-js';
import { normalizeOpenHouseRow } from './ingest-open-houses.js';

function getEnv(name) {
  if (typeof Netlify !== 'undefined' && Netlify.env && typeof Netlify.env.get === 'function') {
    return Netlify.env.get(name);
  }
  return process.env[name];
}

function getUpcomingWeekendDates() {
  const now = new Date();
  const day = now.getUTCDay(); // 0=Sun..6=Sat
  const daysToFriday = (5 - day + 7) % 7;
  const friday = new Date(now);
  friday.setUTCDate(now.getUTCDate() + daysToFriday);
  const saturday = new Date(friday);
  saturday.setUTCDate(friday.getUTCDate() + 1);
  const sunday = new Date(friday);
  sunday.setUTCDate(friday.getUTCDate() + 2);

  return {
    friday: friday.toISOString().slice(0, 10),
    saturday: saturday.toISOString().slice(0, 10),
    sunday: sunday.toISOString().slice(0, 10),
  };
}

export async function handler() {
  const weekend = getUpcomingWeekendDates();
  const feedUrl = getEnv('OPEN_HOUSE_FEED_URL');
  const feedKey = getEnv('OPEN_HOUSE_API_KEY');

  if (!feedUrl) {
    return {
      statusCode: 200,
      body: JSON.stringify({
        ok: false,
        status: 'awaiting_feed_or_manual_upload',
        upcomingWeekend: weekend,
        message:
          'OPEN_HOUSE_FEED_URL is not configured. Drop the Thursday Stellar MLS Open House Hot Sheet CSV/PDF in /open-houses to populate this weekend.',
      }),
    };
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
    const res = await fetch(feedUrl, {
      headers: feedKey ? { Authorization: `Bearer ${feedKey}` } : {},
    });
    if (!res.ok) {
      throw new Error(`Open house feed returned HTTP ${res.status}`);
    }
    const raw = await res.json();
    const list = Array.isArray(raw) ? raw : Array.isArray(raw.results) ? raw.results : [];
    const normalized = list
      .map(normalizeOpenHouseRow)
      .filter((r) => r && [weekend.friday, weekend.saturday, weekend.sunday].includes(r.open_house_date));

    if (normalized.length === 0) {
      return {
        statusCode: 200,
        body: JSON.stringify({
          ok: true,
          upcomingWeekend: weekend,
          syncedCount: 0,
          message: 'No matching weekend open houses returned by feed.',
        }),
      };
    }

    const supabase = createClient(supabaseUrl, supabaseKey);
    const { data, error } = await supabase
      .from('open_house_leads')
      .upsert(normalized, {
        onConflict: 'agent_email,property_address,open_house_date',
        ignoreDuplicates: false,
      })
      .select();

    if (error) throw new Error(error.message);

    return {
      statusCode: 200,
      body: JSON.stringify({
        ok: true,
        upcomingWeekend: weekend,
        syncedCount: data?.length || 0,
      }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      body: JSON.stringify({
        error: err instanceof Error ? err.message : 'Weekend open house sync failed.',
      }),
    };
  }
}
