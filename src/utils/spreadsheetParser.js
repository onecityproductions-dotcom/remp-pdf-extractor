import Papa from 'papaparse';
import * as XLSX from 'xlsx';

function normalizeHeader(h) {
  return String(h || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function pickField(row, candidates) {
  for (const key of Object.keys(row)) {
    const norm = normalizeHeader(key);
    if (candidates.includes(norm)) {
      const val = row[key];
      if (val !== null && val !== undefined && String(val).trim() !== '') {
        return String(val).trim();
      }
    }
  }
  return '';
}

function normalizeAddressForCompare(addr) {
  return String(addr || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, '')
    .replace(/\s+/g, ' ');
}

/**
 * Parse a .csv, .xlsx, or .xls county appraiser / lead spreadsheet into strict REMP records.
 * Supports optional absenteeOwnerOnly filtering (Mailing_State != 'FL' or Mailing_Address != Site_Address).
 */
export async function parseSpreadsheetFile(file, { absenteeOwnerOnly = false, profile = 'Absentee Homeowner' } = {}) {
  const lower = file.name.toLowerCase();
  let rawRows = [];

  if (lower.endsWith('.csv')) {
    const text = await file.text();
    const parsed = Papa.parse(text, {
      header: true,
      skipEmptyLines: true,
    });
    rawRows = Array.isArray(parsed.data) ? parsed.data : [];
  } else {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const firstSheet = wb.SheetNames[0];
    if (firstSheet) {
      rawRows = XLSX.utils.sheet_to_json(wb.Sheets[firstSheet], { defval: '' });
    }
  }

  const records = [];
  let filteredOut = 0;

  for (const row of rawRows) {
    const fullName = pickField(row, [
      'fullname',
      'ownername',
      'owner',
      'owner1',
      'name',
      'contactname',
      'agentname',
      'listingagent',
      'licenseename',
      'registeredagent',
      'officername',
    ]);
    const email = pickField(row, ['email', 'emailaddress', 'owneremail', 'agentemail']);
    const phone = pickField(row, ['phone', 'phonenumber', 'mobile', 'cell', 'telephone']);

    const streetAddress = pickField(row, [
      'streetaddress',
      'siteaddress',
      'propertyaddress',
      'situsaddress',
      'address',
      'siteaddr',
      'propaddr',
      'locationaddress',
      'principaladdress',
      'physstreet',
    ]);
    const city = pickField(row, ['city', 'sitecity', 'propertycity', 'situscity', 'locationcity', 'physcity']);
    const state = pickField(row, ['state', 'sitestate', 'propertystate', 'situsstate', 'locationstate', 'physstate']) || 'FL';
    const zipCode = pickField(row, ['zip', 'zipcode', 'sitezip', 'propertyzip', 'postalcode', 'locationzip', 'physzip']);

    const mailingAddress = pickField(row, [
      'mailingaddress',
      'mailaddress',
      'mailaddr',
      'owneraddress',
      'nadadd1',
    ]);
    const mailingState = pickField(row, ['mailingstate', 'mailstate', 'ownerstate', 'nadstate']);
    const entityName = pickField(row, ['entityname', 'brokerage', 'company', 'llc', 'brokerageorentity', 'businessname', 'dbaname']);
    const parcelId = pickField(row, ['parcelid', 'folio', 'apn', 'pin']);

    if (!streetAddress && !fullName) continue;

    const isOutOfState = Boolean(mailingState && mailingState.toUpperCase() !== 'FL');
    const isDifferentMailing = Boolean(
      mailingAddress &&
        streetAddress &&
        normalizeAddressForCompare(mailingAddress) !== normalizeAddressForCompare(streetAddress)
    );
    const isAbsentee = isOutOfState || isDifferentMailing;

    if (absenteeOwnerOnly && !isAbsentee) {
      filteredOut += 1;
      continue;
    }

    const distressSignals = [];
    if (isOutOfState) distressSignals.push('out_of_state_owner');
    else if (isDifferentMailing) distressSignals.push('absentee_owner');
    if (/\b(llc|inc|corp|trust|lp|holdings|properties)\b/i.test(fullName || entityName)) {
      distressSignals.push('llc_owned');
    }

    let score = 45;
    if (isOutOfState) score += 25;
    else if (isDifferentMailing) score += 15;
    if (email) score += 15;
    if (phone) score += 15;

    const customFields = {};
    if (mailingAddress) customFields.mailing_address = mailingAddress;
    if (mailingState) customFields.mailing_state = mailingState;
    if (parcelId) customFields.parcel_id = parcelId;

    records.push({
      document_type: `Spreadsheet (${profile})`,
      extracted_entities: {
        target_person: {
          full_name: fullName,
          email,
          phone,
        },
        associated_property: {
          street_address: streetAddress,
          city,
          state,
          zip_code: zipCode,
        },
        professional_affiliation: {
          brokerage_or_entity: entityName,
          role: isAbsentee ? 'Absentee Owner' : 'Owner / Contact',
        },
        ...(Object.keys(customFields).length > 0 ? { custom_fields: customFields } : {}),
      },
      meta_data: {
        source_file: file.name,
        processing_timestamp: new Date().toISOString(),
        lead_score: Math.min(100, score),
        distress_signals: distressSignals,
        extraction_method: 'spreadsheet_import',
      },
    });
  }

  return {
    records,
    totalRows: rawRows.length,
    filteredOut,
  };
}
