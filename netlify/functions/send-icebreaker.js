function getEnv(name) {
  if (typeof Netlify !== 'undefined' && Netlify.env && typeof Netlify.env.get === 'function') {
    return Netlify.env.get(name);
  }
  return process.env[name];
}

function normalizeUsPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  if (String(raw || '').trim().startsWith('+') && digits.length >= 10) return `+${digits}`;
  return '';
}

async function sendTwilioSms({ sid, token, from, to, body }) {
  const url = `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`;
  const params = new URLSearchParams({ From: from, To: to, Body: body });
  const auth = Buffer.from(`${sid}:${token}`).toString('base64');

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params.toString(),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Twilio ${res.status}: ${errText}`);
  }
  return res.json();
}

async function sendEmailViaAppsScript(scriptUrl, { to, subject, body, replyTo }) {
  const res = await fetch(scriptUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ to, subject, body, replyTo }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gmail Script ${res.status}: ${errText}`);
  }
}

async function sendEmailViaResend(apiKey, { from, to, subject, body }) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject,
      text: body,
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Resend ${res.status}: ${errText}`);
  }
}

export async function handler(event) {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed' }) };
  }

  try {
    const payload = JSON.parse(event.body || '{}');
    const channel = payload.channel || 'both'; // 'sms' | 'email' | 'both'
    const messages = Array.isArray(payload.messages) ? payload.messages : [];
    const senderGmail = String(payload.sender_gmail || 'bridgepointconcierge@gmail.com').trim();

    if (messages.length === 0) {
      return { statusCode: 400, body: JSON.stringify({ error: 'No messages provided.' }) };
    }

    const twilioSid = getEnv('TWILIO_ACCOUNT_SID');
    const twilioToken = getEnv('TWILIO_AUTH_TOKEN');
    const twilioFrom = getEnv('TWILIO_FROM_NUMBER');
    const hasTwilio = Boolean(twilioSid && twilioToken && twilioFrom);

    const appsScriptUrl = getEnv('GMAIL_APPS_SCRIPT_URL');
    const resendKey = getEnv('RESEND_API_KEY');
    const resendFrom = getEnv('RESEND_FROM_EMAIL') || senderGmail;
    const hasEmail = Boolean(appsScriptUrl || resendKey);

    let smsSent = 0;
    let emailsSent = 0;
    const errors = [];

    for (const item of messages) {
      if ((channel === 'sms' || channel === 'both') && hasTwilio && item.phone && item.sms_message) {
        const toPhone = normalizeUsPhone(item.phone);
        if (toPhone && item.dnc_status !== 'dnc_blocked') {
          try {
            await sendTwilioSms({
              sid: twilioSid,
              token: twilioToken,
              from: twilioFrom,
              to: toPhone,
              body: item.sms_message,
            });
            smsSent += 1;
          } catch (err) {
            errors.push(`SMS (${item.full_name || toPhone}): ${err.message}`);
          }
        }
      }

      if ((channel === 'email' || channel === 'both') && hasEmail && item.email && item.email_message) {
        try {
          if (appsScriptUrl) {
            await sendEmailViaAppsScript(appsScriptUrl, {
              to: item.email,
              subject: item.subject || 'Quick question',
              body: item.email_message,
              replyTo: senderGmail,
            });
          } else if (resendKey) {
            await sendEmailViaResend(resendKey, {
              from: resendFrom,
              to: item.email,
              subject: item.subject || 'Quick question',
              body: item.email_message,
            });
          }
          emailsSent += 1;
        } catch (err) {
          errors.push(`Email (${item.email}): ${err.message}`);
        }
      }
    }

    return {
      statusCode: 200,
      body: JSON.stringify({
        ok: true,
        hasTwilio,
        hasEmail,
        smsSent,
        emailsSent,
        errors,
      }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      body: JSON.stringify({ error: err instanceof Error ? err.message : 'Auto-send failed.' }),
    };
  }
}
