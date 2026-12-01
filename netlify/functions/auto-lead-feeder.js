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
    full_name: getAny(['fullname', 'ownername', 'owner', 'name', 'applicantname', 'contractor', 'legalname', 'dbaname', 'nadname1']),
    email: getAny(['email', 'emailaddress']) || null,
    phone: getAny(['phone', 'phonenumber', 'telephone', 'mobile']) || null,
    street_address: getAny(['streetaddress', 'siteaddress', 'address', 'propertyaddress', 'location', 'phystreet', 'physstreet', 'fulladdr']),
    city: city || getAny(['physcity']),
    state: getAny(['state', 'sitestate', 'phystate', 'physstate']) || 'FL',
    zip_code: zip || getAny(['physzip']),
    mailing_address: getAny(['mailingaddress', 'mailaddress', 'nadadd1']),
    mailing_state: getAny(['mailingstate', 'mailstate', 'nadstate']),
    entity_name: getAny(['entityname', 'company', 'llc', 'dbaname', 'legalname', 'occclassdesc']),
    source_file: sourceUrl,
  };
}

const DEFAULT_TAMPA_POC_FEEDS = [
  "https://data.transportation.gov/resource/az4n-8mr2.json?phy_city=TAMPA&$where=status_code='A'&$limit=10",
  'https://maps.hillsboroughcounty.org/arcgis/rest/services/PermitsPlus/ResidentialCommericalIssuedPermitsCertOccMapService/FeatureServer/0/query?where=1%3D1&outFields=*&orderByFields=Issued+DESC&resultRecordCount=10&f=json',
  "https://maps.hillsboroughcounty.org/arcgis/rest/services/PAO/HC_Properties/FeatureServer/0/query?where=MUNICIPALITY%3D'T'&outFields=*&resultRecordCount=10&f=json",
  "https://mapping.pascopa.com/arcgis/rest/services/Parcels/MapServer/3/query?where=HAS_HX%3D'No'+AND+NAD_STATE%3C%3E'FL'+AND+PHYS_STREET%3C%3E'+ '&outFields=*&resultRecordCount=10&f=json",
  "https://mapping.pascopa.com/arcgis/rest/services/Parcels/MapServer/3/query?where=SALE_YEAR%3E%3D2023+AND+SALE_AMT%3E150000+AND+PHYS_STREET%3C%3E'+ '&outFields=*&resultRecordCount=10&f=json",
];

export default async () => {
  const rawUrls = asString(getEnv('AUTO_FEED_URLS'));
  const urls = rawUrls
    ? rawUrls
        .split(',')
        .map((u) => u.trim())
        .filter(Boolean)
    : DEFAULT_TAMPA_POC_FEEDS;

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
