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

function mapFeedRecord(row, feed) {
  // Handle FDIC BankFind shape ({ data: { NAME, ADDRESS, CITY, STALP, ZIP, WEBADDR } })
  if (row?.data && row.data.NAME && row.data.ADDRESS) {
    const d = row.data;
    return {
      full_name: asString(d.NAME),
      email: null,
      phone: null,
      street_address: asString(d.ADDRESS),
      city: asString(d.CITY),
      state: asString(d.STALP) || 'FL',
      zip_code: asString(d.ZIP).slice(0, 5),
      entity_name: asString(d.NAME),
      source_file: feed.label || feed.url,
      meta_data: {
        industry_id: feed.industry_id,
        profile_id: feed.profile_id,
      },
    };
  }

  // Handle NPPES NPI Registry shape ({ number, basic, addresses })
  if (row?.basic && Array.isArray(row?.addresses)) {
    const basic = row.basic;
    const locAddr = row.addresses.find((a) => a.address_purpose === 'LOCATION') || row.addresses[0] || {};
    const first = asString(basic.authorized_official_first_name || basic.first_name);
    const last = asString(basic.authorized_official_last_name || basic.last_name);
    const fullName = [first, last].filter(Boolean).join(' ');
    return {
      full_name: fullName || asString(basic.organization_name),
      email: null,
      phone: asString(basic.authorized_official_telephone_number || locAddr.telephone_number) || null,
      street_address: asString(locAddr.address_1),
      city: asString(locAddr.city) || 'Tampa',
      state: asString(locAddr.state) || 'FL',
      zip_code: asString(locAddr.postal_code).slice(0, 5),
      entity_name: asString(basic.organization_name),
      source_file: feed.label || feed.url,
      meta_data: {
        industry_id: feed.industry_id,
        profile_id: feed.profile_id,
      },
    };
  }

  const getAny = (keys) => {
    for (const k of Object.keys(row || {})) {
      const norm = k.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (keys.includes(norm) && asString(row[k])) return asString(row[k]);
    }
    return '';
  };

  let city = getAny(['city', 'sitecity', 'phycity', 'physcity', 'msag', 'postalcomm', 'city1', 'contactcitystate']);
  let zip = getAny(['zip', 'zipcode', 'sitezip', 'phyzip', 'physzip', 'contactzipcode']);

  if (city) {
    const zipMatch = city.match(/\b(\d{5})\b/);
    if (zipMatch && !zip) {
      zip = zipMatch[1];
      city = city.replace(zipMatch[1], '').trim();
    }
    city = city.replace(/\s+FL$/i, '').trim();
    if (city.toUpperCase() === 'TPA') city = 'Tampa';
  }

  return {
    full_name: getAny(['fullname', 'ownername', 'owner', 'name', 'applicantname', 'contractor', 'legalname', 'dbaname', 'nadname1', 'contactname', 'prezname']),
    email: getAny(['email', 'emailaddress', 'contactemail', 'prezemail']) || null,
    phone: getAny(['phone', 'phonenumber', 'telephone', 'mobile', 'contactwork', 'contacthome', 'prezwork']) || null,
    street_address: getAny(['streetaddress', 'siteaddress', 'address', 'propertyaddress', 'location', 'phystreet', 'physstreet', 'fulladdr', 'contactaddress', 'prezaddress', 'siteaddr']),
    city,
    state: getAny(['state', 'sitestate', 'phystate', 'physstate']) || 'FL',
    zip_code: zip,
    mailing_address: getAny(['mailingaddress', 'mailaddress', 'nadadd1']),
    mailing_state: getAny(['mailingstate', 'mailstate', 'nadstate']),
    entity_name: getAny(['entityname', 'company', 'llc', 'dbaname', 'legalname', 'occclassdesc', 'organizationname']),
    source_file: feed.label || feed.url,
    meta_data: {
      industry_id: feed.industry_id,
      profile_id: feed.profile_id,
    },
  };
}

const DEFAULT_TAMPA_POC_FEEDS = [
  {
    label: 'Hillsborough HOAs & CAMs (Bulk Fiber / Commercial Insurance / Home Services)',
    industry_id: 'telecom',
    profile_id: 'Commercial Wireless & Fiber',
    url: 'https://maps.hillsboroughcounty.org/arcgis/rest/services/HOA/HOANOA/FeatureServer/0/query?where=Contact_Address+IS+NOT+NULL&outFields=*&resultRecordCount=100&f=json',
  },
  {
    label: 'Tampa Active Businesses (Auto & Fleet)',
    industry_id: 'auto',
    profile_id: 'Commercial DOT / Fleet Sales',
    url: "https://data.transportation.gov/resource/az4n-8mr2.json?phy_city=TAMPA&$where=status_code='A'&$limit=100",
  },
  {
    label: 'Tampa Commercial Permits (Cell & Internet / Commercial Insurance)',
    industry_id: 'insurance',
    profile_id: 'Commercial / Workers Comp',
    url: "https://maps.hillsboroughcounty.org/arcgis/rest/services/PermitsPlus/ResidentialCommericalIssuedPermitsCertOccMapService/FeatureServer/0/query?where=PERMIT_TYPE%3D'Commercial'&outFields=*&orderByFields=Issued+DESC&resultRecordCount=100&f=json",
  },
  {
    label: 'Hillsborough Residential Permits (Home Services)',
    industry_id: 'home_services',
    profile_id: 'Roofing & Storm Permits',
    url: "https://maps.hillsboroughcounty.org/arcgis/rest/services/PermitsPlus/ResidentialCommericalIssuedPermitsCertOccMapService/FeatureServer/0/query?where=PERMIT_TYPE%3D'Residential'&outFields=*&orderByFields=Issued+DESC&resultRecordCount=100&f=json",
  },
  {
    label: 'Hillsborough Properties (Real Estate)',
    industry_id: 'real_estate',
    profile_id: 'Absentee Homeowner',
    url: "https://maps.hillsboroughcounty.org/arcgis/rest/services/PAO/HC_Properties/FeatureServer/0/query?where=MUNICIPALITY%3D'T'&outFields=*&resultRecordCount=100&f=json",
  },
  {
    label: 'Pasco 2023+ High-Rate Refi (Loans & Mortgage)',
    industry_id: 'loans',
    profile_id: 'Residential Refi / High-Rate',
    url: "https://mapping.pascopa.com/arcgis/rest/services/Parcels/MapServer/3/query?where=SALE_YEAR%3E%3D2023+AND+SALE_AMT%3E150000+AND+PHYS_STREET%3C%3E'+ '&outFields=*&resultRecordCount=100&f=json",
  },
  {
    label: 'Pasco Out-of-State Homeowners (REMP Property Management)',
    industry_id: 'real_estate',
    profile_id: 'Absentee Homeowner',
    url: "https://mapping.pascopa.com/arcgis/rest/services/Parcels/MapServer/3/query?where=HAS_HX%3D'No'+AND+NAD_STATE%3C%3E'FL'+AND+PHYS_STREET%3C%3E'+ '&outFields=*&resultRecordCount=100&f=json",
  },
  {
    label: 'Tampa Medical & Dental Practices (NPI Registry — Medical / Merchant / Marketing)',
    industry_id: 'medical',
    profile_id: 'Medical & Dental Practices',
    url: 'https://npiregistry.cms.hhs.gov/api/?version=2.1&city=TAMPA&state=FL&enumeration_type=NPI-2&limit=100',
  },
  {
    label: 'Hillsborough Surplus & REO Properties (BPO & REO Sources)',
    industry_id: 'real_estate',
    profile_id: 'BPO & REO Sources',
    url: 'https://maps.hillsboroughcounty.org/arcgis/rest/services/ExcessSurplusPropViewer/REFS_Surplus_Property_Public/FeatureServer/0/query?where=SITE_ADDR+IS+NOT+NULL&outFields=*&resultRecordCount=50&f=json',
  },
  {
    label: 'Florida FDIC Banks & Lenders (BPO & REO Sources)',
    industry_id: 'real_estate',
    profile_id: 'BPO & REO Sources',
    url: 'https://api.fdic.gov/banks/institutions?filters=STALP%3A%22FL%22%20AND%20ACTIVE%3A1&fields=NAME,ADDRESS,CITY,STALP,ZIP,WEBADDR,ASSET&limit=50&format=json',
  },
  {
    label: 'Pasco 2025-2026 New Movers (Verizon Consumer Cell & 5G Home)',
    industry_id: 'telecom',
    profile_id: 'New Mover Fiber Leads',
    url: "https://mapping.pascopa.com/arcgis/rest/services/Parcels/MapServer/3/query?where=SALE_YEAR%3E%3D2025+AND+SALE_AMT%3E100000+AND+PHYS_STREET%3C%3E'+ '&outFields=*&resultRecordCount=100&f=json",
  },
  {
    label: 'Hillsborough Finaled Residential Builds (Verizon Consumer Internet & Cell)',
    industry_id: 'telecom',
    profile_id: 'Consumer Wireless / Home Internet',
    url: "https://maps.hillsboroughcounty.org/arcgis/rest/services/PermitsPlus/ResidentialCommericalIssuedPermitsCertOccMapService/FeatureServer/0/query?where=PERMIT_TYPE%3D'Residential'+AND+STATUS_1%3D'FINAL'&outFields=*&orderByFields=Issued+DESC&resultRecordCount=100&f=json",
  },
  {
    label: 'Tampa Multi-Unit Fleets 3+ Trucks (Verizon Business Wireless & Connect)',
    industry_id: 'telecom',
    profile_id: 'Commercial Wireless & Fiber',
    url: "https://data.transportation.gov/resource/az4n-8mr2.json?phy_city=TAMPA&$where=status_code='A'%20AND%20power_units%3E%3D3&$limit=100",
  },
];

const WEEKLY_EXPANSION_CITIES = [
  { week: 2, city: 'ST PETERSBURG', state: 'FL', label: 'Pinellas (St. Petersburg)' },
  { week: 2, city: 'CLEARWATER', state: 'FL', label: 'Pinellas (Clearwater)' },
  { week: 3, city: 'ORLANDO', state: 'FL', label: 'Orange (Orlando)' },
  { week: 3, city: 'SARASOTA', state: 'FL', label: 'Sarasota County' },
  { week: 4, city: 'JACKSONVILLE', state: 'FL', label: 'Duval (Jacksonville)' },
  { week: 4, city: 'MIAMI', state: 'FL', label: 'Miami-Dade' },
];

function getActiveWeekNumber() {
  const startRaw = asString(getEnv('EXPANSION_START_DATE')) || '2026-12-01';
  const startMs = Date.parse(startRaw);
  if (Number.isNaN(startMs)) return 1;
  const diffDays = Math.max(0, Math.floor((Date.now() - startMs) / (1000 * 60 * 60 * 24)));
  return Math.floor(diffDays / 7) + 1;
}

function buildWeeklyExpansionFeeds(currentWeek) {
  const feeds = [];
  for (const target of WEEKLY_EXPANSION_CITIES) {
    if (currentWeek < target.week) continue;
    const encodedCity = encodeURIComponent(target.city);
    feeds.push({
      label: `${target.label} Active Businesses (Auto & Fleet)`,
      industry_id: 'auto',
      profile_id: 'Commercial DOT / Fleet Sales',
      url: `https://data.transportation.gov/resource/az4n-8mr2.json?phy_city=${encodedCity}&phy_state=${target.state}&$where=status_code='A'&$limit=50`,
    });
    feeds.push({
      label: `${target.label} Medical & Dental Practices (NPI)`,
      industry_id: 'medical',
      profile_id: 'Medical & Dental Practices',
      url: `https://npiregistry.cms.hhs.gov/api/?version=2.1&city=${encodedCity}&state=${target.state}&enumeration_type=NPI-2&limit=50`,
    });
  }
  return feeds;
}

export default async () => {
  const rawUrls = asString(getEnv('AUTO_FEED_URLS'));
  const currentWeek = getActiveWeekNumber();
  const feeds = rawUrls
    ? rawUrls
        .split(',')
        .map((u) => u.trim())
        .filter(Boolean)
        .map((url) => ({
          label: url,
          industry_id: 'real_estate',
          profile_id: 'Absentee Homeowner',
          url,
        }))
    : [...DEFAULT_TAMPA_POC_FEEDS, ...buildWeeklyExpansionFeeds(currentWeek)];

  console.log(`Auto-feeder running for Week ${currentWeek} with ${feeds.length} active feed(s).`);

  const fetchedBatches = await Promise.all(
    feeds.map(async (feed) => {
      try {
        const res = await fetch(feed.url);
        if (!res.ok) {
          console.error(`Auto-feeder failed for ${feed.url}: HTTP ${res.status}`);
          return [];
        }
        const data = await res.json();
        const rows = Array.isArray(data)
          ? data
          : Array.isArray(data?.data)
            ? data.data
            : Array.isArray(data?.results)
              ? data.results
              : Array.isArray(data?.features)
                ? data.features.map((f) => f.attributes || f.properties || f)
                : [];

        return rows
          .slice(0, 100)
          .map((r) => mapFeedRecord(r, feed))
          .filter((l) => l.street_address);
      } catch (err) {
        console.error(`Auto-feeder error for ${feed.label}:`, err);
        return [];
      }
    })
  );

  const allLeads = fetchedBatches.flat();
  if (allLeads.length > 0) {
    const summary = await ingestLeadsIntoSupabase(allLeads, '8AM Tampa Auto-Feeder');
    console.log(
      `Auto-feeder batch complete: inserted=${summary.inserted}, skippedDuplicates=${summary.skippedDuplicates}`
    );
  }
};

// Runs daily at 8:00 AM EST (13:00 UTC; shifts to 9:00 AM EDT during daylight saving time)
export const config = {
  schedule: '0 13 * * *',
};
