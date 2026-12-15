import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isConfigured = Boolean(url && anonKey && !url.includes('your-project-ref'));
export const supabase = isConfigured ? createClient(url, anonKey) : null;
export const SUPABASE_URL = url;

/** Call an edge function with the signed-in user's token. */
export async function callFunction(name, body) {
  const { data: { session } } = await supabase.auth.getSession();
  const res = await fetch(`${url}/functions/v1/${name}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: anonKey,
      Authorization: `Bearer ${session?.access_token || anonKey}`,
    },
    body: JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export async function accessToken() {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.access_token || null;
}

/** Throw on Supabase errors so callers can use try/catch. */
export function unwrap({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}
