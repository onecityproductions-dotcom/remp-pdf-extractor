import { useState } from 'react';
import { Layers, Plus, SlidersHorizontal, Sparkles, Trash2 } from 'lucide-react';
import { INDUSTRIES, getIndustryById } from '../config/industries';

const CARD_THEMES = [
  {
    activeCard: 'border-indigo-500 bg-gradient-to-br from-indigo-50 to-sky-50 ring-2 ring-indigo-500/30 shadow-sm',
    activeIcon: 'bg-gradient-to-br from-indigo-600 to-sky-500 text-white shadow-sm',
    badgeClass: 'bg-indigo-100 text-indigo-700',
  },
  {
    activeCard: 'border-emerald-500 bg-gradient-to-br from-emerald-50 to-teal-50 ring-2 ring-emerald-500/30 shadow-sm',
    activeIcon: 'bg-gradient-to-br from-emerald-600 to-teal-500 text-white shadow-sm',
    badgeClass: 'bg-emerald-100 text-emerald-700',
  },
  {
    activeCard: 'border-violet-500 bg-gradient-to-br from-violet-50 to-purple-50 ring-2 ring-violet-500/30 shadow-sm',
    activeIcon: 'bg-gradient-to-br from-violet-600 to-purple-500 text-white shadow-sm',
    badgeClass: 'bg-violet-100 text-violet-700',
  },
  {
    activeCard: 'border-rose-500 bg-gradient-to-br from-rose-50 to-orange-50 ring-2 ring-rose-500/30 shadow-sm',
    activeIcon: 'bg-gradient-to-br from-rose-600 to-orange-500 text-white shadow-sm',
    badgeClass: 'bg-rose-100 text-rose-700',
  },
  {
    activeCard: 'border-amber-500 bg-gradient-to-br from-amber-50 to-yellow-50 ring-2 ring-amber-500/30 shadow-sm',
    activeIcon: 'bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-sm',
    badgeClass: 'bg-amber-100 text-amber-800',
  },
  {
    activeCard: 'border-cyan-500 bg-gradient-to-br from-cyan-50 to-sky-50 ring-2 ring-cyan-500/30 shadow-sm',
    activeIcon: 'bg-gradient-to-br from-cyan-600 to-sky-500 text-white shadow-sm',
    badgeClass: 'bg-cyan-100 text-cyan-800',
  },
];

export default function ExtractionConfig({
  industryId,
  onSelectIndustry,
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

  const industry = getIndustryById(industryId);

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
      {/* Industry Switcher */}
      <div className="mb-5 rounded-2xl border border-indigo-100 bg-gradient-to-r from-indigo-50/70 via-fuchsia-50/40 to-amber-50/50 p-4">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-indigo-600" />
            <span className="text-xs font-bold uppercase tracking-wide text-indigo-900">
              Select Industry Vertical
            </span>
          </div>
          <span className="text-xs font-medium text-slate-500">
            {industry.tagline}
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          {INDUSTRIES.map((ind) => {
            const active = ind.id === industry.id;
            return (
              <button
                key={ind.id}
                type="button"
                disabled={disabled}
                onClick={() => onSelectIndustry(ind.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                  active
                    ? 'bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 text-white shadow-md shadow-indigo-500/20'
                    : 'border border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/60'
                } disabled:cursor-not-allowed disabled:opacity-60`}
              >
                <span>{ind.emoji}</span>
                <span>{ind.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold text-white">
              1
            </span>
            Pick Your Extraction Vibe ({industry.label})
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Choose a {industry.label.toLowerCase()} profile, enable smart filters, or add custom fields on the fly.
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
            {industry.profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
            <option value="Custom">Custom Profile</option>
          </select>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {industry.profiles.map((preset, idx) => {
          const theme = CARD_THEMES[idx % CARD_THEMES.length];
          const active = profileMode === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              disabled={disabled}
              onClick={() => setProfileMode(preset.id)}
              className={`group flex flex-col items-start rounded-xl border p-3.5 text-left transition-all duration-200 ${
                active
                  ? theme.activeCard
                  : 'border-slate-200 bg-white hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-sm'
              } disabled:cursor-not-allowed disabled:opacity-60`}
            >
              <div className="mb-2 flex w-full items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`flex h-8 w-8 items-center justify-center rounded-xl text-sm transition ${
                      active
                        ? theme.activeIcon
                        : 'bg-slate-100 text-slate-700 group-hover:bg-slate-200'
                    }`}
                  >
                    {industry.emoji}
                  </span>
                  <span className="text-xs font-bold text-slate-900">
                    {preset.label}
                  </span>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide ${
                    active ? theme.badgeClass : 'bg-slate-100 text-slate-500'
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

        {/* Custom Profile Card */}
        <button
          type="button"
          disabled={disabled}
          onClick={() => setProfileMode('Custom')}
          className={`group flex flex-col items-start rounded-xl border p-3.5 text-left transition-all duration-200 ${
            profileMode === 'Custom'
              ? 'border-fuchsia-500 bg-gradient-to-br from-fuchsia-50 to-amber-50 ring-2 ring-fuchsia-500/30 shadow-sm'
              : 'border-slate-200 bg-white hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-sm'
          } disabled:cursor-not-allowed disabled:opacity-60`}
        >
          <div className="mb-2 flex w-full items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={`flex h-8 w-8 items-center justify-center rounded-xl transition ${
                  profileMode === 'Custom'
                    ? 'bg-gradient-to-br from-fuchsia-600 to-amber-500 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-600 group-hover:bg-slate-200'
                }`}
              >
                <SlidersHorizontal className="h-4 w-4" />
              </span>
              <span className="text-xs font-bold text-slate-900">
                Custom Profile
              </span>
            </div>
            <span
              className={`rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide ${
                profileMode === 'Custom'
                  ? 'bg-fuchsia-100 text-fuchsia-700'
                  : 'bg-slate-100 text-slate-500'
              }`}
            >
              Build Your Own
            </span>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-600">
            Define your own extraction profile name and custom target fields on the fly.
          </p>
        </button>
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
          <span>{industry.absenteeFilterLabel}</span>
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
            placeholder="e.g., B2B SaaS Trade Show Leads"
            className="mt-1.5 w-full rounded-lg border border-fuchsia-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-fuchsia-500 focus:outline-none focus:ring-2 focus:ring-fuchsia-500/20 disabled:bg-slate-100"
          />
        </div>
      )}

      <div className="mt-5 border-t border-slate-100 pt-4">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600">
            <Sparkles className="h-3.5 w-3.5 text-fuchsia-500" />
            On-the-Fly Custom Fields ({industry.label})
          </span>
          <span className="text-xs font-medium text-slate-400">
            {customFields.length} custom {customFields.length === 1 ? 'field' : 'fields'} active
          </span>
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-slate-400">Quick add:</span>
          {industry.quickFields.map((qf) => {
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
            placeholder="Field key (e.g., current_carrier, monthly_bill, loan_amount)"
            className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-100"
          />
          <input
            type="text"
            disabled={disabled}
            value={newFieldDesc}
            onChange={(e) => setNewFieldDesc(e.target.value)}
            placeholder="Extraction hint (optional)"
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
