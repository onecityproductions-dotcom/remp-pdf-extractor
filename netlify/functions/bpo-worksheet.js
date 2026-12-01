function asString(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function sanitizeSqlLike(value) {
  return asString(value).replace(/'/g, "''").replace(/[%_]/g, '').toUpperCase();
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

    // Use street number + first street word for resilient LIKE matching across county formats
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

    const [hcParcels, hcPermits, pascoParcels, pascoComps] = await Promise.all([
      queryArcGis(hillsboroughParcelUrl),
      queryArcGis(hillsboroughPermitsUrl),
      queryArcGis(pascoParcelUrl),
      pascoCompsUrl ? queryArcGis(pascoCompsUrl) : Promise.resolve([]),
    ]);

    return Response.json({
      subject: {
        street_address: streetAddress,
        zip_code: zipCode,
      },
      hillsborough_parcel: hcParcels[0] || null,
      hillsborough_permits: hcPermits,
      pasco_parcel: pascoParcels[0] || null,
      nearby_county_sales: pascoComps,
      generated_at: new Date().toISOString(),
    });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : 'Failed to build BPO worksheet.' },
      { status: 500 }
    );
  }
};
