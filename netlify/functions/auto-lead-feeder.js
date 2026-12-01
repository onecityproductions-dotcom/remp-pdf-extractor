import { ingestLeadsIntoSupabase } from './ingest-lead.js';

function getEnv(name) {
  if (typeof Netlify !== 'undefined' && Netlify.env && typeof Netlify.env.get === 'function') {
    return Netlify.env.get(name);
  }
  return process.env[name];
}

function asString(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function mapFeedRecord(row, sourceUrl) {
  const getAny = (keys) => {
    for (const k of Object.keys(row || {})) {
      const norm = k.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (keys.includes(norm) && asString(row[k])) return asString(row[k]);
    }
    return '';
  };

  let city = getAny(['city', 'sitecity', 'phycity', 'msag', 'postalcomm', 'city1']);
  let zip = getAny(['zip', 'zipcode', 'sitezip', 'phyzip']);

  if (city && !zip) {
    const zipMatch = city.match(/\b(\d{5})\b/);
    if (zipMatch) {
      zip = zipMatch[1];
      city = city.replace(zipMatch[1], '').trim();
      if (city.toUpperCase() === 'TPA') city = 'Tampa';
    }
  }

  return {
    full_name: getAny(['fullname', 'ownername', 'owner', 'name', 'applicantname', 'contractor', 'legalname', 'dbaname']),
    email: getAny(['email', 'emailaddress']) || null,
    phone: getAny(['phone', 'phonenumber', 'telephone', 'mobile']) || null,
    street_address: getAny(['streetaddress', 'siteaddress', 'address', 'propertyaddress', 'location', 'phystreet', 'fulladdr']),
    city,
    state: getAny(['state', 'sitestate', 'phystate']) || 'FL',
    zip_code: zip,
    entity_name: getAny(['entityname', 'company', 'llc', 'dbaname', 'legalname', 'occclassdesc']),
    source_file: sourceUrl,
  };
}

export default async () => {
  const rawUrls = asString(getEnv('AUTO_FEED_URLS'));
  if (!rawUrls) {
    console.log('AUTO_FEED_URLS is not configured; skipping scheduled auto-lead-feeder run.');
    return;
  }

  const urls = rawUrls
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);

  for (const feedUrl of urls) {
    try {
      const res = await fetch(feedUrl);
      if (!res.ok) {
        console.error(`Auto-feeder failed for ${feedUrl}: HTTP ${res.status}`);
        continue;
      }

      const data = await res.json();
      const rows = Array.isArray(data)
        ? data
        : Array.isArray(data?.features)
          ? data.features.map((f) => f.attributes || f.properties || f)
          : [];

      // Cap at 20 rows per feed per run for proof-of-concept & credit safety
      const leads = rows
        .slice(0, 20)
        .map((r) => mapFeedRecord(r, feedUrl))
        .filter((l) => l.street_address);

      if (leads.length === 0) {
        console.log(`Auto-feeder found 0 mappable rows at ${feedUrl}`);
        continue;
      }

      const summary = await ingestLeadsIntoSupabase(leads, feedUrl);
      console.log(`Auto-feeder ${feedUrl}: inserted=${summary.inserted}, skippedDuplicates=${summary.skippedDuplicates}`);
    } catch (err) {
      console.error(`Auto-feeder error for ${feedUrl}:`, err);
    }
  }
};

// Runs daily at 8:00 AM EST (13:00 UTC; shifts to 9:00 AM EDT during daylight saving time)
export const config = {
  schedule: '0 13 * * *',
};
