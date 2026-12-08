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
    let fullName = pickField(row, [
      'fullname',
      'ownername',
      'owner1fullname',
      'owner',
      'owner1',
      'name',
      'contactname',
      'agentname',
      'listingagent',
      'listingagentname',
      'licenseename',
      'registeredagent',
      'officername',
    ]);
    if (!fullName) {
      const first = pickField(row, ['owner1firstname', 'firstname', 'ownerfirstname']);
      const last = pickField(row, ['owner1lastname', 'lastname', 'ownerlastname']);
      fullName = [first, last].filter(Boolean).join(' ');
    }
    const email = pickField(row, ['email', 'emailaddress', 'owneremail', 'agentemail', 'listingagentemail']);
    const phone = pickField(row, [
      'phone',
      'phonenumber',
      'primaryphonenumber',
      'secondaryphonenumber',
      'mobile',
      'cell',
      'telephone',
      'listingagentphone',
    ]);

    const streetAddress = pickField(row, [
      'streetaddress',
      'siteaddress',
      'propertyaddress',
      'situsaddress',
      'address',
      'siteaddr',
      'propaddr',
      'locationaddress',
      'locationstreetaddress',
      'principaladdress',
      'physstreet',
    ]);
    const city = pickField(row, ['city', 'sitecity', 'propertycity', 'situscity', 'locationcity', 'physcity']);
    const state =
      pickField(row, ['state', 'sitestate', 'propertystate', 'situsstate', 'locationstate', 'locationstatecode', 'physstate']) || 'FL';
    const zipCode = pickField(row, ['zip', 'zipcode', 'sitezip', 'propertyzip', 'postalcode', 'locationzip', 'locationzipcode', 'physzip']);

    const mailingAddress = pickField(row, [
      'mailingaddress',
      'ownermailingaddress',
      'mailaddress',
      'mailaddr',
      'owneraddress',
      'nadadd1',
    ]);
    const mailingState = pickField(row, ['mailingstate', 'ownermailingstate', 'mailstate', 'ownerstate', 'nadstate']);
    const entityName = pickField(row, ['entityname', 'brokerage', 'company', 'llc', 'brokerageorentity', 'businessname', 'dbaname']);
    const parcelId = pickField(row, ['parcelid', 'folio', 'apn', 'pin']);
    const estimatedValue = pickField(row, ['estimatedvalue', 'avm', 'marketvalue']);
    const openMortgage = pickField(row, ['openmortgagebalance', 'loanamount', 'mortgagebalance', 'totalopenloans']);
    const equityPct = pickField(row, ['equitypercent', 'estimatedequitypercent', 'equity']);
    const foreclosureStatus = pickField(row, ['foreclosurestatus', 'preforeclosure', 'auctiondate']);
    const permitType = pickField(row, ['permittype', 'worktype', 'workdesc', 'description', 'permitdescription']);
    const permitNumber = pickField(row, ['permitnumber', 'permitno', 'permitid', 'permit']);
    const utilityProvider = pickField(row, ['utilityprovider', 'utility', 'electriccompany', 'powercompany']);
    const monthlyElectricBill = pickField(row, ['monthlyelectricbill', 'electricbill', 'monthlybill', 'avgbill']);
    const roofAge = pickField(row, ['roofageyears', 'roofage', 'roofyear']);
    const mainPanelAmps = pickField(row, ['mainpanelamps', 'panelamps', 'serviceamps']);
    const monthlyCardVolume = pickField(row, ['monthlycardvolume', 'cardvolume', 'monthlyvolume', 'processingvolume']);
    const currentProcessor = pickField(row, ['currentprocessor', 'processor', 'pos', 'possystem']);
    const effectiveRate = pickField(row, ['effectiverate', 'processingrate', 'rate']);
    const licenseType = pickField(row, ['licensetype', 'licenseclass', 'applicationtype', 'category', 'trade', 'businesstype']);
    const unitCountRaw = pickField(row, ['unitcount', 'units', 'numberofunits', 'totalunits', 'resunits']);
    const propertyType = pickField(row, ['propertytype', 'landuse', 'usecode', 'doruc', 'classdescription', 'assettype']);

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
    if (foreclosureStatus) distressSignals.push('pre_foreclosure');
    if (Number(String(equityPct).replace(/[^0-9.]/g, '')) >= 40) {
      distressSignals.push('high_equity');
    }
    const permitLower = permitType.toLowerCase();
    if (permitLower.includes('roof') || permitLower.includes('reroof') || permitLower.includes('shingle')) {
      distressSignals.push('new_roof_permit');
    }
    if (permitLower.includes('pool') || permitLower.includes('ev') || permitLower.includes('200a') || permitLower.includes('panel')) {
      distressSignals.push('panel_ev_pool');
    }
    const parsedBill = Number(String(monthlyElectricBill).replace(/[^0-9.]/g, '')) || 0;
    if (parsedBill >= 180) {
      distressSignals.push('high_electric_bill');
    }
    const parsedVolume = Number(String(monthlyCardVolume).replace(/[^0-9.]/g, '')) || 0;
    if (parsedVolume >= 20000) {
      distressSignals.push('high_card_volume');
    }
    const parsedRate = Number(String(effectiveRate).replace(/[^0-9.]/g, '')) || 0;
    if (parsedRate >= 2.6) {
      distressSignals.push('high_effective_rate');
    }
    const licLower = `${licenseType} ${permitType} ${entityName}`.toLowerCase();
    if (
      /\b(restaurant|food|bar|tavern|liquor|salon|cosmetology|barber|spa|auto|hvac|plumbing|cafe|bakery)\b/.test(
        licLower
      )
    ) {
      distressSignals.push('pos_hospitality_dbpr');
    }
    const parsedUnits = parseInt(String(unitCountRaw).replace(/[^0-9]/g, ''), 10) || 0;
    const propTypeLower = `${propertyType} ${licenseType}`.toLowerCase();
    if (
      parsedUnits >= 2 ||
      /\b(duplex|triplex|fourplex|quadplex|multi[- ]?family|multifamily|apartments)\b/.test(propTypeLower)
    ) {
      distressSignals.push('multi_unit_2plus');
    }
    if (
      /\b(commercial|retail|office|warehouse|industrial|plaza|shopping|hotel|motel|mixed[- ]?use)\b/.test(
        propTypeLower
      )
    ) {
      distressSignals.push('commercial_property');
    }

    let score = 45;
    if (isOutOfState) score += 25;
    else if (isDifferentMailing) score += 15;
    if (foreclosureStatus) score += 15;
    if (distressSignals.includes('high_equity')) score += 10;
    if (distressSignals.includes('new_roof_permit')) score += 15;
    if (distressSignals.includes('panel_ev_pool')) score += 12;
    if (distressSignals.includes('high_electric_bill')) score += 15;
    if (distressSignals.includes('high_card_volume')) score += 15;
    if (distressSignals.includes('high_effective_rate')) score += 12;
    if (distressSignals.includes('pos_hospitality_dbpr')) score += 12;
    if (email) score += 15;
    if (phone) score += 15;

    const customFields = {};
    if (mailingAddress) customFields.mailing_address = mailingAddress;
    if (mailingState) customFields.mailing_state = mailingState;
    if (parcelId) customFields.parcel_id = parcelId;
    if (estimatedValue) customFields.estimated_value = estimatedValue;
    if (openMortgage) customFields.loan_amount = openMortgage;
    if (equityPct) customFields.estimated_equity = equityPct;
    if (permitType) customFields.permit_type = permitType;
    if (permitNumber) customFields.permit_number = permitNumber;
    if (utilityProvider) customFields.utility_provider = utilityProvider;
    if (monthlyElectricBill) customFields.monthly_electric_bill = monthlyElectricBill;
    if (roofAge) customFields.roof_age_years = roofAge;
    if (mainPanelAmps) customFields.main_panel_amps = mainPanelAmps;
    if (monthlyCardVolume) customFields.monthly_card_volume = monthlyCardVolume;
    if (currentProcessor) customFields.current_processor = currentProcessor;
    if (effectiveRate) customFields.effective_rate = effectiveRate;
    if (licenseType) customFields.license_type = licenseType;
    if (unitCountRaw) customFields.unit_count = unitCountRaw;
    if (propertyType) customFields.property_type = propertyType;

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
