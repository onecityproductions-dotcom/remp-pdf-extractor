import { createClient } from '@supabase/supabase-js';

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

function sanitizeSqlLike(value) {
  return asString(value).replace(/'/g, "''").replace(/[%_]/g, '').toUpperCase();
}

function getSupabaseClient() {
  const url = getEnv('SUPABASE_URL') || getEnv('VITE_SUPABASE_URL');
  const key =
    getEnv('SUPABASE_SECRET_KEY') ||
    getEnv('SUPABASE_SERVICE_ROLE_KEY') ||
    getEnv('SUPABASE_PUBLISHABLE_KEY') ||
    getEnv('VITE_SUPABASE_ANON_KEY');
  if (!url || !key) return null;
  return createClient(url, key);
}

async function queryArcGis(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.features) ? data.features.map((f) => f.attributes || {}) : [];
  } catch {
    clearTimeout(timer);
    return [];
  }
}

async function querySupabaseHcpaComps(zipCode) {
  if (!zipCode) return [];
  const supabase = getSupabaseClient();
  if (!supabase) return [];

  try {
    const { data, error } = await supabase
      .from('hcpa_sales_comps')
      .select('street_address,city,zip_code,sale_date,sale_amount,sqft,year_built')
      .eq('zip_code', zipCode)
      .gt('sale_amount', 50000)
      .order('sale_date', { ascending: false })
      .limit(8);

    if (error || !data) return [];
    return data.map((row) => ({
      PHYS_STREET: row.street_address,
      PHYS_CITY: row.city || 'Tampa',
      SALE_YEAR: row.sale_date,
      SALE_AMT: row.sale_amount,
      VAL_APPR: row.sqft ? `${row.sqft} sqft` : '—',
      VAL_ACRES: row.year_built || '—',
      SOURCE: 'HCPA Sales',
    }));
  } catch {
    return [];
  }
}

export default async (req) => {
  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed. Use POST.' }, { status: 405 });
  }

  try {
    const body = await req.json();
    const streetAddress = asString(body?.street_address);
    const zipCode = asString(body?.zip_code).slice(0, 5);

    if (!streetAddress) {
      return Response.json({ error: 'street_address is required.' }, { status: 400 });
    }

    const tokens = sanitizeSqlLike(streetAddress).split(/\s+/).filter(Boolean);
    const searchPrefix = tokens.slice(0, 2).join(' ');

    const hillsboroughParcelUrl = `https://maps.hillsboroughcounty.org/arcgis/rest/services/PAO/HC_Properties/FeatureServer/0/query?where=${encodeURIComponent(
      `UPPER(FULLADDR) LIKE '${searchPrefix}%'`
    )}&outFields=FULLADDR,MSAG,ZIP,FOLIO,STRAP,ADDRCLASS&resultRecordCount=3&f=json`;

    const hillsboroughPermitsUrl = `https://maps.hillsboroughcounty.org/arcgis/rest/services/PermitsPlus/ResidentialCommericalIssuedPermitsCertOccMapService/FeatureServer/0/query?where=${encodeURIComponent(
      `UPPER(ADDRESS) LIKE '${searchPrefix}%'`
    )}&outFields=PERMIT__,ADDRESS,PERMIT_TYPE,JOB_TITLE,VAL_TOTAL,STATUS_1,Issued&resultRecordCount=5&f=json`;

    const pascoParcelUrl = `https://mapping.pascopa.com/arcgis/rest/services/Parcels/MapServer/3/query?where=${encodeURIComponent(
      `UPPER(PHYS_STREET) LIKE '${searchPrefix}%'`
    )}&outFields=ParcelID,NAD_NAME_1,PHYS_STREET,PHYS_CITY,PHYS_ZIP,VAL_APPR,VAL_LAND,SALE_YEAR,SALE_AMT,HAS_HX,VAL_ACRES&resultRecordCount=3&f=json`;

    const pascoCompsUrl = zipCode
      ? `https://mapping.pascopa.com/arcgis/rest/services/Parcels/MapServer/3/query?where=${encodeURIComponent(
          `PHYS_ZIP='${sanitizeSqlLike(zipCode)}' AND SALE_YEAR>=2023 AND SALE_AMT>50000 AND PHYS_STREET<>' '`
        )}&outFields=ParcelID,PHYS_STREET,PHYS_CITY,PHYS_ZIP,VAL_APPR,SALE_YEAR,SALE_AMT,VAL_ACRES&orderByFields=SALE_YEAR DESC&resultRecordCount=6&f=json`
      : null;

    const [hcParcels, hcPermits, pascoParcels, pascoComps, hcpaComps] = await Promise.all([
      queryArcGis(hillsboroughParcelUrl),
      queryArcGis(hillsboroughPermitsUrl),
      queryArcGis(pascoParcelUrl),
      pascoCompsUrl ? queryArcGis(pascoCompsUrl) : Promise.resolve([]),
      querySupabaseHcpaComps(zipCode),
    ]);

    const nearbySales = pascoComps.length > 0 ? pascoComps : hcpaComps;

    return Response.json({
      subject: {
        street_address: streetAddress,
        zip_code: zipCode,
      },
      hillsborough_parcel: hcParcels[0] || null,
      hillsborough_permits: hcPermits,
      pasco_parcel: pascoParcels[0] || null,
      nearby_county_sales: nearbySales,
      comps_source: pascoComps.length > 0 ? 'Pasco GIS' : hcpaComps.length > 0 ? 'HCPA Sales Table' : 'None',
      generated_at: new Date().toISOString(),
    });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : 'Failed to build BPO worksheet.' },
      { status: 500 }
    );
  }
};
