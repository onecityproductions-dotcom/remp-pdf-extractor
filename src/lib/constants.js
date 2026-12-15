export const VERTICALS = [
  { id: 'property_management', label: 'Property Management', short: 'PM', brand: 'REMP', emoji: '🏢',
    hint: 'Stale MLS (90+ DOM), FRBO, absentee landlords, commercial owners' },
  { id: 'buying', label: 'Buying', short: 'Buy', brand: 'Feel Great RE', emoji: '🔑',
    hint: 'Buyer inquiries, tenants near lease end, open-house opt-ins' },
  { id: 'selling', label: 'Selling', short: 'Sell', brand: 'Feel Great RE', emoji: '🏷️',
    hint: 'Expired/withdrawn, FSBO, 10+ yr equity owners' },
  { id: 'loans', label: 'Loans', short: 'Loans', brand: 'Lend OS', emoji: '💰',
    hint: 'DSCR, hard money, bridge, cash-out refi' },
  { id: 'roofing', label: 'Roofing', short: 'Roof', brand: 'Partner', emoji: '🏠',
    hint: '12–15+ yr roof permits, storm zips, insurance checks' },
  { id: 'plumbing', label: 'Plumbing', short: 'Plumb', brand: 'Partner', emoji: '🔧',
    hint: 'Pre-1990 builds, multi-family/commercial rosters' },
  { id: 'solar', label: 'Solar', short: 'Solar', brand: 'Partner', emoji: '☀️',
    hint: 'Recent deed transfers, high-usage single-family' },
  { id: 'home_security', label: 'Home Security', short: 'Security', brand: 'Partner', emoji: '🔒',
    hint: 'New deed transfers, new movers, closed/leased' },
];
export const VERTICAL_BY_ID = Object.fromEntries(VERTICALS.map((v) => [v.id, v]));

export const COUNTIES = ['Hillsborough', 'Pinellas', 'Pasco', 'Other'];

export const ROLES = [
  { id: 'listing_agent', label: 'Listing Agent' },
  { id: 'property_owner', label: 'Property Owner' },
  { id: 'investor', label: 'Investor' },
  { id: 'buyer', label: 'Buyer' },
  { id: 'commercial_owner', label: 'Commercial Owner' },
];

export const STATUSES = [
  { id: 'needs_enrichment', label: 'Needs Enrichment', tone: 'amber' },
  { id: 'ready', label: 'Ready', tone: 'emerald' },
  { id: 'warming', label: 'Warming', tone: 'sky' },
  { id: 'replied', label: 'Replied', tone: 'violet' },
  { id: 'converted_owners_deck', label: 'Converted', tone: 'indigo' },
  { id: 'dnc', label: 'Do Not Contact', tone: 'rose' },
  { id: 'raw', label: 'Raw', tone: 'slate' },
];
export const STATUS_BY_ID = Object.fromEntries(STATUSES.map((s) => [s.id, s]));

/** Ingest source presets: what each upload type is, which role it implies and default vertical tags. */
export const SOURCE_PRESETS = [
  { id: 'stale_mls', label: 'Stale MLS Listings (90+ DOM)', role: 'listing_agent', verticals: ['property_management'],
    profile: 'Realtor / Stale Listing' },
  { id: 'expired_mls', label: 'Expired / Withdrawn MLS', role: 'property_owner', verticals: ['selling'],
    profile: 'Realtor / Stale Listing' },
  { id: 'frbo', label: 'FRBO / Absentee Landlords', role: 'property_owner', verticals: ['property_management'],
    profile: 'Absentee Homeowner' },
  { id: 'commercial', label: 'Commercial Retail / Office Owners', role: 'commercial_owner', verticals: ['property_management'],
    profile: 'Commercial / Multifamily' },
  { id: 'fsbo_equity', label: 'FSBO / 10+ Yr Equity Owners', role: 'property_owner', verticals: ['selling'],
    profile: 'Absentee Homeowner' },
  { id: 'deed_transfers', label: 'New Deed Transfers / New Movers', role: 'property_owner', verticals: ['home_security', 'solar'],
    profile: 'Absentee Homeowner' },
  { id: 'investors', label: 'Investors / Refi Candidates', role: 'investor', verticals: ['loans'],
    profile: 'Absentee Homeowner' },
  { id: 'buyers', label: 'Buyer Inquiries / Open-House Opt-ins / Lease-End Tenants', role: 'buyer', verticals: ['buying'],
    profile: 'Absentee Homeowner' },
  { id: 'roof_permits', label: 'Aging Roof Permits / Storm Zips', role: 'property_owner', verticals: ['roofing'],
    profile: 'Absentee Homeowner' },
  { id: 'pre1990', label: 'Pre-1990 Builds / Multi-Family Rosters', role: 'property_owner', verticals: ['plumbing'],
    profile: 'Absentee Homeowner' },
  { id: 'custom', label: 'Other (pick verticals manually)', role: null, verticals: [], profile: 'Absentee Homeowner' },
];

export function ownersDeckLink(baseUrl, contact, properties = []) {
  const params = new URLSearchParams({
    source: 'remp_command_center',
    name: contact.full_name || '',
    email: contact.email || '',
    phone: contact.phone || '',
    company: contact.company_or_brokerage || '',
    role: contact.role || '',
    properties: properties.map((p) => [p.street_address, p.city].filter(Boolean).join(', ')).join(' | '),
  });
  return `${(baseUrl || 'https://owners-deck-remp.netlify.app').replace(/\/$/, '')}/?${params.toString()}`;
}
