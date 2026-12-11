import React, { useState } from 'react';
import { ExternalLink, Pencil, Check, X, Loader2 } from 'lucide-react';
import { isSupabaseConfigured, updateLeadContactInSupabase } from '../lib/supabaseClient';

/**
 * Build pre-filled TruePeopleSearch URLs for a lead's name and/or street address.
 * Never scrapes or bypasses anti-bot checks — opens directly in the user's browser.
 */
export function buildTpsUrls({
  fullName = '',
  streetAddress = '',
  city = 'Tampa',
  state = 'FL',
  zipCode = '',
} = {}) {
  const cleanName = String(fullName || '').trim();
  const cleanAddr = String(streetAddress || '').trim();
  const cityStateZip = [city || 'Tampa', state || 'FL', zipCode]
    .filter(Boolean)
    .join(', ');

  return {
    byName: cleanName
      ? `https://www.truepeoplesearch.com/results?name=${encodeURIComponent(
          cleanName
        )}&citystatezip=${encodeURIComponent(cityStateZip)}`
      : '',
    byAddress: cleanAddr
      ? `https://www.truepeoplesearch.com/results?streetaddress=${encodeURIComponent(
          cleanAddr
        )}&citystatezip=${encodeURIComponent(cityStateZip)}`
      : '',
  };
}

/**
 * Compact 1-click TruePeopleSearch lookup links + inline Phone/Email paste-save widget.
 * Updates both local React state (`setRecords`) and Supabase `scraped_leads` when persisted.
 */
export default function TpsQuickLookup({ record, setRecords }) {
  const uid = record?.meta_data?.lead_uid;
  const person = record?.extracted_entities?.target_person ?? {};
  const prop = record?.extracted_entities?.associated_property ?? {};

  const [isEditing, setIsEditing] = useState(false);
  const [phoneInput, setPhoneInput] = useState(person.phone || '');
  const [emailInput, setEmailInput] = useState(person.email || '');
  const [isSaving, setIsSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const { byName, byAddress } = buildTpsUrls({
    fullName: person.full_name,
    streetAddress: prop.street_address,
    city: prop.city || 'Tampa',
    state: prop.state || 'FL',
    zipCode: prop.zip_code || '',
  });

  const missingContact = !person.phone || !person.email;

  const openEditor = () => {
    setPhoneInput(person.phone || '');
    setEmailInput(person.email || '');
    setErrorMsg('');
    setIsEditing(true);
  };

  const handleSave = async (e) => {
    e?.preventDefault?.();
    const cleanPhone = phoneInput.trim();
    const cleanEmail = emailInput.trim();
    setIsSaving(true);
    setErrorMsg('');
    try {
      if (isSupabaseConfigured && record?.meta_data?.from_supabase && uid) {
        await updateLeadContactInSupabase(uid, {
          phone: cleanPhone,
          email: cleanEmail,
        });
      }
      if (typeof setRecords === 'function' && uid) {
        setRecords((prev) =>
          prev.map((item) => {
            if (item.meta_data?.lead_uid !== uid) return item;
            const prevPerson = item.extracted_entities?.target_person ?? {};
            return {
              ...item,
              extracted_entities: {
                ...item.extracted_entities,
                target_person: {
                  ...prevPerson,
                  phone: cleanPhone,
                  email: cleanEmail,
                },
              },
              meta_data: {
                ...item.meta_data,
                enrichment_provider:
                  item.meta_data?.enrichment_provider || 'TruePeopleSearch Manual',
              },
            };
          })
        );
      }
      setIsEditing(false);
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2200);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setIsSaving(false);
    }
  };

  if (isEditing) {
    return (
      <form onSubmit={handleSave} className="mt-1.5 flex flex-col gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/70 p-2">
        <div className="flex flex-wrap items-center gap-1">
          {byName && (
            <a
              href={byName}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded bg-white px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100"
            >
              <ExternalLink className="h-2.5 w-2.5" />
              TPS Name
            </a>
          )}
          {byAddress && (
            <a
              href={byAddress}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded bg-white px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100"
            >
              <ExternalLink className="h-2.5 w-2.5" />
              TPS Addr
            </a>
          )}
        </div>
        <input
          type="text"
          value={phoneInput}
          onChange={(e) => setPhoneInput(e.target.value)}
          placeholder="Phone e.g. (813) 555-0199"
          className="w-full min-w-[155px] rounded border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-900 focus:border-indigo-500 focus:outline-none"
        />
        <input
          type="email"
          value={emailInput}
          onChange={(e) => setEmailInput(e.target.value)}
          placeholder="Email e.g. owner@domain.com"
          className="w-full min-w-[155px] rounded border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-900 focus:border-indigo-500 focus:outline-none"
        />
        {errorMsg && <div className="text-[10px] font-semibold text-rose-600">{errorMsg}</div>}
        <div className="flex items-center gap-1">
          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {isSaving ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : <Check className="h-2.5 w-2.5" />}
            Save
          </button>
          <button
            type="button"
            onClick={() => setIsEditing(false)}
            className="inline-flex items-center gap-0.5 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-50"
          >
            <X className="h-2.5 w-2.5" />
            Cancel
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      {byName && (
        <a
          href={byName}
          target="_blank"
          rel="noreferrer"
          title="Open pre-filled TruePeopleSearch lookup by Name"
          className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold transition ${
            missingContact
              ? 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
          }`}
        >
          <ExternalLink className="h-2.5 w-2.5" />
          {missingContact ? 'Lookup Name' : 'TPS'}
        </a>
      )}
      {byAddress && (
        <a
          href={byAddress}
          target="_blank"
          rel="noreferrer"
          title="Open pre-filled TruePeopleSearch lookup by Street Address"
          className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold transition ${
            missingContact
              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
          }`}
        >
          <ExternalLink className="h-2.5 w-2.5" />
          {missingContact ? 'Lookup Addr' : 'Addr'}
        </a>
      )}
      {typeof setRecords === 'function' && (
        <button
          type="button"
          onClick={openEditor}
          title="Paste & save Phone / Email"
          className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold transition ${
            missingContact
              ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
          }`}
        >
          <Pencil className="h-2.5 w-2.5" />
          {missingContact ? 'Add Phone/Email' : 'Edit'}
        </button>
      )}
      {savedFlash && (
        <span className="inline-flex items-center gap-0.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
          Saved ✓
        </span>
      )}
    </div>
  );
}
