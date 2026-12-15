-- Icebreaker templates (plain text). Merge fields: {{first_name}} {{property_list}} {{street_address}} {{county}}
-- The compliance footer (postal address + unsubscribe link) is appended automatically by the worker.

insert into public.email_templates (key, vertical, label, applies_to_role, subject, body) values
('pm_agent', 'property_management', 'Property Management — Listing Agent Stale MLS (20% Referral)', 'listing_agent',
 'Quick question on your {{county}} listing(s)',
$t$Hi {{first_name}},

I noticed your listing(s) below have been sitting on the market for a while:

{{property_list}}

If your seller is tired of covering carrying costs while waiting for the right buyer, we can place a vetted tenant to generate immediate cash flow—and you keep the listing. Having a paying tenant in place also makes the property far more attractive to investors, and we pay you a 20% referral fee on our management agreement.

Would you be open to a quick 5-minute call to see if this makes sense for your seller?

Best,

Noah Bressack
Licensed Broker & Property Manager
Real Estate Management Partners
813-494-2595 | realestatemanagementpartners.com$t$),

('pm_owner', 'property_management', 'Property Management — Direct Owner / FRBO / Commercial', null,
 '{{street_address}} — quick management question',
$t$Hi {{first_name}},

I came across your property at {{street_address}} in {{county}} County and wanted to reach out directly.

If you are self-managing right now and getting tired of late-night maintenance calls, tenant screening, or chasing rent, our team at Real Estate Management Partners handles the entire day-to-day operation locally across Hillsborough, Pinellas, and Pasco—including tenant placement, inspections, and eviction coordination.

Would you like a complimentary rental rate analysis to see what your property could net hands-off?

Best,

Noah Bressack
Licensed Broker & Property Manager
Real Estate Management Partners
813-494-2595 | realestatemanagementpartners.com$t$),

('buying', 'buying', 'Buying — Represented Buyer & Tenant-to-Buyer', null,
 'Buying in {{county}} County without overpaying',
$t$Hi {{first_name}},

With how fast inventory and rate incentives are shifting across Tampa Bay right now, finding the right home—or transitioning out of a lease without timing headaches—comes down to seeing off-market and price-reduced opportunities before they get picked over.

At Feel Great Real Estate, we run custom neighborhood comps and off-market searches across Hillsborough, Pinellas, and Pasco so you know the real numbers before making an offer.

Are you still looking to buy in the next few months, or just keeping an eye on the market?

Best,

Noah Bressack
Licensed Broker
Feel Great Real Estate
813-494-2595 | feelgreatrealestate.com$t$),

('selling', 'selling', 'Selling — Expired MLS, FSBO & Long-Term Equity', null,
 'Two options for {{street_address}}',
$t$Hi {{first_name}},

I was looking at {{street_address}} in {{county}} County and wanted to share a quick option most sellers don't get shown.

Because we operate both a full-service brokerage (Feel Great Real Estate) and a local property management firm (Real Estate Management Partners), we can run a dual sale-vs-rent valuation on your property. That way, you can compare what you would walk away with from a clean sale today versus what the home would net as a managed rental while equity builds.

Want me to send over both numbers for {{street_address}}? No obligation either way.

Best,

Noah Bressack
Licensed Broker
Feel Great Real Estate | Real Estate Management Partners
813-494-2595 | feelgreatrealestate.com$t$),

('loans', 'loans', 'Real Estate & Investor Loans (Lend OS)', null,
 'Financing on your {{county}} investment properties',
$t$Hi {{first_name}},

Whether you are looking to acquire your next rental, pull equity out, or refinance a bridge loan in Tampa Bay, traditional banks have been slow to move on investor deals.

Through our Lend OS network, we match local investors with fast DSCR, hard money, and conventional options—including programs structured to rebate payments back to the borrower rather than tacking on junk lender fees.

Do you have any acquisitions or refinances on your radar over the next 60 days that you want priced out?

Best,

Noah Bressack
Licensed Broker
Feel Great Real Estate | Lend OS
813-494-2595 | feelgreatrealestate.com$t$),

('roofing', 'roofing', 'Roofing — Insurance & Aging Roof Inspection', null,
 'Roof & insurance check for {{street_address}}',
$t$Hi {{first_name}},

As you probably know, Florida property insurance carriers across {{county}} County have been aggressively flagging roofs once they pass the 12-to-15-year mark—often forcing sudden rate hikes or non-renewals.

We work with a vetted, licensed Tampa Bay roofing partner that provides honest, no-pressure roof condition assessments and wind-mitigation checks for our local homeowners and landlords (we never sell or blast your info to call centers).

Would you like me to connect you for a straightforward inspection on {{street_address}} before renewal season hits?

Best,

Noah Bressack
Licensed Broker
Real Estate Management Partners
813-494-2595 | realestatemanagementpartners.com$t$),

('plumbing', 'plumbing', 'Plumbing — Pre-1990 Builds & Multi-Family', null,
 'Preventive plumbing check for {{street_address}}',
$t$Hi {{first_name}},

Managing properties across Hillsborough, Pinellas, and Pasco, one of the biggest surprise expenses we see on older builds like {{street_address}} is aging supply lines or cast-iron drain issues catching owners off guard.

We partner with a reliable, fairly priced local Tampa Bay plumbing crew that handles everything from main-line camera inspections to full repipes for our managed portfolio, and they extend the same preferred pricing to local homeowners we introduce.

If you ever need a second opinion or a preventive line check at {{street_address}}, just reply here and I'll make a direct introduction.

Best,

Noah Bressack
Licensed Broker
Real Estate Management Partners
813-494-2595 | realestatemanagementpartners.com$t$),

('home_security', 'home_security', 'Home Security — New Mover Welcome', null,
 'Welcome to {{county}} County — quick home setup tip for {{street_address}}',
$t$Hi {{first_name}},

Congrats on the closing at {{street_address}}! Moving into a new home comes with a long checklist, and getting smart locks, cameras, and perimeter monitoring set up early is usually at the top of the list.

Rather than dealing with pushy door-to-door sales reps, we connect new Tampa Bay homeowners directly with our vetted local security partner for straightforward equipment and installation pricing (we never sell your contact info to third-party lists).

Want me to have them send over a quick quote for {{street_address}}?

Best,

Noah Bressack
Licensed Broker
Feel Great Real Estate
813-494-2595 | feelgreatrealestate.com$t$),

('solar', 'solar', 'Solar — High-Bill Single-Family / New Mover', null,
 'Electric bill savings options for {{street_address}}',
$t$Hi {{first_name}},

With summer cooling bills in {{county}} County climbing every year, a lot of homeowners we work with at {{street_address}}'s size and roof orientation are looking at locking in predictable monthly energy costs.

We work with a vetted local Tampa Bay solar engineering partner that runs a simple satellite roof and utility offset check—no high-pressure kitchen-table pitch and zero sharing of your information with lead brokers.

Would you be open to seeing a quick custom solar savings breakdown for {{street_address}}?

Best,

Noah Bressack
Licensed Broker
Feel Great Real Estate
813-494-2595 | feelgreatrealestate.com$t$)
on conflict (key) do nothing;
