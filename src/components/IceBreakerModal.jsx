import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Flame,
  Mail,
  MessageSquare,
  Phone,
  Send,
  Sparkles,
  Webhook,
  X,
} from 'lucide-react';
import Papa from 'papaparse';

const WEBHOOK_STORAGE_KEY = 'remp_icebreaker_webhook_v1';
const GMAIL_STORAGE_KEY = 'remp_icebreaker_gmail_v1';

const PILLAR_TEMPLATES = {
  telecom: {
    label: 'Telecom / Verizon (Default)',
    subject: 'Quick question about {{address}} wireless & internet rates',
    sms: `Hey {{first_name}}, quick question — most {{city}} owners we talk to are overpaying $15–$30/line on wireless/internet (or risking downtime without 5G backup). We're running free Verizon rate & 5G checks this week with switcher credits. Want me to send your numbers for {{address}}?`,
    email: `Hi {{first_name}},\n\nQuick question — most homeowners and businesses around {{city}} don't realize they're overpaying $15–$30/line every month on wireless and internet, or running without 5G failover when their main line drops.\n\nWe're running complimentary Verizon 5G / Fiber availability & rate checks this week (plus up to $1,500 in switching credits for qualifying accounts).\n\nWould you like our specialist to run a quick check for {{address}} before calling?\n\nBest,\nBridgePoint Concierge\n(813) 616-2920`,
  },
  'B2B Field-Crew & Storefront': {
    label: 'Telecom: B2B Field-Crew & POS Failover',
    subject: 'Field crew lines & POS backup internet for {{company}}',
    sms: `Hey {{first_name}}, quick question for {{company}} — most contractors & storefronts in {{city}} pay way too much per crew line or lose card sales when store internet drops. We can get 3+ field lines as low as $25–$30/line + $10–$30/mo 5G POS backup. Want a quick quote for {{address}}?`,
    email: `Hi {{first_name}},\n\nMost contractors and retail storefronts we speak with around {{city}} run into two headaches: overpaying on 3+ field-crew cell lines, or losing Toast/Square/Clover card sales whenever their primary internet glitches.\n\nWith direct Verizon Business pricing, qualifying businesses get My Biz Plan rates as low as $25–$30/line (plus up to $1,500 in switching credits) and $10–$30/mo 5G Business Backup Internet.\n\nWant me to send a 60-second comparison for {{company}} at {{address}} before a rep calls?\n\nBest,\nBridgePoint Concierge\n(813) 616-2920`,
  },
  'New Mover Fiber Leads': {
    label: 'Telecom: Move-In / New Homeowner Wi-Fi',
    subject: 'Internet & 5G check before move-in at {{address}}',
    sms: `Hi {{first_name}}! Congrats on the move to {{address}}. Most new movers get stuck waiting days for cable installs or paying promo traps. Want us to check Verizon 5G Home / Fios availability + move-in switcher credits for your new address?`,
    email: `Hi {{first_name}},\n\nCongratulations on your upcoming move to {{address}} in {{city}}!\n\nMost new residents run into delayed cable installs or surprise rate hikes in month 13. We're offering a complimentary Move-In Connectivity Check to verify Verizon 5G Home / Fios speeds at {{address}} and lock in move-in bundle pricing + switcher credits.\n\nReply "CHECK" and I'll have our concierge send your address options before move-in day.\n\nBest,\nBridgePoint Concierge\n(813) 616-2920`,
  },
  solar: {
    label: 'Solar & Energy (Default)',
    subject: 'Rising {{city}} electric rates — quick offset check for {{address}}',
    sms: `Hey {{first_name}}, with utility rates climbing again, most {{city}} homeowners with $180+ electric bills don't realize they can lock in a lower fixed rate + 30% federal tax credit. Want a quick no-pressure solar offset estimate for {{address}}?`,
    email: `Hi {{first_name}},\n\nWith utility rates climbing across {{city}}, most property owners we speak with are frustrated by unpredictable monthly electric bills.\n\nWe're offering a quick, no-pressure solar offset & 30% Federal ITC estimate for {{address}} so you can see if locking in a lower fixed payment makes sense.\n\nReply "YES" if you'd like us to send the breakdown before our advisor reaches out.\n\nBest,\nBridgePoint Concierge\n(813) 616-2920`,
  },
  'New Roof → Solar Cross-Sell': {
    label: 'Solar: New Roof Cross-Sell (0-24 Mo)',
    subject: 'New roof at {{address}} — quick solar savings check',
    sms: `Hey {{first_name}}, saw {{address}} recently had roof work done! Because you already have a fresh roof (the #1 hurdle for solar), you qualify for the cleanest solar + 30% tax credit offset rates in {{city}}. Want a quick estimate?`,
    email: `Hi {{first_name}},\n\nBecause {{address}} has a newer roof, you're in the ideal position to lock in a lower fixed electric rate without any re-roofing expense — which is the #1 reason most {{city}} homeowners delay going solar.\n\nWe can run a quick satellite + utility offset check showing your estimated monthly savings and 30% Federal ITC credit for {{address}}.\n\nWant me to send that over before our solar specialist calls?\n\nBest,\nBridgePoint Concierge\n(813) 616-2920`,
  },
  'Commercial Rooftop Solar': {
    label: 'Solar: Commercial Rooftop (30% ITC + MACRS)',
    subject: '30% ITC + tax depreciation solar check for {{company}}',
    sms: `Hi {{first_name}}, quick question for {{company}} at {{address}} — commercial buildings in {{city}} can offset daytime A/C demand with 30% Federal ITC + accelerated depreciation. Want a no-pressure ROI sheet for your roof?`,
    email: `Hi {{first_name}},\n\nCommercial property owners around {{city}} with flat roofs and high daytime kW demand can currently combine the 30% Federal ITC with accelerated tax depreciation to cut operating overhead.\n\nWould you like a 1-page commercial solar ROI & kW sizing sheet for {{address}} before our commercial advisor reaches out?\n\nBest,\nBridgePoint Concierge\n(813) 616-2920`,
  },
  merchant: {
    label: 'Merchant & POS (Default)',
    subject: 'Hidden card fees at {{company}} (quick 60-second check)',
    sms: `Hi {{first_name}}, quick heads up — most {{city}} shops lose $300–$1,200/mo in hidden card processing fees and POS outages. We're helping local businesses switch to Zero-Fee POS + Verizon 5G backup. Want to see what {{company}} could save?`,
    email: `Hi {{first_name}},\n\nMost business owners we work with at {{company}} are losing 2.8%–3.5% on every swipe — plus risking lost sales whenever their store internet glitches.\n\nWe're helping local merchants eliminate up to 70% of monthly processing fees with Zero-Fee / Cash-Discount POS options and a $10–$30/mo Verizon 5G POS backup line.\n\nWould you like a 60-second fee comparison for {{company}} before our POS specialist calls?\n\nBest,\nBridgePoint Concierge\n(813) 616-2920`,
  },
  'DBPR Hospitality & Salons': {
    label: 'Merchant: DBPR Restaurants, Bars & Salons',
    subject: 'Cutting Toast/Clover/Square card fees at {{company}}',
    sms: `Hey {{first_name}}, congrats on {{company}}! Most restaurants, bars & salons in {{city}} lose $500–$1,500/mo on card fees + terminal downtime. We offer Zero-Fee POS + 5G backup internet. Want a quick side-by-side for {{company}}?`,
    email: `Hi {{first_name}},\n\nHospitality and salon owners around {{city}} deal with razor-thin margins, yet most lose 3%+ on every guest tab and risk weekend outages when store Wi-Fi drops.\n\nWe help restaurants, bars, and salons eliminate up to 70% of monthly processing fees (with free POS hardware credits + $10–$30/mo Verizon 5G backup).\n\nWant me to send a quick savings breakdown for {{company}} before our POS specialist calls?\n\nBest,\nBridgePoint Concierge\n(813) 616-2920`,
  },
  'High-Ticket Field Service & Auto': {
    label: 'Merchant: High-Ticket Auto / HVAC / Roofing',
    subject: 'Stop losing 3% on $2k–$15k invoices at {{company}}',
    sms: `Hi {{first_name}}, quick question for {{company}} — paying 3%+ on $3k–$10k auto/service tickets on Square or QuickBooks eats straight into profit. Want to see how local shops cut card fees near zero?`,
    email: `Hi {{first_name}},\n\nWhen you run $2,000–$15,000 tickets in auto repair, HVAC, or contracting, a 3% card fee quietly costs $60–$450 on every single job.\n\nWe set up high-ticket service shops in {{city}} with compliant Zero-Fee / Dual-Pricing mobile & counter invoicing so you keep 100% of your invoice.\n\nWant a 60-second breakdown for {{company}} before our specialist calls?\n\nBest,\nBridgePoint Concierge\n(813) 616-2920`,
  },
  'BPO & REO Sources': {
    label: 'REMP: Direct BPO & REO Asset Managers',
    subject: '24-hr Tampa Bay BPO / REO coverage for {{address}}',
    sms: `Hi {{first_name}}, licensed FL Broker with REMP covering Hillsborough, Pinellas & Pasco. Saw the filing on {{address}} ({{company}}) — if you need fast 24-hr Exterior/Interior BPOs or direct REO disposition with no AMC delays, what's the best email for valuation requests?`,
    email: `Hi {{first_name}},\n\nI'm a licensed Florida Broker with Real Estate Management Partners (REMP) covering Tampa Bay (Hillsborough, Pinellas & Pasco).\n\nI saw the recent filing on {{address}} (${'{{company}}'}). If your team needs fast, accurate 24-hour Exterior or Interior BPOs—or full REO asset management & disposition—we handle these directly with no AMC delays.\n\nHappy to send over a sample BPO package today. What is the best email for valuation requests?\n\nBest,\nReal Estate Management Partners (REMP)`,
  },
  'Absentee Homeowner': {
    label: 'REMP: Out-of-State / Absentee Property Mgmt',
    subject: 'Property management & rental review for {{address}}',
    sms: `Hi {{first_name}}, reaching out from Real Estate Management Partners (REMP) regarding {{address}}. Since you own from out of area, wanted to see if you're happy with your current rental/management performance or open to a quick 5-min market review?`,
    email: `Hi {{first_name}},\n\nI'm reaching out from Real Estate Management Partners (REMP) regarding your property at {{address}}.\n\nBecause you own the home from out of area, I wanted to see if you're happy with your current management and rental performance—we specialize in hands-free property management with full tenant screening, maintenance oversight, and transparent owner reporting.\n\nWould you be open to a quick 5-minute rental market & management review this week?\n\nBest,\nReal Estate Management Partners (REMP)`,
  },
  'REMP PM Referral': {
    label: 'REMP: Lifetime Realtor PM Referral Partnership',
    subject: 'Lifetime PM referral payout for {{company}} agents',
    sms: `Hi {{first_name}}, reaching out from Real Estate Management Partners (REMP). We pay licensed Realtors a cash referral fee for every property management lead you send us—now and forever—and we NEVER compete for your future sales listings. Open to a quick 2-min overview?`,
    email: `Hi {{first_name}},\n\nI'm a licensed Florida Broker with Real Estate Management Partners (REMP).\n\nWhenever you have a buyer, investor, or stale-listing seller who decides to rent instead of sell, we pay you a cash referral fee for every property management lead you send us—from now and forever—while protecting your relationship 100% (when they're ready to sell again, we send the listing right back to you).\n\nWould you like our 1-page Realtor Referral Partner agreement so you have us in your back pocket?\n\nBest,\nReal Estate Management Partners (REMP)`,
  },
  real_estate: {
    label: 'Real Estate: Probate / Pre-Foreclosure / Stale Listing',
    subject: 'Options for {{address}} (as-is cash or full market listing)',
    sms: `Hi {{first_name}}, quick question regarding {{address}} — whether you're looking for a fast as-is closing, probate/foreclosure options, or a full-market rental/listing plan, would you be open to a no-pressure dual valuation?`,
    email: `Hi {{first_name}},\n\nReaching out regarding the property at {{address}} in {{city}}.\n\nMost owners dealing with an estate, pre-foreclosure timeline, or a listing that's been sitting don't realize they can compare a fast, as-is cash offer side-by-side with a full retail listing or rent-while-you-wait strategy.\n\nWould you like us to send over a quick dual valuation for {{address}} before we connect by phone?\n\nBest,\nReal Estate Advisory Desk`,
  },
  loans: {
    label: 'Loans & Mortgage: Refi / DSCR / Business Working Capital',
    subject: 'Rate & working capital options for {{company}} / {{address}}',
    sms: `Hi {{first_name}}, quick question — with rates shifting and business/DSCR guidelines opening up, are you open to a quick 2-minute second look on lowering your payment or unlocking working capital for {{company}}?`,
    email: `Hi {{first_name}},\n\nMany property owners and business principals at {{company}} are currently locked into high-rate notes, short-term MCA advances, or stalled loan files.\n\nWe run quick, no-obligation second-look comparisons for Residential/DSCR Refi, SBA/Equipment financing, and working capital lines so you can see if a lower monthly payment or consolidation is available.\n\nReply "RATES" if you'd like us to run the numbers before our loan specialist calls.\n\nBest,\nLending & Capital Desk`,
  },
};

function getPresetsForDesk(deskKey) {
  if (deskKey === 'telecom') {
    return ['telecom', 'B2B Field-Crew & Storefront', 'New Mover Fiber Leads'];
  }
  if (deskKey === 'solar') {
    return ['solar', 'New Roof → Solar Cross-Sell', 'Commercial Rooftop Solar'];
  }
  if (deskKey === 'merchant') {
    return ['merchant', 'DBPR Hospitality & Salons', 'High-Ticket Field Service & Auto'];
  }
  if (deskKey === 'remp') {
    return ['BPO & REO Sources', 'Absentee Homeowner', 'REMP PM Referral', 'real_estate'];
  }
  if (deskKey === 'marketplace') {
    return ['real_estate', 'loans', 'BPO & REO Sources', 'Absentee Homeowner'];
  }
  return ['real_estate', 'loans', 'telecom', 'solar', 'merchant'];
}

function renderTemplate(template, rec) {
  const p = rec.extracted_entities?.target_person ?? {};
  const prop = rec.extracted_entities?.associated_property ?? {};
  const aff = rec.extracted_entities?.professional_affiliation ?? {};
  const fullName = (p.full_name || 'there').trim();
  const firstName = fullName.split(/\s+/)[0] || 'there';
  const company = aff.brokerage_or_entity || 'your business';
  const address = prop.street_address || 'your property';
  const city = prop.city || 'your area';

  return String(template || '')
    .replace(/\{\{first_name\}\}/gi, firstName)
    .replace(/\{\{full_name\}\}/gi, fullName)
    .replace(/\{\{company\}\}/gi, company)
    .replace(/\{\{address\}\}/gi, address)
    .replace(/\{\{city\}\}/gi, city);
}

export default function IceBreakerModal({
  isOpen,
  onClose,
  deskKey,
  records,
  onMarkWarmed,
  onStatusMessage,
}) {
  const presetKeys = getPresetsForDesk(deskKey);
  const firstLeadProfile = records[0]?.meta_data?.profile_id;
  const initialPreset = PILLAR_TEMPLATES[firstLeadProfile]
    ? firstLeadProfile
    : presetKeys[0];

  const [selectedPreset, setSelectedPreset] = useState(initialPreset);
  const defaults = PILLAR_TEMPLATES[selectedPreset] || PILLAR_TEMPLATES.telecom;

  const [channel, setChannel] = useState('both'); // 'sms' | 'email' | 'both'
  const [subject, setSubject] = useState(defaults.subject);
  const [smsBody, setSmsBody] = useState(defaults.sms);
  const [emailBody, setEmailBody] = useState(defaults.email);
  const [senderGmail, setSenderGmail] = useState(() => {
    try {
      return localStorage.getItem(GMAIL_STORAGE_KEY) || 'bridgepointconcierge@gmail.com';
    } catch {
      return 'bridgepointconcierge@gmail.com';
    }
  });
  const [webhookUrl, setWebhookUrl] = useState(() => {
    try {
      return localStorage.getItem(WEBHOOK_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [gvIndex, setGvIndex] = useState(0);
  const [gvCopied, setGvCopied] = useState(''); // 'phone' | 'sms' | ''
  const [isSending, setIsSending] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const profile = records[0]?.meta_data?.profile_id;
    const nextKey = PILLAR_TEMPLATES[profile] ? profile : getPresetsForDesk(deskKey)[0];
    setSelectedPreset(nextKey);
    const tpl = PILLAR_TEMPLATES[nextKey] || PILLAR_TEMPLATES.telecom;
    setSubject(tpl.subject);
    setSmsBody(tpl.sms);
    setEmailBody(tpl.email);
    setGvIndex(0);
  }, [deskKey, isOpen]);

  useEffect(() => {
    try {
      localStorage.setItem(WEBHOOK_STORAGE_KEY, webhookUrl);
    } catch {
      // ignore
    }
  }, [webhookUrl]);

  useEffect(() => {
    try {
      localStorage.setItem(GMAIL_STORAGE_KEY, senderGmail);
    } catch {
      // ignore
    }
  }, [senderGmail]);

  const handleChangePreset = (nextKey) => {
    setSelectedPreset(nextKey);
    const tpl = PILLAR_TEMPLATES[nextKey] || PILLAR_TEMPLATES.telecom;
    setSubject(tpl.subject);
    setSmsBody(tpl.sms);
    setEmailBody(tpl.email);
  };

  const renderedLeads = useMemo(
    () =>
      records.map((rec) => {
        const p = rec.extracted_entities?.target_person ?? {};
        const prop = rec.extracted_entities?.associated_property ?? {};
        const aff = rec.extracted_entities?.professional_affiliation ?? {};
        return {
          lead_uid: rec.meta_data?.lead_uid,
          full_name: p.full_name || '',
          first_name: (p.full_name || 'there').trim().split(/\s+/)[0] || 'there',
          phone: p.phone || '',
          email: p.email || '',
          dnc_status: rec.meta_data?.dnc_status || '',
          company: aff.brokerage_or_entity || '',
          address: prop.street_address || '',
          city: prop.city || 'Tampa Bay',
          subject: renderTemplate(subject, rec),
          sms_message: renderTemplate(smsBody, rec),
          email_message: renderTemplate(emailBody, rec),
        };
      }),
    [records, subject, smsBody, emailBody]
  );

  if (!isOpen) return null;

  const activeGvLead = renderedLeads[gvIndex] || renderedLeads[0];

  const handleCopyAll = async () => {
    const text = renderedLeads
      .map((item, idx) => {
        const parts = [`${idx + 1}. ${item.full_name || 'Lead'} (${item.phone || 'No Phone'} | ${item.email || 'No Email'})`];
        if (channel === 'sms' || channel === 'both') {
          parts.push(`   [SMS] ${item.sms_message}`);
        }
        if (channel === 'email' || channel === 'both') {
          parts.push(`   [Subject] ${item.subject}\n   [Email] ${item.email_message.replace(/\n/g, '\n   ')}`);
        }
        return parts.join('\n');
      })
      .join('\n\n----------------------------------------\n\n');

    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleExportMailMergeCsv = () => {
    if (renderedLeads.length === 0) return;
    const rows = renderedLeads.map((l) => ({
      First_Name: l.first_name,
      Full_Name: l.full_name,
      Email: l.email,
      Phone: l.phone,
      Company: l.company,
      Address: l.address,
      City: l.city,
      Personalized_Subject: l.subject,
      Personalized_Email_Body: l.email_message,
      Personalized_SMS_Body: l.sms_message,
    }));
    const csv = Papa.unparse(rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `icebreaker-mail-merge-${deskKey}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleOpenGmailWeb = () => {
    const first = renderedLeads[0];
    if (!first) return;
    const bcc = renderedLeads
      .slice(1)
      .map((l) => l.email)
      .filter(Boolean)
      .join(',');
    const authParam = senderGmail.trim() ? `&authuser=${encodeURIComponent(senderGmail.trim())}` : '';
    const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1${authParam}&to=${encodeURIComponent(
      first.email || ''
    )}${bcc ? `&bcc=${encodeURIComponent(bcc)}` : ''}&su=${encodeURIComponent(
      first.subject
    )}&body=${encodeURIComponent(first.email_message)}`;
    window.open(gmailUrl, '_blank');
  };

  const handleCopyGv = async (type, val) => {
    if (!val) return;
    await navigator.clipboard.writeText(val);
    setGvCopied(type);
    setTimeout(() => setGvCopied(''), 1500);
  };

  const handleLaunchIceBreaker = async () => {
    if (records.length === 0) return;
    setIsSending(true);
    try {
      if (webhookUrl.trim()) {
        const res = await fetch(webhookUrl.trim(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            program: 'ice_breaker_warmup',
            pillar: deskKey,
            preset: selectedPreset,
            channel,
            sender_gmail: senderGmail.trim() || null,
            triggered_at: new Date().toISOString(),
            lead_count: renderedLeads.length,
            messages: renderedLeads,
          }),
        });
        if (!res.ok) {
          throw new Error(`Ice Breaker webhook returned HTTP ${res.status}`);
        }
        await onMarkWarmed(records);
        onStatusMessage?.({
          type: 'success',
          message: `Ice Breaker (${channel.toUpperCase()}) fired via webhook for ${records.length} lead(s) and marked "Audit Invited / Warmed"!`,
        });
      } else {
        const res = await fetch('/.netlify/functions/send-icebreaker', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            channel,
            sender_gmail: senderGmail.trim() || 'bridgepointconcierge@gmail.com',
            messages: renderedLeads,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || `Auto-send failed (${res.status})`);
        }
        await onMarkWarmed(records);
        const sentSummary =
          data.smsSent > 0 || data.emailsSent > 0
            ? `Auto-sent ${data.smsSent} SMS & ${data.emailsSent} Email(s), and marked ${records.length} lead(s) warmed!`
            : `Marked ${records.length} lead(s) warmed! (Add TWILIO_* or GMAIL_APPS_SCRIPT_URL in Netlify for 1-click auto-send, or use Open in Gmail / Google Voice Queue.)`;
        onStatusMessage?.({
          type: data.errors?.length ? 'error' : 'success',
          message: data.errors?.length ? `${sentSummary} Warnings: ${data.errors[0]}` : sentSummary,
        });
      }
      onClose();
    } catch (err) {
      onStatusMessage?.({
        type: 'error',
        message: err instanceof Error ? err.message : 'Ice Breaker launch failed.',
      });
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-amber-200 bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-500 to-rose-600 text-white shadow-md">
              <Flame className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-extrabold text-slate-900">
                  Five Pillars Ice Breaker Program
                </h3>
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                  {records.length} Lead{records.length === 1 ? '' : 's'} Selected
                </span>
              </div>
              <p className="text-xs text-slate-600">
                100% free workflow: send from your dedicated Gmail + Google Voice queue, or automate via webhook.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Sub-Industry Template Selector & Channel */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase text-slate-500">
              Sub-Industry Template Preset
            </label>
            <select
              value={selectedPreset}
              onChange={(e) => handleChangePreset(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:border-amber-500 focus:outline-none"
            >
              {presetKeys.map((k) => (
                <option key={k} value={k}>
                  {PILLAR_TEMPLATES[k].label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase text-slate-500">
              Dedicated Outreach Gmail (Separate Account)
            </label>
            <input
              type="email"
              value={senderGmail}
              onChange={(e) => setSenderGmail(e.target.value)}
              placeholder="e.g. tampaconcierge@gmail.com"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-bold">
            {[
              { id: 'both', label: 'SMS + Email' },
              { id: 'sms', label: 'SMS Only' },
              { id: 'email', label: 'Email Only' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setChannel(opt.id)}
                className={`rounded-lg px-3 py-1.5 transition ${
                  channel === opt.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className="text-[11px] text-slate-500">
            Merge tags: <code className="rounded bg-slate-100 px-1">{'{{first_name}}'}</code>{' '}
            <code className="rounded bg-slate-100 px-1">{'{{company}}'}</code>{' '}
            <code className="rounded bg-slate-100 px-1">{'{{address}}'}</code>{' '}
            <code className="rounded bg-slate-100 px-1">{'{{city}}'}</code>
          </div>
        </div>

        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs">
            <span className="font-bold text-emerald-900">
              🎁 Built-In Lead Incentive: Give prospects a reason to reply before the rep calls
            </span>
            <button
              type="button"
              onClick={() => {
                const perk =
                  deskKey === 'solar'
                    ? 'Plus, qualifying homeowners get a $500 solar activation bonus + free 30% ITC savings report.'
                    : deskKey === 'merchant'
                    ? 'Plus, qualifying businesses get up to $1,200 in POS hardware credits + a $250 switch bonus.'
                    : deskKey === 'remp' || deskKey === 'marketplace'
                    ? 'Plus, we include a complimentary 24-hr rental & equity valuation report at no cost.'
                    : 'Plus, qualifying accounts get a $100–$250 switcher cash credit + up to $1,500 in ETF buyouts.';
                setSmsBody((s) => (s.includes(perk) ? s : `${s.trim()} ${perk}`));
                setEmailBody((e) => (e.includes(perk) ? e : `${e.trim()}\n\n${perk}`));
              }}
              className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
            >
              + Insert Offer Into SMS &amp; Email
            </button>
          </div>
          {(channel === 'sms' || channel === 'both') && (
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <MessageSquare className="h-3.5 w-3.5 text-amber-600" />
                Starter SMS Ice Breaker
              </label>
              <textarea
                rows={3}
                value={smsBody}
                onChange={(e) => setSmsBody(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-amber-500 focus:outline-none"
              />
            </div>
          )}

          {(channel === 'email' || channel === 'both') && (
            <div className="space-y-2">
              <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <Mail className="h-3.5 w-3.5 text-indigo-600" />
                Starter Email Ice Breaker
              </label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Email Subject..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
              <textarea
                rows={4}
                value={emailBody}
                onChange={(e) => setEmailBody(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          )}

          {/* Free Google Voice Click-to-Copy SMS Queue */}
          {(channel === 'sms' || channel === 'both') && activeGvLead && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3.5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-900">
                  <Phone className="h-3.5 w-3.5 text-emerald-600" />
                  Free Google Voice SMS Queue ({gvIndex + 1} of {renderedLeads.length})
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setGvIndex((i) => Math.max(0, i - 1))}
                    disabled={gvIndex === 0}
                    className="rounded-lg border border-emerald-200 bg-white p-1 text-emerald-800 disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setGvIndex((i) => Math.min(renderedLeads.length - 1, i + 1))}
                    disabled={gvIndex >= renderedLeads.length - 1}
                    className="rounded-lg border border-emerald-200 bg-white p-1 text-emerald-800 disabled:opacity-40"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                  <a
                    href="https://voice.google.com/messages"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                  >
                    Open Google Voice (813-616-2920)
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
              <div className="rounded-xl bg-white p-2.5 text-xs text-slate-800">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-900">
                    {activeGvLead.full_name || 'Lead'} — {activeGvLead.phone || 'No Phone'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopyGv('phone', activeGvLead.phone)}
                      disabled={!activeGvLead.phone}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-0.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    >
                      {gvCopied === 'phone' ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                      {gvCopied === 'phone' ? 'Phone Copied' : 'Copy Phone'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyGv('sms', activeGvLead.sms_message)}
                      className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2 py-0.5 text-[11px] font-bold text-white hover:bg-amber-600"
                    >
                      {gvCopied === 'sms' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      {gvCopied === 'sms' ? 'SMS Copied' : 'Copy SMS'}
                    </button>
                  </div>
                </div>
                <p className="text-slate-600">{activeGvLead.sms_message}</p>
              </div>
            </div>
          )}

          {/* Optional Automation Webhook */}
          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <Webhook className="h-3.5 w-3.5 text-violet-600" />
              Optional Webhook URL (GHL / Zapier / Make — leave blank for free Gmail &amp; Google Voice workflow)
            </label>
            <input
              type="url"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://services.leadconnectorhq.com/hooks/..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-violet-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Footer Actions */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleCopyAll}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied Batch' : 'Copy Batch'}
            </button>
            <button
              type="button"
              onClick={handleExportMailMergeCsv}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Mail-Merge CSV
            </button>
            {(channel === 'email' || channel === 'both') && (
              <button
                type="button"
                onClick={handleOpenGmailWeb}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100"
              >
                <Mail className="h-3.5 w-3.5" />
                Open in Gmail Web
                <ExternalLink className="h-3 w-3" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleLaunchIceBreaker}
            disabled={isSending || records.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-rose-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-md transition hover:opacity-95 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {isSending
              ? 'Launching...'
              : webhookUrl.trim()
              ? 'Send via Webhook & Mark Warmed'
              : 'Mark Leads Warmed (Audit Invited)'}
          </button>
        </div>
      </div>
    </div>
  );
}
