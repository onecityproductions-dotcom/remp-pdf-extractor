const HCPA_PARCELS_URL =
  'https://gis.hcpafl.org/arcgis/rest/services/Webmaps/HillsboroughFL_WebParcels/MapServer/0/query';

const VERIZON_5G_PRIORITY_ZIPS = new Set([
  '33602',
  '33605',
  '33606',
  '33607',
  '33609',
  '33610',
  '33611',
  '33612',
  '33613',
  '33614',
  '33615',
  '33616',
  '33617',
  '33618',
  '33619',
  '33621',
  '33624',
  '33625',
  '33626',
  '33629',
  '33634',
  '33647',
]);

async function queryHcpa(whereClause, limit = 75) {
  const params = new URLSearchParams({
    where: whereClause,
    outFields:
      'OBJECTID,folio,Owner1,Owner2,TopSaleDate,TopSalePrice,FullAddress,SiteCity,SiteZip,Homestead,Confidential',
    orderByFields: 'TopSalePrice DESC',
    resultRecordCount: String(limit),
    returnGeometry: 'false',
    f: 'json',
  });

  const res = await fetch(`${HCPA_PARCELS_URL}?${params.toString()}`);
  if (!res.ok) {
    throw new Error(`HCPA ArcGIS error ${res.status}`);
  }
  const data = await res.json();
  if (data.error) {
    throw new Error(data.error.message || 'HCPA ArcGIS query failed');
  }
  return Array.isArray(data.features) ? data.features.map((f) => f.attributes || {}) : [];
}

async function queryOverpassB2B(limit = 60) {
  const query = `
[out:json][timeout:12];
(
  node["craft"]["phone"](27.86,-82.55,28.08,-82.34);
  node["office"]["phone"](27.86,-82.55,28.08,-82.34);
  node["shop"="car_repair"]["phone"](27.86,-82.55,28.08,-82.34);
  node["amenity"="clinic"]["phone"](27.86,-82.55,28.08,-82.34);
  node["amenity"="dentist"]["phone"](27.86,-82.55,28.08,-82.34);
);
out body ${limit};
  `.trim();

  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    signal: AbortSignal.timeout(4500),
    headers: {
      'User-Agent': 'RempTelecomLeadEngine/1.0',
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ data: query }).toString(),
  });
  if (!res.ok) {
    throw new Error(`Overpass error ${res.status}`);
  }
  const data = await res.json();
  return Array.isArray(data.elements) ? data.elements : [];
}

function buildLeadRecord({
  leadUid,
  fullName,
  company,
  phone = '',
  email = '',
  streetAddress,
  city = 'TAMPA',
  state = 'FL',
  zipCode = '',
  profileId,
  vertical,
  triggerEvent,
  moveInOrClosingDate = '',
  estLines = '',
  currentCarrier = '',
  currentIsp = '',
  sourceFile,
  notes = '',
}) {
  const cleanZip = String(zipCode || '').trim().slice(0, 5);
  return {
    document_type: 'Telecom Deep-Scan Lead',
    extracted_entities: {
      target_person: {
        full_name: fullName || company || 'Property / Business Contact',
        phone: phone || '',
        email: email || '',
      },
      associated_property: {
        street_address: streetAddress || '',
        city: city || 'TAMPA',
        state: state || 'FL',
        zip_code: cleanZip,
      },
      professional_affiliation: {
        brokerage_or_entity: company || '',
        role: vertical === 'verizon_b2b' ? 'Business Decision Maker' : 'Homeowner / Resident',
      },
      custom_fields: {
        verizon_5g_priority: VERIZON_5G_PRIORITY_ZIPS.has(cleanZip) ? 'Yes' : 'Check Address',
        notes,
      },
    },
    meta_data: {
      lead_uid: leadUid,
      industry_id: 'telecom',
      profile_id: profileId,
      eligible_verticals: [vertical],
      telecom_status: 'unpitched',
      force_complete: true,
      source_file: sourceFile,
      processing_timestamp: new Date().toISOString(),
      telecom_audit_data: {
        trigger_event: triggerEvent,
        move_in_or_closing_date: moveInOrClosingDate,
        line_count: estLines,
        current_carrier: currentCarrier,
        current_isp: currentIsp,
        decision_maker_role:
          vertical === 'verizon_b2b' ? 'Owner / Operations' : 'Account Holder',
        verizon_5g_priority: VERIZON_5G_PRIORITY_ZIPS.has(cleanZip),
      },
    },
  };
}

export async function handler(event) {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed' }) };
  }

  try {
    const body = JSON.parse(event.body || '{}');
    const source = body.source || 'all';
    const limit = Math.min(Math.max(Number(body.limit) || 50, 10), 150);

    const results = [];
    const breakdown = {};

    if (source === 'all' || source === 'hcpa_2026_movers') {
      const rows = await queryHcpa(
        "Confidential='NO' AND Homestead='YES' AND TopSaleDate LIKE '%2026%' AND FullAddress IS NOT NULL",
        limit
      );
      let count = 0;
      for (const r of rows) {
        if (!r.FullAddress) continue;
        results.push(
          buildLeadRecord({
            leadUid: `hcpa-mover-${r.folio || r.OBJECTID}`,
            fullName: r.Owner1 || 'Recent Homebuyer',
            company: '',
            streetAddress: r.FullAddress,
            city: r.SiteCity || 'TAMPA',
            zipCode: r.SiteZip,
            profileId: 'Move-In / Residential Fiber & 5G',
            vertical: 'verizon_consumer',
            triggerEvent: '2026 Home Closing (HCPA Deed)',
            moveInOrClosingDate: r.TopSaleDate || '2026',
            estLines: '2-4 (Family Mobile + 5G Home)',
            sourceFile: 'HCPA_2026_Home_Closings',
            notes: `Sale Price: $${Number(r.TopSalePrice || 0).toLocaleString()}`,
          })
        );
        count += 1;
      }
      breakdown.hcpa_2026_movers = count;
    }

    if (source === 'all' || source === 'hcpa_commercial_closings') {
      const rows = await queryHcpa(
        "Confidential='NO' AND Homestead='NO' AND TopSaleDate LIKE '%2026%' AND TopSalePrice >= 350000 AND FullAddress IS NOT NULL",
        limit
      );
      let count = 0;
      for (const r of rows) {
        if (!r.FullAddress) continue;
        const owner = r.Owner1 || 'Commercial Buyer LLC';
        results.push(
          buildLeadRecord({
            leadUid: `hcpa-comm2026-${r.folio || r.OBJECTID}`,
            fullName: owner,
            company: owner,
            streetAddress: r.FullAddress,
            city: r.SiteCity || 'TAMPA',
            zipCode: r.SiteZip,
            profileId: 'New Business / LLC Telecom',
            vertical: 'verizon_b2b',
            triggerEvent: '2026 Commercial Closing (New Site Setup)',
            moveInOrClosingDate: r.TopSaleDate || '2026',
            estLines: '5-20+ (Business Fiber + Wireless)',
            sourceFile: 'HCPA_2026_Commercial_Closings',
            notes: `Commercial Acquisition: $${Number(r.TopSalePrice || 0).toLocaleString()}`,
          })
        );
        count += 1;
      }
      breakdown.hcpa_commercial_closings = count;
    }

    if (source === 'all' || source === 'hcpa_str_mdu') {
      const rows = await queryHcpa(
        "Confidential='NO' AND Homestead='NO' AND SiteZip IN ('33602','33605','33606','33607','33609','33611','33629') AND (Owner1 LIKE '%LLC%' OR Owner1 LIKE '%HOLDING%' OR Owner1 LIKE '%PROPERTIES%' OR Owner1 LIKE '%VENTURE%') AND TopSalePrice >= 450000",
        limit
      );
      let count = 0;
      for (const r of rows) {
        if (!r.FullAddress) continue;
        const owner = r.Owner1 || 'Portfolio Owner LLC';
        results.push(
          buildLeadRecord({
            leadUid: `hcpa-mdu-${r.folio || r.OBJECTID}`,
            fullName: owner,
            company: owner,
            streetAddress: r.FullAddress,
            city: r.SiteCity || 'TAMPA',
            zipCode: r.SiteZip,
            profileId: 'Commercial / MDU Telecom',
            vertical: 'verizon_b2b',
            triggerEvent: 'STR / Multi-Site Wi-Fi & IoT Backup',
            moveInOrClosingDate: r.TopSaleDate || '',
            estLines: '3-10+ (Guest Wi-Fi + Smart Lock/Cam IoT)',
            sourceFile: 'HCPA_SouthTampa_STR_MDU',
            notes: `Non-homestead portfolio asset ($${Number(r.TopSalePrice || 0).toLocaleString()})`,
          })
        );
        count += 1;
      }
      breakdown.hcpa_str_mdu = count;
    }

    if (source === 'all' || source === 'osm_tampa_b2b') {
      try {
        const elements = await queryOverpassB2B(limit);
        let count = 0;
        for (const el of elements) {
          const tags = el.tags || {};
          const name = tags.name;
          const phone = tags.phone || tags['contact:phone'] || '';
          const street =
            tags['addr:housenumber'] && tags['addr:street']
              ? `${tags['addr:housenumber']} ${tags['addr:street']}`
              : tags['addr:full'] || '';
          if (!name || !phone) continue;
          const trade =
            tags.craft || tags.office || tags.shop || tags.amenity || 'Local Business';
          results.push(
            buildLeadRecord({
              leadUid: `osm-b2b-${el.id}`,
              fullName: name,
              company: name,
              phone,
              email: tags.email || tags['contact:email'] || '',
              streetAddress: street || 'Tampa Bay Service Area',
              city: tags['addr:city'] || 'Tampa',
              zipCode: tags['addr:postcode'] || '33602',
              profileId: 'B2B Field-Crew & Storefront',
              vertical: 'verizon_b2b',
              triggerEvent: `Active Field/Storefront (${trade})`,
              estLines: tags.craft ? '5-25+ (Crew Phones & Tablets)' : '3-12 (Storefront + Backup Internet)',
              sourceFile: 'OSM_Tampa_B2B_Direct_Phone',
              notes: tags.website ? `Website: ${tags.website}` : `Category: ${trade}`,
            })
          );
          count += 1;
        }
        breakdown.osm_tampa_b2b = count;
      } catch (osmErr) {
        breakdown.osm_tampa_b2b_error = osmErr.message;
      }
    }

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ok: true,
        count: results.length,
        breakdown,
        records: results,
      }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      body: JSON.stringify({ error: err instanceof Error ? err.message : 'Deep scan failed' }),
    };
  }
}
