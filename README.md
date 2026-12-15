# REMP Lead Command Center

Daily lead collection & icebreaker warm-up engine for **Real Estate Management Partners**, **Feel Great Real Estate**,
**Lend OS** and vetted Tampa Bay trade partners (Hillsborough, Pinellas, Pasco).

**Loop:** Ingest → Deduplicate & group by contact → Tag across 8 verticals → Enrichment queue → Autonomous Icebreaker (ON/OFF) → Reply triage → Owners Deck handoff.

## Verticals
`property_management` · `buying` · `selling` · `loans` · `roofing` · `plumbing` · `solar` · `home_security`

Auto-tags on ingest: 90+ DOM → property_management · built before 1990 → plumbing · sold in last 180 days → home_security + solar.

## Architecture
| Piece | Where |
|---|---|
| React + Tailwind UI (staff sign-in) | `src/` → Netlify |
| AI PDF/image/text extraction (staff-only) | `netlify/functions/parse-pdfs.js` |
| Schema, RLS, engine RPCs | `supabase/migrations/001–003` (applied) |
| Icebreaker worker | `supabase/functions/run-icebreaker-worker` (pg_cron every 15 min, weekdays; only while the switch is ON; enforces 8:30–4:30 ET in code) |
| Reply/bounce/unsubscribe intake | `supabase/functions/mail-events` |
| Gmail sender + inbox scanner | `google-apps-script/remp_mail_merge.js` (deploy from remprentals@gmail.com) |

## Safety rails
- Master switch in `system_settings`; daily cap (≤100), cooldown days, weekday send window.
- One email per contact, listing all of their queued properties for that vertical.
- Reply → contact halted instantly. "stop"/unsubscribe link → Do-Not-Contact + global `suppression_list`. Bounce → back to enrichment.
- Every email carries the business mailing address and an unsubscribe link (CAN-SPAM). The worker refuses to send without an address.
- Test inbox mode: every email goes to your own inbox and no leads are consumed.
- Lead tables are readable only by active rows in `staff`.

## Go-live checklist
1. Settings → enter the business **mailing address**.
2. Deploy `google-apps-script/remp_mail_merge.js` (instructions at top of file) → paste the /exec URL + shared secret in Settings.
3. Settings → set a **test inbox** → "Run one batch now" → check the emails → clear the test inbox.
4. Flip **Icebreaker ON**.
