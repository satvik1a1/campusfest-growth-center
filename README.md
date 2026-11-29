# CampusFest Growth Center: attendee growth command center

**RISA Labs · Growth APM assignment · Challenge A (Attendee Growth) · Satvik Pratap Singh (Roll No. 228070981, IIT Kanpur)**

| Deliverable | Link |
|---|---|
| Working product (dashboard + management tool + AI copilot) | **https://campusfest-growth-center-eta-ivory.vercel.app** |
| 3-slide strategy PDF | [`docs/strategy/Satvik_Pratap_Singh_RISA_Growth_APM_Strategy.pdf`](docs/strategy/Satvik_Pratap_Singh_RISA_Growth_APM_Strategy.pdf) (source: [`slides.html`](docs/strategy/slides.html)) |
| Source code, SQL and cleaned dataset | this repository |

The Growth Center is the tool a festival growth team would use every week to **measure** the funnel, **diagnose** where it leaks, **decide** where budget goes next, and **execute** through owners and tasks. An embedded **Growth Copilot** answers questions using only the live database, shows how it got each answer, and turns insights into tasks the user confirms.

---

## 1. Strategy in one paragraph

Run the festival in **Bengaluru**, the district with the most colleges in India (1,106, AISHE 2021-22) plus a 10 lakh+ tech workforce. Commit to **2,860 verified unique visitors on the same ₹3 L budget** (2025: 2,050 at ₹134 per visitor). The base case of **2,540** comes only from moving money to the channels that produced attendance cheaply in 2025. The target adds attendance operations (show-up 74% → 80%, walk-ins 125 → 250). The stretch of **3,370** adds referral and club network effects. The five bets are ranked by ICE. The leading indicator is the **share of registrants still confirmed two weeks before the event**: it flagged both bad channels 11 days early in 2025.

---

## 2. The product

| Page | Job (from the brief) | What it does |
|---|---|---|
| **Overview** | Measure | Goal tiles (verified visitors, registrants, identified people, spend) against the target version active on the chosen date; a funnel strip separating anonymous platform events from identified people; cumulative registrants/visitors against step-changing goals; spend against budget; a "needs attention" list (rule flags, overdue tasks, data caveats); a projection before the event. |
| **Funnel** | Measure / Diagnose | Every campaign-acquired person traced stage by stage (identified → started form → registered → still confirmed → verified visitor) with step conversion and drop at each stage; every drop-off reason ranked with the play that recovers it; intent signals (brochure, question, email click, opt-out) vs registration and show-up; speed to register, registration lead time and cancellation timing; arrival by day and hour; gate quality. Filterable by campaign and by the campaign clock (`funnel_deep_dive(d, campaign)`). |
| **Campaigns** | Measure / Diagnose | Sortable scoreboard: spend against planned budget, identified people, registrants, visitors, show-up, ₹ per registrant and per visitor, the rule's recommendation. Efficiency map: cost per visitor against show-up (before the event it switches to cost per registrant against share still confirmed). A detail drawer per campaign: stage conversions, trend, tasks, editable status/owner/budget/notes. |
| **Diagnose** | Diagnose | A heatmap of every funnel stage indexed against the portfolio, with each campaign's weakest stage outlined; what happened to every campaign's registrants (attended, no-show, cancelled, waitlisted, never confirmed); nurture-email health; a data-quality panel. |
| **Plan** | Support decisions | Budget reallocation simulator (diminishing returns, rule-based auto-allocate, "Save as plan" writes campaign budgets and decision-log entries); editable decision thresholds and assumptions shared with the copilot; the decision log. |
| **Execute** | Manage execution | Task board (To do / In progress / Blocked / Done) with owner, campaign, due date, priority, KPI and source (manual or copilot); overdue is judged against the campaign clock. A campaign plan table to edit status, owner, budget and notes. |
| **Data** | Persistent changes | Edit the daily marketing ledger; search people; change registration status (adds a new history version effective on a date); record verified admissions or walk-ins; add new registrants; edit target versions; view the change log; **Restore original data**. |
| **Copilot** (panel on every page) | AI analyst | See section 5. |

**Campaign clock.** Every number is computed *as of the end of a chosen day (IST)*. Presets jump to mid-Feb, 15 Mar (the revised plan takes effect), 1 Apr, the event eve, and Final. Target versions switch on their effective date, registration status is the latest version on or before that date, and no later outcome leaks into an earlier snapshot. The copilot uses the same clock.

### Demo workflow (insight → decision → action → updated analytics)
1. Overview → click **1 Apr · 11 days out**. Paid Social and Creator Partners are flagged **Fix**: only 83% and 78% of their registrants are still confirmed, against a floor of 85%.
2. Open the copilot → *"Why is Creator Partners flagged, and what should we do?"* It calls `get_campaign_diagnostics` and `get_campaign_metrics`, compares against the portfolio, labels evidence vs assumptions, and **drafts a task** (owner, due date, KPI).
3. Click **Add task**. The task appears on **Execute** with a *Copilot* tag; ask a follow-up (*"what else is overdue for Nisha?"*).
4. Plan → **Auto-allocate by rules** → **Save as plan**. Campaign budgets and statuses update, and the decision log records each change with its evidence.
5. Data → Marketing ledger → raise a Paid Social day's spend → Overview and Campaigns recalculate. Ask the copilot *"has any data changed and does it change your recommendation?"* (tested: it found the edit and moved Paid Social from *Fix* to *Cut*).
6. Ask something the data can't support, e.g. *"what was the average age of attendees?"* It says the data doesn't contain that, names what would be needed, and offers the closest proxy.
7. Data → **Restore original data** resets everything (the untouched source is kept in schema `src`).

---

## 3. Architecture

```
Browser (React SPA, esbuild bundle, hand-written d3 charts)
   │  REST (PostgREST) with the public anon key  ── reads: SQL analytics functions (GET = read-only)
   │                                             ── writes: tasks, decisions, campaigns, ledger, statuses, check-ins (RLS)
   └─ POST /functions/v1/copilot ──► Supabase Edge Function (Deno)
                                       ├─ Gemini (function calling, model fallback chain)
                                       └─ 13 tools ──► Postgres (service role; free-form SQL only in READ ONLY transactions)
Supabase Postgres (ap-south-1)
   public.*  live data + management tables + change_log (triggers)   src.*  pristine copy for reset
   analytics: kpi_summary(d) · campaign_metrics(d) · campaign_diagnostics(d) · daily_trend(d,c)
              registration_status_as_of(d) · visitors_as_of(d) · data_quality(d) · targets_as_of(d)
```

* **All analytics live in SQL** (`supabase/migrations/002_analytics.sql`, `004_diagnostics_v2.sql`), so the dashboard and the copilot always use **identical definitions** and every edit is reflected immediately. Nothing is cached.
* **Rules and assumptions are data** (`settings` table): thresholds for scale / fix / cut, show-up assumption, walk-ins, capacity, budget elasticity. Edit them in Plan and the dashboard, simulator and copilot all change together.
* **Audit trail**: triggers write every insert, update and delete on operational tables to `change_log`. The copilot reads it to explain what changed.

---

## 4. Data handling (from the dataset's Read me / Field guide)

| Rule | Implementation |
|---|---|
| Duplicate import rows with identical IDs count once | Removed at load: 2 ledger rows, 4 status-history rows, 20 check-ins (`load_stats`, shown on Diagnose). |
| Audience metrics exclude internal, staff and test people | All people metrics filter `person_type = 'external'` (40 non-external admissions excluded). |
| Registration status = latest history version by the snapshot date | `registration_status_as_of(d)` (DISTINCT ON latest `effective_at` before the cutoff). |
| Verified visitor = distinct external person with ≥1 admitted **and** verified check-in; scanner or manual; repeats once | `visitors_as_of(d)`; denied, pending and unverified scans never count; 725 visitors were scanned more than once. |
| Spend = net posted ledger; credits are negative | Summed as-is (4 credit rows, −₹6,500). |
| Anonymous counts are not people; summed daily reach is not unique reach | Funnel strip separates them; labelled as such everywhere. |
| Shared names ≠ same person | `person_id` is the only identity key. |
| Attribution | Single-touch: the registration's recorded acquisition campaign; walk-ins (125) are unattributed. |

**Stage-level findings** (Funnel page, campaign-acquired people, final date):
* 3,500 identified → 3,075 started the form (87.9%) → 2,800 registered (91.1% of starters; 275 abandoned) → 2,500 still confirmed (89.3%) → 1,925 verified visitors (77.0% of confirmed). The largest recoverable drop is the **575 confirmed no-shows**.
* **Intent predicts attendance:** brochure downloaders showed up 74.7% vs 61.9% (+12.8 pts); people who asked a question showed up 79.4% vs 68.0%. Nurture-email clicks show no show-up lift, and their raw registration rate is lower because emails target stalled leads (selection bias).
* **Early registrants fade:** registered 4+ weeks out → 65.3% show-up; within 4 weeks → 72.8%.
* **Cancellations are fast:** 83% happen within 3 days of registering.
* **Arrival:** 1,350 first arrived on day 1, 575 on day 2; 700 came both days; arrivals are flat from 10:00 to 17:00. Gate: 80 people had a failed scan, of whom 20 were later admitted.

**Headline reconciliation** (independently recomputed in pandas, then by the SQL, then on the live database; all match):
3,625 identified external people · 2,800 registrants (2,500 still confirmed, 183 cancelled, 88 waitlisted, 29 interested) · **2,050 verified visitors** (1,925 registered + 125 walk-ins) · ₹2,74,000 net spend · ₹133.7 per verified visitor.

| Campaign | Spend | Registrants | Visitors | Show-up | ₹/visitor | Rule (final) |
|---|---:|---:|---:|---:|---:|---|
| Student Referrals | 19,000 | 350 | 275 | 78.6% | 69 | Scale |
| Organic Search | 14,000 | 250 | 195 | 78.0% | 72 | Scale |
| College Partnerships | 31,000 | 450 | 385 | 85.6% | 81 | Scale |
| Community Groups | 16,000 | 200 | 165 | 82.5% | 97 | Scale |
| Campus Ambassadors | 42,000 | 520 | 390 | 75.0% | 108 | Scale |
| Paid Social | 93,000 | 680 | 340 | 50.0% | 274 | Fix |
| Creator Partners | 59,000 | 350 | 175 | 50.0% | 337 | Cut |

---

## 5. Embedded AI Growth Copilot

**Model:** Google Gemini via the Gemini API (Google AI Studio key stored as a Supabase secret). Fallback chain `gemini-3-flash-preview → gemini-3.5-flash → gemini-2.5-flash → gemini-2.5-flash-lite` (configurable via `GEMINI_MODELS`). Temperature 0.2. Code: `supabase/functions/copilot/`.

**How it stays grounded.** The model gets no data up front. It must call tools, and the system prompt forbids stating any number it hasn't fetched:

| Tool | Purpose |
|---|---|
| `get_kpi_summary`, `get_campaign_metrics`, `get_campaign_diagnostics`, `get_funnel_deep_dive`, `get_trend`, `get_data_quality` | The same SQL functions the dashboard uses, as of the dashboard's date |
| `list_tasks`, `get_plan_context`, `get_recent_changes` | Tasks (overdue against the as-of date), targets, plan, team, decisions, settings, audit log |
| `run_sql` | One `SELECT`/`WITH` for unfamiliar questions. Runs via PostgREST GET, so in a **read-only transaction**; the function also refuses to run otherwise, and has an 8 s timeout and a 300-row cap |
| `calculate` | mathjs, for exact arithmetic on every derived figure |
| `propose_task`, `propose_decision`, `propose_campaign_update` | **Drafts only.** The UI shows a card with Confirm / Dismiss; nothing is written until the user clicks |

**Behaviour rules in the prompt:** metric definitions identical to the dashboard; apply the as-of cutoff in any ad-hoc SQL; separate "From the data" from "Assumption"; say plainly when the data can't answer (age, college, revenue, NPS, causal lift…) and offer a proxy; use the Plan simulator's elasticity for what-ifs; at most 3 ranked actions; end every answer with a Confidence line (High only for direct facts). Every answer shows a **"How I got this"** trace listing each tool call and the SQL it ran.

**Tests run against the live deployment**

| Test | Result |
|---|---|
| Unfamiliar calculation: *best visitors per rupee; what if Creator budget had gone there?* | Correct ranking (Referrals ₹69.1/visitor). 8 tool calls, a table, a drafted decision. Led to a prompt fix: what-ifs now use the elasticity and cap confidence at Medium. |
| Data can't answer: *average age, which college sent most people* | Said the fields don't exist, named what to collect, offered a campaign-level proxy. |
| Follow-up + as-of: *(as of 31 Mar) form-starters via Paid Social who never registered; draft a task for Arjun* | **Bug found:** first version leaked post-cutoff data (780/680/100). Fixed with a hard cutoff rule plus the injected date; retest gives **735 → 636 → 99**, matching my independent SQL, and drafts the task with owner, due date and KPI. |
| Changed data: Paid Social spend edited +₹10,000 | Found the edit in the change log, recomputed ₹302.9 per visitor (2.05× portfolio), switched the recommendation Fix → Cut. |

---

## 6. Strategy calculations (slide 1–3 working)

### City and audience sizing (sourced)
* Bengaluru Urban: **1,106 colleges**, the most of any district (Jaipur 703, Hyderabad 491), AISHE 2021-22 ([The Hindu via inkl](https://inkl.com/news/ger-in-higher-education-up-by-0-2-in-karnataka-aishe), [Careers360](https://news.careers360.com/up-has-highest-number-of-colleges-in-country-followed-maharashtra-karnataka-aishe-report/amp)). The same report gives average enrolment per college as 413 → **~4.6 lakh** students (*derived estimate*).
* Tech workforce **> 10 lakh** ([CBRE, May 2025](https://www.cbre.co.in/press-releases/bengaluru-joins-top-12-global-tech-hubs-as)).
* Demand proof: Mount Carmel's Cul-Ah ~10,000 footfall ([Times of India via inkl](https://www.inkl.com/news/bengaluru-campuses-abuzz-as-college-festivals-return-in-offline-mode-after-2-years)); Esplendida ~15,000 ([Citizen Matters](https://citizenmatters.in/3208-money-and-technology-jazz-up-college-fests-3208)).
* Club pool ~90k = 60 partner colleges × ~1,500 students (*assumption*). Referral pool ~10k = 3.3k registrants × 3 invites (*assumption*).

### Funnel model (rates from the 2025 data)
* Identified ÷ landing sessions = 3,500 ÷ 24,645 = **14.2%** (campaign-identified only); registrants ÷ identified = 2,800 ÷ 3,625 = **77.2%**; registered show-up = 1,925 ÷ 2,800 = **68.8%**; 35.4% of visitors (725 ÷ 2,050) came on both days.
* **Base case**: media ₹2.85 L (+ ₹15k test reserve = ₹3 L). For each channel: new = 2025 × (new budget ÷ 2025 spend)^0.7, applied to both registrants and visitors:

| Channel | ₹ 2025 → plan | Registrants | Visitors | Δ |
|---|---:|---:|---:|---:|
| Campus Ambassadors | 42k → 55k | 520 → 628 | 390 → 471 | +81 |
| Paid Social | 93k → 50k | 680 → 440 | 340 → 220 | −120 |
| Creator Partners | 59k → 25k | 350 → 192 | 175 → 96 | −79 |
| College Partnerships | 31k → 60k | 450 → 714 | 385 → 611 | +226 |
| Student Referrals | 19k → 45k | 350 → 640 | 275 → 503 | +228 |
| Organic Search | 14k → 25k | 250 → 375 | 195 → 293 | +98 |
| Community Groups | 16k → 25k | 200 → 273 | 165 → 226 | +61 |
| **Total** | **274k → 285k** | **2,800 → 3,263** | **1,925 → 2,419** | **+494** |

  Base = 2,419 + 125 walk-ins = **2,544** (₹118 per visitor on ₹3 L). Identified people needed = 3,263 ÷ 0.772 ≈ 4,225; sessions ≈ 4,225 ÷ 0.142 ≈ 29,750.
* **Target** = 3,263 × 0.80 show-up + 250 walk-ins = **2,861** (₹105 per visitor). The +191 comes from the reminder ladder; +125 from day-of walk-in capture.
* **Stretch** = (3,263 + 500) × 0.83 + 250 = **3,374** (₹89 per visitor).
* **Capacity**: daily entries ≈ uniques × 1.354 ÷ 2 → 1,937 (target), 2,284 (stretch) → book a 2,500/day venue. The 88 waitlisted in 2025 show capacity binds.
* **Leading indicator**: Pearson correlation between each campaign's share still confirmed on 1 Apr 2025 and its final show-up = **0.83** (n = 7 campaigns, directional).

### Prioritisation framework: ICE
Impact (incremental verified visitors, 1–10) × Confidence (strength and sample size of 2025 evidence, 1–10) ÷ Effort (cost and operational load, 1–3). Scores: ladder 40, clubs 21, referrals 21, ambassadors 14, paid/creator rebuild 15. The rebuild ranks 5th despite scoring 15 because it is a funding move (−199 visitors) that enables bets 2–4. Rejected: celebrity headliner, broad influencer buys, free-pass giveaways, outdoor/print (reasons on slide 2).

### Sourced facts vs assumptions
**Sourced**: every 2025 metric above (provided dataset) plus the cited city facts. **Assumed** (editable in Plan → Decision rules and assumptions): budget elasticity 0.7, show-up assumption 70% for pre-event projections, 100 expected walk-ins, venue capacity 2,600 for the 2025 replay, decision thresholds (scale ≤ 0.8× portfolio cost, cut ≥ 2× with show-up < 60%, show-up floor 60%, pre-event confirmed floor 85%, ≥ 50 registrants before deciding), the planned per-campaign budgets (a simulated split of the revised ₹3 L, not in the source), the seeded tasks and decisions, team role names, and next year's lift assumptions.

---

## 7. Setup

**Prerequisites:** a Supabase project, a Gemini API key, Node 20+.

1. **Database**: run in order in the Supabase SQL editor (or `supabase db push`):
   `supabase/migrations/001_schema.sql` → `002_analytics.sql` → `003_security_reset.sql` → `004_diagnostics_v2.sql` → `006_funnel_deep_dive.sql`, then `supabase/seed_01_reference.sql` and `supabase/seed_02_plan.sql`.
2. **Load data**: either deploy `supabase/functions/seed-loader` and call it once (it upserts `data/*.csv` from this repo), or `\copy` each CSV in `data/`. Then run `select public.snapshot_src();` and `005_change_log_triggers.sql`.
3. **Copilot**: deploy `supabase/functions/copilot` (verify JWT on) and add the secret `GEMINI_API_KEY`.
4. **Web**: `cd web && npm install && npm run build` → static `dist/`. Set your project URL and anon key in `web/src/api.js` (or `window.__CFG__`). Deploy `dist/` to any static host (Vercel used here).
5. **Local testing without Supabase**: `tools/local_api_shim.py` emulates the subset of PostgREST the app uses (and a mock copilot) on a local Postgres; that is how the app was tested in a headless browser.

---

## 8. Tools and plans used

| Tool | Plan | Used for |
|---|---|---|
| Supabase | Free | Postgres (Mumbai), REST API, Edge Functions (copilot, one-time loader), RLS, pg_net (to trigger the loader) |
| Google AI Studio / Gemini API | Free tier | Copilot LLM with function calling |
| Vercel | Hobby | Hosting the app shell; the JS/CSS bundle is served from this repo via jsDelivr at a pinned commit |
| Design | n/a | Monochrome "systems" theme in the style of RISA Labs' site: black, white and grey on a faint grid, one blue accent for the outcome, red only for bad news, Inter + Inter Display. Chart colours (blue, orange, teal, violet) were checked for colour-blind separation. The deck uses the same system (`docs/strategy/slides.html`, rendered to PDF with Playwright). |
| GitHub | Free | Source, dataset, docs |
| React 19, d3-scale/d3-shape (charts hand-built), marked + DOMPurify, react-icons, esbuild | OSS | Front end (charts hand-built on d3 scales) |
| Python (pandas), PostgreSQL 16, Playwright | OSS | Independent metric reconciliation, local DB, headless browser tests, PDF rendering |
| Claude (Anthropic) | n/a | AI pair-programmer for code, SQL, copy and the deck. All numbers were verified independently (pandas vs SQL vs live DB) and every copilot behaviour was tested on the deployment. |

Lovable was evaluated but not used: its free plan allows too few edits a day for this build.

---

## 9. Known limitations

* **Demo security**: no login. The anon key may read everything and write operational tables (RLS policies are permissive by design so reviewers can change data). Free-form copilot SQL is read-only. Production would add Supabase Auth and role-based policies.
* **Attribution is single-touch and correlational**: campaign comparisons show association, not proven incremental lift. The slide 3 holdouts are how we would measure lift.
* **Elasticity (0.7) is an assumption** with no 2025 budget variation to fit it; the simulator and copilot expose it as an editable setting.
* **The copilot depends on Gemini availability and free-tier rate limits**; a fallback chain is used and errors are shown with a retry. Answers take about 10–40 s because they run several tool calls.
* **Vercel is not linked to GitHub** (the accounts use different logins), so a redeploy means pointing the HTML shell at the new commit's assets. Linking the accounts would enable auto-deploys.
* The dataset is synthetic. Bengaluru audience pools are estimates from public statistics, not a primary survey.
