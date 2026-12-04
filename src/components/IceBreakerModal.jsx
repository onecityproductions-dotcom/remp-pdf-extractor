import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Flame,
  Mail,
  MessageSquare,
  Send,
  Sparkles,
  Webhook,
  X,
} from 'lucide-react';

const WEBHOOK_STORAGE_KEY = 'remp_icebreaker_webhook_v1';

const PILLAR_TEMPLATES = {
  telecom: {
    label: 'Telecom / Verizon Pillar',
    subject: 'Quick question about {{address}} wireless & internet rates',
    sms: `Hey {{first_name}}, quick question — most {{city}} owners we talk to are overpaying $15–$30/line on wireless/internet (or risking downtime without 5G backup). We're running free Verizon rate & 5G checks this week with switcher credits. Want me to send your numbers for {{address}}?`,
    email: `Hi {{first_name}},\n\nQuick question — most homeowners and businesses around {{city}} don't realize they're overpaying $15–$30/line every month on wireless and internet, or running without 5G failover when their main line drops.\n\nWe're running complimentary Verizon 5G / Fiber availability & rate checks this week (plus up to $1,500 in switching credits for qualifying accounts).\n\nWould you like our specialist to run a quick check for {{address}} before calling?\n\nBest,\nConnectivity Concierge`,
  },
  solar: {
    label: 'Solar & Energy Pillar',
    subject: 'Rising {{city}} electric rates — quick offset check for {{address}}',
    sms: `Hey {{first_name}}, with Florida utility rates climbing again, most {{city}} homeowners with $180+ electric bills don't realize they can lock in a lower fixed rate + 30% federal tax credit. Want a quick no-pressure solar offset estimate for {{address}}?`,
    email: `Hi {{first_name}},\n\nWith utility rates climbing across {{city}}, most property owners we speak with are frustrated by unpredictable monthly electric bills — especially when they already have a solid roof or high A/C, pool, or EV usage.\n\nWe're offering a quick, no-pressure solar offset & 30% Federal ITC estimate for {{address}} so you can see if locking in a lower fixed payment makes sense.\n\nReply "YES" if you'd like us to send the breakdown before our rep reaches out.\n\nBest,\nSolar Advisory Team`,
  },
  merchant: {
    label: 'Merchant & POS Pillar',
    subject: 'Hidden card fees at {{company}} (quick 60-second check)',
    sms: `Hi {{first_name}}, quick heads up — most {{city}} shops lose $300–$1,200/mo in hidden card processing fees and POS outages. We're helping local businesses switch to Zero-Fee POS + Verizon 5G backup. Want to see what {{company}} could save?`,
    email: `Hi {{first_name}},\n\nMost business owners we work with at {{company}} are losing 2.8%–3.5% on every swipe — plus risking lost sales whenever their store internet glitches.\n\nWe're helping local merchants eliminate up to 70% of monthly processing fees with Zero-Fee / Cash-Discount POS options and a $10–$30/mo Verizon 5G POS backup line.\n\nWould you like a 60-second fee comparison for {{company}} before our POS specialist calls?\n\nBest,\nMerchant & POS Desk`,
  },
};

function renderTemplate(template, rec) {
  const p = rec.extracted_entities?.target_person ?? {};
  const prop = rec.extracted_entities?.associated_property ?? {};
  const aff = rec.extracted_entities?.professional_affiliation ?? {};
  const fullName = (p.full_name || 'there').trim();
  const firstName = fullName.split(/\s+/)[0] || 'there';
  const company = aff.brokerage_or_entity || 'your business';
  const address = prop.street_address || 'your property';
  const city = prop.city || 'Tampa Bay';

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
  const defaults = PILLAR_TEMPLATES[deskKey] || PILLAR_TEMPLATES.telecom;
  const [channel, setChannel] = useState('both'); // 'sms' | 'email' | 'both'
  const [subject, setSubject] = useState(defaults.subject);
  const [smsBody, setSmsBody] = useState(defaults.sms);
  const [emailBody, setEmailBody] = useState(defaults.email);
  const [webhookUrl, setWebhookUrl] = useState(() => {
    try {
      return localStorage.getItem(WEBHOOK_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [isSending, setIsSending] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const next = PILLAR_TEMPLATES[deskKey] || PILLAR_TEMPLATES.telecom;
    setSubject(next.subject);
    setSmsBody(next.sms);
    setEmailBody(next.email);
  }, [deskKey]);

  useEffect(() => {
    try {
      localStorage.setItem(WEBHOOK_STORAGE_KEY, webhookUrl);
    } catch {
      // ignore
    }
  }, [webhookUrl]);

  const previewRecord = records[0] || {};
  const renderedLeads = useMemo(
    () =>
      records.map((rec) => {
        const p = rec.extracted_entities?.target_person ?? {};
        return {
          lead_uid: rec.meta_data?.lead_uid,
          full_name: p.full_name || '',
          phone: p.phone || '',
          email: p.email || '',
          subject: renderTemplate(subject, rec),
          sms_message: renderTemplate(smsBody, rec),
          email_message: renderTemplate(emailBody, rec),
        };
      }),
    [records, subject, smsBody, emailBody]
  );

  if (!isOpen) return null;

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

  const handleOpenEmail = () => {
    const first = renderedLeads[0];
    if (!first) return;
    const bcc = renderedLeads
      .slice(1)
      .map((l) => l.email)
      .filter(Boolean)
      .join(',');
    const url = `mailto:${encodeURIComponent(first.email || '')}?${
      bcc ? `bcc=${encodeURIComponent(bcc)}&` : ''
    }subject=${encodeURIComponent(first.subject)}&body=${encodeURIComponent(first.email_message)}`;
    window.open(url, '_blank');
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
            channel,
            triggered_at: new Date().toISOString(),
            lead_count: renderedLeads.length,
            messages: renderedLeads,
          }),
        });
        if (!res.ok) {
          throw new Error(`Ice Breaker webhook returned HTTP ${res.status}`);
        }
      }

      await onMarkWarmed(records);
      onStatusMessage?.({
        type: 'success',
        message: webhookUrl.trim()
          ? `Ice Breaker (${channel.toUpperCase()}) fired via webhook for ${records.length} lead(s) and marked "Audit Invited / Warmed"!`
          : `Marked ${records.length} lead(s) as "Audit Invited / Warmed" — copy or send your starter messages below before calling!`,
      });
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
                Pose the core problem first via SMS/Email so prospects are pre-warmed before your rep calls with the offer.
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

        {/* Channel & Merge Tags */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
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
                rows={5}
                value={emailBody}
                onChange={(e) => setEmailBody(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          )}

          {/* Live Preview */}
          <div className="rounded-2xl border border-indigo-100 bg-indigo-50/50 p-3.5">
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase text-indigo-800">
              <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
              Live Preview (Lead #1: {previewRecord.extracted_entities?.target_person?.full_name || 'Sample Lead'})
            </div>
            {(channel === 'sms' || channel === 'both') && (
              <p className="mb-2 rounded-xl bg-white p-2.5 text-xs text-slate-800 shadow-2xs">
                <strong>SMS:</strong> {renderTemplate(smsBody, previewRecord)}
              </p>
            )}
            {(channel === 'email' || channel === 'both') && (
              <div className="rounded-xl bg-white p-2.5 text-xs whitespace-pre-wrap text-slate-800 shadow-2xs">
                <strong>Subject:</strong> {renderTemplate(subject, previewRecord)}
                {'\n\n'}
                {renderTemplate(emailBody, previewRecord)}
              </div>
            )}
          </div>

          {/* Optional Automation Webhook */}
          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <Webhook className="h-3.5 w-3.5 text-violet-600" />
              Optional GHL / Zapier / Make Ice Breaker Webhook URL (auto-sends SMS/Email)
            </label>
            <input
              type="url"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://services.leadconnectorhq.com/hooks/... (leave blank to copy/email manually)"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-violet-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Footer Actions */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyAll}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied Personalized Batch' : 'Copy Personalized Batch'}
            </button>
            {(channel === 'email' || channel === 'both') && (
              <button
                type="button"
                onClick={handleOpenEmail}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <Mail className="h-3.5 w-3.5" />
                Open Email Draft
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
              ? 'Send Ice Breaker & Mark Warmed'
              : 'Mark Leads Warmed (Audit Invited)'}
          </button>
        </div>
      </div>
    </div>
  );
}
