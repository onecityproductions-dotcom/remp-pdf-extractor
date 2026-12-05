import { useState } from 'react';
import {
  Building2,
  Calendar,
  CheckCircle2,
  MapPin,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Wifi,
} from 'lucide-react';
import { supabase } from '../lib/supabaseClient';

const CONSUMER_TRIGGERS = [
  'REMP Move-In Lease Signing',
  'Feel Great Real Estate Closing (14-Day)',
  'Tampa Fiber / 5G Address Check',
  'Contract Expiring / Switcher',
];

const B2B_TRIGGERS = [
  'DAC / Bank Breezy Post-Funding Audit',
  'Bridge Street / Retail POS Failover',
  'REMP Commercial / Multi-Unit Landlord',
  'New Location / Fleet Expansion',
];

const CONTACT_WINDOWS = [
  'Morning (9am - 12pm)',
  'Midday (12pm - 3pm)',
  'Afternoon (3pm - 6pm)',
  'Anytime / Text First',
];

export default function VerizonCheckPage({ onAddOptInLead }) {
  const [partnerRep] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('rep')?.trim() || '';
  });
  const [track, setTrack] = useState('consumer'); // 'consumer' | 'b2b'
  const [triggerEvent, setTriggerEvent] = useState(CONSUMER_TRIGGERS[0]);
  const [fullName, setFullName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [decisionMakerRole, setDecisionMakerRole] = useState('Owner / Managing Member');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [streetAddress, setStreetAddress] = useState('');
  const [unitOrSuite, setUnitOrSuite] = useState('');
  const [city, setCity] = useState('Tampa');
  const [stateCode, setStateCode] = useState('FL');
  const [zipCode, setZipCode] = useState('');
  const [moveInDate, setMoveInDate] = useState('');
  const [currentCarrier, setCurrentCarrier] = useState('AT&T');
  const [currentIsp, setCurrentIsp] = useState('Spectrum');
  const [lineCount, setLineCount] = useState('2');
  const [contactWindow, setContactWindow] = useState(CONTACT_WINDOWS[0]);
  const [consentChecked, setConsentChecked] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [submittedSummary, setSubmittedSummary] = useState(null);

  const handleSwitchTrack = (nextTrack) => {
    setTrack(nextTrack);
    setTriggerEvent(nextTrack === 'consumer' ? CONSUMER_TRIGGERS[0] : B2B_TRIGGERS[0]);
    setLineCount(nextTrack === 'consumer' ? '2' : '4');
    setErrorMsg('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!fullName.trim() || !streetAddress.trim() || (!phone.trim() && !email.trim())) {
      setErrorMsg('Please enter your name, service street address, and phone or email.');
      return;
    }
    if (!consentChecked) {
      setErrorMsg('Explicit opt-in consent is required before routing your request to a Verizon specialist.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg('');
    try {
      const consentTs = new Date().toISOString();
      const linesNum = Math.max(1, parseInt(lineCount, 10) || 1);
      const estMonthlySavings = linesNum * 15 + (track === 'b2b' ? 30 : 25);
      const estCredit = track === 'b2b' ? Math.min(1500, linesNum * 250) : Math.min(800, linesNum * 200);
      const fullAddress = unitOrSuite.trim()
        ? `${streetAddress.trim()} ${unitOrSuite.trim()}`
        : streetAddress.trim();

      const auditData = {
        track,
        trigger_event: triggerEvent,
        current_carrier: currentCarrier,
        current_isp: currentIsp,
        lines: linesNum,
        line_count: linesNum,
        move_in_or_closing_date: moveInDate || '',
        contact_window: contactWindow,
        decision_maker_role: track === 'b2b' ? decisionMakerRole : 'Account Holder / Resident',
        estimated_monthly_savings: estMonthlySavings,
        estimatedMonthlySavings: estMonthlySavings,
        etfCredit: estCredit,
        etf_credit_eligible: estCredit,
        opt_in_source: 'verizon_check_landing',
      };

      const record = {
        document_type: `Opt-In Concierge (${track === 'b2b' ? 'Verizon B2B' : 'Verizon Consumer'})`,
        extracted_entities: {
          target_person: {
            full_name: fullName.trim(),
            email: email.trim(),
            phone: phone.trim(),
          },
          associated_property: {
            street_address: fullAddress,
            city: city.trim() || 'Tampa',
            state: stateCode.trim() || 'FL',
            zip_code: zipCode.trim(),
          },
          professional_affiliation: {
            brokerage_or_entity: track === 'b2b' ? companyName.trim() || 'Business Account' : triggerEvent,
            role: track === 'b2b' ? decisionMakerRole : 'Consumer Opt-In',
          },
          custom_fields: {
            current_carrier: currentCarrier,
            current_isp: currentIsp,
            line_count: String(linesNum),
            trigger_event: triggerEvent,
            move_in_date: moveInDate,
            contact_window: contactWindow,
          },
        },
        meta_data: {
          lead_uid: crypto.randomUUID(),
          industry_id: 'telecom',
          profile_id: track === 'b2b' ? 'B2B Field-Crew & Storefront' : 'New Mover Fiber Leads',
          lead_score: 99,
          distress_signals: ['explicit_opt_in', track === 'b2b' ? 'verizon_b2b' : 'verizon_consumer'],
          eligible_verticals: [track === 'b2b' ? 'verizon_b2b' : 'verizon_consumer'],
          telecom_status: 'audit_invited',
          telecom_audit_data: auditData,
          telecom_consent_at: consentTs,
          force_complete: true,
          ...(partnerRep ? { sold_to: partnerRep, sold_at: consentTs } : {}),
        },
      };

      if (supabase) {
        await supabase.from('scraped_leads').insert({
          full_name: fullName.trim(),
          email: email.trim() || null,
          phone: phone.trim() || null,
          street_address: fullAddress,
          city: city.trim() || 'Tampa',
          state: stateCode.trim() || 'FL',
          zip_code: zipCode.trim(),
          entity_name: track === 'b2b' ? companyName.trim() || triggerEvent : triggerEvent,
          enrichment_status: 'complete',
          campaign_status: 'pending',
          eligible_verticals: [track === 'b2b' ? 'verizon_b2b' : 'verizon_consumer'],
          telecom_status: 'audit_invited',
          telecom_consent_at: consentTs,
          telecom_audit_data: auditData,
          ...(partnerRep ? { sold_to: partnerRep, sold_at: consentTs } : {}),
          source_file: `Opt-In Check: ${triggerEvent}`,
          raw_payload: record,
        });
      }

      if (onAddOptInLead) {
        onAddOptInLead(record);
      }

      setSubmittedSummary({
        fullName: fullName.trim(),
        address: `${fullAddress}, ${city.trim() || 'Tampa'}, ${stateCode.trim() || 'FL'} ${zipCode.trim()}`.trim(),
        triggerEvent,
        estMonthlySavings,
        estCredit,
        consentTs,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit check.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl">
      <section className="rounded-3xl border border-indigo-200 bg-white/95 p-6 shadow-md backdrop-blur-sm sm:p-8">
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-indigo-800">
              <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
              Tampa Bay Fiber / 5G &amp; Business Connectivity Check
            </span>
            {partnerRep && (
              <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-[11px] font-bold text-emerald-800">
                Co-Branded Partner: {partnerRep}
              </span>
            )}
            <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900">
              Address-Qualified Verizon Concierge
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              100% opt-in address check for REMP move-ins, Feel Great closings, DAC post-funding expansions &amp; Bridge Street storefronts.
            </p>
            <div className="mt-3 inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/90 px-3.5 py-2 text-xs font-bold text-emerald-900">
              <span>🎁</span>
              <span>
                Get Paid to Check: $100–$250 Move-In / Switcher Cash Credit + Up to $1,500 Verizon ETF Credits for Qualifying Accounts
              </span>
            </div>
          </div>
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-rose-600 text-white shadow-md">
            <Wifi className="h-6 w-6" />
          </div>
        </div>

        {/* Consumer vs B2B Toggle */}
        <div className="mb-5 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => handleSwitchTrack('consumer')}
            className={`rounded-2xl border p-4 text-left transition ${
              track === 'consumer'
                ? 'border-indigo-600 bg-indigo-50/70 ring-2 ring-indigo-500/30'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <MapPin className="h-4 w-4 text-indigo-600" />
              Consumer / Move-In Check
            </div>
            <div className="mt-0.5 text-xs text-slate-600">
              REMP Leases, Feel Great Closings &amp; Tampa 5G/Fios Switcher Credits
            </div>
          </button>
          <button
            type="button"
            onClick={() => handleSwitchTrack('b2b')}
            className={`rounded-2xl border p-4 text-left transition ${
              track === 'b2b'
                ? 'border-rose-600 bg-rose-50/70 ring-2 ring-rose-500/30'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <Building2 className="h-4 w-4 text-rose-600" />
              Business / Storefront Check
            </div>
            <div className="mt-0.5 text-xs text-slate-600">
              DAC Post-Funding, Bridge Street POS Failover &amp; Multi-Unit Landlords
            </div>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-500">
                Trigger Event / Partner Source
              </label>
              <select
                value={triggerEvent}
                onChange={(e) => setTriggerEvent(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none"
              >
                {(track === 'consumer' ? CONSUMER_TRIGGERS : B2B_TRIGGERS).map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            {track === 'consumer' ? (
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase text-slate-500">
                  Move-In / Closing Date
                </label>
                <div className="relative">
                  <Calendar className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400" />
                  <input
                    type="date"
                    value={moveInDate}
                    onChange={(e) => setMoveInDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3.5 pl-9 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase text-slate-500">
                  Decision-Maker Role
                </label>
                <input
                  type="text"
                  value={decisionMakerRole}
                  onChange={(e) => setDecisionMakerRole(e.target.value)}
                  placeholder="Owner / GM / IT Director"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Full Name *"
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
            {track === 'b2b' ? (
              <input
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Business / Storefront Name"
                className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            ) : (
              <select
                value={contactWindow}
                onChange={(e) => setContactWindow(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
              >
                {CONTACT_WINDOWS.map((w) => (
                  <option key={w} value={w}>
                    Preferred Window: {w}
                  </option>
                ))}
              </select>
            )}
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Mobile Phone *"
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email Address"
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <input
              type="text"
              value={streetAddress}
              onChange={(e) => setStreetAddress(e.target.value)}
              placeholder="Service Street Address *"
              className="sm:col-span-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
            <input
              type="text"
              value={unitOrSuite}
              onChange={(e) => setUnitOrSuite(e.target.value)}
              placeholder="Apt / Suite #"
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
            <input
              type="text"
              value={zipCode}
              onChange={(e) => setZipCode(e.target.value)}
              placeholder="ZIP Code"
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-500">
                Current Wireless Carrier
              </label>
              <input
                type="text"
                value={currentCarrier}
                onChange={(e) => setCurrentCarrier(e.target.value)}
                placeholder="AT&T, T-Mobile, Mint..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-500">
                Current Internet ISP
              </label>
              <input
                type="text"
                value={currentIsp}
                onChange={(e) => setCurrentIsp(e.target.value)}
                placeholder="Spectrum, Frontier, Xfinity..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-500">
                Approx. Lines / Seats
              </label>
              <input
                type="number"
                min="1"
                value={lineCount}
                onChange={(e) => setLineCount(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <label className="flex items-start gap-2.5 rounded-2xl border border-indigo-100 bg-indigo-50/50 p-3.5 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600"
            />
            <span>
              <strong>Explicit Opt-In Consent:</strong> Yes, I want a dedicated Verizon specialist to check 5G / Fios availability at my address and contact me during my preferred window with move-in or business switcher credits.
            </span>
          </label>

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-indigo-600 via-violet-600 to-rose-600 px-6 py-3.5 text-sm font-extrabold text-white shadow-lg transition hover:opacity-95 disabled:opacity-50"
          >
            <UserCheck className="h-5 w-5" />
            {isSubmitting ? 'Checking Availability & Logging Opt-In...' : 'Check Verizon Availability & Claim Switcher Credits'}
          </button>
        </form>

        {submittedSummary && (
          <div className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-5">
            <div className="flex items-center gap-2 text-emerald-900">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              <h3 className="text-base font-extrabold">
                Opt-In Verified &amp; Routed to Telecom Desk!
              </h3>
            </div>
            <p className="mt-1 text-xs text-emerald-800">
              <strong>{submittedSummary.fullName}</strong> ({submittedSummary.address}) — Trigger: <strong>{submittedSummary.triggerEvent}</strong>. Est. savings: <strong>~${submittedSummary.estMonthlySavings}/mo</strong> + up to <strong>${submittedSummary.estCredit.toLocaleString()}</strong> in switcher credits.
            </p>
            <div className="mt-2 flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
              <ShieldCheck className="h-4 w-4" />
              Consent timestamped at {new Date(submittedSummary.consentTs).toLocaleString()}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
