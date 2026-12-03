export const INDUSTRIES = [
  {
    id: 'real_estate',
    label: 'Real Estate',
    emoji: '🏠',
    tagline: 'Listings, Absentee Owners, Probate, Pre-Foreclosure & Tax Liens',
    absenteeFilterLabel: 'Absentee Owner Filter (CSV/Excel: Mailing ≠ Site or Out-of-State)',
    profiles: [
      {
        id: 'Realtor / Stale Listing',
        label: 'Realtor / Stale Listing',
        badge: 'MLS & Brokers',
        description: 'Listing agent contact, brokerage affiliation, and subject property from MLS or flyers.',
        guidance:
          'Extract the listing agent/broker as target_person, the listed property as associated_property, and the brokerage + role as professional_affiliation.',
      },
      {
        id: 'Absentee Homeowner',
        label: 'Absentee Homeowner',
        badge: 'Owners & LLCs',
        description: 'Property owner / trustee details, LLC entity, and investment address from tax rolls.',
        guidance:
          'Extract the property owner/trustee as target_person, the investment property as associated_property, and any LLC/trust entity as professional_affiliation.',
      },
      {
        id: 'Probate & Estate Filings',
        label: 'Probate & Estate',
        badge: 'High Motivation',
        description: 'Personal representative, executor, or probate attorney + estate property address.',
        guidance:
          'Extract the personal representative, executor, or probate attorney as target_person, the estate property as associated_property, and law firm/role as professional_affiliation.',
      },
      {
        id: 'Pre-Foreclosure / Lis Pendens',
        label: 'Pre-Foreclosure',
        badge: 'Lis Pendens',
        description: 'Defendant homeowner, foreclosing lender/attorney, and distressed property address.',
        guidance:
          'Extract the defendant/homeowner as target_person, the distressed property as associated_property, and lender/attorney info as professional_affiliation.',
      },
      {
        id: 'Tax Delinquent / Code Violation',
        label: 'Tax / Code Liens',
        badge: 'Distressed',
        description: 'Delinquent owner, LLC/trust, and cited property from tax or municipal lien lists.',
        guidance:
          'Extract the delinquent owner as target_person, the cited property as associated_property, and owning entity or citing agency as professional_affiliation.',
      },
      {
        id: 'Commercial / Multifamily',
        label: 'Commercial / Multi',
        badge: 'Rent Rolls & OMs',
        description: 'Owner/syndicator, management company, and commercial asset details.',
        guidance:
          'Extract the commercial owner/syndicator/broker as target_person, the asset address as associated_property, and management/brokerage firm as professional_affiliation.',
      },
      {
        id: 'BPO & REO Sources',
        label: 'BPO & REO Sources',
        badge: 'Lenders & Servicers',
        description: 'Foreclosing lenders, loan servicers, REO asset managers, and probate/default law firms ordering BPOs.',
        guidance:
          'Extract the lender representative, asset manager, or plaintiff attorney as target_person, the subject/bank/office address as associated_property, and the servicer/lender/law firm name + role as professional_affiliation.',
      },
    ],
    quickFields: [
      { name: 'asking_price', description: 'Listing or asking price in USD' },
      { name: 'days_on_market', description: 'Total days on market (DOM)' },
      { name: 'parcel_id', description: 'County parcel / APN number' },
      { name: 'mailing_address', description: 'Owner mailing address if different from property' },
      { name: 'year_built', description: 'Year the property was built' },
      { name: 'auction_date', description: 'Foreclosure or tax deed auction date' },
      { name: 'servicer_lender', description: 'Mortgage servicer, bank, or foreclosing lender name' },
      { name: 'foreclosure_firm', description: 'Plaintiff foreclosure or probate law firm' },
    ],
  },
  {
    id: 'telecom',
    label: 'Cell & Internet',
    emoji: '📱',
    tagline: 'Commercial Wireless/Fiber, Consumer Switchers & Competitor Bill Audits',
    absenteeFilterLabel: 'Out-of-Area / Multi-Site Filter (CSV/Excel)',
    profiles: [
      {
        id: 'Commercial Wireless & Fiber',
        label: 'Commercial Wireless / Fiber',
        badge: 'B2B Telecom',
        description: 'Business owner/IT buyer, company name, service address, line count & current carrier.',
        guidance:
          'Extract the business owner, office manager, or IT decision-maker as target_person, the business service location as associated_property, and the company name + title as professional_affiliation.',
      },
      {
        id: 'Consumer Wireless / Home Internet',
        label: 'Consumer Cell / Internet',
        badge: 'B2C Switchers',
        description: 'Resident/account holder, home address, current carrier, and monthly plan spend.',
        guidance:
          'Extract the consumer/account holder as target_person, their residential service address as associated_property, and current carrier/plan type as professional_affiliation.',
      },
      {
        id: 'New Business / LLC Telecom',
        label: 'New LLC Setup Leads',
        badge: 'Sunbiz / SOS',
        description: 'Newly registered businesses needing business cell lines, VoIP, and commercial fiber.',
        guidance:
          'Extract the registered agent or managing member as target_person, the principal business address as associated_property, and the new LLC/Corp name as professional_affiliation.',
      },
      {
        id: 'Competitor Bill Audit',
        label: 'Competitor Bill Audit',
        badge: 'Rate Comparison',
        description: 'Extract lines, MRC, ETFs, and contract end dates from AT&T/Verizon/T-Mobile/Comcast bills.',
        guidance:
          'Extract the billing contact as target_person, service address as associated_property, and current telecom provider + account role as professional_affiliation.',
      },
      {
        id: 'New Mover Fiber Leads',
        label: 'New Mover Internet',
        badge: 'Recent Deeds',
        description: 'Recent homebuyers / new movers from deed transfers or HOA rosters.',
        guidance:
          'Extract the new homeowner/buyer as target_person, the newly purchased home address as associated_property, and buyer/resident role as professional_affiliation.',
      },
      {
        id: 'B2B Field-Crew & Storefront',
        label: 'B2B Field-Crew & POS',
        badge: 'DBPR / Storefronts',
        description: 'Contractors with 3+ field lines (My Biz Plan) & retail storefronts needing POS failover internet.',
        guidance:
          'Extract the contractor/business owner as target_person, business/storefront address as associated_property, and trade/company name as professional_affiliation.',
      },
    ],
    quickFields: [
      { name: 'current_carrier', description: 'Current wireless or internet provider (e.g. Verizon, AT&T, Spectrum)' },
      { name: 'line_count', description: 'Number of wireless lines or seats' },
      { name: 'monthly_bill', description: 'Current monthly recurring charge (MRC) in USD' },
      { name: 'contract_end_date', description: 'Contract or device installment end date' },
      { name: 'internet_speed', description: 'Current bandwidth/speed tier (e.g. 1Gbps Fiber)' },
      { name: 'account_type', description: 'Commercial / Business vs Consumer / Residential' },
    ],
  },
  {
    id: 'solar',
    label: 'Solar & Energy',
    emoji: '☀️',
    tagline: 'High-Bill Electric Audits, New Roof Cross-Sells, EV/Pool Loads & Battery Storage',
    absenteeFilterLabel: 'High-Usage / Owner-Occupied Filter (CSV/Excel)',
    profiles: [
      {
        id: 'High-Bill Electric Audit',
        label: 'Electric Bill Audit',
        badge: 'TECO / Duke / FPL',
        description: 'Extract utility provider, monthly kWh, electric bill ($), and meter address for solar offset sizing.',
        guidance:
          'Extract the utility account holder/homeowner as target_person, the metered service address as associated_property, and the electric utility provider + rate tier as professional_affiliation.',
      },
      {
        id: 'New Roof → Solar Cross-Sell',
        label: 'New Roof Cross-Sell',
        badge: 'Roof Permits 0-24 Mo',
        description: 'Homeowners with recent roof replacements (zero re-roof objection — highest solar close rate).',
        guidance:
          'Extract the homeowner/property owner as target_person, the newly roofed property as associated_property, and roofing contractor / permit status as professional_affiliation.',
      },
      {
        id: 'Pool, HVAC & EV High-Usage',
        label: 'Pool, HVAC & EV Load',
        badge: '200A / High kWh',
        description: 'Homes with pool, heat-pump, or EV charger electrical permits needing solar + 200A panel offset.',
        guidance:
          'Extract the homeowner as target_person, the jobsite address as associated_property, and electrical/pool contractor + permit type as professional_affiliation.',
      },
      {
        id: 'Solar & Battery Storage',
        label: 'Battery & Expansion',
        badge: 'Powerwall / Enphase',
        description: 'Existing solar owners or outage-prone zip codes needing battery backup or panel add-ons.',
        guidance:
          'Extract the homeowner as target_person, property address as associated_property, and existing solar/electrical permit info as professional_affiliation.',
      },
      {
        id: 'Commercial Rooftop Solar',
        label: 'Commercial Solar',
        badge: '30% ITC + MACRS',
        description: 'Warehouses, retail plazas, churches, and flat-roof commercial owners with high daytime kW demand.',
        guidance:
          'Extract the commercial owner/facility manager as target_person, commercial building address as associated_property, and owning entity/company as professional_affiliation.',
      },
    ],
    quickFields: [
      { name: 'utility_provider', description: 'Electric utility company (TECO, Duke Energy, FPL, etc.)' },
      { name: 'monthly_electric_bill', description: 'Average or latest monthly electric bill in USD' },
      { name: 'avg_monthly_kwh', description: 'Monthly electricity usage in kWh' },
      { name: 'roof_age_years', description: 'Age of the roof in years or last roof permit year' },
      { name: 'main_panel_amps', description: 'Main electrical panel amperage (e.g., 150A, 200A)' },
      { name: 'permit_number', description: 'Municipal roof, electrical, or solar permit number' },
      { name: 'estimated_system_kw', description: 'Recommended solar system size in kW' },
    ],
  },
  {
    id: 'loans',
    label: 'Loans & Mortgage',
    emoji: '💰',
    tagline: 'Refi, High-Rate Notes, UCC-1 Business MCA, SBA & Equipment Loans',
    absenteeFilterLabel: 'High-Value / Out-of-State Filter (CSV/Excel)',
    profiles: [
      {
        id: 'Residential Refi / High-Rate',
        label: 'Mortgage & Refi',
        badge: 'Rate / Equity',
        description: 'Borrower name, property address, existing lender, note rate, and loan balance.',
        guidance:
          'Extract the borrower/homeowner as target_person, the mortgaged property as associated_property, and current lender/servicer as professional_affiliation.',
      },
      {
        id: 'UCC-1 / Business MCA',
        label: 'UCC-1 / Business Loans',
        badge: 'MCA & Working Cap',
        description: 'Debtor business owner, entity name, secured party, and filing date from UCC-1 records.',
        guidance:
          'Extract the business debtor/owner as target_person, business address as associated_property, and debtor entity/secured party as professional_affiliation.',
      },
      {
        id: 'SBA & Equipment Loans',
        label: 'SBA & Equipment',
        badge: 'Commercial Debt',
        description: 'Business principal, equipment/SBA loan amount, and company headquarters.',
        guidance:
          'Extract the business principal/guarantor as target_person, business address as associated_property, and company name + role as professional_affiliation.',
      },
      {
        id: 'Denied / Stalled App Recovery',
        label: 'Stalled App Recovery',
        badge: 'Second-Look',
        description: 'Applicant contact, requested loan amount, and credit/property notes from stalled files.',
        guidance:
          'Extract the loan applicant as target_person, subject/home address as associated_property, and employer/entity as professional_affiliation.',
      },
    ],
    quickFields: [
      { name: 'loan_amount', description: 'Original or requested loan amount in USD' },
      { name: 'interest_rate', description: 'Current interest rate percentage' },
      { name: 'current_lender', description: 'Existing lender, bank, or secured party' },
      { name: 'origination_date', description: 'Loan origination or UCC filing date' },
      { name: 'estimated_equity', description: 'Estimated property or business equity' },
    ],
  },
  {
    id: 'insurance',
    label: 'Insurance',
    emoji: '🛡️',
    tagline: 'Health, Medicare, Life, Commercial & Professional License Rosters',
    absenteeFilterLabel: 'Non-Resident / Independent Filter (CSV/Excel)',
    profiles: [
      {
        id: 'Health & Group Benefits',
        label: 'Health & Group Plans',
        badge: 'Small Business',
        description: 'Business owner / HR decision-maker, company size, and renewal window.',
        guidance:
          'Extract the business owner or HR director as target_person, business address as associated_property, and company name + role as professional_affiliation.',
      },
      {
        id: 'Medicare / Turning 65',
        label: 'Medicare / T65',
        badge: 'Senior Leads',
        description: 'Prospect name, address, DOB/age, and scanned seminar sign-in sheets.',
        guidance:
          'Extract the prospect/attendee as target_person, residential address as associated_property, and plan interest/status as professional_affiliation.',
      },
      {
        id: 'Life & Final Expense',
        label: 'Life & Final Expense',
        badge: 'Consumer',
        description: 'Applicant/homeowner contact, beneficiary notes, and household address.',
        guidance:
          'Extract the prospect as target_person, residential address as associated_property, and occupation/status as professional_affiliation.',
      },
      {
        id: 'Commercial / Workers Comp',
        label: 'Commercial / WC',
        badge: 'B2B Policies',
        description: 'Contractor/business owner, license class, and commercial liability/WC details.',
        guidance:
          'Extract the business owner/licensee as target_person, business address as associated_property, and company/license board as professional_affiliation.',
      },
    ],
    quickFields: [
      { name: 'policy_renewal_date', description: 'Current policy expiration or renewal date' },
      { name: 'current_insurer', description: 'Existing insurance carrier' },
      { name: 'license_type', description: 'Professional or contractor license category' },
      { name: 'employee_count', description: 'Number of employees or covered members' },
      { name: 'date_of_birth', description: 'Prospect DOB or age if listed' },
    ],
  },
  {
    id: 'auto',
    label: 'Auto & Fleet',
    emoji: '🚗',
    tagline: 'Commercial DOT Fleets, Service-Drive ROs, Lease/Warranty Expirations',
    absenteeFilterLabel: 'Multi-Unit / Out-of-Area Filter (CSV/Excel)',
    profiles: [
      {
        id: 'Commercial DOT / Fleet Sales',
        label: 'Commercial / DOT Fleet',
        badge: 'Trucks & Vans',
        description: 'Fleet manager/owner, DOT number, power units, and company address.',
        guidance:
          'Extract the fleet manager or owner as target_person, carrier address as associated_property, and trucking/contractor company as professional_affiliation.',
      },
      {
        id: 'Service-Drive High-Mileage',
        label: 'Service-Drive ROs',
        badge: 'Trade-In Equity',
        description: 'Vehicle owner, VIN, mileage, repair estimate, and contact from service RO PDFs.',
        guidance:
          'Extract the vehicle owner as target_person, customer address as associated_property, and dealership/vehicle info as professional_affiliation.',
      },
      {
        id: 'Lease / Warranty Expiration',
        label: 'Lease & Warranty End',
        badge: 'Upgrade Ready',
        description: 'Lessee/owner contact, vehicle year/make/model, and maturity date.',
        guidance:
          'Extract the vehicle lessee/owner as target_person, residential address as associated_property, and lender/vehicle info as professional_affiliation.',
      },
    ],
    quickFields: [
      { name: 'vehicle_ymm', description: 'Vehicle Year, Make, and Model' },
      { name: 'vin', description: '17-character Vehicle Identification Number' },
      { name: 'mileage', description: 'Current odometer reading' },
      { name: 'fleet_size', description: 'Number of power units / vehicles in fleet' },
      { name: 'dot_number', description: 'USDOT or MC carrier number' },
    ],
  },
  {
    id: 'home_services',
    label: 'Home Services',
    emoji: '🛠️',
    tagline: 'Roofing, Solar, HVAC, Pool Permits & Aging-Home Tax Rolls',
    absenteeFilterLabel: 'Absentee / Investor Filter (CSV/Excel)',
    profiles: [
      {
        id: 'Roofing & Storm Permits',
        label: 'Roofing & Storm',
        badge: 'Permits & Hail',
        description: 'Homeowner, property address, roof permit/age, and contractor details.',
        guidance:
          'Extract the property owner as target_person, jobsite address as associated_property, and permit contractor/type as professional_affiliation.',
      },
      {
        id: 'Solar & Electrical Permits',
        label: 'Solar & Electrical',
        badge: 'Panel Upgrades',
        description: 'Homeowner, service address, kW/panel size, and utility/permit info.',
        guidance:
          'Extract the homeowner as target_person, property address as associated_property, and utility/contractor as professional_affiliation.',
      },
      {
        id: 'HVAC & Mechanical Permits',
        label: 'HVAC & Plumbing',
        badge: 'Mechanical',
        description: 'Homeowner, property address, equipment tonnage/type, and permit date.',
        guidance:
          'Extract the property owner as target_person, jobsite address as associated_property, and contractor/permit type as professional_affiliation.',
      },
      {
        id: 'Pool & Remodel Permits',
        label: 'Pool & Remodels',
        badge: 'High-Ticket',
        description: 'Homeowner, jobsite address, project valuation, and permit status.',
        guidance:
          'Extract the homeowner as target_person, property address as associated_property, and builder/entity as professional_affiliation.',
      },
    ],
    quickFields: [
      { name: 'permit_number', description: 'Municipal building permit number' },
      { name: 'permit_type', description: 'Type of work (Roof, Solar, HVAC, Pool)' },
      { name: 'project_value', description: 'Estimated job valuation in USD' },
      { name: 'year_built', description: 'Year the home was built' },
      { name: 'issue_date', description: 'Permit issue or inspection date' },
    ],
  },
  {
    id: 'merchant',
    label: 'Merchant & POS',
    emoji: '💳',
    tagline: 'Credit Card Processing, POS Systems, Payroll & Restaurant/Retail Leads',
    absenteeFilterLabel: 'Multi-Location / New Business Filter (CSV/Excel)',
    profiles: [
      {
        id: 'Restaurant & Retail POS',
        label: 'Restaurants & Retail',
        badge: 'High Volume',
        description: 'Owner/GM, business address, current processor, and monthly card volume.',
        guidance:
          'Extract the business owner or GM as target_person, storefront address as associated_property, and business name/POS type as professional_affiliation.',
      },
      {
        id: 'New Business / Payroll Setup',
        label: 'New LLC / Payroll',
        badge: 'Sunbiz / DBPR',
        description: 'New LLCs, salons, clinics, and contractors needing merchant & payroll accounts.',
        guidance:
          'Extract the owner/registered agent as target_person, business address as associated_property, and company name as professional_affiliation.',
      },
      {
        id: 'Merchant Statement Audit',
        label: 'Processing Statement Audit',
        badge: 'Rate Savings',
        description: 'Extract effective rate, monthly volume, and processor fees from merchant statements.',
        guidance:
          'Extract the merchant owner/contact as target_person, business address as associated_property, and current processor + business name as professional_affiliation.',
      },
      {
        id: 'DBPR Hospitality & Salons',
        label: 'DBPR Food / Salon',
        badge: 'DBPR Licenses',
        description: 'Restaurants, bars, food trucks, salons & med-spas pulling new or renewed DBPR licenses.',
        guidance:
          'Extract the licensee/owner as target_person, storefront/restaurant address as associated_property, and DBA/business name + license type as professional_affiliation.',
      },
      {
        id: 'High-Ticket Field Service & Auto',
        label: 'High-Ticket Service / Auto',
        badge: 'Invoice / Mobile Pay',
        description: 'HVAC, roofing, plumbing & auto repair shops running $2k-$15k tickets overpaying on Square/Stripe.',
        guidance:
          'Extract the shop owner/contractor as target_person, shop/business address as associated_property, and business name + trade as professional_affiliation.',
      },
    ],
    quickFields: [
      { name: 'monthly_card_volume', description: 'Monthly credit/debit processing volume in USD' },
      { name: 'current_processor', description: 'Current merchant processor or POS (Toast, Clover, Square)' },
      { name: 'effective_rate', description: 'Effective processing fee percentage' },
      { name: 'monthly_fees', description: 'Total monthly processing fees paid in USD' },
      { name: 'pos_system_type', description: 'POS hardware or invoicing tool in use' },
      { name: 'employee_count', description: 'Number of employees for payroll' },
    ],
  },
  {
    id: 'legal',
    label: 'Legal',
    emoji: '⚖️',
    tagline: 'Probate, Foreclosure Defense, Tax Liens, Zoning & Business Law',
    absenteeFilterLabel: 'Out-of-State / Litigation Trigger Filter (CSV/Excel)',
    profiles: [
      {
        id: 'Foreclosure & Lien Defense',
        label: 'Foreclosure / Liens',
        badge: 'Lis Pendens',
        description: 'Defendant/homeowner, plaintiff lender, case number, and filing date.',
        guidance:
          'Extract the defendant/property owner as target_person, subject property as associated_property, and plaintiff/court info as professional_affiliation.',
      },
      {
        id: 'Probate & Estate Administration',
        label: 'Probate & Estates',
        badge: 'Court Filings',
        description: 'Heir/petitioner, decedent estate property, and probate case details.',
        guidance:
          'Extract the petitioner/heir/executor as target_person, estate property as associated_property, and estate/attorney role as professional_affiliation.',
      },
      {
        id: 'Business & Tax Resolution',
        label: 'Business & Tax Law',
        badge: 'IRS / Commercial',
        description: 'Business owner, tax/UCC lien amount, and entity details.',
        guidance:
          'Extract the business owner/taxpayer as target_person, business address as associated_property, and entity/lien agency as professional_affiliation.',
      },
    ],
    quickFields: [
      { name: 'case_number', description: 'Court docket or filing case number' },
      { name: 'filing_date', description: 'Date the lawsuit, lien, or probate was filed' },
      { name: 'claim_amount', description: 'Lien, judgment, or claim amount in USD' },
      { name: 'opposing_party', description: 'Plaintiff, lender, or taxing authority' },
    ],
  },
  {
    id: 'marketing',
    label: 'B2B Marketing',
    emoji: '📣',
    tagline: 'Web Design, SEO, Google Ads & Agency Retainers for Local Businesses',
    absenteeFilterLabel: 'No-Website / New Business Filter (CSV/Excel)',
    profiles: [
      {
        id: 'New LLC & Local SMBs',
        label: 'New SMBs & Contractors',
        badge: 'Web & SEO',
        description: 'Local business owner, trade/category, address, and marketing contact info.',
        guidance:
          'Extract the business owner as target_person, business location as associated_property, and company name + trade as professional_affiliation.',
      },
      {
        id: 'Licensed Pros & Agencies',
        label: 'Realtors / Med-Spas / Pros',
        badge: 'Lead-Gen Retainers',
        description: 'Licensed professionals from DBPR/directory rosters needing ads & funnels.',
        guidance:
          'Extract the licensed professional as target_person, office address as associated_property, and brokerage/practice/license type as professional_affiliation.',
      },
    ],
    quickFields: [
      { name: 'website_url', description: 'Current business website if listed' },
      { name: 'industry_niche', description: 'Business category or trade' },
      { name: 'years_in_business', description: 'Registration or founding year' },
      { name: 'ad_spend_estimate', description: 'Estimated monthly marketing budget' },
    ],
  },
  {
    id: 'medical',
    label: 'Medical & Care',
    emoji: '🏥',
    tagline: 'Doctors, Dentists, Med-Spas, Clinics & Senior Care Facilities',
    absenteeFilterLabel: 'Multi-Site / Clinic Filter (CSV/Excel)',
    profiles: [
      {
        id: 'Medical & Dental Practices',
        label: 'Doctors, Dentists & Clinics',
        badge: 'NPI Registry',
        description: 'Practice owner/authorized official, clinic address, NPI, and specialty.',
        guidance:
          'Extract the authorized official or practice owner as target_person, clinic location as associated_property, and practice/organization name as professional_affiliation.',
      },
      {
        id: 'Senior Care & Assisted Living',
        label: 'Senior Care & ALFs',
        badge: 'AHCA / Healthcare',
        description: 'Facility administrator/owner, licensed capacity, and facility address.',
        guidance:
          'Extract the administrator or owner as target_person, facility address as associated_property, and facility name + license type as professional_affiliation.',
      },
    ],
    quickFields: [
      { name: 'npi_number', description: '10-digit National Provider Identifier (NPI)' },
      { name: 'specialty', description: 'Medical/dental specialty or taxonomy' },
      { name: 'bed_capacity', description: 'Licensed bed or patient capacity' },
      { name: 'license_number', description: 'State AHCA or medical license number' },
    ],
  },
];

export function getIndustryById(id) {
  return INDUSTRIES.find((ind) => ind.id === id) || INDUSTRIES[0];
}
