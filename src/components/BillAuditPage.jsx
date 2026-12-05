import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  DollarSign,
  FileText,
  Loader2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  UploadCloud,
  Wifi,
} from 'lucide-react';
import { supabase } from '../lib/supabaseClient';

function parseMoney(val) {
  const num = Number(String(val || '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(num) ? num : 0;
}

function parseIntSafe(val) {
  const num = parseInt(String(val || '').replace(/[^0-9]/g, ''), 10);
  return Number.isFinite(num) ? num : 0;
}

export default function BillAuditPage({ onAddAuditedLead, initialMode = 'business' }) {
  const [partnerRep] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('rep')?.trim() || '';
  });
  const [accountType, setAccountType] = useState(initialMode); // 'business' | 'consumer' | 'solar'

  useEffect(() => {
    setAccountType(initialMode);
  }, [initialMode]);
  const [contactName, setContactName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [billFile, setBillFile] = useState(null);
  const [consentChecked, setConsentChecked] = useState(true);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [auditResult, setAuditResult] = useState(null);

  const handleAnalyzeBill = async (e) => {
    e.preventDefault();
    if (!billFile) {
      setErrorMsg('Please upload your current wireless or internet bill (PDF or image).');
      return;
    }
    if (!consentChecked) {
      setErrorMsg('Please confirm consent so we can prepare your Verizon savings quote.');
      return;
    }

    setIsAnalyzing(true);
    setErrorMsg('');
    setAuditResult(null);

    try {
      const isSolar = accountType === 'solar';
      const isMerchant = accountType === 'merchant';
      const formData = new FormData();
      formData.append(
        'profile',
        isSolar
          ? 'High-Bill Electric Audit'
          : isMerchant
          ? 'Merchant Statement Audit'
          : 'Competitor Bill Audit'
      );
      formData.append(
        'profileGuidance',
        isSolar
          ? 'Extract the utility account holder as target_person, metered service address as associated_property, electric utility provider as professional_affiliation, and extract utility_provider, monthly_electric_bill, avg_monthly_kwh, and rate_tier into custom_fields.'
          : isMerchant
          ? 'Extract the merchant owner/contact as target_person, business address as associated_property, current processor + business name as professional_affiliation, and extract current_processor, monthly_card_volume, effective_rate, monthly_fees, and pos_system_type into custom_fields.'
          : 'Extract the billing contact as target_person, service address as associated_property, current carrier + company as professional_affiliation, and extract current_carrier, line_count, monthly_bill, contract_end_date, and internet_speed into custom_fields.'
      );
      formData.append(
        'customFields',
        JSON.stringify(
          isSolar
            ? [
                { name: 'utility_provider', description: 'Electric utility provider (TECO, Duke Energy, FPL, etc.)' },
                { name: 'monthly_electric_bill', description: 'Current or average monthly electric bill in USD' },
                { name: 'avg_monthly_kwh', description: 'Monthly electricity usage in kWh' },
                { name: 'rate_tier', description: 'Residential or Commercial electric rate schedule' },
              ]
            : isMerchant
            ? [
                { name: 'current_processor', description: 'Current merchant processor or POS (Toast, Clover, Square, Stripe, Heartland)' },
                { name: 'monthly_card_volume', description: 'Total monthly credit/debit processing volume in USD' },
                { name: 'effective_rate', description: 'Effective processing rate percentage' },
                { name: 'monthly_fees', description: 'Total monthly processing fees paid in USD' },
                { name: 'pos_system_type', description: 'POS hardware or invoicing platform in use' },
              ]
            : [
                { name: 'current_carrier', description: 'Current wireless or internet provider (AT&T, T-Mobile, Spectrum, Frontier, etc.)' },
                { name: 'line_count', description: 'Total number of wireless lines or seats on the bill' },
                { name: 'monthly_bill', description: 'Total monthly recurring charge in USD' },
                { name: 'contract_end_date', description: 'Contract or device installment end date if shown' },
                { name: 'internet_speed', description: 'Internet plan or bandwidth speed if shown' },
              ]
        )
      );
      formData.append('files', billFile, billFile.name);

      const res = await fetch('/.netlify/functions/parse-pdfs', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || `Bill analysis failed (${res.status})`);
      }

      const extracted = data?.results?.[0];
      if (!extracted) {
        throw new Error('Could not extract bill details. Please try a clearer PDF or screenshot.');
      }

      const person = extracted.extracted_entities?.target_person ?? {};
      const prop = extracted.extracted_entities?.associated_property ?? {};
      const aff = extracted.extracted_entities?.professional_affiliation ?? {};
      const custom = extracted.extracted_entities?.custom_fields ?? {};

      const finalName = contactName.trim() || person.full_name || 'Prospect';
      const finalEmail = email.trim() || person.email || '';
      const finalPhone = phone.trim() || person.phone || '';
      const finalCompany = companyName.trim() || aff.brokerage_or_entity || '';

      const consentTs = new Date().toISOString();

      if (accountType === 'merchant') {
        const processor = custom.current_processor || aff.brokerage_or_entity || 'Current Processor';
        const monthlyVolume = parseMoney(custom.monthly_card_volume) || 35000;
        const monthlyFees = parseMoney(custom.monthly_fees) || Math.round(monthlyVolume * 0.029);
        const effectiveRate = parseMoney(custom.effective_rate) || Number(((monthlyFees / monthlyVolume) * 100).toFixed(2));
        const estimatedMonthlySavings = Math.max(150, Math.round(monthlyFees * 0.68));
        const estimatedAnnualSavings = estimatedMonthlySavings * 12;
        const hardwareCredit = 1200;

        const merchantAuditData = {
          current_processor: processor,
          monthly_card_volume: monthlyVolume,
          effective_rate: effectiveRate,
          monthly_fees: monthlyFees,
          estimated_monthly_savings: estimatedMonthlySavings,
          estimated_annual_savings: estimatedAnnualSavings,
          hardware_credit: hardwareCredit,
          pos_system_type: custom.pos_system_type || '',
        };

        const enrichedMerchantLead = {
          ...extracted,
          document_type: 'Merchant Statement Audit',
          extracted_entities: {
            ...extracted.extracted_entities,
            target_person: {
              full_name: finalName,
              email: finalEmail,
              phone: finalPhone,
            },
            professional_affiliation: {
              brokerage_or_entity: finalCompany || processor,
              role: 'Merchant POS Audit',
            },
            custom_fields: {
              ...custom,
              current_processor: processor,
              monthly_card_volume: `$${monthlyVolume.toLocaleString()}`,
              effective_rate: `${effectiveRate}%`,
              monthly_fees: `$${monthlyFees.toLocaleString()}`,
            },
          },
          meta_data: {
            ...extracted.meta_data,
            lead_uid: crypto.randomUUID(),
            industry_id: 'merchant',
            profile_id: 'Merchant Statement Audit',
            lead_score: monthlyVolume >= 25000 ? 98 : 92,
            distress_signals: ['bill_uploaded', 'high_card_volume', 'merchant_pos', 'verizon_b2b'],
            eligible_verticals: ['merchant_pos', 'verizon_b2b'],
            telecom_status: 'bill_uploaded',
            telecom_audit_data: merchantAuditData,
            telecom_consent_at: consentTs,
          },
        };

        if (supabase) {
          await supabase.from('scraped_leads').insert({
            full_name: finalName,
            email: finalEmail || null,
            phone: finalPhone || null,
            street_address: prop.street_address || '',
            city: prop.city || '',
            state: prop.state || 'FL',
            zip_code: prop.zip_code || '',
            entity_name: finalCompany || processor,
            enrichment_status: finalEmail && finalPhone ? 'complete' : 'pending',
            campaign_status: 'pending',
            eligible_verticals: ['merchant_pos', 'verizon_b2b'],
            telecom_status: 'bill_uploaded',
            telecom_consent_at: consentTs,
            telecom_audit_data: merchantAuditData,
            source_file: `POS Statement Audit: ${billFile.name}`,
            raw_payload: enrichedMerchantLead,
          });
        }

        if (onAddAuditedLead) {
          onAddAuditedLead(enrichedMerchantLead);
        }

        setAuditResult({
          isMerchant: true,
          lead: enrichedMerchantLead,
          carrier: processor,
          lines: monthlyVolume,
          currentMonthly: monthlyFees,
          estimatedMonthlySavings,
          estimatedAnnualSavings,
          etfCredit: hardwareCredit,
          internetSpeed: `$${monthlyVolume.toLocaleString()}/mo vol`,
          contractEnd: `${effectiveRate}% eff. rate`,
        });
        return;
      }

      if (accountType === 'solar') {
        const utilityProvider = custom.utility_provider || aff.brokerage_or_entity || 'Electric Utility';
        const monthlyBill = parseMoney(custom.monthly_electric_bill) || 240;
        const avgKwh = parseIntSafe(custom.avg_monthly_kwh) || Math.round(monthlyBill / 0.15);
        const recommendedKw = Math.max(4, Math.round((avgKwh / 125) * 10) / 10);
        const estimatedMonthlySavings = Math.round(monthlyBill * 0.72);
        const estimatedAnnualSavings = estimatedMonthlySavings * 12;
        const itcCredit = Math.round(recommendedKw * 2900 * 0.3);

        const solarAuditData = {
          utility_provider: utilityProvider,
          monthly_electric_bill: monthlyBill,
          avg_monthly_kwh: avgKwh,
          recommended_kw: recommendedKw,
          itc_credit_30_pct: itcCredit,
          estimated_monthly_savings: estimatedMonthlySavings,
          estimated_annual_savings: estimatedAnnualSavings,
        };

        const enrichedSolarLead = {
          ...extracted,
          document_type: 'Solar Electric Bill Audit',
          extracted_entities: {
            ...extracted.extracted_entities,
            target_person: {
              full_name: finalName,
              email: finalEmail,
              phone: finalPhone,
            },
            professional_affiliation: {
              brokerage_or_entity: utilityProvider,
              role: 'Solar Electric Audit',
            },
            custom_fields: {
              ...custom,
              utility_provider: utilityProvider,
              monthly_electric_bill: `$${monthlyBill}`,
              avg_monthly_kwh: `${avgKwh} kWh`,
              estimated_system_kw: `${recommendedKw} kW`,
            },
          },
          meta_data: {
            ...extracted.meta_data,
            lead_uid: crypto.randomUUID(),
            industry_id: 'solar',
            profile_id: 'High-Bill Electric Audit',
            lead_score: monthlyBill >= 200 ? 98 : 92,
            distress_signals: ['bill_uploaded', 'high_electric_bill', 'solar_residential'],
            telecom_status: 'bill_uploaded',
            telecom_audit_data: solarAuditData,
            telecom_consent_at: consentTs,
          },
        };

        if (supabase) {
          await supabase.from('scraped_leads').insert({
            full_name: finalName,
            email: finalEmail || null,
            phone: finalPhone || null,
            street_address: prop.street_address || '',
            city: prop.city || '',
            state: prop.state || 'FL',
            zip_code: prop.zip_code || '',
            entity_name: utilityProvider,
            enrichment_status: finalEmail && finalPhone ? 'complete' : 'pending',
            campaign_status: 'pending',
            eligible_verticals: ['solar_residential'],
            telecom_status: 'bill_uploaded',
            telecom_consent_at: consentTs,
            telecom_audit_data: solarAuditData,
            source_file: `Solar Bill Audit: ${billFile.name}`,
            raw_payload: enrichedSolarLead,
          });
        }

        if (onAddAuditedLead) {
          onAddAuditedLead(enrichedSolarLead);
        }

        setAuditResult({
          isSolar: true,
          lead: enrichedSolarLead,
          carrier: utilityProvider,
          lines: recommendedKw,
          currentMonthly: monthlyBill,
          avgKwh,
          estimatedMonthlySavings,
          estimatedAnnualSavings,
          etfCredit: itcCredit,
          internetSpeed: `${avgKwh.toLocaleString()} kWh/mo`,
          contractEnd: `${recommendedKw} kW System`,
        });
        return;
      }

      const lines = Math.max(1, parseIntSafe(custom.line_count) || (accountType === 'business' ? 3 : 2));
      const currentMonthly = parseMoney(custom.monthly_bill);

      // Verizon savings calculation
      const monthlyLineSavings = lines * 15; // $15/line switcher discount
      const bundleDiscount = accountType === 'business' ? 30 : 25; // $30/mo off 5G Business Internet when paired
      const estimatedMonthlySavings = monthlyLineSavings + bundleDiscount;
      const estimatedAnnualSavings = estimatedMonthlySavings * 12;
      const etfCredit = accountType === 'business' ? Math.min(1500, lines * 250) : Math.min(800, lines * 200);

      const enrichedLead = {
        ...extracted,
        document_type: `Bill Audit (${accountType === 'business' ? 'Verizon B2B' : 'Verizon Consumer'})`,
        extracted_entities: {
          ...extracted.extracted_entities,
          target_person: {
            full_name: finalName,
            email: finalEmail,
            phone: finalPhone,
          },
          professional_affiliation: {
            brokerage_or_entity: finalCompany || custom.current_carrier || 'Competitor Bill',
            role: accountType === 'business' ? 'B2B Telecom Audit' : 'Consumer Telecom Audit',
          },
        },
        meta_data: {
          ...extracted.meta_data,
          lead_uid: crypto.randomUUID(),
          industry_id: 'telecom',
          profile_id: 'Competitor Bill Audit',
          lead_score: 98,
          distress_signals: ['bill_uploaded', accountType === 'business' ? 'verizon_b2b' : 'verizon_consumer'],
        },
      };

      // Save to Supabase scraped_leads if configured
      if (supabase) {
        await supabase.from('scraped_leads').insert({
          full_name: finalName,
          email: finalEmail || null,
          phone: finalPhone || null,
          street_address: prop.street_address || '',
          city: prop.city || '',
          state: prop.state || 'FL',
          zip_code: prop.zip_code || '',
          entity_name: finalCompany || custom.current_carrier || '',
          enrichment_status: finalEmail && finalPhone ? 'complete' : 'pending',
          campaign_status: 'pending',
          eligible_verticals: [accountType === 'business' ? 'verizon_b2b' : 'verizon_consumer'],
          telecom_status: 'bill_uploaded',
          telecom_consent_at: consentTs,
          telecom_audit_data: {
            current_carrier: custom.current_carrier || '',
            line_count: lines,
            current_monthly_bill: currentMonthly,
            estimated_monthly_savings: estimatedMonthlySavings,
            estimated_annual_savings: estimatedAnnualSavings,
            etf_credit_eligible: etfCredit,
            contract_end_date: custom.contract_end_date || '',
            internet_speed: custom.internet_speed || '',
          },
          source_file: `Bill Audit: ${billFile.name}`,
          raw_payload: enrichedLead,
        });
      }

      if (onAddAuditedLead) {
        onAddAuditedLead(enrichedLead);
      }

      setAuditResult({
        lead: enrichedLead,
        carrier: custom.current_carrier || 'Current Carrier',
        lines,
        currentMonthly,
        estimatedMonthlySavings,
        estimatedAnnualSavings,
        etfCredit,
        internetSpeed: custom.internet_speed || '—',
        contractEnd: custom.contract_end_date || '—',
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to audit bill.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl">
      <section className="rounded-3xl border border-indigo-200 bg-white/95 p-6 shadow-md backdrop-blur-sm sm:p-8">
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-wide ${
                accountType === 'solar'
                  ? 'bg-amber-100 text-amber-800'
                  : accountType === 'merchant'
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-rose-100 text-rose-800'
              }`}
            >
              <Sparkles
                className={`h-3.5 w-3.5 ${
                  accountType === 'solar'
                    ? 'text-amber-600'
                    : accountType === 'merchant'
                    ? 'text-emerald-600'
                    : 'text-rose-600'
                }`}
              />
              {accountType === 'solar'
                ? 'Solar & Utility Offset Concierge'
                : accountType === 'merchant'
                ? 'Zero-Fee POS & Merchant Concierge'
                : 'Direct Verizon Connectivity Concierge'}
            </span>
            {partnerRep && (
              <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-[11px] font-bold text-emerald-800">
                Co-Branded Partner: {partnerRep}
              </span>
            )}
            <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900">
              {accountType === 'solar'
                ? 'Free Solar & Electric Bill Audit'
                : accountType === 'merchant'
                ? 'Free POS & Processing Statement Audit'
                : 'Free Wireless & Internet Bill Audit'}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {accountType === 'solar'
                ? 'Upload your TECO, Duke Energy, FPL, or utility bill (PDF or photo) for an instant solar kW sizing, savings & 30% ITC estimate.'
                : accountType === 'merchant'
                ? 'Upload your Toast, Clover, Square, or Stripe statement (PDF or photo) for an instant Cash-Discount / Interchange-Plus savings breakdown.'
                : 'Upload your AT&T, T-Mobile, Spectrum, or Frontier bill (PDF or photo) for an instant Verizon savings & switching-credit breakdown.'}
            </p>
            <div className="mt-3 inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/90 px-3.5 py-2 text-xs font-bold text-emerald-900">
              <span>🎁</span>
              <span>
                {accountType === 'solar'
                  ? 'Built-In Prospect Offer: Free 30% ITC & Satellite Savings Report + $500 Solar Activation Bonus on Install'
                  : accountType === 'merchant'
                  ? 'Built-In Prospect Offer: Free Statement Audit + Up to $1,200 POS Hardware Credit & $250 Switch Bonus'
                  : 'Built-In Prospect Offer: $100–$250 Move-In / Switcher Cash Credit + Up to $1,500 ETF Buyout'}
              </span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {accountType === 'solar' ? (
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-md">
                <Sun className="h-6 w-6" />
              </div>
            ) : accountType === 'merchant' ? (
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-600 text-white shadow-md">
                <CreditCard className="h-6 w-6" />
              </div>
            ) : (
              <>
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-600 to-indigo-600 text-white shadow-md">
                  <Smartphone className="h-6 w-6" />
                </div>
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-cyan-500 text-white shadow-md">
                  <Wifi className="h-6 w-6" />
                </div>
              </>
            )}
          </div>
        </div>

        {/* Account Type Toggle */}
        <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <button
            type="button"
            onClick={() => setAccountType('business')}
            className={`rounded-2xl border p-4 text-left transition ${
              accountType === 'business'
                ? 'border-indigo-600 bg-indigo-50/70 ring-2 ring-indigo-500/30'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            }`}
          >
            <div className="text-sm font-bold text-slate-900">Business Wireless &amp; 5G</div>
            <div className="mt-0.5 text-xs text-slate-600">
              Up to $1,500 ETF credits + $30/mo bundle discount + $15/line savings
            </div>
          </button>
          <button
            type="button"
            onClick={() => setAccountType('consumer')}
            className={`rounded-2xl border p-4 text-left transition ${
              accountType === 'consumer'
                ? 'border-rose-600 bg-rose-50/70 ring-2 ring-rose-500/30'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            }`}
          >
            <div className="text-sm font-bold text-slate-900">Consumer Cell &amp; Home 5G</div>
            <div className="mt-0.5 text-xs text-slate-600">
              Instant address check for 5G Home / Fios + move-in switcher credits
            </div>
          </button>
          <button
            type="button"
            onClick={() => setAccountType('solar')}
            className={`rounded-2xl border p-4 text-left transition ${
              accountType === 'solar'
                ? 'border-amber-500 bg-amber-50/80 ring-2 ring-amber-400/40'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <Sun className="h-4 w-4 text-amber-500" />
              Solar Electric Bill Audit
            </div>
            <div className="mt-0.5 text-xs text-slate-600">
              TECO / Duke / FPL offset sizing + 30% Federal ITC tax credit estimate
            </div>
          </button>
          <button
            type="button"
            onClick={() => setAccountType('merchant')}
            className={`rounded-2xl border p-4 text-left transition ${
              accountType === 'merchant'
                ? 'border-emerald-600 bg-emerald-50/80 ring-2 ring-emerald-500/30'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <CreditCard className="h-4 w-4 text-emerald-600" />
              POS &amp; Statement Audit
            </div>
            <div className="mt-0.5 text-xs text-slate-600">
              Toast / Clover / Square fee audit + Zero-Fee POS savings &amp; hardware credit
            </div>
          </button>
        </div>

        <form onSubmit={handleAnalyzeBill} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              placeholder="Your Full Name"
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
            {accountType === 'business' && (
              <input
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Business / Company Name"
                className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            )}
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email Address (for savings report)"
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Best Phone Number"
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-indigo-300 bg-indigo-50/40 px-6 py-8 text-center transition hover:border-indigo-500 hover:bg-indigo-50/70">
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp"
              className="hidden"
              onChange={(e) => setBillFile(e.target.files?.[0] || null)}
            />
            {billFile ? (
              <div className="flex items-center gap-2 text-sm font-bold text-indigo-800">
                <FileText className="h-5 w-5 text-indigo-600" />
                <span>{billFile.name}</span>
              </div>
            ) : (
              <>
                <UploadCloud className="mb-2 h-8 w-8 text-indigo-600" />
                <span className="text-sm font-bold text-slate-900">
                  {accountType === 'solar'
                    ? 'Upload Your Latest Electric Utility Bill (PDF or Photo)'
                    : accountType === 'merchant'
                    ? 'Upload Your Latest Merchant Processing Statement (PDF or Photo)'
                    : 'Upload Your Latest Wireless or Internet Bill (PDF or Photo)'}
                </span>
                <span className="mt-1 text-xs text-slate-500">
                  {accountType === 'solar'
                    ? 'AI extracts your utility provider, kWh usage & monthly electric spend automatically'
                    : accountType === 'merchant'
                    ? 'AI extracts your processor, monthly card volume & effective rate automatically'
                    : 'AI extracts your carrier, line count & monthly spend automatically'}
                </span>
              </>
            )}
          </label>

          <label className="flex items-start gap-2.5 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600"
            />
            <span>
              {accountType === 'solar'
                ? 'I consent to having my uploaded electric bill analyzed for solar offset sizing and having a solar specialist contact me with a custom savings & 30% ITC quote.'
                : accountType === 'merchant'
                ? 'I consent to having my uploaded merchant statement analyzed for processing fee reduction / Zero-Fee POS eligibility and having a merchant specialist contact me with a savings quote.'
                : 'I consent to having my uploaded bill analyzed for Verizon Business / Consumer rate comparison and having a Verizon connectivity specialist contact me with a custom savings quote.'}
            </span>
          </label>

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={isAnalyzing || !billFile}
            className={`inline-flex w-full items-center justify-center gap-2 rounded-2xl px-6 py-3.5 text-sm font-extrabold text-white shadow-lg transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50 ${
              accountType === 'solar'
                ? 'bg-gradient-to-r from-amber-500 via-orange-500 to-rose-600'
                : accountType === 'merchant'
                ? 'bg-gradient-to-r from-emerald-600 via-teal-600 to-indigo-600'
                : 'bg-gradient-to-r from-rose-600 via-indigo-600 to-violet-600'
            }`}
          >
            {isAnalyzing ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" />
                {accountType === 'solar'
                  ? 'Auditing Electric Bill & Sizing Solar...'
                  : accountType === 'merchant'
                  ? 'Auditing Merchant Statement & Calculating Fee Savings...'
                  : 'Auditing Bill & Calculating Verizon Savings...'}
              </>
            ) : (
              <>
                <DollarSign className="h-5 w-5" />
                {accountType === 'solar'
                  ? 'Run Instant Solar Savings Audit'
                  : accountType === 'merchant'
                  ? 'Run Instant POS & Fee Audit'
                  : 'Run Instant Verizon Bill Audit'}
              </>
            )}
          </button>
        </form>

        {auditResult && (
          <div className="mt-6 rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-teal-50/60 p-6">
            <div className="mb-4 flex items-center gap-2 text-emerald-900">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              <h3 className="text-base font-extrabold">
                Estimated Verizon Savings Ready!
              </h3>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-emerald-200 bg-white p-4">
                <div className="text-[11px] font-bold uppercase text-slate-500">Est. Annual Savings</div>
                <div className="mt-1 text-2xl font-extrabold text-emerald-700">
                  ${auditResult.estimatedAnnualSavings.toLocaleString()}/yr
                </div>
                <div className="text-xs text-slate-600">
                  ~${auditResult.estimatedMonthlySavings}/mo ({auditResult.isSolar ? `${auditResult.lines} kW solar offset` : auditResult.isMerchant ? 'Zero-Fee / IC+ savings' : `${auditResult.lines} lines + bundle`})
                </div>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-white p-4">
                <div className="text-[11px] font-bold uppercase text-slate-500">
                  {auditResult.isSolar ? 'Est. 30% Federal ITC' : auditResult.isMerchant ? 'POS Hardware Credit' : 'Switching / ETF Credit'}
                </div>
                <div className="mt-1 text-2xl font-extrabold text-indigo-700">
                  {auditResult.isSolar ? `$${auditResult.etfCredit.toLocaleString()}` : `Up to $${auditResult.etfCredit.toLocaleString()}`}
                </div>
                <div className="text-xs text-slate-600">
                  From {auditResult.carrier}
                </div>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-white p-4">
                <div className="text-[11px] font-bold uppercase text-slate-500">Parsed Bill Details</div>
                <div className="mt-1 text-sm font-bold text-slate-900">
                  {auditResult.currentMonthly > 0 ? `$${auditResult.currentMonthly}/mo` : 'Bill Parsed'}
                </div>
                <div className="text-xs text-slate-600">
                  {auditResult.isSolar || auditResult.isMerchant
                    ? `${auditResult.internetSpeed} • ${auditResult.contractEnd}`
                    : `Speed: ${auditResult.internetSpeed} • End: ${auditResult.contractEnd}`}
                </div>
              </div>
            </div>

            <div className="mt-4 flex items-center gap-2 text-xs font-semibold text-emerald-800">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span>
                Saved to your Lead Command Center (`Cell &amp; Internet → Competitor Bill Audit`) &amp; Supabase (`telecom_status: bill_uploaded`).
              </span>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
