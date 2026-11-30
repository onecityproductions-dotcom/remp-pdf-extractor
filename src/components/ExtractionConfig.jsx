import { useState } from 'react';
import { Building2, Home, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';

const PRESET_PROFILES = [
  {
    id: 'Realtor / Stale Listing',
    label: 'Realtor / Stale Listing',
    description:
      'Extracts listing agent contact info, brokerage affiliation, and subject property address from MLS sheets, expired listings, or flyers.',
    icon: Building2,
  },
  {
    id: 'Absentee Homeowner',
    label: 'Absentee Homeowner',
    description:
      'Extracts property owner / trustee details, LLC or corporate entity, and investment property address from tax rolls or title records.',
    icon: Home,
  },
  {
    id: 'Custom',
    label: 'Custom Profile',
    description:
      'Define your own extraction profile name and custom target fields on the fly.',
    icon: SlidersHorizontal,
  },
];

export default function ExtractionConfig({
  profileMode,
  setProfileMode,
  customProfileName,
  setCustomProfileName,
  customFields,
  setCustomFields,
  disabled,
}) {
  const [newFieldName, setNewFieldName] = useState('');
  const [newFieldDesc, setNewFieldDesc] = useState('');

  const handleAddField = (e) => {
    e.preventDefault();
    const cleanedName = newFieldName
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
        description: newFieldDesc.trim(),
      },
    ]);
    setNewFieldName('');
    setNewFieldDesc('');
  };

  const handleRemoveField = (id) => {
    setCustomFields((prev) => prev.filter((f) => f.id !== id));
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            1. Extraction Profile &amp; Schema
          </h2>
          <p className="text-sm text-slate-500">
            Select a preset REMP profile or define custom fields to extract alongside the core schema.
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
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 shadow-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:cursor-not-allowed disabled:bg-slate-100"
          >
            {PRESET_PROFILES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        {PRESET_PROFILES.map((preset) => {
          const Icon = preset.icon;
          const active = profileMode === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              disabled={disabled}
              onClick={() => setProfileMode(preset.id)}
              className={`flex flex-col items-start rounded-xl border p-4 text-left transition ${
                active
                  ? 'border-indigo-600 bg-indigo-50/60 ring-1 ring-indigo-600'
                  : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70'
              } disabled:cursor-not-allowed disabled:opacity-60`}
            >
              <div className="mb-2 flex items-center gap-2">
                <span
                  className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                    active
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span className="text-sm font-semibold text-slate-900">
                  {preset.label}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-slate-600">
                {preset.description}
              </p>
            </button>
          );
        })}
      </div>

      {profileMode === 'Custom' && (
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/80 p-4">
          <label
            htmlFor="custom-profile-name"
            className="block text-xs font-semibold uppercase tracking-wide text-slate-600"
          >
            Custom Profile Name
          </label>
          <input
            id="custom-profile-name"
            type="text"
            disabled={disabled}
            value={customProfileName}
            onChange={(e) => setCustomProfileName(e.target.value)}
            placeholder="e.g., Commercial Multifamily Lead"
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-100"
          />
        </div>
      )}

      <div className="mt-5 border-t border-slate-100 pt-4">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
            Optional Custom Fields (On-the-Fly)
          </span>
          <span className="text-xs text-slate-400">
            {customFields.length} custom {customFields.length === 1 ? 'field' : 'fields'} active
          </span>
        </div>

        <form onSubmit={handleAddField} className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            disabled={disabled}
            value={newFieldName}
            onChange={(e) => setNewFieldName(e.target.value)}
            placeholder="Field key (e.g., asking_price, days_on_market)"
            className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-100"
          />
          <input
            type="text"
            disabled={disabled}
            value={newFieldDesc}
            onChange={(e) => setNewFieldDesc(e.target.value)}
            placeholder="Extraction hint (optional, e.g., List price in USD)"
            className="flex-[1.3] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-100"
          />
          <button
            type="submit"
            disabled={disabled || !newFieldName.trim()}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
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
                className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs text-indigo-900"
              >
                <span className="font-mono font-semibold">{field.name}</span>
                {field.description && (
                  <span className="text-indigo-600">— {field.description}</span>
                )}
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => handleRemoveField(field.id)}
                  className="rounded-full p-0.5 text-indigo-500 hover:bg-indigo-100 hover:text-indigo-800 disabled:opacity-40"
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
