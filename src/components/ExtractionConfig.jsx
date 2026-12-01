import { useState } from 'react';
import {
  Building2,
  Factory,
  FileWarning,
  Gavel,
  Home,
  Plus,
  Scale,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';

const PRESET_PROFILES = [
  {
    id: 'Realtor / Stale Listing',
    label: 'Realtor / Stale Listing',
    badge: 'MLS & Brokers',
    description: 'Listing agent contact, brokerage affiliation, and subject property from MLS or flyers.',
    icon: Building2,
    activeCard: 'border-indigo-500 bg-gradient-to-br from-indigo-50 to-sky-50 ring-2 ring-indigo-500/30 shadow-sm',
    activeIcon: 'bg-gradient-to-br from-indigo-600 to-sky-500 text-white shadow-sm',
    badgeClass: 'bg-indigo-100 text-indigo-700',
  },
  {
    id: 'Absentee Homeowner',
    label: 'Absentee Homeowner',
    badge: 'Owners & LLCs',
    description: 'Property owner / trustee details, LLC entity, and investment address from tax rolls.',
    icon: Home,
    activeCard: 'border-emerald-500 bg-gradient-to-br from-emerald-50 to-teal-50 ring-2 ring-emerald-500/30 shadow-sm',
    activeIcon: 'bg-gradient-to-br from-emerald-600 to-teal-500 text-white shadow-sm',
    badgeClass: 'bg-emerald-100 text-emerald-700',
  },
  {
    id: 'Probate & Estate Filings',
    label: 'Probate & Estate',
    badge: 'High Motivation',
    description: 'Personal representative, executor, or probate attorney + estate property address.',
    icon: Scale,
    activeCard: 'border-violet-500 bg-gradient-to-br from-violet-50 to-purple-50 ring-2 ring-violet-500/30 shadow-sm',
    activeIcon: 'bg-gradient-to-br from-violet-600 to-purple-500 text-white shadow-sm',
    badgeClass: 'bg-violet-100 text-violet-700',
  },
  {
    id: 'Pre-Foreclosure / Lis Pendens',
    label: 'Pre-Foreclosure',
    badge: 'Lis Pendens',
    description: 'Defendant homeowner, foreclosing lender/attorney, and distressed property address.',
    icon: Gavel,
    activeCard: 'border-rose-500 bg-gradient-to-br from-rose-50 to-orange-50 ring-2 ring-rose-500/30 shadow-sm',
    activeIcon: 'bg-gradient-to-br from-rose-600 to-orange-500 text-white shadow-sm',
    badgeClass: 'bg-rose-100 text-rose-700',
  },
  {
    id: 'Tax Delinquent / Code Violation',
    label: 'Tax / Code Liens',
    badge: 'Distressed',
    description: 'Delinquent owner, LLC/trust, and cited property from tax or municipal lien lists.',
    icon: FileWarning,
    activeCard: 'border-amber-500 bg-gradient-to-br from-amber-50 to-yellow-50 ring-2 ring-amber-500/30 shadow-sm',
    activeIcon: 'bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-sm',
    badgeClass: 'bg-amber-100 text-amber-800',
  },
  {
    id: 'Commercial / Multifamily',
    label: 'Commercial / Multi',
    badge: 'Rent Rolls & OMs',
    description: 'Owner/syndicator, management company, and commercial asset details.',
    icon: Factory,
    activeCard: 'border-cyan-500 bg-gradient-to-br from-cyan-50 to-sky-50 ring-2 ring-cyan-500/30 shadow-sm',
    activeIcon: 'bg-gradient-to-br from-cyan-600 to-sky-500 text-white shadow-sm',
    badgeClass: 'bg-cyan-100 text-cyan-800',
  },
  {
    id: 'Custom',
    label: 'Custom Profile',
    badge: 'Build Your Own',
    description: 'Define your own extraction profile name and custom target fields on the fly.',
    icon: SlidersHorizontal,
    activeCard: 'border-fuchsia-500 bg-gradient-to-br from-fuchsia-50 to-amber-50 ring-2 ring-fuchsia-500/30 shadow-sm',
    activeIcon: 'bg-gradient-to-br from-fuchsia-600 to-amber-500 text-white shadow-sm',
    badgeClass: 'bg-fuchsia-100 text-fuchsia-700',
  },
];

const QUICK_CUSTOM_FIELDS = [
  { name: 'asking_price', description: 'Listing or asking price in USD' },
  { name: 'days_on_market', description: 'Total days on market (DOM)' },
  { name: 'parcel_id', description: 'County parcel / APN number' },
  { name: 'mailing_address', description: 'Owner mailing address if different from property' },
  { name: 'year_built', description: 'Year the property was built' },
  { name: 'auction_date', description: 'Foreclosure or tax deed auction date' },
];

export default function ExtractionConfig({
  profileMode,
  setProfileMode,
  customProfileName,
  setCustomProfileName,
  customFields,
  setCustomFields,
  absenteeOnly,
  setAbsenteeOnly,
  dedupeEnabled,
  setDedupeEnabled,
  disabled,
}) {
  const [newFieldName, setNewFieldName] = useState('');
  const [newFieldDesc, setNewFieldDesc] = useState('');

  const addField = (name, description) => {
    const cleanedName = name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '');

    if (!cleanedName) return;
    if (customFields.some((f) => f.name === cleanedName)) return;

    setCustomFields((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        name: cleanedName,
        description: description.trim(),
      },
    ]);
  };

  const handleAddField = (e) => {
    e.preventDefault();
    addField(newFieldName, newFieldDesc);
    setNewFieldName('');
    setNewFieldDesc('');
  };

  const handleRemoveField = (id) => {
    setCustomFields((prev) => prev.filter((f) => f.id !== id));
  };

  return (
    <section className="rounded-2xl border border-indigo-100 bg-white/90 p-6 shadow-sm backdrop-blur-sm">
      <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold text-white">
              1
            </span>
            Pick Your Extraction Vibe
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Choose a REMP profile, enable smart filters, or add custom fields on the fly.
          </p>
        </div>
        <div className="mt-2 sm:mt-0">
          <label htmlFor="profile-select" className="sr-only">
            Extraction Profile
          </label>
          <select
            id="profile-select"
            value={profileMode}
            disabled={disabled}
            onChange={(e) => setProfileMode(e.target.value)}
            className="rounded-xl border border-indigo-200 bg-indigo-50/50 px-3.5 py-2 text-sm font-semibold text-indigo-900 shadow-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:cursor-not-allowed disabled:bg-slate-100"
          >
            {PRESET_PROFILES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {PRESET_PROFILES.map((preset) => {
          const Icon = preset.icon;
          const active = profileMode === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              disabled={disabled}
              onClick={() => setProfileMode(preset.id)}
              className={`group flex flex-col items-start rounded-xl border p-3.5 text-left transition-all duration-200 ${
                active
                  ? preset.activeCard
                  : 'border-slate-200 bg-white hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-sm'
              } disabled:cursor-not-allowed disabled:opacity-60`}
            >
              <div className="mb-2 flex w-full items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`flex h-8 w-8 items-center justify-center rounded-xl transition ${
                      active
                        ? preset.activeIcon
                        : 'bg-slate-100 text-slate-600 group-hover:bg-slate-200'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="text-xs font-bold text-slate-900">
                    {preset.label}
                  </span>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide ${
                    active ? preset.badgeClass : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {preset.badge}
                </span>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-600">
                {preset.description}
              </p>
            </button>
          );
        })}
      </div>

      {/* Smart Ingestion Toggles */}
      <div className="mt-4 flex flex-wrap gap-3">
        <label className="inline-flex cursor-pointer items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/50 px-3.5 py-2 text-xs font-semibold text-emerald-900">
          <input
            type="checkbox"
            checked={absenteeOnly}
            disabled={disabled}
            onChange={(e) => setAbsenteeOnly(e.target.checked)}
            className="h-4 w-4 rounded border-emerald-300 text-emerald-600 focus:ring-emerald-500"
          />
          <span>Absentee Owner Filter (CSV/Excel: Mailing ≠ Site or Out-of-State)</span>
        </label>

        <label className="inline-flex cursor-pointer items-center gap-2.5 rounded-xl border border-indigo-200 bg-indigo-50/50 px-3.5 py-2 text-xs font-semibold text-indigo-900">
          <input
            type="checkbox"
            checked={dedupeEnabled}
            disabled={disabled}
            onChange={(e) => setDedupeEnabled(e.target.checked)}
            className="h-4 w-4 rounded border-indigo-300 text-indigo-600 focus:ring-indigo-500"
          />
          <span>Deduplicate vs. Supabase (skip already-saved addresses)</span>
        </label>
      </div>

      {profileMode === 'Custom' && (
        <div className="mt-4 rounded-xl border border-fuchsia-200 bg-gradient-to-r from-fuchsia-50/70 to-amber-50/70 p-4">
          <label
            htmlFor="custom-profile-name"
            className="block text-xs font-bold uppercase tracking-wide text-fuchsia-800"
          >
            Custom Profile Name
          </label>
          <input
            id="custom-profile-name"
            type="text"
            disabled={disabled}
            value={customProfileName}
            onChange={(e) => setCustomProfileName(e.target.value)}
            placeholder="e.g., Wholesaler JV Deal Sheet"
            className="mt-1.5 w-full rounded-lg border border-fuchsia-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-fuchsia-500 focus:outline-none focus:ring-2 focus:ring-fuchsia-500/20 disabled:bg-slate-100"
          />
        </div>
      )}

      <div className="mt-5 border-t border-slate-100 pt-4">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600">
            <Sparkles className="h-3.5 w-3.5 text-fuchsia-500" />
            On-the-Fly Custom Fields
          </span>
          <span className="text-xs font-medium text-slate-400">
            {customFields.length} custom {customFields.length === 1 ? 'field' : 'fields'} active
          </span>
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-slate-400">Quick add:</span>
          {QUICK_CUSTOM_FIELDS.map((qf) => {
            const alreadyAdded = customFields.some((f) => f.name === qf.name);
            return (
              <button
                key={qf.name}
                type="button"
                disabled={disabled || alreadyAdded}
                onClick={() => addField(qf.name, qf.description)}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium transition ${
                  alreadyAdded
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 opacity-70'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700'
                }`}
              >
                {alreadyAdded ? '✓' : '+'} {qf.name}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleAddField} className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            disabled={disabled}
            value={newFieldName}
            onChange={(e) => setNewFieldName(e.target.value)}
            placeholder="Field key (e.g., asking_price, days_on_market)"
            className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-100"
          />
          <input
            type="text"
            disabled={disabled}
            value={newFieldDesc}
            onChange={(e) => setNewFieldDesc(e.target.value)}
            placeholder="Extraction hint (optional, e.g., List price in USD)"
            className="flex-[1.3] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-100"
          />
          <button
            type="submit"
            disabled={disabled || !newFieldName.trim()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:from-indigo-700 hover:to-violet-700 disabled:cursor-not-allowed disabled:from-slate-300 disabled:to-slate-300"
          >
            <Plus className="h-4 w-4" />
            Add Field
          </button>
        </form>

        {customFields.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {customFields.map((field) => (
              <div
                key={field.id}
                className="inline-flex items-center gap-2 rounded-full border border-fuchsia-200 bg-gradient-to-r from-indigo-50 to-fuchsia-50 px-3 py-1 text-xs text-indigo-950 shadow-2xs"
              >
                <span className="font-mono font-bold text-indigo-700">{field.name}</span>
                {field.description && (
                  <span className="text-slate-600">— {field.description}</span>
                )}
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => handleRemoveField(field.id)}
                  className="rounded-full p-0.5 text-fuchsia-500 hover:bg-fuchsia-100 hover:text-fuchsia-800 disabled:opacity-40"
                  title="Remove custom field"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
