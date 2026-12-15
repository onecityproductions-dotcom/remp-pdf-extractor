import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

export default function UnsubscribePage() {
  const token = new URLSearchParams(window.location.search).get('t');
  const [state, setState] = useState('confirm'); // confirm | working | done | error
  const [hint, setHint] = useState('');

  useEffect(() => {
    if (!token || !/^[0-9a-f-]{36}$/i.test(token)) setState('error');
  }, [token]);

  async function confirm() {
    setState('working');
    const { data, error } = await supabase.rpc('unsubscribe_by_token', { p_token: token });
    if (error || !data?.ok) { setState('error'); return; }
    setHint(data.email_hint || '');
    setState('done');
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
      <div className="max-w-md w-full bg-white rounded-2xl shadow p-8 text-center space-y-4">
        <h1 className="text-xl font-bold text-slate-900">Email preferences</h1>
        {state === 'confirm' && (
          <>
            <p className="text-sm text-slate-600">
              Click below and you won't receive any more emails from Real Estate Management Partners,
              Feel Great Real Estate, or Lend OS.
            </p>
            <button onClick={confirm} className="rounded-lg bg-slate-900 text-white px-5 py-2.5 text-sm font-semibold">
              Unsubscribe me
            </button>
          </>
        )}
        {state === 'working' && <p className="text-sm text-slate-500">Updating…</p>}
        {state === 'done' && (
          <p className="text-sm text-emerald-700">
            You're unsubscribed{hint ? ` (${hint})` : ''}. You won't hear from us again. Sorry for the interruption.
          </p>
        )}
        {state === 'error' && (
          <p className="text-sm text-rose-600">
            This link is invalid or expired. Reply to any of our emails with "stop" and we'll remove you right away.
          </p>
        )}
      </div>
    </div>
  );
}
