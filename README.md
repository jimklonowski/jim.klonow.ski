# jim.klonow.ski

Personal health tracking site. Bloodwork trends, body composition, and a daily peptide/TRT journal, with AI-generated recaps, Whoop sync, and role-based sharing — all in one place.

**▶ [Try the live demo](https://jim.klonow.ski/demo)** — no sign-up. One click drops you into the full app as a fictional persona with ~20 months of synthetic data: browse everything, edit journal days, open vials. Demo edits land in a shared sandbox database that resets nightly; nothing you see or touch is real health data.

## Screenshots

![Overview dashboard — /](.github/screenshots/home.png)

| `/labs` — bloodwork tracker | `/labs/dexa` — body composition + 3D body mesh |
|---|---|
| ![Bloodwork dashboard](.github/screenshots/labs.png) | ![DEXA body composition — the 3D body mesh turning](.github/screenshots/dexa.gif) |
| **`/journal` — daily log hub** | **`/journal/trends` — vitals + Whoop** |
| ![Journal overview](.github/screenshots/journal.png) | ![Vitals and Whoop trends](.github/screenshots/journal-trends.png) |
| **`/ask` — AI analysis console** | |
| ![Ask console](.github/screenshots/ask.png) | |

<details>
<summary><strong>More pages — journal spokes &amp; tools</strong></summary>

| `/journal/compounds` — active protocol + timeline | `/journal/workouts` — Apple + Whoop session log |
|---|---|
| ![Compounds](.github/screenshots/journal-compounds.png) | ![Workouts](.github/screenshots/journal-workouts.png) |
| **`/journal/cycle/[id]` — cycle dossier** | **`/journal/cycles` — cycle planner** |
| ![Cycle dossier](.github/screenshots/journal-cycle.png) | ![Cycle planner](.github/screenshots/journal-cycles.png) |
| **`/journal/entries` — day-log ledger** | **`/journal/calendar` — month view + protocol timeline** |
| ![Entries ledger](.github/screenshots/journal-entries.png) | ![Calendar](.github/screenshots/journal-calendar.png) |
| **`/journal/[date]` — day editor** | **`/journal/compound/[name]` — compound dossier** |
| ![Day editor](.github/screenshots/journal-day.png) | ![Compound dossier](.github/screenshots/journal-compound.png) |
| **`/journal/protocol` — the protocol and its dated history** | **`/tools/calculator` — reconstitution & syringe units** |
| ![Protocol](.github/screenshots/journal-protocol.png) | ![Calculator](.github/screenshots/tools-calculator.png) |
| **`/journal/vaccines` — immunization record** | **`/tools/data` — export + change history** |
| ![Vaccines](.github/screenshots/journal-vaccines.png) | ![Data](.github/screenshots/tools-data.png) |
| **`/journal/photos` — progress photos + compare** | **`/tools/inventory` — vial inventory + runway** |
| ![Progress photos](.github/screenshots/journal-photos.png) | ![Inventory](.github/screenshots/tools-inventory.png) |
| **`/tools/sharing` — share links + sessions** | **`/tools/import` — Apple Health import + auto-sync** |
| ![Sharing](.github/screenshots/tools-sharing.png) | ![Import](.github/screenshots/tools-import.png) |
| **`/labs/upload` — PDF → structured results** | |
| ![Upload](.github/screenshots/labs-upload.png) | |

</details>

## Stack

- **Nuxt 4** + Vue 3 + TypeScript, on **Node 22.22+ / 24.15+** and **pnpm 11**
- **Nuxt UI v4** + Tailwind CSS v4 — the klonow.ski suite's terminal theme (JetBrains Mono / Departure Mono), from the shared base layer ([`@klonowski/base`](https://github.com/jimklonowski/base.klonow.ski)): phosphor green in a dark and a paper mode, and four text sizes, chosen in the header and kept in cookies for every klonow.ski app
- **Installable PWA** — standalone display, afib-heartbeat icon set (`public/`), iOS homescreen metas in `app/app.vue`
- **Cloudflare Workers** (Paid plan) — deployed via Wrangler (nodejs_compat), with cron triggers for the scheduled tasks
- **Cloudflare D1** — two databases: the real one (`DB`) and the demo sandbox (`DEMO_DB`), built and changed by numbered migrations
- **Cloudflare R2** — lab PDFs, progress photos, the demo seed, and the weekly database backups
- **Cloudflare KV** — the long-window rate limits, and the "sign out other devices" cutoff
- **Workers Rate Limiting** bindings — the per-minute brakes on the public and credential routes
- **zod** — every request body and query string is validated against a schema in `shared/utils/schemas.ts`
- **Nuxt UI Chart** (TanStack Charts) — trend and bar charts, behind two local wrappers that take the theme's tokens
- **Anthropic SDK** — lab PDF parsing, protocol-aware lab summaries, daily/weekly health digests, freeform stock-dump parsing into inventory rows (structured output), and the `/ask` chat (models under **AI** below)
- **Whoop API** — OAuth sync for recovery, sleep, and workout data
- **@nuxtjs/seo** — per-page titles via a `%s | jim.klonow.ski` template (each page sets just its leaf name with `useSeoMeta`), inferred OG/Twitter cards over a shared `public/og.png`, and the robots rules under **Search engines and AI crawlers**

## Sections

| Route | Description |
|---|---|
| `/` | Overview dashboard — flagged markers, vitals (two-up tiles on a phone, incl. today's protein against the profile target) with the readiness cue under them and, when two of the night's skin temp, breathing rate and resting HR run well over their own 28 nights, an off-baseline line (`shared/utils/offBaseline.ts`) — which also puts a caution on a blood draw booked in the next three days, here and on `/labs` — today's doses (identical doses folded ×N) with one-tap DUE chips under them — what the schedule has due and is not logged yet, at the schedule's amount and the mirror of the last site; what is usually taken later in the day waits as LATER (`shared/utils/dueDoses.ts`) — + a food line (meal ticks, kcal/macros, 7-day average, "+ add <meal>" into the hub's quick log) + the latest day's workouts, quick links, the latest daily and weekly AI digests (daily first) beside the TICKER companion, and a cycle strip when one is planned/running/recently ended — mid-cycle it carries a one-line passive vitals watch (sign-in prompt when signed out) |
| `/labs` | Bloodwork tracker — biomarker panels first (each marker's trend chart is in its card's detail), then the regenerable AI summary, the next draw with the markers due, the calculators, the echo and genetic results and a two-marker compare chart; PDF sources in the title row; `?marker=<key>` deep-links to a marker's tab + detail modal (used by the home page's flagged rows and the ⌘K palette). A sticky **time scrubber** at the foot of the page rewinds the whole dashboard to any earlier draw — cards, tab counts, AI summary, and echo findings all read as they did then, markers missing from that panel carry forward dimmed and dated, and a hollow ring on each range bar marks where the newest reading sits; `?asof=<date>` deep-links a rewound view. For the owner, each stored reading in a marker's detail has a ✎ that corrects it in place — the figure, whether it was printed as a bound, or its removal — through `POST /api/labs/correct` (upload PIN, logged with its before-image so `/tools/data` can undo it; the reading is marked "by hand" and the draw's AI summary is cleared). The clinical calculators under the cards take an input the draw lacks from the newest earlier reading inside a per-marker window (`CALC_CARRY_DAYS` in `shared/utils/clinicalCalcs.ts`) and date it on the row. What used to sit only in a hover title — a reading's source and printed range, its tags, the draw-timing chip — opens on a tap (`TapNote`). A source PDF opens in a full-screen viewer that draws only the pages near the screen, redraws them sharp when zoomed, and closes on the browser's Back |
| `/labs/dexa` | DEXA body composition scans — headline readouts with the move since the previous scan, a **3D body mesh** (three.js, a scan-line shader carrying each region's fat %, hover-synced with the regional table; a flat front view and an SVG fallback without WebGL), lean symmetry, A/G · VAT · bone-density meters, every scan side by side, a **between-scans ledger** (per pair of consecutive scans and for the running period since the last one: lean change whole-body and by region, strength sessions a week, protein against target, intake against the maintenance the scans' own fat and lean change imply, the trend-weight rate, and the testosterone schedule beside the dose log — counts and differences only, `shared/utils/scanLedger.ts`), the next scan on the owner's own rescan interval, and a regenerable AI scan summary |
| `/labs/ledger` | The draw ledger (`shared/utils/drawLedger.ts`) — one row per blood draw: the protocol in force that day from the schedule's dose steps ("T 150 mg/wk · hCG 500 IU/wk"), how long after the last shot the blood was taken with the modeled % of peak, and total T, free T, estradiol, hematocrit and ferritin each with the change from the previous usable reading (a ceiling-censored value is daggered and never diffed). The Draw column stays pinned while the markers scroll sideways on a phone, and a marked figure or a timing line opens its note on a tap. Doctor-readable, printable, no AI |
| `/labs/hematocrit` | The hematocrit campaign (`shared/utils/hematocrit.ts`) — the latest reading on an action ladder (the rung it has reached and what that rung says to do), the trend with each dose change of a compound that raises red-cell mass and its ~120-day turnover window drawn on it (a draw inside a window is marked transitional), the phlebotomy log with what each visit bought (the reading after a visit counts only when drawn within twelve weeks of it — a later draw is shown as too late to read that visit), and the iron those visits cost against the protocol's standing iron and loading rounds. During an isotretinoin course the ladder's blood-out advice turns therapeutic, since donation is deferred. Doctor-readable; logging a visit is owner and demo |
| `/labs/report` | The clinical summary for a visit — the protocol in force, the out-of-range markers with their draw timing, the dose history and logged adherence, an isotretinoin course block (dose, cumulative mg/kg against the targets, each marker before and on it), the key hormones, the hematocrit campaign, the marker goals' verdicts, a month of vitals, the next draw and the immunization record; every line computed from the record, none of it model-written. Printable; `?asof=<date>` renders it as of an earlier day, `?for=derm` or `?for=trt` picks the sections and their order for that reader. Doctor-readable |
| `/labs/upload` | Upload a new lab PDF (parsed server-side into structured markers) — owner only. The preview is editable before saving: click a figure to correct it or leave it out. When the date already has a row it says what saving will do — for a draw, which readings are replaced (X → Y), the same, new, or kept; for a DEXA scan, that the scan is replaced and which figures the new report lacks (`shared/utils/uploadReplace.ts`) |
| `/labs/login` | Owner password sign-in |
| `/share/[token]` | Public landing that exchanges a share link for a role session |
| `/demo` | Starts a 24-hour demo session on the synthetic sandbox and lands on the home dashboard with a short guided tour — see **Demo mode** |
| `/journal` | Hub — vital tiles with sparklines, today's doses + workout, today's meals with their calorie/macro figures (a code library of regulars with label figures, hand entries — which the figures form can also take back with REMOVE MY FIGURES, leaving the library's figures or none — or an explicit AI estimate) and a one-line quick log with one-tap chips for each meal's usual ones of the last three weeks, one-tap soda and water trackers (the recent drinks as chips, ranked for the time of day, and "again" on a logged drink; each drink's calories carry a mark for whose figures they are — ✎ your own label, ≡ the built-in table, ? a guess from its kind — the custom form says what a name will count as before it is logged, the labels on file are listed there, and the water figure names the ounces that came from a sports drink; a meal, soda or pour logged with no connection is kept in the browser, shown as pending with a ✕ to discard it, and sent when the connection is back), the Whoop strip, and cards into each spoke below |
| `/journal/trends` | Every vitals + Whoop/Apple Watch chart under one shared range picker (30/60/90d/all, optional 7d smoothing) — the picker, the notes toggle and the chosen health tiles are kept per browser in the `trends` cookie, so a reload or the next visit opens as it was left, and `?range=30d|60d|90d|all` shows a range for one visit without changing the kept one (`shared/utils/trendPrefs.ts`); with 7d avg on, a tile whose headline figure is the average says so beside it (weight shows its own trend and BP its latest reading either way), and the FOOD caption says whose figures the charted days run on — label and hand-entered ones, or how many of the meals are model estimates — plus a 28-day maintenance-calorie estimate from the food log against the trend weight, each pound priced by the latest DEXA pair's fat/lean change (`shared/utils/energyBalance.ts`); with a training phase set (cut / bulk / recomp, a target rate and the day it began — the owner's ▾ under the food tiles), the trend's rate reads against the target and the logged intake against the intake the target implies, here and on the weekly scorecard for weeks since the phase began (`shared/utils/phase.ts`). A DRIVERS group charts a cause beside its effect on the cause's day — whole-day sodium against the next morning's systolic and the next morning's weigh-in less the trend before it, caffeine after 14:00 against that night's sleep, Whoop strain against the next morning's HRV — each with a line comparing the days above and below a split (the range's median, or "any" for caffeine) once both sides hold five days (`shared/utils/drivers.ts`); associations, not causes |
| `/journal/compounds` | Active protocol and every tracked compound — modeled exposure curves for the slow-release injectables (Bateman superposition of the dose log, lab draws overlaid) and a planned-vs-logged adherence panel scoring the standing cadence plus any planned cycles — linking out to the calculator and vial inventory |
| `/journal/cycles` | Cycle planner — named, dated protocol phases (e.g. "200 mg Primo weeks 1–16, Anavar weeks 12–16") stored week-relative to the start date, so shifting the start moves every phase. A start can also be pencilled in to a month or quarter (`start_precision`) — such a "not scheduled" cycle stays upcoming and derives nothing dated (no rings, adherence, or checkpoints) until a day is picked; editing owner only. A cycle's dossier also holds its **marker goals** (`marker_goals`, `shared/utils/markerGoals.ts`): dated targets such as "hematocrit seen falling" or "estradiol under 100 pg/mL by a date", each given a MET / NOT MET / INSUFFICIENT / CONFOUNDED verdict from the draws on file and rolled up to GO / NO-GO / UNDECIDED on the dossier, the home strip and in the AI prompts — a reading drawn on a medication known to move that marker is confounded and decides nothing |
| `/journal/cycle/[id]` | Cycle dossier — plan bars by week, planned-vs-logged exposure overlay (the plan run through the same Bateman engine as the dose log), per-week adherence, derived lab checkpoints (baseline/mid/end/recovery windows) with gating-marker deltas vs the baseline draw, end-early/resume actions, and a **passive side-effect watch** (`shared/utils/cycleSignals.ts`) — weight, systolic BP, RHR, HRV, recovery, and sleep over the last 2 weeks vs the 4 weeks pre-start, noise-thresholded with the digest trend engine's floors, weight also rate-checked as the water-retention tell — derived from data that collects itself, deliberately in place of any symptom tracker |
| `/journal/workouts` | Session log merged from Apple Health + Whoop, with stat cells and type mix |
| `/journal/entries` | Day-log ledger of every journal row — hidden from the doctor role |
| `/journal/[date]` | Create or edit a day's entry (read-only for guests) — "copy from previous" mirrors each injection site (left glute → right glute) so sides rotate day to day; "+ due" adds the rows the schedule calls for on that day; each drink row shows its kind and its figures with the same source mark, and opens the drink's label form |
| `/journal/calendar` | Month view with compound-colored dots, scheduled-dose rings (planned vs logged, from the protocol's standing cadence merged with any planned cycles — an upcoming cycle previews its rings on future days) + protocol timeline (logged compounds, plus the standing meds that never enter the dose log; both from the protocol tables via `useProtocol()`) |
| `/journal/photos` | Progress photos — bulk upload filed into shooting sets (physique / acne) by EXIF capture order, a per-day slot checklist, before/after compare slider, reframing; while a course's own set is the default, a line says how long ago the physique set was last shot and which of its regions lag |
| `/journal/accutane` | The isotretinoin course (tab shows only while a cycle carries it) — cumulative mg and mg/kg against the prescriber's 150–220 mg/kg targets from the dose log, projected finish at the logged pace, a two-tier ladder (this course's dates · typical-course windows), lipids/liver/CK diffed against the pre-course draw, the acne photo set's newest shot per region, and weekly context sparklines (weight, BP, RHR, HRV, water, sleep, recovery, workouts) against the eight weeks before |
| `/journal/compound/[name]` | Dosing history for a single compound, with a modeled exposure curve for the slow-release ones; a hair-loss medication's dossier adds the hairline and crown frames, baseline beside latest |
| `/journal/protocol` | The protocol as data: every compound, daily med, supplement and topical with how it is tracked (logged and scored against the dose log, standing, as-needed) and its dated history of dose and cadence — "change from a date" closes the running version and starts the next, so the rings, the digests' schedule check and the lab summaries all read the same tables (`protocol_items` / `protocol_versions`, mapped by `shared/utils/protocolStore.ts`). Above the list, the vitals since the latest testosterone / hCG / GH dose change, and under it every earlier core change with its own before/after — the 4 weeks before it against its last 2 weeks before the next change, noting when two changes share their weeks (`coreChangeHistory` in `shared/utils/cycleSignals.ts`). `/journal/supplements` is its old address. Editing owner and demo |
| `/journal/vaccines` | Immunization record — one row per dose, grouped into per-vaccine coverage with next-due boosters (`shared/utils/vaccines.ts`), plus a profile card for standing facts like blood type. Recent shots reach the AI prompts as an acute-response caveat; readable by every role, editing owner only |
| `/tools/calculator` | Peptide reconstitution & syringe unit calculator — bridges IU↔mg for HGH/hCG when opened from a compound page (IU doses display their mg equivalent app-wide via `IU_PER_MG` in `shared/utils/peptideCalc.ts`) |
| `/tools/inventory` | Peptide vial inventory and depletion tracking — **✦ STOCK DUMP** has Claude parse a freeform "what's in the fridge" sentence into sealed-vial rows (structured output, corrected in a confirm table before saving), and a **runway panel** (`shared/utils/stockRunway.ts`) shows days-of-stock per compound at the logged pace plus whether the stockpile covers the remaining doses of the next planned cycle — owner only, plus the demo sandbox |
| `/tools/import` | One-time Apple Health XML import + Health Auto Export auto-sync webhook, and the metrics the deliveries carry that nothing reads ("sent, not read": each name the parser in `shared/utils/healthExport.ts` skips is kept in `ignored_health_metrics` with its units, points and newest date, and drops off the list once a later version reads it) — owner only |
| `/tools/context` | What the summaries, the digests and the ask chat are told that the data cannot say for itself, written by hand: dated notes (a trip, a draw-day deviation, a deliberate experiment — read while recent, then dropped, and drawn as a band on the trend charts when given a label), the goal the protocol is currently for (each statement holds until the next, so a summary for an old draw reads the goal of its day), and notes on single readings (a different assay, a value at the instrument's limit). Rows in the database, never in the code: this repository is public — owner only |
| `/tools/data` | Full JSON export (the weekly backup's format) and the change history, where any delete or overwrite can be put back — owner only. A delete made anywhere in the app also offers that on the spot: its "Deleted" toast carries an **Undo** for ten seconds, which restores the same history entries (a protocol item with its versions, a cycle with the goals that gated it) |
| `/tools/sharing` | Mint, list, and revoke share links, and sign out your other devices — owner only |
| `/ask` | AI analysis console — streaming chat over the full tracked history (labs, DEXA, journal, Whoop, protocol), with a STOP for an answer in flight (a stopped exchange is not saved), a failed question put back in the box with the reason beside it, and jump-to-top / jump-to-latest buttons in a long conversation — owner only |
| `/ticker` | TICKER as a pet. Everything it feels is derived from what is already logged — fed by the dose log, walked by the workouts, dressed by the milestones it has earned, moody with recovery, sleep and sodas — so there is nothing new to maintain. It takes its stance from the home page's readiness call (it sits out an easy day and flexes once on a day good to train), names the drink it reacts to (a soda by name; a sports drink "counts as water"), lies in bed with one eye open after an afternoon's caffeine, has a word for the isotretinoin course while it runs, and brings up this day last year and a streak within a day of its record. The stage narrates it in the third person, dry; the digests and `/ask` speak as it in the first, and their prompts quote the stage so the two read as one pet (`shared/utils/tickerVoice.ts`, `server/utils/digestPrompts.ts`). PET, TALK (one real figure per press), FEED and WALK replay the day; PLAY opens six mini-games (the runner, the can crusher built from the month's soda log, TICKER WORLD — the month as a platformer —, the capsule maze, Pac-Man with the month's most-logged sodas as the ghosts, capsule drop, Dr. Mario with a germ in the bottle for every soda this month, and soda invaders, Galaga with the month's sodas as the formation); achievements and a record book; a memory in D1 for the owner (the browser for the demo pet) and footprints from visiting friends. Owner, friends and the demo; not the doctor |
| `/privacy` | Privacy notice |

`/journal` is a hub-and-spoke section: the overview links into trends/compounds/workouts/entries, and every `/journal/*` page carries the same sub-nav (`app/components/journal/Nav.vue`), which drops tabs the current role can't open. `/tools` works the same way (`app/components/tools/Nav.vue`); its pages lived under `/journal` and `/labs` until the TOOLS section split (Aug 2026), and the old URLs 301 to the new ones. Site-wide chrome lives in `app/layouts/default.vue` — header nav, status line, the digest panel, a route-change loading bar, and a ⌘K command palette that jumps to any marker, day, or compound — including never-logged compound dossiers, searchable by brand name ("primo", "cialis").

## Auth & sharing

Cookie sessions are HMAC-signed tokens (key: `LABS_SECRET`) carrying one of four roles:

- **owner** — logs in with `LABS_PASSWORD`; full read/write. Lab uploads, lab JSON saves, and summary regeneration also need a 9-digit `LABS_UPLOAD_PIN` (a second-factor cookie, 12h).
- **friend** — read-only mirror of the whole site, except the owner's management pages (upload, import, data, sharing, inventory) and `/ask`.
- **doctor** — the clinical record: labs and DEXA, the journal hub, vitals and protocol trends, compounds and their dossiers, workouts, the calendar, the calculator, the protocol, vaccines, and planned cycles. Daily entries, the `/journal/entries` ledger, photos, and digests are off-limits, and the journal list the doctor receives has food, sodas, water, and notes blanked server-side. The allowlist is `DOCTOR_PAGES` in `shared/utils/access.ts`; anything not on it is denied.
- **demo** — self-serve, credential-free 24h session minted by visiting [`/demo`](https://jim.klonow.ski/demo) (replaces whatever session cookie is present). Sees and edits only the synthetic sandbox — see **Demo mode** below. Blocked from the AI, upload, import, data, and sharing pages.

Guests never get a password: the owner mints **share links** (`/share/<token>`) from `/tools/sharing`, each with a role, redemption expiry, and use limit, backed by the `invites` D1 table, which stores only a SHA-256 of each link's token. Revoking a link also invalidates every session minted from it — guest requests re-check invite liveness. Sign-in/sign-out live in the footer status bar.

Owner sessions are self-contained signed tokens, so **Sign out other devices** on `/tools/sharing` is how one ends early: it stores a cutoff time in KV, and every owner session and upload-PIN unlock issued before it stops working (this device gets a fresh token). It can take up to a minute to reach every Cloudflare location.

Enforcement is layered: `server/middleware/auth.ts` verifies the cookie once per request and gates page navigation, `shared/utils/access.ts` holds the role→page policy shared with the client route middleware, and every API handler asserts its own requirement (`requireLabsAuth` / `requireOwner` / `requireRole` in `server/utils/auth.ts`).

The Apple Health webhook authenticates with a `WEBHOOK_TOKEN` bearer token — its own secret, never `LABS_SECRET`, so the iOS app never holds the cookie-signing key. The route fails closed when the token isn't configured. Every secret the Worker reads is listed in `.env.example`; set them in production with `wrangler secret put <NAME>`.

## Demo mode

Visiting **[/demo](https://jim.klonow.ski/demo)** mints a demo-role session and lands on the home dashboard, where a short guided tour (Nuxt UI's `useTour`) introduces the app. Everything a demo visitor reads or writes is transparently routed to a **second D1 database** (`DEMO_DB`) by the one-line role branch in `getDb()` (`server/utils/db.ts`) — every endpoint works unchanged, and a demo cookie can never see or touch real data. What demo gets:

- A fully **synthetic persona**: ~20 months of journal vitals and doses, 9 lab draws with story arcs (ApoB 108→71, a TRT start with the expected LH/FSH suppression and hematocrit creep), 4 DEXA scans, daily sleep/recovery metrics, workouts, a supplement stack, and a vial inventory that lines up with the logged doses.
- **Sandboxed writes** — journal days, sodas, water, the protocol, and vials are editable (`requireWriteAccess` guard); demo visitors share the sandbox until it resets. The persona has a schedule of its own, with weekdays that re-anchor nightly alongside its doses, so its rings, adherence and TICKER read like the owner's.
- **Canned AI** — TICKER digests and lab summaries are pre-written into the seed; no live Anthropic calls, and `/ask`, uploads, imports, the data page, and sharing stay owner-only.
- **Nightly reset** — the `demo:reset` task (09:00 UTC cron) wipes the sandbox and reseeds it from `demo/seed.json` in R2, re-anchoring every relative date so the data always ends "yesterday".

The persona is generated deterministically by `scripts/demo/generate-demo-data.mjs` (committed seed: `scripts/demo/demo-seed.json`) and loaded with `pnpm demo:seed:local` / `pnpm demo:seed:remote`. It carries an isotretinoin course four weeks in (a cycle row plus the daily capsules in the dose log) and one blood donation, so the course page, the hematocrit panel, the cycle strip and the calendar feed all have something to show. Progress photos are neutral placeholder silhouettes under `demo/` keys in the photos bucket; the photo proxy refuses any non-`demo/` key to a demo session.

## Security

Hardening beyond auth is handled by [nuxt-security](https://nuxt-security.vercel.app/), configured in `nuxt.config.ts`:

- **Security headers** on every SSR response: a nonce-based CSP (`script-src 'strict-dynamic'`; `img-src` also allows `blob:` for photo-upload previews), HSTS, `frame-ancestors 'self'`, `X-Content-Type-Options: nosniff`, COOP/CORP, and a Permissions-Policy that disables camera/mic/geolocation. `Referrer-Policy: no-referrer` keeps share-link tokens out of outbound referrers. Everything on the site is self-hosted (fonts, scripts, images), so every source list is `'self'` only: `style-src` keeps `'unsafe-inline'` for Vue's dynamic style attributes, and scripts run on a nonce with `'strict-dynamic'`.
- **Subresource integrity** hashes on build assets; `console.log`/`console.debug` and `debugger` statements are stripped from production app builds (server/api logging is untouched, so `wrangler tail` keeps working).
- **Request size limits**: 2 MB standard bodies / 8 MB multipart globally, raised per-route for the raw-binary photo upload (25 MB), the multipart lab-PDF upload (20 MB) and the Apple Health webhook (10 MB — a delivery is as large as the samples it covers).
- **Rate limiting**, per IP via `cf-connecting-ip`, in two layers. Workers Rate Limiting bindings (`ratelimits` in `wrangler.jsonc`, `server/utils/rateLimit.ts`) answer at once in the location the request hit: 5 a minute per route on the credential endpoints (`/api/labs/auth`, `/api/labs/upload-auth`, share-link redemption) and on a refused token at the quick-log endpoint and the Apple Health and Whoop webhooks (a valid delivery never spends the allowance); 30 a minute on `/api/health`, `/demo`, the calendar feed and the barcode lookup. The KV-backed nuxt-security limiter keeps the longer windows on those credential routes plus `/api/ai/ask`, the other AI spenders and the public `/ticker/og.png` — KV is eventually consistent, so it is the backstop, not the brake. Disabled everywhere else so ordinary requests never touch KV.
- **The `/ticker` Open Graph card** (`/ticker/og.png`) is the one public route under a gated section, since link unfurls fetch it with no session. It draws the pet's public outfit only — the earned wearables and the tier, which are counts of logging and exercise, never the finasteride mane or the DEXA build (`publicWardrobeOf` in `shared/utils/tickerWardrobe.ts`) — plus its age and logged streak, and is served from the edge cache for an hour so unfurls don't reach D1.

Deliberately not enabled — with reasoning in the config comments: `xssValidator` (false-positives on freeform journal text; Vue escaping + CSP cover XSS), `corsHandler` (same-origin API), `allowedMethodsRestricter` (nitro's file-based method routing already 405s), CSRF tokens (cookies are `httpOnly`/`secure`/`sameSite: lax`; the one endpoint that writes a cookie without a session, `/api/auth/logout`, checks the request's fetch metadata or Origin instead, since Lax stops a cross-site form from sending cookies but not from receiving a `Set-Cookie`).

The lab-PDF proxy only serves flat lab-PDF names (`isLabPdfKey`). The labs bucket also holds the demo seed and the database backups, and the proxy would otherwise have served those to any signed-in guest who guessed a key.

### Search engines and AI crawlers

Only the public pages are meant to be indexed: the home page and `/privacy`. Both halves of that live in `nuxt.config.ts`:

- **`robots.txt`** disallows `/labs`, `/journal`, `/tools`, `/ask`, `/share`, and `/demo`. A crawled `/demo` would mint a session, and everything else only ever shows a crawler a login redirect. `/api` is deliberately left out, since blocking it can break Google's render of pages that fetch client-side.
- **Route rules** (`robots: false`) send `X-Robots-Tag: noindex` on the private sections and keep them out of the sitemap.
- **AI-usage directives** in the `*` group (`Content-Usage: train-ai=n, search=y` and `Content-Signal: search=yes, ai-train=no, ai-input=no`) say search indexing yes, training and live AI-answer fetching no. They're advisory. Cloudflare's "Block AI bots" rule enforces the same thing at the edge.

## Data & integrations

- All entries (journal, labs, DEXA, health metrics, workouts, vials, cycles, digests, invites) live in **D1**. `server/database/schema.sql` is the commented schema. The databases themselves are built and changed by the numbered wrangler migrations in `server/database/migrations`.
- Lab PDFs and progress photos are stored in **R2**, served through authenticated proxy routes; parsed marker data is written to D1 alongside a Claude-generated summary. Photo uploads get their GPS EXIF wiped in place before storage (`shared/utils/exifGps.ts` — pixels, orientation, and date tags untouched; `scripts/strip-photo-gps.mjs` retrofits the wipe onto already-stored photos), and non-owner sessions can only fetch files a live photo row references.
- **Whoop** OAuth sync (`server/api/whoop/*`, `server/tasks/whoop/sync.ts`) pulls recovery/sleep/strain/workout data into `health_metrics` and `workouts`.
  - Whoop also pushes each scored sleep, recovery and workout to `POST /api/whoop/webhook` within minutes (v2 webhooks, set in the Whoop developer dashboard).
  - The endpoint checks Whoop's HMAC signature, re-reads the named record and upserts it. Each delivery is logged as a `whoop:webhook` run.
  - The nightly sync stays as the reconciliation pass: a delivery can be missed, and strain has no webhook.
  - Record-to-row mapping is shared by both paths, in `shared/utils/whoopRecords.ts`.
- **Apple Health** data + workouts sync automatically via the [Health Auto Export](https://www.healthyapps.dev/) iOS app, which POSTs to the webhook at `server/api/journal/health-webhook.post.ts` (a one-time Apple Health XML import lives at `/tools/import`).
- Scheduled **digests** (`server/tasks/digest/daily.ts`, `weekly.ts`) have Claude summarize the period's vitals, doses, sleep, and workouts — anchored to protocol change-points detected from the dose log (`shared/utils/trends.ts`) — into a short recap stored in the `digests` table and surfaced on the home dashboard (`app/components/home/Digest.vue`, daily above weekly) and in the all-digests slide-over (`DigestPanel.vue`). Every figure the recap cites is computed first (`server/utils/digestFacts.ts`) and handed over as plain lines, including what the dashboard already shows beside it: the home page's readiness cue for the day (or each day of the week), the night's bedtime against the nights before, the watch's steps, a night that ran off its own baseline, and for a weekly the scorecard's rows from the same function and inputs as the table printed above the prose (`shared/utils/digestCues.ts`), so the two cannot disagree. That table (`shared/utils/weeklyScorecard.ts`) counts training sessions by kind — strength and cardio by named workout types, anything else as "other" — and, when a session carries Whoop's heart-rate zones, adds an HR zones row: minutes in zones 1–2, 3 and 4–5.
- The **AI lab summary** (`server/api/labs/generate-summary.post.ts`) compares each draw against prior draws with protocol context (current compounds + recent start/stop events + where the draw landed on each injectable's modeled exposure curve — `shared/utils/pk.ts`, so a near-peak vs near-trough draw isn't misread as a real change) and can be regenerated from the labs dashboard.
- The **`/ask` console** (`server/api/ai/ask.post.ts`) streams answers to freeform questions over a per-request fact sheet built by `server/utils/askContext.ts` — every lab draw, every DEXA scan with its regions and left-against-right lean figures, the retest clocks (the labs page's markers-due list, plus each later marker's date), the maintenance estimate and training phase in the trends page's own sentences, all-time compound history, precomputed trends, and recent daily detail. Owner-only and KV rate-limited, since every question is an Anthropic call.
- All three AI surfaces share standing protocol context: the intended dosing schedule (generated by `shared/utils/protocolProse.ts` from the same protocol tables the adherence panel scores against — logged compounds, standing meds that never hit the dose log, and as-needed compounds — read once per request by `server/utils/protocolLoader.ts`), dated one-off notes and the dated goal statement each draw is read against (both in `shared/utils/protocolEvents.ts`), the supplement stack rendered live from the same protocol tables (so edits on `/journal/protocol` reach the prompts without a deploy), and planned-cycle context from the `cycles` table — an upcoming cycle flags the need for a baseline draw, an active one tells the model which day/week the period falls on and to compare gating markers (HDL, ALT/AST, hematocrit, ferritin, estradiol) against the named baseline draw and hands it the passive vitals watch precomputed (flagged/watch/steady per metric, so it narrates deterministic numbers rather than re-deriving them), a not-yet-scheduled one (month/quarter precision) is described as intent rather than a schedule — no start date to count toward, plus whether the latest draw is fresh enough to serve as its baseline — and a recently ended one frames the recovery window. All of it as-of-date aware, since lab summaries can regenerate for historical draws.

### AI

Every model choice is one line in `AI_MODELS` (`server/utils/ai.ts`):

| Task | Model |
|---|---|
| `/ask` chat, daily and weekly digests | Claude Sonnet 5.5 (`claude-sonnet-5-5`) |
| Lab / DEXA / echo PDF extraction, stock-dump parsing, meal estimates | Claude Opus 5.5 (`claude-opus-5-5`) |
| Lab and DEXA summaries | Claude Fable 5.2 (`claude-fable-5-2`) |

All of it is server-side and owner-only (the demo reads canned digests and summaries from its seed). Each database-backed block of prompt context (the protocol and its stack, cycles, vaccines) has its own file in `server/utils/`.

## Architecture

- **`shared/`** is code both the app and the server use: domain math (cycles, trends, PK curves, stock runway, vaccines), the protocol rules and prose, request schemas, the access policy, and the `/api/health` rules. It imports nothing from Nuxt or h3, and its relative imports carry an explicit `.ts`, so `node --test` loads it directly under Node's type stripping. That's what the unit tests exercise.
- **Validation.** Request shapes are zod schemas in `shared/utils/schemas.ts`. Handlers read them through `readValidatedJson` / `validatedQuery` (`server/utils/validate.ts`), so a bad field is a 400 that names it rather than a 500 from a D1 bind.
- **Reads.** List endpoints go through `listRows` (`server/utils/db.ts`), which routes demo sessions to `DEMO_DB`. Responses carry an ETag (`server/utils/etag.ts`) and `Cache-Control: private, no-cache`, so the browser revalidates and gets an empty 304 when nothing changed. Date-keyed lists accept `?from=YYYY-MM-DD&to=YYYY-MM-DD`. On the client, every list comes from `useListResource` (`app/composables/useListResource.ts`), which shares one cached copy per key across pages and revalidates in the background on client-side navigation.
- **Writes and forms.** `useSaveAction` wraps each save or delete (pending flag, double-submit guard, success toast, and a failure toast that shows the server's message). `useDirtyGuard` warns before leaving a form with unsaved edits. The hub's one-tap writes go through an outbox (`useQuickLogOutbox`, localStorage): a soda, a pour or a meal that gets no answer from the server is queued and replayed on reconnect — taps by their own id, a meal as one write per day and slot, the newest.
- **Change history.** Owner writes to the tracked tables record the row as it was before (`server/utils/audit.ts`, the `audit_log` table), and `/tools/data` can put any of them back. Every delete endpoint answers with `undo`, the ids of the entries it wrote in the order they go back, and the toast's Undo button restores them through the same call (`app/composables/useUndoToast.ts`; `tests/undo.test.mjs` fails on a delete that does neither). That stands in for a `deleted_at` column on every table. Demo-sandbox writes and automated ones (webhook, Whoop sync, digests) aren't recorded.
- **Theme layers.** The theme is the base layer's (`@klonowski/base`, installed from GitHub at a release tag; `nuxt.config.ts` extends it): colors and the type ramp are `@theme` tokens in its `theme.css`, component-wide looks (floating-panel chrome, field wells, form labels, tables) are set once in its `app.config.ts`, and the header, status line and footer are its `SuiteHeader`, `SuiteStatusLine` and `SuiteFooter`. This repository adds only what is its own: four series colors and the chart, weekday-chip and prose styles in `app/assets/css/main.css`, and the chart override in `app/app.config.ts`. Charts and inline styles, which need a color as a value, name the tokens as `var()` strings in `app/utils/chartTheme.ts`, and `tests/theme.test.mjs` fails if one names a token neither stylesheet declares. A change to the shared look is made in the base repository, released there, and picked up here by bumping the tag in `package.json`.
- **Database.** Numbered migrations in `server/database/migrations` build and change both databases, and each database records what it has applied in `d1_migrations`. `server/database/schema.sql` is the commented snapshot for reading; `tests/migrations.test.mjs` replays every migration in SQLite and fails if the result differs from it.
- **One Vue version.** `pnpm-workspace.yaml` pins `vue` and every `@vue/*` package to a single catalog line. Mixed Vue patch releases once broke every page with a link during production SSR.

## Scheduled tasks

Cloudflare fires the crons in `wrangler.jsonc` `triggers.crons`, and `server/schedule.ts` maps each to its Nitro tasks (`server/tasks/`). `tests/schedule.test.mjs` holds the two lists equal. Times are UTC; Chicago is 5 hours behind in summer, 6 in winter.

| Cron | Task | What it does |
|---|---|---|
| `0 9 * * *` | `demo:reset` | Wipes the demo sandbox and reseeds it from R2, dates re-anchored to yesterday |
| `0 11 * * *` | `whoop:sync` | Pulls recovery, sleep, strain, and workouts from Whoop |
| `0 14 * * *` | `digest:daily` | Writes yesterday's recap |
| `0 15 * * SUN` | `digest:weekly` | Writes the recap of the Sunday–Saturday week just ended |
| `0 8 * * SUN` | `db:backup` | Snapshots the main database to R2 as gzipped JSON, keeping 12 weeks |
| `0 8 * * SUN` | `audit:purge` | Removes the files of photos deleted 30+ days ago, and change-history entries older than a year |

Days of the week are always written as names. Cloudflare numbers them 1 = Sunday … 7 = Saturday, so a digit means something different than it does in most crons, and a `0` fails the deploy. A cron's tasks run concurrently.

### Monitoring and backups

- Every task runs through `runLoggedTask` (`server/utils/taskRuns.ts`). It records each run in the `task_runs` table and then lets a failure through, so the cron invocation fails in Cloudflare's log too.
- `GET /api/health` returns `{ ok }` with 200 or 503, for an uptime monitor to watch. It fails when a task is overdue against its window (`TASK_STALE_AFTER_HOURS` in `server/schedule.ts`) or when a task's latest run failed. The Apple Health / Whoop **feed checks are personal** (their staleness says when the owner last weighed in or wore the strap), so they only count — and the per-check detail only appears — for the signed-in owner or a monitor calling with `?token=<HEALTH_TOKEN>`. Point the uptime monitor at the token URL, or it will watch the tasks but not the feeds. Nothing in the Worker sends an alert on its own: the monitor's alert on a 503 is the only outside notice a failed or overdue task gets (the owner also sees it as the footer glyph), so one should be watching, polling every few minutes — well inside the route's 30-a-minute limit.
- The weekly backup lands in the labs bucket under `backups/d1/`, which the PDF proxy refuses to serve. To restore one, or an export from `/tools/data`, turn it back into SQL with `scripts/restore-backup.mjs`; its header has the steps, and its `--drill` flag rehearses the SQL against a scratch copy of the schema (foreign keys enforced, row counts checked) before anything real is touched. The generated SQL deletes children before parents and inserts parents before children, keeps every statement under D1's 100 KB cap, and **merges `invites` instead of replacing them** — restoring an old backup never resurrects a revoked share link or hands a spent one its uses back. Rehearse on `--local` first. D1 Time Travel separately covers any point in the last 30 days.

## Configuration

Every secret the Worker reads is listed, with notes, in `.env.example`. Copy it to `.env` for local development; in production set each with `npx wrangler secret put <NAME>`.

| Variable | Used for |
|---|---|
| `LABS_SECRET` | HMAC key for the session and upload-PIN cookies. Rotating it signs everyone out |
| `LABS_PASSWORD` | Owner sign-in at `/labs/login` |
| `LABS_UPLOAD_PIN` | Second factor for lab uploads, JSON saves, and summary regeneration |
| `WEBHOOK_TOKEN` | Bearer token Health Auto Export sends to the Apple Health webhook (its own secret; the webhook refuses everything while it's unset) |
| `ANTHROPIC_API_KEY` | Every AI call |
| `WHOOP_CLIENT_ID`, `WHOOP_CLIENT_SECRET` | Whoop OAuth app credentials, for connecting and the nightly sync. The secret also verifies webhook signatures |
| `HEALTH_TOKEN` | Optional. `Authorization: Bearer …` on `/api/health` (or `?token=…`, for a monitor that takes only a URL — a URL ends up in request logs) gives the uptime monitor the full report, personal feed checks included — anonymous callers get task checks only |
| `CALENDAR_TOKEN` | Optional. The credential for the calendar feed, `/calendar.ics?token=…` (`shared/utils/calendarFeed.ts`): planned draws with an evening-before alarm and their prep days, cycle checkpoint windows, the isotretinoin course's dated rungs, booster due dates, the CBC six weeks after a phlebotomy, marker-goal deadlines and the first day a goal's marker reads cleanly again, and the next DEXA scan on the interval set on `/labs/dexa` — all-day events with generic titles. The subscribe link is on `/tools/sharing`; the route 404s while the token is unset |
| `QUICK_TOKEN` | Optional. The credential for the quick-log endpoint, `POST /api/quick/{water\|soda\|meal\|dose}` with `Authorization: Bearer …` — for an iOS Shortcut, an NFC tag or the Action Button (`shared/utils/quickLog.ts`). No body is needed: water pours the profile's cup, soda repeats the last soda; a meal (`{"text": "protein shake"}`) must already have label figures; a dose logs everything the schedule has due by now, or one dose of a named compound (`{"compound": "Isotretinoin"}` — a tag on the bottle; the same tag read twice within five minutes adds nothing). The answer's `message` is one line for the Shortcut to show. `GET /api/quick/status` with the same token reads the day in one line — "Due: T 75 mg, HGH 2.5 IU · water 36/100 oz · protein 60/150 g · draw in 3 days" — for a time-of-day automation to show as a notification (`due` is empty when nothing is due now, so the Shortcut can stay quiet; `shared/utils/quickStatus.ts`). The routes 404 while the token is unset |

Bindings (the D1 databases, R2 buckets, KV namespace and rate limiters) are declared in `wrangler.jsonc`; `pnpm types` regenerates their TypeScript types in `worker-configuration.d.ts`.

## Dev

Requires Node 22.22.3+ or 24.15+ (`engines` in `package.json`; Nuxt 4.6's floor, and the tests and scripts rely on Node's built-in TypeScript type stripping) and pnpm 11.

```bash
pnpm install
pnpm dev              # HTTPS dev server on port 3000
pnpm check            # types, lint, typecheck, tests (what pnpm run deploy runs first)
pnpm test             # unit tests (node --test over tests/*.test.mjs, no framework)
pnpm test:watch       # the same, rerunning on change
pnpm types            # regenerate worker-configuration.d.ts after editing wrangler.jsonc
pnpm db:new <name>    # new numbered migration in server/database/migrations
pnpm db:migrate       # apply pending migrations to both local DBs (main + demo)
pnpm db:status        # applied/pending per local DB (db:status:remote for the real ones)
pnpm sync:local       # mirror prod -> local: D1 dump/import + R2 objects (stop the dev server first)
pnpm sync:local:r2    # top up local R2 objects only (PDFs/photos referenced by local D1)
pnpm demo:generate    # regenerate the synthetic demo persona (scripts/demo/demo-seed.json)
pnpm demo:seed:local  # wipe + reseed the local demo sandbox DB and R2 objects
pnpm demo:seed:remote # same against the production DEMO_DB + buckets
```

The dev server runs over HTTPS so secure cookies work locally. Its host and certificate paths are `devServer` in `nuxt.config.ts`; point them at your own locally trusted certificate (e.g. from mkcert) in `certs/`, which is gitignored. D1, R2, and KV are emulated locally under `.wrangler/state`.

`pnpm sync:local` clears all local D1 state, the demo DB included. Afterwards run `pnpm db:migrate`, which rebuilds the empty demo DB and applies anything newer than prod, then `pnpm demo:seed:local`. Whoop's sign-in tokens are deliberately dropped from the local copy: the refresh token is single-use, so a local dev refresh would consume prod's and kill the live connection.

## Deploy

```bash
pnpm run deploy   # pnpm check, then nuxt build, then wrangler deploy
pnpm preview      # build, then run the built Worker in Wrangler's local emulator
```

(`run` matters: bare `pnpm deploy` invokes pnpm's own workspace-deploy command, not this script.)

The build generates the real deploy config. Nitro writes `.output/server/wrangler.json`, which is `wrangler.jsonc` with the Worker entry point and static assets pointed at the build output, plus a `.wrangler/deploy/config.json` that redirects `wrangler deploy` to it. That's why the deploy log warns that `main` and `assets` are overridden. Edit `wrangler.jsonc`, never the generated file.

Schema changes are numbered migrations (`pnpm db:new <name>`), mirrored into `server/database/schema.sql` in the same change. Apply them to both remote databases **before** deploying code that needs them:

```bash
pnpm db:migrate:remote   # main + demo; each asks for confirmation
```

The one-off files applied by hand before the migrations ledger existed are in `server/database/archive`.

CI (`.github/workflows/ci.yml`) runs lint, typecheck, the tests, and a production build on every push, on Node 22 and 24. It doesn't deploy.
