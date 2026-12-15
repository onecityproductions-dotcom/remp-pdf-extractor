/**
 * REMP Mail Merge — Google Apps Script for the sending Gmail account (bridgepointconcierge@gmail.com)
 *
 * What it does:
 *  1. doPost(): the Icebreaker worker POSTs each email here; it is sent from this Gmail account
 *     (plain text, signed by Noah Bressack) and logged to the "Outreach Log" sheet.
 *  2. scanInbox(): runs every 10 minutes. Any reply from a contact, any bounce, and any "stop/unsubscribe"
 *     reply is reported back to Supabase so the engine halts outreach to that person immediately.
 *
 * Setup (one time, signed in as the sending Gmail account):
 *  1. script.google.com → New project → paste this file.
 *  2. Project Settings → Script Properties → add:
 *       REMP_SHARED_SECRET   = (a long random string; paste the same value in Command Center → Settings)
 *       MAIL_EVENTS_URL      = https://saawlcdgusrvcbtwilbo.supabase.co/functions/v1/mail-events
 *       LOG_SHEET_ID         = (optional) ID of a Google Sheet for the send log
 *  3. Run setupTriggers() once and approve the Gmail permissions.
 *  4. Deploy → New deployment → Web app → Execute as: Me, Who has access: Anyone → copy the /exec URL
 *     and paste it in Command Center → Settings → "Apps Script URL".
 *
 * Note: consumer Gmail accounts can send about 100 emails/day from Apps Script. Keep the daily limit at or below 90.
 */

const PROCESSED_LABEL = 'remp-processed';

function props_() {
  return PropertiesService.getScriptProperties();
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents || '{}');
    const secret = props_().getProperty('REMP_SHARED_SECRET');
    if (!secret || data.secret !== secret) return jsonOut_({ ok: false, error: 'Unauthorized' });
    if (!data.to || !data.subject || !data.body) return jsonOut_({ ok: false, error: 'Missing to/subject/body' });

    if (MailApp.getRemainingDailyQuota() < 1) return jsonOut_({ ok: false, error: 'Gmail daily quota exhausted' });

    GmailApp.sendEmail(data.to, data.subject, data.body, {
      name: data.name || 'Noah Bressack',
      replyTo: data.replyTo || Session.getActiveUser().getEmail(),
    });
    logRow_([new Date(), data.to, data.subject, 'sent']);
    return jsonOut_({ ok: true });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function logRow_(row) {
  const id = props_().getProperty('LOG_SHEET_ID');
  if (!id) return;
  try {
    const ss = SpreadsheetApp.openById(id);
    const sh = ss.getSheetByName('Outreach Log') || ss.insertSheet('Outreach Log');
    if (sh.getLastRow() === 0) sh.appendRow(['Timestamp', 'To', 'Subject', 'Status']);
    sh.appendRow(row);
  } catch (e) { /* logging is best-effort */ }
}

function extractEmail_(from) {
  const m = String(from || '').match(/<([^>]+)>/);
  return (m ? m[1] : String(from || '')).trim().toLowerCase();
}

function scanInbox() {
  const url = props_().getProperty('MAIL_EVENTS_URL');
  const secret = props_().getProperty('REMP_SHARED_SECRET');
  if (!url || !secret) return;

  const label = GmailApp.getUserLabelByName(PROCESSED_LABEL) || GmailApp.createLabel(PROCESSED_LABEL);
  const me = Session.getActiveUser().getEmail().toLowerCase();
  const events = [];
  const touched = [];

  // Bounces
  GmailApp.search('from:(mailer-daemon OR postmaster) newer_than:3d -label:' + PROCESSED_LABEL, 0, 50).forEach(function (thread) {
    thread.getMessages().forEach(function (msg) {
      const text = msg.getPlainBody() || '';
      const failed = (msg.getHeader('X-Failed-Recipients') || '').split(',').map(function (s) { return s.trim(); }).filter(String);
      const found = failed.length ? failed : (text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || []).filter(function (a) {
        return a.toLowerCase() !== me && !/mailer-daemon|postmaster|google\.com/i.test(a);
      }).slice(0, 1);
      found.forEach(function (addr) { events.push({ type: 'bounce', email: addr, detail: text.slice(0, 300) }); });
    });
    touched.push(thread);
  });

  // Replies (and "stop" / "unsubscribe" opt-outs)
  GmailApp.search('in:inbox newer_than:3d -from:me -from:(mailer-daemon OR postmaster) -label:' + PROCESSED_LABEL, 0, 100).forEach(function (thread) {
    thread.getMessages().forEach(function (msg) {
      const from = extractEmail_(msg.getFrom());
      if (!from || from === me) return;
      const firstLines = (msg.getPlainBody() || '').split(/\r?\n/).slice(0, 5).join(' ').toLowerCase();
      const optOut = /\b(stop|unsubscribe|remove me|take me off|do not contact|don't contact)\b/.test(firstLines + ' ' + msg.getSubject().toLowerCase());
      events.push({ type: optOut ? 'unsubscribe' : 'reply', email: from });
      if (optOut) events.push({ type: 'reply', email: from });
    });
    touched.push(thread);
  });

  if (!events.length) return;
  const res = UrlFetchApp.fetch(url, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    payload: JSON.stringify({ secret: secret, events: events }),
  });
  if (res.getResponseCode() === 200) touched.forEach(function (t) { t.addLabel(label); });
}

function setupTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'scanInbox') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('scanInbox').timeBased().everyMinutes(10).create();
  scanInbox();
}
