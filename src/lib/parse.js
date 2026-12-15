import Papa from 'papaparse';
import * as XLSX from 'xlsx';

const norm = (h) => String(h || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');

// Header aliases seen in MLS exports, county appraiser (PAO) bulk files, Propwire, DBPR and skip-trace returns
const FIELD_ALIASES = {
  first_name: ['firstname', 'ownerfirstname', 'first', 'agentfirstname', 'listagentfirstname'],
  last_name: ['lastname', 'ownerlastname', 'last', 'agentlastname', 'listagentlastname'],
  full_name: ['fullname', 'name', 'ownername', 'owner', 'owner1', 'ownername1', 'listagentfullname', 'listagentname',
    'listingagent', 'agentname', 'agent', 'contactname', 'targetfullname', 'licenseename', 'grantee', 'buyername'],
  company_or_brokerage: ['brokerage', 'company', 'officename', 'listofficename', 'listingoffice', 'entityname', 'llc',
    'businessname', 'companyname', 'affiliationentity'],
  email: ['email', 'emailaddress', 'agentemail', 'listagentemail', 'owneremail', 'email1', 'primaryemail', 'targetemail'],
  phone: ['phone', 'phonenumber', 'cell', 'cellphone', 'mobile', 'mobilephone', 'agentphone', 'listagentphone',
    'listagentdirectphone', 'ownerphone', 'phone1', 'primaryphone', 'wireless1', 'targetphone'],
  street_address: ['address', 'streetaddress', 'propertyaddress', 'siteaddress', 'situsaddress', 'situs', 'propertystreet',
    'propaddress', 'fulladdress', 'propertystreetaddress', 'siteaddr', 'locationaddress'],
  city: ['city', 'propertycity', 'sitecity', 'situscity'],
  zip_code: ['zip', 'zipcode', 'postalcode', 'propertyzip', 'sitezip', 'situszip', 'zip5'],
  county: ['county', 'propertycounty'],
  state: ['state', 'propertystate', 'sitestate'],
  mailing_address: ['mailingaddress', 'mailaddress', 'owneraddress', 'mailingstreet', 'mailaddr1'],
  property_type: ['propertytype', 'type', 'proptype', 'landuse', 'usecode', 'dorcode', 'propertysubtype'],
  days_on_market: ['dom', 'daysonmarket', 'cdom', 'cumulativedaysonmarket', 'daysonmkt'],
  list_or_est_value: ['listprice', 'price', 'currentprice', 'estimatedvalue', 'justvalue', 'marketvalue', 'avm', 'estvalue'],
  year_built: ['yearbuilt', 'yrbuilt', 'actualyearbuilt', 'effyearbuilt'],
  last_sale_date: ['lastsaledate', 'saledate', 'deeddate', 'recordingdate', 'closedate', 'closingdate', 'transferdate'],
};

function pick(row, keys) {
  for (const k of Object.keys(row)) {
    if (keys.includes(norm(k))) {
      const v = row[k];
      if (v !== null && v !== undefined && String(v).trim() !== '') return String(v).trim();
    }
  }
  return '';
}

function toIsoDate(v) {
  if (!v) return '';
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    // Excel serial date
    const d = new Date(Math.round((v - 25569) * 86400 * 1000));
    return d.toISOString().slice(0, 10);
  }
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

export async function readSpreadsheet(file) {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
    const parsed = Papa.parse(await file.text(), { header: true, skipEmptyLines: true });
    return parsed.data || [];
  }
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  return sheet ? XLSX.utils.sheet_to_json(sheet, { defval: '' }) : [];
}

/** Map one spreadsheet row into an ingest record. */
export function rowToRecord(row, { sourceFile, sourceTag, role }) {
  const first = pick(row, FIELD_ALIASES.first_name);
  const last = pick(row, FIELD_ALIASES.last_name);
  let fullName = pick(row, FIELD_ALIASES.full_name);
  if (!fullName && (first || last)) fullName = `${first} ${last}`.trim();
  const rawSale = Object.keys(row).find((k) => FIELD_ALIASES.last_sale_date.includes(norm(k)));
  return {
    full_name: fullName,
    company_or_brokerage: pick(row, FIELD_ALIASES.company_or_brokerage),
    email: pick(row, FIELD_ALIASES.email),
    phone: pick(row, FIELD_ALIASES.phone),
    street_address: pick(row, FIELD_ALIASES.street_address),
    city: pick(row, FIELD_ALIASES.city),
    zip_code: pick(row, FIELD_ALIASES.zip_code),
    county: pick(row, FIELD_ALIASES.county),
    state: pick(row, FIELD_ALIASES.state) || 'FL',
    mailing_address: pick(row, FIELD_ALIASES.mailing_address),
    property_type: pick(row, FIELD_ALIASES.property_type),
    days_on_market: pick(row, FIELD_ALIASES.days_on_market).replace(/[^0-9]/g, ''),
    list_or_est_value: pick(row, FIELD_ALIASES.list_or_est_value),
    year_built: pick(row, FIELD_ALIASES.year_built).replace(/[^0-9]/g, '').slice(0, 4),
    last_sale_date: rawSale ? toIsoDate(row[rawSale]) : '',
    role: role || undefined,
    source_tag: sourceTag,
    source_file: sourceFile,
  };
}

/** Map one parse-pdfs (LLM) result into an ingest record. */
export function pdfResultToRecord(res, { sourceTag, role }) {
  const e = res?.extracted_entities || {};
  const p = e.target_person || {};
  const a = e.associated_property || {};
  const aff = e.professional_affiliation || {};
  const cf = e.custom_fields || {};
  return {
    full_name: p.full_name || '',
    email: p.email || '',
    phone: p.phone || '',
    company_or_brokerage: aff.brokerage_or_entity || '',
    street_address: a.street_address || '',
    city: a.city || '',
    state: a.state || 'FL',
    zip_code: a.zip_code || '',
    days_on_market: String(cf.days_on_market || '').replace(/[^0-9]/g, ''),
    year_built: String(cf.year_built || '').replace(/[^0-9]/g, '').slice(0, 4),
    list_or_est_value: cf.asking_price || '',
    mailing_address: cf.mailing_address || '',
    role: role || undefined,
    source_tag: sourceTag,
    source_file: res?.meta_data?.source_file || '',
  };
}

export function downloadCsv(filename, rows) {
  const csv = Papa.unparse(rows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
