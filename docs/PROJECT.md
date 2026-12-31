# Costa Rica Private Transfers — Master Project Specification

> **Renamed 2026-11-09 (Jorge):** the brand is **Costa Rica Private Transfers** (domain `costaricaprivatetransfers.com`), formerly PuraVidaWay. Internal names keep the old one: the GitHub repo and Vercel project (`puravidaway-app`), the Google Cloud project, browser storage keys and log tags. Booking references are `CRPT-…` (older ones `PVW-…`). The changelog keeps the old name where it was written.


> **This is the single source of truth for Costa Rica Private Transfers.** It merges and replaces
> `Architecture.md`, `Database-Schema.md`, `Route-Pricing.md` and the Gemini-drafted
> master spec (October 2026). If code and this document disagree, fix one of them in
> the same pull request and log it in a changelog note (`docs/changelog/`).

| | |
| :--- | :--- |
| **Owner & founder** | Jorge Li — Costa Rica Travel Planner (Flores, Heredia, Costa Rica) |
| **Repository** | `georgedubious-collab/puravidaway-app` (connected to Vercel; `main` deploys to production) |
| **Vercel project** | `puravidaway-app` — team "Jorge Li's projects" |
| **Production URL** | https://www.costaricaprivatetransfers.com (connected in Vercel since 2026-11-09; the bare domain and costaricatoursandtransfers.com redirect to it; `puravidaway-app.vercel.app` still works). Search engines stay blocked until `NEXT_PUBLIC_SITE_INDEXABLE=true` |
| **Spec last reviewed** | 2026-11-08 |

---

## 1. What Costa Rica Private Transfers is

An all-in-one Costa Rica travel platform that combines three
revenue engines in one booking flow and one cart:

1. **Daytrip-style sightseeing transfers.** Private point-to-point transfers where travelers add
   curated 45–120 minute stops (wildlife, volcano, waterfall) along the corridor while the
   driver stays with the luggage in the locked vehicle.
2. **Fixed prices, drivers compete behind the scenes.** Travellers always book at a **fixed
   price per vehicle** (Jorge, 2026-11-11: the "Driver offers" / "name your price" option was
   removed). Verified local drivers tap "Lo quiero" on the job board to take a job at its listed
   payout (no bidding since 2026-12-19) and our team picks the driver (§6.3).
3. **1-day private eco-tours** with an optional **Smart En-Route Transfer (+$65)** that turns a
   day tour into a city-to-city hotel transfer.

**Scope (Jorge, 2026-11-11): private transfers and 1-day tours only.** Multi-day trips
("expeditions") were retired: no longer shown, priced or bookable on the website or in the apps.
The `expeditions` / `lodging_tiers` tables and any earlier booking stay as a record (migration
0043 switches the rows off and makes them admin-only). Customer-facing text never points to
another project or brand for multi-day travel (§10).

Target market: travelers from the US, Canada and Europe. Sales are high-touch, with WhatsApp as
the primary conversation channel.

**Competitive benchmark (standing rule):** Costa Rica Private Transfers competes with **Daytrip**, **GetTransfer**
and **Welcome Pickups**. Every pricing, product and UX decision is checked against them — see
`docs/COMPETITORS.md` for the analysis and the per-PR checklist.

---

## 2. Tech stack (decided 2026-10-13)

| Layer | Choice |
| :--- | :--- |
| Framework | **Next.js (App Router) + React + TypeScript (strict)** |
| Styling | Tailwind CSS; lucide-react icons; Plus Jakarta Sans |
| Hosting / CI | Vercel, deployed from GitHub. Every PR gets a preview URL; merging to `main` deploys production |
| Database / Auth / Files | Supabase — PostgreSQL, Auth (roles: `client`, `driver`, `admin`), Storage, Realtime |
| Payments | Stripe (card charged in full at booking since 2026-12-19, before that held and charged once the driver was assigned; Stripe Checkout, server-side only). Replaced Green Pay (Jorge, 2026-11-20) |
| Maps | Live-trip map on the web (`/admin/live`, the trip page): Google Maps JavaScript in our own skin, light by day and dark from 6 PM to 5:30 AM Costa Rica time (Jorge, 2026-12-18; `src/components/LiveMap.tsx`, `src/lib/liveMap.ts`; browser key `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY`), falling back to the OpenStreetMap embed without a working key. Traveller app: `react-native-maps` (Apple Maps on iPhone; Google Maps on Android once a key is set, else the app's own drawn map) |
| CRM | HubSpot (lead pipeline sync, Phase 4) |
| Messaging | WhatsApp deep links now; WhatsApp Business API in Phase 4 |
| Mobile (Phase 5) | **Expo (React Native + TypeScript)** (decided 2026-10-14). Two apps: driver app first, then client app, sharing the pricing code with the website. Full plan in §11 |

---

## 3. Current state of the code (2026-11-09)

- **Next.js 16 (App Router) + TypeScript strict + Tailwind 4**, in `src/`.
- `src/lib/catalog.ts` — the §5 catalog as typed data (prices in integer cents). Since Phase 2b this is the
  **built-in fallback**: the live catalog comes from Supabase via `getCatalog()`
  (`src/lib/catalogSource.ts`) and is edited at `/admin/pricing`.
- `src/lib/pricing.ts` — the §6 pricing engine (season multipliers in basis points, cents math).
- `src/lib/cart.ts` — Trip Cart model, payment options (online in full / cash to the driver +
  cash booking fee, `cartTotals()`), WhatsApp deep-link builder.
- `src/components/` — storefront UI: `site/SiteHeader`, `site/SiteFooter`, `TransfersView`, `DayToursView`,
  `CartDrawer`, `Toast`, `Storefront` (state + localStorage cart).
- Legal pages (2026-11-08; Jorge launched them with this text on 2026-12-31, so the pages no longer
  show a "Draft, pending legal review" notice; a Costa Rican lawyer's review is still to come): `/terms`,
  `/privacy`, `/cancellation`, sharing `src/components/legal/LegalPage.tsx`. The operator named on
  Terms and Privacy is **Costa Rica Private Transfers LLC** (Wyoming, with its registered address;
  `LEGAL_ENTITY` / `LEGAL_ENTITY_ES`, 2026-12-08), never the owner. Governing law in the Terms is
  Wyoming, United States (Jorge, 2026-12-08: "american law"), keeping mandatory consumer rights of
  the traveller's country and of Costa Rica; part of the pending lawyer review. The site footer links to all three; the trip request form says sending it accepts them.
  The Privacy Policy has its own "last updated" date (the `updated` prop) since its cookie and
  measurement paragraphs were added on 2026-11-11; those are part of the same pending review.
- `legacy/index.html` — the original static prototype, kept as the **design reference**.
- Logins: `/login` (email + 6-digit code; Spanish or English with its own ES | EN switch: the saved
  `team_lang` choice, else Spanish on the way to `/driver` or `/admin` and English otherwise,
  `loginLang()` in `src/lib/teamLang.ts`), `src/proxy.ts` (session refresh on account pages),
  `src/lib/auth.ts` (`requireRole`). `/admin` (dashboard) and `/admin/users` (roles; "Add a team member" invites a new admin
  and creates the account, §4.2) are live once Supabase is connected.
  **After sign-in with no page asked for** (plain `/login`, or the email link's default),
  `/auth/landing` sends the team to `/admin`, drivers and people who started a driver application to
  `/driver`, and everyone else, travellers, to **`/account`** ("Your trips": the trips sent with
  their email, each linking to its private trip page; `landingPath()` in `src/lib/safeNext.ts`).
  A traveller never lands on the driver application (Jorge, 2026-12-31); it is reached only from
  the "Drive with us" links (`/login?next=/driver`).
- **Phone fields (2026-12-31):** a country code picker next to the number (`src/components/PhoneField.tsx`,
  rules in `src/lib/phone.ts`, no library): Costa Rica +506 first, then US/Canada, Mexico, UK,
  Germany, France, Spain, Netherlands, Italy, Switzerland, Colombia, Argentina, Brazil, Panama,
  Nicaragua, Israel, Australia and "Other"; a number typed with "+" is kept as typed. Travellers:
  the mobile number in the booking form is **optional** and so is the code (email is required and
  is their contact; Jorge: "email or phone is fine"). Drivers ("Drive with us" and the driver
  portal): +506 preselected and the number is saved in international form (+506 8888 8888); a
  number without a code is refused there. The "Drive with us" form keeps the answers after an error.
- **Team emails are in Spanish (Jorge, 2026-12-31):** every email to `ADMIN_NOTIFY_EMAIL` (new
  requests, chat messages, contact form, driver requests and offers, trips completed, late or
  silent drivers, card payment problems, …) has a Spanish subject and body, like the team's phone
  alerts; booking refs, names, amounts and what travellers or drivers wrote stay as they are.
  Checked by `npm run test:alerts`.
- **Sign-in codes are sent only by our server (2026-11-12, after bot sign-ups):** the website
  (`POST /api/auth/send-code`) and both apps (`POST /api/v1/auth/send-code`, same handler,
  `src/lib/authCodeServer.ts`, rules in `src/lib/authCode.ts`) never call Supabase's
  `signInWithOtp` themselves. The server checks the email, a quiet Cloudflare Turnstile check on
  the website (only when `TURNSTILE_SECRET_KEY` / `NEXT_PUBLIC_TURNSTILE_SITE_KEY` are set; the
  script loads only on `/login`), rate limits (3 codes per email an hour, 6 a day, 10 requests
  per network an hour; table `auth_code_requests`, migration 0050), then the reason (`purpose`):
  `booking` (traveller app sending a trip request) and `driver` (driver app, or `/login?next=/driver`
  for a new driver applying on the website) may create the account; `trips` ("Already booked?")
  only if a trip was booked with that email; `login` (website `/login`) existing accounts only.
  Existing accounts always get a code. For `trips` and `login` the reply never says whether the
  email has trips or an account ("If this email has…, we've sent…"). Accounts are created with the
  admin API (service role, server only) and marked confirmed so Supabase emails the code with
  public sign-ups **off** (Supabase → Authentication → Sign In / Providers → "Allow new users to
  sign up" off; `docs/SETUP-SUPABASE.md` §4b). The code itself still proves the inbox is theirs.
  Migration 0051 deleted the junk accounts made on 10–12 Nov 2026 (13 on the live database).
- **App-store reviewer sign-in (2026-12-30):** Google Play and App Store reviewers can't read our
  emails, so ONE address (review@costaricaprivatetransfers.com, used in both apps) signs in with a
  password instead of the code. Server: when the email equals `REVIEW_EMAIL` (server-only, Vercel
  Production), `/api/v1/auth/send-code` and `/api/auth/send-code` give the normal "code sent" reply
  without sending an email, creating an account, the Turnstile check or the rate limits
  (`handleCodeRequest`, `src/lib/authCode.ts`). Apps: when the email equals `EXPO_PUBLIC_REVIEW_EMAIL`
  (EAS environment variable, production, both projects; read at build and update time,
  `apps/*/src/reviewLogin.ts`), the code box becomes a password box and the app calls Supabase's
  `signInWithPassword`. Either variable unset or empty = no reviewer path, and every other email
  works exactly as before. The account itself is a TEST approved driver with the TEST car and
  access to the TEST trips; its password is set by Jorge in Supabase (Authentication → Users) and
  given only to the stores' review forms, never stored in the repo, the apps or a chat.
- `supabase/migrations/` — database schema, row-level security and catalog seed (Phase 2b);
  `supabase/tests/rls.test.mjs` checks the security rules (`npm run test:db`). Setup steps for
  Jorge: `docs/SETUP-SUPABASE.md`.
- Built and connected to Supabase: logins, `/admin` (dashboard, users, pricing, drivers,
  bookings), `/driver` portal (KYC vault, vehicles, assigned trips with "Open in Waze" / "Google Maps"
  buttons for the pickup and drop-off, `src/lib/navigation.ts`; Drake Bay ends go to the Sierpe dock), trip requests saved online,
  private trip page `/trip/<code>`, tri-party trip chat with Resend email notifications.
- Not yet built: live card payments (Stripe is built in test mode, §6.4; live needs the LLC), GPS fleet map, `/account` for signed-in travellers
  (travellers use their private trip page instead), an in-page map (the summary links to the
  route on Google Maps instead), automatic airport / dock / 4x4 / ferry handling for typed places
  (pricing build step 4).
- Pickup / drop-off search (2026-11-09, pricing build step 3): type a town, airport, hotel, dock,
  restaurant or address (Google Places, Costa Rica only); typed places are priced from Google
  Routes road km + driving time (`src/lib/googleMaps.ts`, server-only, cached 30 days) and linked to
  their nearest town for the area factor, stops and suggestions (`src/lib/places.ts`). Rides
  between two of our towns still use the built-in tables at no cost. Drake Bay places (within
  15 km) are reached by road to the Sierpe dock + the boat.
  The nearest town (`*_coords.town`) is only for pricing and matching, never a label: a typed
  place is also saved with its real town (`*_coords.locality`, from Google's address components
  in the same Essentials lookup, else read from the address; `src/lib/placeLabel.ts`). The
  drivers' job board (website and app, `driver_jobs().origin_locality / destination_locality`),
  the new-job push and email, the dispatch calendar and the money report show that town, so a
  Puntarenas → Santa Elena ride reads "Puntarenas → Monteverde", not "Monteverde → Monteverde"
  (2026-11-14, migration 0059, which also filled it in for older bookings). Only the town is
  shown before a driver is assigned, never the address.
- Env: `GOOGLE_MAPS_API_KEY` (server-only, Places API (New) + Routes API; without it only our
  towns are offered). `NEXT_PUBLIC_WHATSAPP_NUMBER` (see `.env.example`) **must be set in Vercel before
  launch**; until then WhatsApp buttons open a placeholder number and the build logs a warning.
- Route landing pages (`/transfers/[slug]`, Spanish `/es/traslados/[slug]`, same slug; **42 pages
  since 2026-11-12**, 21 pairs of towns in both directions): SJO ↔ Manuel Antonio, La Fortuna,
  Monteverde, Tamarindo, Puerto Viejo, Sierpe, Drake Bay and Puerto Jiménez (added 2026-11-12); LIR ↔ Tamarindo, La Fortuna,
  Monteverde and Manuel Antonio; La Fortuna ↔ Monteverde, Manuel Antonio, Tamarindo and Puerto
  Viejo; Monteverde ↔ Manuel Antonio and Tamarindo; Manuel Antonio ↔ Sierpe, Drake Bay and
  Tamarindo. The nine slugs that existed before keep working. Index of all routes, grouped by
  pickup town: `/transfers` and `/es/traslados`.
  Content is data in `src/lib/routes/` (English and Spanish side by side): `hubs.ts` has one block
  per town (names, pickup and arrival FAQ), `corridorsAirports.ts` and `corridorsTowns.ts` one
  block per pair (the road, bus / shuttle / flight / rental car, three FAQs, and a lead and one FAQ
  for each direction); `src/lib/routePages.ts` turns every pair into two pages. **To add a route,
  add one pair there**: title, slug, the dated direct answer, the price table, stops, links, the
  index, sitemap, footer and `llms.txt` follow. Numbers are never typed: drive time
  (`ROUTE_MINUTES`), distance (`ROUTE_KM`, the same km the price formula uses) and prices come
  from the catalog through the guide tokens (`{time:A>B}`, `{km:A>B}`, `{price:A>B}`…). A missing
  drive time, distance or a mistyped token fails the build, and `npm run test:routes` checks every
  page (price source, both languages, 5–8 FAQs, no intro or FAQ set shared by two pages, no stop
  named that the trip builder doesn't offer on that ride). Each page: dated direct answer, facts,
  a price table by vehicle class ("or similar" models, travellers, luggage; a Drake Bay page shows
  only the class that includes the boat, like the guides), the road, the stops the builder offers
  on that ride, other ways to get there (no timetables, fares or terminals; no boat times), 7 FAQs
  with FAQ data, links to the way back, the guides, other rides from and to the same towns and the
  day tours of the region. Structured data: WebPage + Service with an AggregateOffer (lowest and
  highest class price in USD from the live catalog; no ratings, no availability), FAQPage,
  BreadcrumbList. Both languages render `src/components/site/pages/RouteLandingPage.tsx`.
- Search engines (2026-11-08): **the whole site is `noindex` and `robots.txt` blocks all
  crawlers until `NEXT_PUBLIC_SITE_INDEXABLE=true` is set** (Vercel, Production only). Then
  `robots.txt` blocks only `/admin`, `/driver`, `/trip`, `/login`, `/auth`, `/api`, explicitly
  welcomes search and AI crawlers (Googlebot, Bingbot, GPTBot, OAI-SearchBot, PerplexityBot,
  ClaudeBot, Claude-SearchBot, Google-Extended) on everything else, and points to
  `sitemap.xml` (home, route pages, destination and airport guides, travel guides, day tour pages, info pages and legal pages, each in English and Spanish
  with hreflang).
  `NEXT_PUBLIC_SITE_URL` (default `https://www.costaricaprivatetransfers.com`) sets canonical and
  link-preview URLs; the preview image is `src/app/opengraph-image.tsx`. Custom 404 and error
  pages (`not-found.tsx`, `error.tsx`, `global-error.tsx`); a wrong address under `/es` gets the
  Spanish 404 (`src/app/es/not-found.tsx`, reached through the catch-all `src/app/es/[...notFound]`). Vercel Web Analytics
  (`@vercel/analytics`) is in the root layout and must be enabled in the Vercel dashboard.
- **Marketing measurement, cookie banner in Europe only (2026-11-11, `docs/SEO.md` §7).** Off unless
  its id is set in Vercel (Production only): `NEXT_PUBLIC_GA_ID` (Google Analytics 4),
  optional `NEXT_PUBLIC_CLARITY_ID`, and for later ads `NEXT_PUBLIC_GOOGLE_ADS_ID` and
  `NEXT_PUBLIC_META_PIXEL_ID`; `NEXT_PUBLIC_GSC_VERIFICATION` and
  `NEXT_PUBLIC_BING_VERIFICATION` add the Search Console / Bing ownership tags to every page.
  Ids are format-checked in `src/lib/analyticsConfig.ts`; a malformed one is ignored. With at
  least one tool set, the root layout mounts `src/components/site/ConsentManager.tsx`.
  **Region rule (Jorge, 2026-11-11):** the banner is shown only to visitors in the EEA (EU-27 +
  Iceland, Liechtenstein, Norway), the UK and Switzerland, plus EU areas with their own country
  code and Gibraltar / Jersey / Guernsey / Isle of Man (list in `src/lib/consentRegion.ts`,
  `npm run test:consent-region`); everyone else gets the tools on by default with no banner and
  can switch them off with "Cookie settings". `src/proxy.ts` reads Vercel's
  `x-vercel-ip-country` header and sets the first-party cookie `crpt-region` = `consent` or
  `open` (30 days, SameSite=Lax, Secure on Vercel, path `/`, only when missing or different,
  only when a tool is switched on), so the pages stay prerendered; a missing or unknown
  country counts as `consent`. A stored choice always wins in every region (outside Europe it
  does not expire). Where shown, the banner: English / Spanish by page, "Accept" and "Reject"
  alike, "Choose" for Analytics and Advertising separately, nothing pre-ticked; the choice kept
  in the browser's local storage (`crpt-consent-v1`) for six months, and a "Cookie settings"
  link in the footer (for every visitor) to change or withdraw it. Google Consent Mode v2 in
  its basic form: in Europe no third-party script is loaded until the visitor accepts;
  elsewhere the tag loads at once with analytics granted; switching off stops the tools and
  deletes their first-party cookies. Never a banner or a script on the private paths (`PRIVATE_PATHS` in
  `src/lib/site.ts`, plus `/account` and `/chat`); arriving on one with tools running reloads
  the page clean, and trip links are never sent, not even as the referrer. Events go through
  one browser-only helper, `src/lib/analytics.ts` (`page_view`, `view_item`, `select_item`,
  `add_to_cart`, `begin_checkout`, `generate_lead`, `click`); every call does nothing without
  consent or an id, and carries only town codes, vehicle class ids, prices and page addresses
  without their query string. No `purchase` event yet: the website takes no payment and the
  test checkout is app-only and server-side. Server code must not import `analytics.ts`
  (`client-only`). The Privacy Policy's cookie paragraphs
  (`src/components/legal/MeasurementText.tsx`, both languages) appear only for the tools that
  are switched on, so with nothing set the page still says no tracking cookies are used. The
  site sets no Content-Security-Policy header, so none was changed.
- Rendered per request (`connection()` in `page.tsx`): full HTML for search engines; "today" is
  computed server-side in `America/Costa_Rica`.
- Ride builder (2026-11-08): pickup time picker (Costa Rica time, **any hour of the day** in 15 min
  on the website and every half hour in the app since 2026-11-11, it was 04:00–22:00; default
  9:00; night hours are marked "+20%" and cost the night premium, §6.6) saved in
  `bookings.scheduled_at` (UTC−6); day tours default to 7:00 until confirmed. Dates and times are shown in Costa Rica time everywhere
  (`formatScheduledAt()` in `src/lib/dates.ts`). Vehicle and stop cards show season-adjusted
  prices for the chosen date.
- Competitor gaps (2026-11-08): per car + "from $X per person (N travellers)" on vehicle cards and
  route pages; "Every ride includes" list (`RIDE_PROMISES`, `src/lib/trust.ts`); stop cards show
  the entrance: free stop / included / paid at the gate (`entrance`, migration 0014); after a ride is added, an inline
  suggestion of 1–2 day tours in the drop-off region; the ride builder's choices are
  kept in the address so rides can be shared (`src/lib/shareLink.ts`).
- Seasons: peak = Dec 20–Jan 5 + Semana Santa (Palm Sunday → Easter); high = Dec–Apr; else green.
  Live from the `seasons` / `season_ranges` tables (edited at `/admin/pricing`); the same rule is
  the built-in fallback in code. **Since 2026-12-30 (Jorge) no season costs more: every
  multiplier is 1.00** (high was 1.15, peak 1.25). The seasons and dates stay, so a multiplier can
  be set again; while they are all the same, the website and the app show one price and name no
  season (`seasonsVary()` in `src/lib/catalogModel.ts`).
- **Languages (Jorge, 2026-11-09):** the team pages (`/admin`, the CRM) and the driver web portal
  (`/driver`) are **Spanish by default with an English option**: an "ES | EN" switch in their
  headers stores the choice in the `team_lang` cookie for a year (`src/lib/teamLang.ts`,
  `getTeamLang()` in `src/lib/teamLangServer.ts`). Server-action messages on those pages follow it;
  `/api/v1` calls from the apps get English unless they send an `x-team-lang: es|en` header.
  The **driver app** is Spanish by default with English in Profile, and the **customer app** is
  English with a Costa Rica flag toggle for Spanish (branches `feat/driver-app-spanish` and
  `feat/client-app-spanish`).
  **Travellers hear from us in the language they booked in (2026-11-10):** every trip request
  stores its language in `trips.language` (`en` | `es`, migration 0033): `es` when it is sent from
  `/es` or from the customer app while it is in Spanish, `en` otherwise (also for older app builds
  that don't send it). Everything addressed to the traveller follows it: the emails (request
  received, ride confirmed with driver, driver on the way, rating request and its reminder, new chat
  message), the push notifications to the customer app, and the private trip page `/trip/<code>`
  (status, payment line, driver and car card, live position, rating form, chat labels and errors,
  dates as "22 de noviembre de 2026 · 9:00 a. m."; a flag button switches the page for that visit
  with `?lang=en|es`). All of these texts live in one file, `src/lib/travellerMessages.ts`, English
  and Spanish side by side; `node scripts/preview-traveller-messages.mjs` prints them all for
  proofreading. Emails to the team and to drivers are unchanged, plus one line "Client language:
  Spanish" when it applies (in a driver's email the line is in the driver's own language:
  "Idioma del cliente: español." in Spanish, 2026-12-31); the admin booking page shows the traveller's language and opens
  WhatsApp with a Spanish greeting. English wording is exactly as before.
  **Public website in Spanish (2026-11-10):** every public page exists in English and Spanish.
  Spanish lives under `/es`: the booking storefront at `/es` (same `Storefront`, same trip-request
  server action, `?tab=` and shared ride links work there too), route pages at
  `/es/traslados/<slug>`, info pages with Spanish slugs, and legal pages at `/es/terminos`,
  `/es/privacidad`, `/es/cancelacion` (faithful translations that say the English version
  prevails; same lawyer review pending). `src/lib/publicLang.ts` (`ES_PATHS` + the route-page
  prefix) is the one place read by the language switch, hreflang links and the sitemap. The
  storefront gets its language from `PublicLangProvider` / `useT()`
  (`src/components/PublicLangContext.tsx`); texts are written side by side as `t("English",
  "Español")`. Catalog names from the database (vehicles, stops, tours,
  seasons) plus towns, regions and entrance labels are translated in code by item id in
  `src/lib/catalogEs.ts` (`localizeCatalog()`): only the seeded items, and only while their
  database text is still the original English, so anything added or reworded in `/admin/pricing`
  shows as typed in both languages (Spanish fields in the admin editor are a later PR). Messages
  the server sends back (trip request, place search) are translated for display in
  `src/lib/serverMessagesEs.ts`. Spanish copy is neutral Latin American Spanish with "usted" and
  "conductor".
- **Logo (2026-11-10):** the "CR route" mark (the letters C and R drawn as one road with two gold
  dots; emerald `#047857` + gold `#F5B301` on light backgrounds, white + `#FBBF24` on dark) with
  the wordmark "COSTA RICA" over "Private Transfers". One component, `src/components/brand/Logo.tsx`,
  is used by the site header and footer, the trip page, login, the admin and driver headers and the
  error / 404 screens. The same drawing is in `src/app/icon.svg`, `apple-icon.png` and `favicon.ico`
  (white mark on an emerald rounded square), in the link-preview image (`src/app/opengraph-image.tsx`)
  and in `public/brand/`: `logo-email.png` (email header, loaded from `NEXT_PUBLIC_SITE_URL` because
  mail apps don't show SVG), `logo-mark-1024.png` (profile picture for Facebook / Instagram /
  TikTok), `logo-lockup-white-1600x500.png` and `logo-lockup-green-1600x500.png` (covers), and
  `logo-mark.svg`. Change them together.
- **Photos (2026-11-10):** every picture goes through the registry `src/lib/photos.ts` (file, alt
  text in English and Spanish, focal point, credit) and the `Photo` component
  (`src/components/site/Photo.tsx`, `next/image`, AVIF / WebP). Files are in `public/photos/`,
  metadata-free. An entry without a file shows a drawn placeholder (Arenal Volcano, Corcovado,
  Poás, the 4x4 + boat combo) until a real photo is added with one registry line. The
  rules (own photos preferred and never shared with any other business, a photo shows what its
  caption says, no people / plates / metadata) and the list of published photos are in
  `docs/PHOTOS.md`. **Temporary stock photos (Jorge, 2026-11-11):** where we have no photo yet
  (Monteverde, Drake Bay, the five vehicle classes) the site and the customer app use free
  Pexels photos, each recorded with its source page so it can be replaced by an own photo;
  vehicle photos are examples of the body type ("Photos show example vehicles"), never presented
  as our cars. The customer app bundles the same pictures (`apps/client/src/images.ts`,
  `apps/client/assets/photos/`, about 1.5 MB).
- **Destination and airport guides (2026-11-11, docs/SEO.md §4 step 2):** `/destinations` (index)
  and `/destinations/<slug>` for La Fortuna / Arenal, Manuel Antonio, Monteverde, Tamarindo /
  Guanacaste, Puerto Viejo and Drake Bay & Sierpe; `/airports` (index) and `/airports/sjo`,
  `/airports/lir`. Spanish: `/es/destinos`, `/es/destinos/<slug>`, `/es/aeropuertos`,
  `/es/aeropuertos/<code>` (same slugs, paired in `src/lib/publicLang.ts`). The text is data in
  `src/lib/guides/` (`destinations.ts`, `airports.ts`; English and Spanish side by side, rules in
  `types.ts`), drawn by `src/components/site/pages/GuidePages.tsx` and `site/GuideParts.tsx`.
  No number is typed into the text: drive times (`ROUTE_MINUTES`), "from" prices
  (`routeFromPrices()`, default season), the boat time and the cash fee are tokens filled from
  the catalog, so guides, route pages and the trip builder always agree. A ride to Drake Bay is
  priced with the vehicle option that includes the river boat; rides to Sierpe end at the dock.
  Each guide: dated direct answer, drive-time and price table linking to route pages or the
  pre-filled trip builder, stops on the way, other ways to travel (no timetables or fares), best
  time to go, things to do with the day tours of that region, where to stay
  by area (no hotel names, no affiliate links), FAQs and a booking button. Airport guides show
  `RIDE_PROMISES` word for word and describe the pickup as confirmed: the driver meets the
  traveller at arrivals holding a sign with their name, and the traveller chooses what it says
  (§4.6, Jorge 2026-11-11), plus the trip page and the chat; the exact meeting spot at each
  airport is still an open question (§9). Structured data: WebPage about a TouristDestination / Airport, FAQPage, BreadcrumbList;
  never ratings. Pre-rendered like the route pages. Guides are in the footer, sitemap and
  `llms.txt`, and route pages link to the guides of their two ends.
- **Travel guides, the blog (2026-11-11, docs/SEO.md §4 step 3):** `/guides` (index) and
  `/guides/<slug>`; Spanish `/es/guias` and `/es/guias/<slug>` (same slugs, paired in
  `src/lib/publicLang.ts`). "Travel guides" / "Guías de viaje" is in the top menu (between
  Destinations and Help; the menu now collapses into the phone menu below 1280 px wide, because
  seven entries no longer fit next to the logo at laptop width) and in the footer's Destinations column. First six articles:
  San José → La Fortuna, San José → Manuel Antonio, San José → Monteverde, Liberia airport →
  Tamarindo, SJO or LIR, and a drive-times table between all our towns. Articles are data in
  `src/lib/blog/` (`articlesRoutes.ts`, `articlesPlanning.ts`, `articlesChoosing.ts` since 2026-12-30, shared texts in `shared.ts`, rules
  in `types.ts`), English and Spanish side by side, drawn by
  `src/components/site/pages/BlogPages.tsx` with the guides' parts (rides table, other ways,
  FAQ, call to action, link pills) plus a price-by-vehicle table and a drive-time grid. **To add
  an article, add one object and list it in `ARTICLES` (`src/lib/blog/index.ts`)**: page, index,
  sitemap, `llms.txt` and the links from route pages (`about.hubPairs`) and destination / airport
  guides (`about.hubs`) follow. Numbers are tokens filled from the catalog: the guide tokens plus
  `{pp:A>B}` (lowest price per traveller), `{ppPax:A>B}`, `{ppClass:A>B}`, `{class:A>B}` and
  `{asof}` (month of the last check, required in the opening answer). Links are written
  `[label](/english/path)` and localized automatically. A build-time check fails `npm run build` on
  an unknown token, a link to a page that doesn't exist, fewer than 5 or more than 8 FAQs, an
  undated answer or forbidden words (24/7, the owner's or sister brands' names, multi-day trips);
  `npm run test:blog` runs it plus word counts and both languages. Structured data: BlogPosting
  (author and publisher = the organisation, datePublished / dateModified; no person, no ratings),
  FAQPage, BreadcrumbList; the index is a Blog. Transfers and single-day tours only: no multi-day
  content. Re-check facts and bump each article's `updated` about twice a year.
- **Day tour pages (2026-11-12, docs/SEO.md §4 step 5):** `/tours` (index, grouped by region)
  and `/tours/<slug>` for each active tour; Spanish `/es/tours` and `/es/tours/<slug>` (same
  slugs, paired in `src/lib/publicLang.ts`). Text is data in `src/lib/tours/` (`slugs.ts`,
  `content.ts`, rules in `types.ts`), drawn by `src/components/site/pages/TourPages.tsx`. **To add
  a page for a tour, add its slug and one content object.** Name, region, length, highlights,
  per-person prices (1 / 2–3 / 4+), the Smart En-Route Transfer price and season multipliers come
  from the live catalog; the price table shows one column per season from the database while
  seasons cost different amounts, and a single "Price" column while they all cost the same (the
  case since 2026-12-30). Included: only the
  site's existing wording (private vehicle with only your group, local naturalist guide, entrances,
  lunch); not included: rides from other towns, the optional upgrade, the cash booking fee. No clock
  times; park rules reused from the destination guides. The "Book" button opens the trip builder
  with the tour's region chosen and the tour highlighted (`/?tab=tours&tour=<id>`, read in
  `Storefront.tsx`); the builder's tour cards link back to the pages. A build-time check (and
  `npm run test:tours`) fails on a missing page for a built-in tour, an unknown token, an undated
  answer, fewer than 5 or more than 8 FAQs, a clock time or forbidden words. Structured data:
  WebPage + TouristTrip (per-person AggregateOffer in USD; no ratings, no availability), FAQPage,
  BreadcrumbList. In the footer, sitemap and `llms.txt`; linked from route pages, destination
  guides and the travel guides.
- **Site shell (2026-11-09):** every public page (home, `/transfers/*`, legal and info pages; not
  `/admin`, `/driver`, `/trip`, `/login`) shares `SiteHeader` (menu Transfers / Day tours / Destinations / Travel guides /
  Help from `src/lib/siteNav.ts`, WhatsApp, a flag language button always visible in the bar, phones
  included — Costa Rica flag + "ES" on English pages, US flag + "EN" on Spanish pages, like the
  customer app; it opens the same page in the other language and keeps the query string
  (`src/components/site/LangSwitch.tsx`) — and a phone menu) and `SiteFooter` (Company, Partners, Popular routes,
  Support, Legal, social icons, the TravelAgency structured data). The menu's Transfers / Day tours
  open the booking app on that tab (`/?tab=transfers|tours`, `/es?tab=…` in Spanish); the retired
  `?tab=multiday` redirects (308) to `?tab=tours` (`next.config.ts`). Destinations
  (since 2026-11-11) opens the guides index; Travel guides (since 2026-11-11) opens the blog index `/guides`. Info pages (EN · ES):
  `/about` · `/es/nosotros`, `/how-it-works` · `/es/como-funciona`, `/our-drivers` ·
  `/es/nuestros-conductores`, `/faq` · `/es/preguntas-frecuentes` (FAQ content in `src/lib/faq.ts`,
  FAQPage structured data), `/contact` · `/es/contacto` (WhatsApp, hello@costaricaprivatetransfers.com
  and a form that emails `ADMIN_NOTIFY_EMAIL` through Resend with the sender as reply-to; nothing
  stored, honeypot against bots; without Resend it asks people to use WhatsApp or email). Each has
  breadcrumbs (visible + BreadcrumbList data); route pages too. `<html lang>` stays "en" in the
  server HTML (one root layout shared with /admin and /driver); the `/es` layout marks its content
  `lang="es"` and switches `<html lang>` once loaded. Social icons appear only when their
  `NEXT_PUBLIC_SOCIAL_FACEBOOK|INSTAGRAM|TIKTOK|YOUTUBE|X` URL is set (`src/lib/social.ts`).
  `/llms.txt` summarises the business for AI assistants.

## 4. Product modules

### 4.1 Customer storefront (public)
Since 2026-11-12 a ride can also carry the traveller's **own stops** ("Add your own stop", any
place from the place search with the time there, priced automatically): see §5.2.
Layout (decided 2026-10-14): a booking **app first**, not a marketing site. The home page opens
on the trip builder; the trip is a persistent sidebar on desktop and a bottom bar + drawer on
phones.
First screen and builder (2026-11-10, design review): a hero photo under a dark-green overlay with
the H1 "Private transfers across Costa Rica", one line ("Fixed price per car. Cancel up to 24 h
before for a refund (minus card fee). Add sightseeing stops on the way.") and a compact form card: tabs Transfers / Day tours
(phones only; on wide screens the header menu does this), From, To, Date + Pickup
time, Travellers and one amber "See prices · from $X" button that scrolls to the vehicles, with a
line under it saying what "from" means ("From $124.20 · Economy Sedan, up to 3 travellers, per
car": the cheapest vehicle that fits the group, its real capacity). The pre-filled SJO → Manuel
Antonio route is only an **example** (2026-12-30): it is labelled "Example route — enter your own to
see your price", **no prices are shown for it** (cards, summary, pinned bar), and it is not written
into the address, until the traveller picks a place (even the same one) or taps "See prices for this
route". So the page never shows example prices next to a trip that holds another ride
(`src/components/BuilderHero.tsx`, `src/components/TransfersView.tsx`).
Under it a trust strip of four true claims (`trustStrip()` in `src/lib/trust.ts`). The ride
builder then runs in numbered steps: 2 vehicle (fixed price per car; the "Name your price
(drivers bid)" choice was removed on 2026-11-11), 3 sightseeing stops (folded to three cards with "Show all"), 4
extras (folded, all optional), 5 the live summary (sticky on desktop). Booking flow (2026-12-30):
the chosen vehicle card has an emerald ring and a "Selected" badge, and directly under the cards a
box repeats the vehicle and its total with one primary button **"Continue · $X"**, which puts the ride
in the trip **and** opens the review and checkout (the drawer on phones and tablets; on wide screens
the trip sidebar is brought to the top and outlined). The summary's button does the same. Stops and
extras stay optional and can be changed after Continue: pressing it again updates the ride in the
trip instead of adding it twice: a ride with the same pickup, drop-off and date **is** the same ride
(`saveRide()` in `src/lib/rideCart.ts`, `npm run test:ride-cart`); a different pickup, drop-off or
date is a new ride (return trip, next leg). Below 1280 px the ride builder pins one bar: "route ·
vehicle · $price · Continue", or "In your trip · N items · Total $ · Checkout" once this exact ride is
in the trip; tapping a vehicle makes the bar glow briefly (nothing moves with reduced motion). On
the Day tours tab the "Your trip · N items · $ · Review & book" bar is unchanged. Below the builder: Popular routes (the route pages,
with green-season "from" prices from `src/lib/routePrices.ts`), How it works in three steps, the
road and wildlife photos, and a four-question FAQ teaser. Customer-facing names everywhere:
Transfers / Day tours (Traslados / Tours de un día).
Catalog wording that isn't a confirmed fact is replaced at display time (`CLAIM_REPLACEMENTS` in
`src/lib/catalogEs.ts`): the old badge "Most popular" on the 4-traveller class shows as "Roomy for 4 + bags"
(since migration 0038 that is also the stored badge); the database row should be edited
in /admin/pricing. Marketing lives on separate route/tour landing pages (`/transfers/[slug]`) that rank on
Google and pre-fill the builder via `?from=<hub>&to=<hub>`. Shareable ride links (2026-11-08) add
`&date=YYYY-MM-DD&time=HH:MM&pax=N&vehicle=<id>&stops=<id>,<id>`, all checked against the catalog
on load; no personal details ever go in the address. Trust content (driver checks,
guarantees, real reviews only) lives in `src/lib/trust.ts`.
Legal pages (`/terms`, `/privacy`, `/cancellation`) are linked from every footer and under the
"Send trip request" button, so the cancellation policy is visible before anyone pays.

1. **Transfers & Sightseeing** — exact pick-up/drop-off by map place search (hotel, dock,
   restaurant, address; see COMPETITORS.md §2d — *built 2026-11-09: our towns plus Google place search*), date,
   passengers (fixed price only since 2026-11-11; the Fixed Price vs Driver Bids toggle is gone),
   sightseeing stop cards (duration, price, whether there is an entrance fee: free, included or paid at the gate), vehicle
   cards with the price per car and "from $X per person (N travellers)", the "Every ride includes"
   list (flight tracking and the name sign at arrivals on airport pickups, free waiting (60 min after the flight lands on airport pickups, 15 min after the pickup time everywhere else; Jorge, 2026-12-30), child seats free on request, free
   cancellation up to 24 h), live route timeline with total duration, flight number or hotel
   field, "How many bags?" / "¿Cuántas maletas?" as two counters, **Large suitcases** / "Maletas grandes" and
   **Carry-ons** / "Maletas de mano" (each 0–20; each starts at 1 per traveller and follows the traveller count
   until the traveller changes that counter, Jorge 2026-11-10; always sent with the booking; a gentle amber note,
   never a block, when the large suitcases exceed the number the chosen vehicle lists, `luggageCapacity()` in
   `src/lib/bags.ts`;
   website Extras step and the app's "When & who" step; shown to the driver), price breakdown. After a ride is added, an inline, dismissible suggestion of 1–2 day
   tours in the drop-off region (Welcome Pickups-style).
2. **1-Day Private Tours** — region filter, Smart En-Route Transfer upgrade (+$65); `?tour=<id>`
   opens the tab with that tour picked out, and each card links to its page (`/tours/<slug>`).
3. ~~Multi-Day Expeditions~~ — **retired 2026-11-11** (Jorge: transfers and 1-day tours only).
   An expedition item sent by an older page or app is refused with a clear message (EN/ES,
   `RETIRED_EXPEDITION_ERROR` in `src/lib/tripRequest.ts`); one left in a browser's saved trip is
   dropped on load. Earlier bookings still show their name (`RETIRED_EXPEDITIONS`,
   `bookedItemName()` in `src/lib/catalog.ts`).
4. **Trip Cart & checkout** — combines transfers, stops and day tours. Payment choice
   (decided 2026-11-08, built): **pay online in full** (by card on Stripe's page right after "Continue to secure payment" once Stripe is set up, §6.4; before that we send a secure link once the
   team confirms the trip; online payment isn't live yet, so the site never says "pay now"), or
   **pay the driver in cash + a 10% cash booking fee** (rides and 1-day tours). The trip summary shows
   "Cash booking fee (10%) +$X" and the cash vs online amounts. The 20% deposit is retired.
5. **WhatsApp support** — context-aware buttons (`route`, `cart`, `general`) that pre-fill the
   route or cart contents into a WhatsApp message to the Costa Rica Private Transfers team.

### 4.2 Admin command center (`/admin`, admin role only — never public)
1. **Bookings & dispatch** — incoming bookings, assign drivers, status changes.
2. **CRM pipeline** — `New HubSpot Inquiry` → `WhatsApp Discovery` → `Quote Sent` →
   `Payment Confirmed` (paid online, or cash on the day) → `Trip Active`, with one-click WhatsApp script generation.
3. **Inventory & seasonal pricing manager** — edit catalog items and season multipliers without
   code changes.
4. **Driver KYC & ICT compliance vault** — Cédula, ICT tourism permit, driver's license, Marchamo,
   INS commercial insurance, Dekra (RTV) inspection; **30-day expiry warnings**;
   Approve / Reject / Suspend. A suspended or rejected driver loses access to their trips at once
   (no upcoming trips, no location sharing, no chat; completed trips stay visible for settlement)
   but stays assigned: the team gets a "Conductor suspendido con viajes" alert listing the trips
   to reassign (§4.8; Jorge, 2026-12-19, migration 0072).
5. **Live GPS fleet map** (Phase 3) — on-duty drivers on a Leaflet map.
6. **Trip chat oversight** — every traveller ↔ driver thread is readable (and writable) on the
   booking page; **"Mensajes marcados" / Flagged messages** (`/admin/flagged`) lists every message
   or booking note where contact details were hidden, with the original text (admins only), a
   "N times" mark for repeat senders and "Mark reviewed"; above them, chats a traveller or driver
   **reported** ("Marcar como atendido") or **blocked** ("Desbloquear", also on the booking's chat;
   migration 0073). See §4.5.

**Built today (redesign approved 2026-11-12, Spanish by default with ES | EN).** Every admin page
shares one look (`src/components/admin/*`: page header, cards, status / payment chips, tables, empty
and error states, `AdminActionForm`).
- **Side menu**: dark green, with live counters (bookings not yet confirmed, live trips, drivers to
  review, flagged messages), language switch, signed-in email, sign out. Below large screens a
  **bottom tab bar** (Inicio / Reservas / Despacho / En vivo / Más) replaces it; "Más" opens the
  whole menu as a panel (focus stays inside, Escape closes). See "The admin on a phone" below. `src/app/admin/error.tsx` / `loading.tsx` show a clear
  Spanish/English message with "Try again"; actions return readable errors instead of a blank page.
- **Panel** (`/admin`): greeting with the Costa Rica date; search (goes to Bookings); "Nueva reserva";
  KPIs: pickups today (and how many lack a driver), new requests (split into paid and waiting for payment), **revenue this
  month** (= amount received on bookings whose pickup is in this Costa Rica calendar month, cancelled
  bookings and test payments left out) vs last month, average driver rating; upcoming pickups (Hoy /
  Mañana / 7 días) with "Asignar"; **Necesita atención** (no driver within 48 h, documents expiring
  ≤ 30 days, new applications / changes to check, flagged messages not reviewed, waiting for payment
  > 24 h, approved vehicles without a category or seats); bookings received per week (8 weeks).
- **Bookings** (`/admin/bookings`): server-side search (code, traveller name/email, driver name; names
  match with or without accents, "rodriguez" finds "Rodríguez"; a search covers all dates), status tabs with counts, pickup-date presets or exact dates, type and
  driver filters, sorted by pickup time, 25 per page with real pagination, colour status and payment
  chips. **Export CSV** (`/admin/bookings/export`, same filters, UTF-8 with BOM for Excel) — includes
  the traveller's name, email and phone (the team's own export; see §7.7), never card data.
- **Nueva reserva** (`/admin/bookings/new`): a booking that came by WhatsApp/phone, priced by the
  server exactly like the website (same catalog, season, night premium, stops, sign, bags) and saved
  through the website's own request path (`submitTripRequestAsTeam`, `src/app/trip/actions.ts`):
  same `trips`/`bookings` rows, status "Esperando pago", fixed price, online or cash; optional email
  of the trip link to the traveller. **Any pickup / drop-off place** (Jorge, 2026-11-12): our towns
  as one-tap quick picks above the website's own place search (`PlaceInput`, Google through
  `/api/places/*`), so a hotel in a small town is priced exactly like on the website (same
  `placeSpecFields()` in `src/lib/places.ts`, same server lookup and route, same price;
  `npm run test:crm` checks the price matches).
- **Booking page**: change history ("Historial de cambios", §7.3 `booking_events`) as a timeline.
- **Change pickup, drop-off and time** (Jorge, 2026-11-12, migration 0056, `src/lib/bookingEdit.ts`,
  card "Cambiar recogida, destino y hora" / "Cambiar lugar y hora de recogida" on the booking page;
  not on cancelled or completed bookings). Rides: pickup and drop-off with the website's own place
  search (towns as quick picks, hotels / addresses from Google), the pickup date and time, "Vuelo,
  hotel o detalles de la recogida" (`flight_or_hotel_notes`: flight, lobby, gate, room) and the
  message for the driver (`driver_notes`); no phone numbers, emails or links in either. Day tours:
  the pickup place (`pickup_place`, free text as on the booking form) and the date and time.
  "Revisar cambios y precio" shows what changes (old → new), the new drive time and the price with
  the new route, made exactly like the website's (`priceItem`: season, vehicle, stops, night premium,
  ferries; one Google place lookup per changed end and one Routes call, both cached 30 days, so the
  save costs no more calls); then promo code (same code rule, split 50/50; a fixed-amount code
  never gives the ride more than the discount it already had, since it may have been shared over
  several rides, 2026-12-19), payout (commission after
  pass-throughs and company costs) and cash fee. **The price never changes by itself**: "Mantener el
  precio" is the default; "Usar el precio nuevo" updates price, payout, our share, night premium,
  ferries, promo discount (and its `promo_redemptions` row) and cash fee. An accepted offer's amount (the payout
  when it was accepted) stays the driver's payout unless "Actualizar también el pago al conductor" is ticked. When the
  price can't be worked out (e.g. a stop doesn't fit the new route) the page says so and the price is
  kept. The new place updates `origin` / `destination` (name + address), `origin_coords` /
  `destination_coords` (map point, town and the new route), `drive_minutes`, so the dispatch
  calendar's clash check, the driver's trip and navigation, the late-driver check, both day-before
  reminders and the traveller's trip page / app all use it (they read the booking when they run).
  A new time more than 28 h away lets the day-before reminders go out again for it; a late-driver
  alert is cleared. "Avisar del cambio" (ticked by default): one email to the traveller (their
  booking language: what changed, old → new, the new price if it changed, trip link) and, when a
  driver is assigned, one push + one email to the driver (Spanish unless their app is in English:
  what changed, their new payout if it changed; never the traveller's name, contact or price);
  logged as `notified` (kind `booking_edit`). Warnings on the page: money already received, a
  posting with offers made for the old trip, the driver already on the way, check the calendar.
  Every change is in the history with who did it (`places`, `schedule`, `price`, `payout`).
  Admins only (server actions `src/app/admin/bookings/editActions.ts`); RLS unchanged. Assumptions:
  §9 #24. Tests: `npm run test:crm`, `npm run test:db`.
  **A card left open in an old tab can't overwrite a newer change** (launch rehearsal 2026-12-31):
  the page gives the card a fingerprint of the booking it shows (`editFingerprint` in
  `src/lib/bookingSave.ts`: places and map points, pickup time, passengers, vehicle category,
  price, payout, status, driver and the notes the card edits); the card sends it back with the
  review and with the save, and both are refused with "Esta reserva cambió desde que la abrió.
  Recargue la página." when the booking is no longer that one (checked again right before
  writing). Before, an old tab put its route and time back while the other route's price stayed.
- **Confirmations in the page** (never a browser pop-up), saying what will happen: cancel a booking,
  mark a booking "Completado" while its pickup time is still ahead (the traveller is emailed "How
  was your ride?" at once and the trip enters the driver's payouts; 2026-12-31; the driver's own
  "end trip" rules are separate and unchanged), reopen a cancelled booking (nobody is told by the
  site; 2026-12-31),
  change the amount received, accept a driver's offer (assigns the driver at the booking's payout), mark trips settled,
  reject/suspend a driver or vehicle, change a vehicle's category, change prices / fees / season
  multipliers / commission, add or remove season dates, change a user's role.
- **CRM part 3 (2026-11-12, migration 0049, `npm run test:crm`):**
  - **Clientes** (`/admin/customers`): travellers grouped by email (lower-case, trimmed; with no
    email, by phone digits). Search (name, email, phone, tag), columns name / email / phone /
    bookings / completed / spent (= amount received, cancelled bookings and test payments left out) /
    first and last trip / tags, sort by last trip or spent, 25 per page, CSV export
    (`/admin/customers/export`, same rules as the bookings export). Profile
    (`/admin/customers/<email>`): contact, every booking (links), total spent, average rating they
    gave, "Repeat customer" (2+ bookings not cancelled) and "VIP" chips, tags and a private team note
    (who changed it last; every change kept). Computed by the admin-only `admin_customers()`; nothing
    is copied. The traveller's name on the bookings list and booking page links to the profile.
  - **WhatsApp card** on the booking page: five buttons that open `wa.me/<traveller's number>` with a
    message built from the booking in the traveller's booking language (English, or Spanish with
    "usted"): booking received / confirm details; driver confirmed (driver's first name, the vehicle
    as the trip page shows it, pickup time, name sign, trip page link); day-before reminder; "we're
    looking into it"; payment reminder (online balance + trip link). Buttons wait for a driver / a
    balance; no number → a clear note. Each tap is logged in the history. Team only.
  - **Cancel booking with refund calculator**: who cancels (traveller / us / the driver / weather,
    road or park closure), when (the traveller's message time, Costa Rica time, vs the pickup), the
    amount received → the refund the published policy gives and the rule that applied
    (`src/lib/refundPolicy.ts`: 24 h or more → what they paid minus the card fee of a card payment, §6.4; under 24 h or no-show → none; we or the driver
    cancel → full; weather → full proposed, the team can lower it). The team may change the refund
    owed, with a required reason. "Avisar al viajero y al conductor" (ticked by default) emails the
    traveller (their language) and the assigned driver (their language, Spanish by default; no
    traveller details, no prices). Cancelling is no longer a status in the dispatch list. Card
    refunds are made by hand in Stripe's dashboard, then recorded here: "Mark refund as paid" (amount, date, card / SINPE / transfer
    / cash). The amount can't be more than what was received; an amount different from the refund
    owed needs a reason, kept in the booking history (2026-12-19).
    **What the traveller and the driver are told** (launch rehearsal, 2026-12-31;
    `src/lib/cancellationMessages.ts`, `src/lib/refundNotices.ts`): the cancellation email gives
    the refund with its numbers when the card fee was taken off ("We'll refund $251.46: the $259.00
    you paid minus the $7.54 card-processing fee"), words a no-show as one (never "as you asked"),
    and points to WhatsApp or a reply to the email (the chat of a cancelled booking is closed).
    When the refund is recorded as paid (here, or by itself from Stripe, §6.4) the traveller gets
    **"Your refund has been sent"** in their language, once per refund: a double click, or Stripe
    delivering the same event twice, sends one email (`src/lib/refundPaid.ts`); undoing and marking
    again sends again. The **private trip page** shows, on a cancelled booking, the refund from the
    same saved record (on its way / sent on a date / no refund under the policy, with the card fee
    when that is the difference; never-paid bookings just say "Cancelled", with no payment-link
    or cash wording) and "Call our team" / WhatsApp buttons in place of the closed chat. The
    assigned driver's **app gets a push** as well as the email (not a suspended or rejected
    driver); the history line lists who was reached.
    **Reopening a cancelled booking** (changing its status in "Asignación y estado"; launch
    rehearsal 2026-12-31, rule to confirm with Jorge): refused while its refund is recorded as paid
    (the money went back, so the booking would show as paid and a second cancellation would offer
    the same refund again); the team undoes "refund paid" if it was recorded by mistake, or makes a
    new booking for the traveller. Without a paid refund the booking is reopened and its
    `booking_refunds` row is removed (the history keeps the cancellation), so a later cancellation
    works its refund out afresh and a refund made in Stripe meanwhile is reported to the team as
    "booking still active". The site tells neither the traveller nor the driver about a
    reopening: the page says so before saving.
  - **Driver assigned by the team** (booking page or dispatch): a new request or a job open for
    drivers becomes **Confirmed** on save (the job leaves the board; the traveller's page says
    driver confirmed).
  - **Driver removed or replaced** (dispatch form): the team says why (driver cancelled / team
    decision); a confirmed booking left without a driver goes back to "Open for drivers" (drivers are
    emailed the job as usual); the team gets an email (Spanish); the **traveller is not told** about
    the removal; on a **team decision** the removed driver gets one short, neutral email in their
    language (Spanish by default) that the trip was reassigned and they don't need to do it (no
    reason, no traveller details, no price; not sent when the driver cancelled). `driver_removed` is
    logged (`src/lib/driverChange.ts`). Whenever a driver is set (first time, replacement or after a
    drop-out) the traveller and the new driver are messaged by the ONE assignment sender
    (`src/lib/assignmentNotices.ts`, §9 #20), never twice; the booking page's confirmation says so.
    Drivers can't drop an accepted trip themselves (they withdraw only
    open offers; the calendar refuses a day with a trip), so the dispatch form is the only path.
  - **Name sign (team)**: the team can set the sign (name + initial, the brand, or a text, same rules
    as the traveller's), even after the driver set off (with a confirmation); the history shows who.
  - **Driver scorecard** on the driver page (and a compact line on the drivers list): trips completed
    (30 days / all), plain rating average and count, share with a comment, trips with a lateness
    alert (`bookings.late_alert_at`: the live estimate said 20+ minutes late, or no location 60
    minutes before; the system doesn't record which or the real arrival), drop-outs after accepting
    (recorded from 2026-11-12), offers accepted / sent, driver payout of settled trips. Read-only.
- **Drivers are told** (push to the driver app + email, in their language, `profiles.app_lang`) when
  the team approves or rejects their application, suspends them ("Su cuenta de conductor está en
  pausa", with the team's message and how to reach us on WhatsApp) or reinstates them ("…está activa
  de nuevo", not "solicitud aprobada"), approves / rejects / puts on hold one of their
  vehicles, or sets a vehicle's category for the first time — once per decision, only about their own
  account (`src/lib/driverReviewNotices.ts`). The suspension notice is the one message a suspended
  driver still gets (chat pushes and reminders skip them). Approving a suspended or rejected driver
  clears the old message from their portal unless a new one is typed in the same save, and a
  vehicle-approved notice says "Ya puede recibir trabajos" only when that is true (2026-12-31).
- **A suspended or rejected driver in the portal** (2026-12-31): `/driver/trips`, `/driver/jobs` and
  any `/driver/trips/<id>` link show the same red "Suspendido / No aprobado" box as the profile page
  (status, the team's message, contact our team on WhatsApp); "Lo quiero" and the trip steps answer
  "Su cuenta de conductor está en pausa…" (website and app). A trip link that is no longer the
  driver's opens a driver-portal "Este viaje no está en su lista" page, not the customers' 404
  (`src/lib/driverStatusMessages.ts`).
- **Despacho / Dispatch calendar** (`/admin/dispatch`, 2026-11-12): one week, Monday–Sunday in Costa
  Rica time (previous / next week, "Hoy"); below large screens one day with ‹ › (see "The admin on
  a phone"). A row per approved
  driver (name, home base, vehicle categories) plus a top row "Sin conductor" for bookings that still
  need one (waiting for payment, open for offers). Each booking shows pickup → estimated end in
  a. m. / p. m. ("8:00–10:45 a. m.", like the rest of the admin), code,
  route, travellers, vehicle class and the traveller's name only (no email or phone). Days a driver
  blocked are striped "No disponible". Rules in `src/lib/dispatch.ts` (`npm run test:dispatch`):
  - **Busy span** = pickup + drive time (`bookings.drive_minutes`, which already includes the Paquera
    ferry / Drake Bay boat when Google's route has them; else the catalog's town-to-town minutes;
    else the saved road route; else 4 h, shown with "≈") + each stop's time and detour (the same sum
    the driver app shows as "Llegada aprox."); day tours = the catalog length (8 h if unknown),
    starting and ending in their region's town; the Osa tour (Sierpe mangroves & Caño Island)
    starts and ends in **Puerto Jiménez** (Jorge, 2026-11-12), one of our towns since the same day
    (migration 0055), so travel to or from it is timed from the town table like any other town
    (it used to show "Revisar traslado").
  - **Clash** (red): two of a driver's bookings (not cancelled) overlap, or the free time between the
    end of one and the next pickup is shorter than the drive between them (catalog `ROUTE_MINUTES`,
    both ends in our towns) + `CLASH_BUFFER_MINUTES` = **120 (2 hours, Jorge 2026-11-12: in case
    the earlier trip runs late)**. When a place can't be mapped to one of our towns, "Revisar
    traslado" (yellow) instead of a guess, only when the free time is under the longest drive in
    the country (585 min, Puerto Viejo ↔ Puerto Jiménez) + 2 h.
  - Clicking a booking without a driver opens a side panel: every approved driver + approved vehicle
    with warnings (clash, blocked day, category can't serve, seats, documents expired on the trip
    day, review hold, the traveller's requests). Order: no warnings first, then drivers who offered,
    then the offers' own ranking (`offerRank`: return trip, rating, nearby, fewer trips this
    week; the amount no longer counts since every offer is the listed payout, migration 0071). Warnings never block. Assigning uses the booking page's own actions after an in-page
    confirmation: "Aceptar oferta" (`acceptOffer`) for a driver who offered on an open booking,
    otherwise "Asignar" (`updateBooking`, status unchanged or Confirmada), so the change history and
    notifications are identical. `updateBooking` now leaves the amount received and the internal notes
    alone when a form doesn't send them. Nothing new is shown to drivers.
  - **A driver assigned by hand is announced like an accepted offer** (Jorge, 2026-11-12): when the
    booking page or the calendar sets a new driver (none → driver, or another driver), the traveller
    gets "your ride is confirmed" (push + email, in the language they booked in) and the driver gets
    "you've got the ride" (push + email, Spanish unless their app is in English; route, pickup time
    and their payout, never the traveller's contact or price). Once per assignment: saving the
    booking again with the same driver sends nothing. Texts and the rule in
    `src/lib/assignmentMessages.ts` (also used by "Aceptar oferta"), sending in
    `src/lib/assignmentNotices.ts`. **Day tours (2026-12-31):** a tour has no pickup-to-drop-off
    route, so these messages name the tour in the reader's language and say "your tour is
    confirmed" / "you've got the tour" (they used to print an empty route, " → "). The one helper
    that names a booking in a message is `bookingWhat` in `src/lib/bookingWhat.ts` (route for a
    ride, tour name for a tour); the cancellation, driver-removed and late-driver notices use it too.
- **The admin on a phone** (Jorge approved the mockup 2026-11-13; no migration). Large screens
  (`lg`, 1024 px and up) are unchanged; below that, for the installed "CRPT Admin" app:
  - **Bottom tab bar** (`AdminNav`): Inicio / Reservas / Despacho / En vivo / Más, fixed at the
    bottom with the phone's safe area, counters as in the side menu; "Más" opens the side menu (every
    other page). The top is a slim brand bar; pages leave room for the tab bar.
  - **Inicio**: "Necesita atención" first: a card per booking without a driver in the next 48 h with
    its next step (`nextStep()` in `src/lib/adminPhone.ts`: "Publicar para conductores", "Elegir una
    oferta", "Volver a publicar", "Esperando ofertas", "Asignar conductor"; "Publicación cerrada · N
    ofertas" chip), then the other alerts (drivers, flagged messages, unpaid requests); then "Hoy":
    today's trips (time, route, driver + live state: on the way / arrives h:mm / N min late / no
    location; green or amber dot) with a map button on live trips; then two tiles (new requests,
    money received this month) and the weekly chart.
  - **Reservas**: cards (code, status chip, route or tour, day · time · vehicle or people, price),
    search on top, quick filters **Por atender** (`status=to_act`: new requests + open for drivers,
    every date, soonest first; the same count as the side menu's badge) / **Hoy** / **Próximas** /
    **Todas** (`phoneFilterHref()` in `src/lib/adminBookings.ts`); the full filters, status tabs and
    CSV under "Más filtros, estado y CSV". Pagination unchanged.
  - **One booking**: trip summary (date and time, ~length from `busySpan()`, route with catalog stops
    and the traveller's own stops with their time, chips: vehicle, people, bags, name sign), traveller
    (name, language, WhatsApp → the team's message buttons), money (price, driver payout, our share,
    received), then every existing card below. A **sticky action bar** above the tab bar
    (`primaryAction()` / `secondaryActions()` in `src/lib/adminPhone.ts`): offers waiting → "Ver
    ofertas"; closed posting → "Volver a publicar" (`repostJob`); no driver, not on the board, payout
    set, pickup ahead → **"Publicar para conductores"** = the booking page's own `updateBooking` with
    status `pending_bids` and nobody assigned (driver alerts via `notifyDriversOfJobs`, 1-hour window
    from the migration 0054 trigger), after an in-page confirmation; otherwise "Asignar conductor";
    with a driver, "Mensajes de WhatsApp". Smaller buttons: "Asignar / Cambiar conductor" (scrolls to
    the assignment card), "Cambiar recogida u hora" (the edit card), "Ver en el mapa" on live trips.
  - **Despacho**: one day with ‹ ›: "Sin conductor" first, then each driver's trips in order with
    the calendar's own clash warnings (`findClashes`, 2-hour buffer) between them, then "Libres este
    día" (no trips, day not blocked) and who is unavailable.
  - **En vivo** (`/admin/live`): the map of one trip on top, the live trips under it; picking one
    shows the driver, ETA / minutes late, the pickup or drop-off, the last position ("hace 2 min") and
    a **WhatsApp button to the driver** (team only; the driver's phone the page already showed;
    travellers' contact is never on this page). `?booking=<id>` focuses a trip ("Ver en el mapa";
    `liveFocusId()`); which trips are live is one rule, `isLiveTrip()` in `src/lib/liveTrips.ts`
    (on the road, or confirmed with pickup in the next 3 h or the driver on the way, pickup ≤ 12 h
    ago). The map is `LiveMap` (2026-12-18): Google Maps in our skin with a car turned to the
    driver's heading, a dot at the pickup (until the traveller is on board), a pin at the drop-off,
    and a "Tráfico" button for live traffic (team only). The first view fits the car and where it
    is heading; after that only the car moves. The same map, without the traffic button, is on the
    traveller's trip page. **Road line (2026-12-30, migration 0076):** the road the car will take,
    to the pickup in full colour and on to the drop-off faint (only the road to the drop-off once
    the traveller is on board, or once the driver has been at the pickup). The road to the pickup
    comes from the arrival check Google already answers every 5–10 minutes (`src/lib/eta.ts`, same
    request and rate, kept in `driver_locations.eta_route`); the pickup → drop-off road is looked
    up once per booking at Google's cheapest rate (`bookings.road_route`, `src/lib/liveRoute.ts`;
    looked up again when either place changes, retried after 6 h when Google gives none). No
    live-traffic colours on the line: Google bills those at its Enterprise rate on every check, so
    the team's "Tráfico" button covers it (Jorge, 2026-12-30). Without `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY`, or if Google refuses it, both pages
    show the OpenStreetMap embed as before.
  - **"Solicitud nueva · pagada"** (green) replaces "Esperando pago" on a new request whose amount
    received covers the price + cash fee (`statusView()` / `isPaidRequest()`, test checkouts count),
    on every admin chip (list, booking, Inicio, Despacho, customers) and the CSV. Travellers' texts
    unchanged.
  - Tests: `npm run test:admin` (label, quick filters), `npm run test:crm` (action bar, publish path),
    `npm run test:dispatch` (live trips, map focus).
- **Usuarios y roles / adding a team member** (`/admin/users`, Jorge 2026-11-13; no migration). Plain
  sign-in never creates an account (bot protection above), so new staff can't make one themselves.
  A card **"Agregar una persona del equipo" / "Add a team member"** (email, optional name →
  "Invitar como admin", after an in-page confirmation) runs `inviteAdmin` (admins only;
  rules in `src/lib/teamInvite.ts`): no account → created with the admin API (confirmed, like the
  sign-in code flow; the name goes to `user_metadata.full_name`, so `handle_new_user()` puts it on
  the profile) and made admin; an account → made admin (a name it already has is kept); already admin
  → "ya es admin", nothing changed or sent. Then a short **invitation email** (Spanish, English
  below): sign in at `/login` with this email and the 6-digit code; tip to add "CRPT Admin" to the
  phone's home screen and turn on alerts at `/admin/alerts`. No secret, no sign-in link, no
  brand-separation names. There is no audit table for roles: the server log keeps one line with the
  two account ids (no email). The **list** is a table on wide screens and one small card per person
  on phones (360–430 px). Changing a role keeps its rules (`roleChangeProblem()`: nobody can remove
  their own admin role); removing someone's admin asks first in the page ("deja de ser admin…",
  "Sí, quitar admin"), and making someone admin says what an admin can see. Tests: `npm run
  test:admin` (invite cases, self-demotion, email text), `npm run test:db` (new account profile and
  name, who may change a role).
- **CRM part 5 (2026-11-12, migration 0052, `npm run test:money`):**
  - **Informes / Reports** (`/admin/reports`, side menu): the money report for a month (default the
    current Costa Rica month, ← / → months) or any range of pickup days (≤ 366), compared with the
    month before (or the same number of days before). Basis: **pickup date** in Costa Rica time.
    Left out everywhere: **test bookings** (any payment with provider `test`); **cancelled**
    bookings count only under refunds. Numbers, each with its definition on the page (maths in
    `src/lib/moneyReport.ts`): booked (prices after promo discounts + cash fees), received online
    (`amount_paid`) vs cash (completed cash-to-driver trips: what the driver collected), outstanding;
    driver payouts (stored `driver_payout`) vs our share (price − payout; of which company-paid
    costs and our commission), cash booking fees, ferries (`bookings.pass_through`, recorded from
    2026-11-12 only), night premium; cash collected by drivers and what is still to settle /
    already settled (the `/admin/payouts` maths, `settlementUsd()`); refunds owed / paid / still to
    pay / kept (`booking_refunds`); promo discounts split ours vs drivers' and per code;
    breakdowns by service, vehicle class, top 10 routes and tours, and driver. Simple CSS bars.
    **CSV** (`/admin/reports/export`, admins only, BOM + formula-safe `toCsv()`): one line per
    booking in the period with every number and why it is or isn't in the totals; no traveller
    names, emails or phones.
  - **Códigos promocionales / Promo codes** (`/admin/promos`, linked from Precios y catálogo and the
    report): create, edit (in-page confirmation when the discount changes) and switch off / on
    (confirmation), usage (trips, cancelled left out) and what each code cost, split ours vs drivers'.
    Rules: §6.7 and `docs/PRICING.md` §9. The booking page shows the code and the price before it.

### 4.3 Driver portal (`/driver`, driver role)
KYC document upload, view open jobs and ask for them at the listed payout ("Lo quiero"; no bidding since 2026-12-19), assigned trips,
on-duty toggle (Phase 3), trip chat (Phase 4).

**Driver requests and invitations (Jorge, 2026-12-01, migration 0063).** A public recruiting page,
"Conduzca con nosotros" (`/es/conduzca-con-nosotros`, `/drive-with-us`; footer → Partners, the
Contact and Our drivers pages link to it), lists what drivers get (up to 80% of every trip, with
costs like ferry tickets paid in full on top; choose the trips they want; booked ahead; own
calendar; ratings and home base give priority), what they need (licence, hoja de delincuencia ≤ 30
days, vehicle with INS, Dekra and marchamo; ICT optional, a badge) and a short form: name,
WhatsApp, email, where they live (the pricing hubs + southern Nicoya + other), vehicle type (the app's
categories with "or similar" examples, or none yet), passenger seats, ICT permit (yes / in progress
/ no), languages, iPhone or Android, and consent to be contacted. No documents (those go in the app).
The request is saved in `driver_leads` (one row per email; sending again updates it, a dismissed one
stays dismissed) and the team gets a **Solicitud de conductor** alert (§4.8). In the admin,
**Conductores → Solicitudes de conductores** (`/admin/drivers/requests`, counted in the side menu's
drivers badge) lists New, Invited and Signed up (a driver account with the same email; nothing
stored), plus Dismissed. **Invitar / Reenviar** emails the invitation from hello@ (Spanish, or English
if they used the English form): the four steps (download, sign in with this email and the 6-digit code,
profile and documents, our review), the app link for their phone (both when unknown), install help
while the apps are test builds, and the company WhatsApp. **WhatsApp** opens the same message on the
admin's phone to send by hand. **Descartar** hides a request (asks first, sends nothing). A box at the
bottom invites a driver who never filled the form. The app links live in `DRIVER_APP_LINKS`
(`src/lib/driverLeads.ts`): today the TestFlight link and the Android test build; at launch replace
both with the App Store and Google Play links and set `testing: false`. Tests: `npm run
test:driver-leads`.

### 4.4 Client account (`/account`, client role) — not built yet
Today travellers don't need an account: each trip request gets a private trip page
(`/trip/<code>`, linked in the confirmation email) with bookings, status, driver and chat.
`/account` is planned for repeat travellers; `src/proxy.ts` already keeps its session fresh.
Bookings, payment status and balance due, trip chat (Phase 4).

### 4.5 Trip chat and contact privacy (Jorge, 2026-11-10)
- **Drivers never see the traveller's phone or email.** Not on the driver portal, the driver app,
  `/api/v1`, pushes or emails to drivers (the driver trip page used to show the phone from the day
  before; removed). Drivers see the traveller's first name + last initial ("Emily R.";
  `passenger_short_name()` in `my_trips()`, letters only, migration 0035), the text for the name
  sign (§4.6) and talk
  to them in the trip chat, or call our team. Admins keep full access. Booking fields the assigned driver can read through
  `my_trips()` (`flight_or_hotel_notes`, `driver_notes`; plus `client_notes`, which drivers don't
  see) have contact details hidden on every write (trigger `bookings_guard_notes`, migration 0034), the original kept for admins.
  What travellers see of the driver — the first word of their name and the car's make and model,
  colour and plate — is refused when it carries a phone number, email or link, like the bio
  (website and app check first; database triggers `profiles_guard_name_contact` and
  `driver_vehicles_guard_contact`, migration 0065).
- **One chat per booking** between the traveller and the currently assigned driver; our team reads
  every thread and can write. Before a driver is assigned the traveller can already write (our team
  answers). Open until **48 hours after the trip ends** (`completed_at`, or the pickup + 12 h, or, on a
  multi-day booking made before they were retired, + its days, `src/lib/chatRules.ts`), then read-only for travellers and drivers; closed
  at once if the booking is cancelled. Text only.
- **The driver reads from their assignment on** (Jorge, 2026-12-19, migration 0072): a newly
  assigned driver sees only messages sent since they were assigned (`bookings.driver_assigned_at`,
  stamped by the database whenever the driver changes; nobody can set it by hand), never what the
  traveller and our team (or a previous driver) said before. A suspended or rejected driver reads
  no chat at all. Same rule in the database (`trip_chats_select`, `my_chat_unread()`) and on the
  server (`load()` in `src/app/chat/actions.ts`). The traveller and our team read the whole thread.
- Shown in three places: the customer app (trip → Chat), the private trip page `/trip/<code>` (in
  the trip's language) and the driver app / driver portal trip page. New messages are checked every
  8–10 s while the chat is open (polling; travellers on the web have no account, so Supabase
  Realtime isn't used). Unread badges: customer app (trip → Chat, `unreadChat` in
  `/api/v1/client/trips`) and driver app trip cards (`my_chat_unread()`).
- **Hide and flag:** the server replaces phone numbers (also spaced, dotted or written "ocho ocho…"),
  emails (also "juan at gmail dot com"), links / domains and @handles or WhatsApp / Instagram /
  Telegram / Facebook mentions with a handle or number by "[hidden]" ("[oculto]" for Spanish
  readers) before storing (`src/lib/contactFilter.ts`, cases in `npm run test:filter`); the sender
  sees "For your safety, contact details are hidden. Use this chat or call our team." The original
  goes to `contact_flags` (admins only). The database applies a simpler copy as a backstop
  (`hide_contact_details()`). Nobody can insert into `trip_chats` directly: every message goes
  through the server (`sendChat()` / `POST /api/v1/chat/<booking>`). Our team's own messages are
  not filtered.
- **Notifications:** each new message pushes the other side in their language: travellers in
  `trips.language`, drivers in Spanish unless they use the app or portal in English
  (`profiles.app_lang`, saved when they open a chat). Travellers without the customer app get **one
  email** once messages have stayed unread 10 minutes (then nothing more until they read), linking to
  their trip page (`src/lib/chatEmails.ts`, `/api/cron/chat-unread`, run every 5 minutes by the
  "Driver ETA check" GitHub Action). Drivers get an email only if no push reached a phone; the team
  is emailed as before.
- **Report, block and the chat rules** (Google Play rule for 1:1 chat, Jorge 2026-12-29, migration
  0073, `src/lib/chatSafety.ts`, cases in `npm run test:chat-safety`). Travellers and drivers have a
  **"⋯" menu** in the chat (customer app: the chat screen's header; driver app: next to the chat
  title; website trip page and driver portal: the top of the chat box) with:
  - **Report / Reportar**: a reason from a fixed list (harassment or abuse, threats, sexual or
    inappropriate content, asking for contact details or payment outside the app, something else)
    and an optional note (≤ 500 characters, only our team reads it, so it's kept as written). Stored
    in `chat_reports`, listed on `/admin/flagged` ("Mensajes marcados") with who reported, the
    booking ref, reason, note, time and the last 5 messages before the report; "Marcar como
    atendido". The team gets one alert per report (`chat_report`, below). At most 5 reports per
    booking per person a day.
  - **Block / Bloquear** (after an in-screen confirmation): while the block is active neither the
    traveller nor the driver can write (`sendChat()` refuses and the database's
    `post_chat_message()` too); both see a banner telling them to contact our team on WhatsApp or by
    phone. **Our team can always write.** Travellers can block once a driver is assigned. A block is
    between the traveller and that driver: a newly assigned driver starts with an open chat. The
    team is alerted (`chat_report`) and lifts it with **"Desbloquear"** on `/admin/flagged` or on the
    booking's chat.
  - **Chat rules before the first message:** a short text (no abuse, threats, harassment, hateful or
    sexual content, no contact details or payment outside the app; reports, blocks and suspensions)
    with a link to Terms §11 and "I agree / Acepto las reglas". Recorded in `chat_rules_acceptances`:
    **drivers once per account, travellers once per trip** (they use their private trip link, often
    without an account, so the trip is what we can recognise). `sendChat()` refuses without it; the
    team needs none. Changing the wording enough to ask again = new `CHAT_RULES_VERSION`.
  - Before the migration has run (the minutes after a deploy) the chat works as before.
- **Chat notifications skip a suspended or rejected driver** (2026-12-29): no push with the message
  text and no "new message" email unless the driver's `kyc_status` is `approved`
  (`notifyDriver()` in `src/lib/chatRules.ts`); the traveller and the team are notified as before.
- **"Call our team" / "Llamar a nuestro equipo"** (phone + WhatsApp, `NEXT_PUBLIC_WHATSAPP_NUMBER`)
  under every chat and on the driver app trip screen. Later PRs: masked "Llamar al cliente" calling
  (Twilio; the contact row is ready for it) and optional translation.

### 4.6 Name sign at the pickup (Jorge, 2026-11-11, migration 0040)
The driver meets the traveller holding a sign (at the airport: at arrivals, with a whiteboard).
The traveller chooses what it says.
- **What the sign says, in this order** (one rule: `pickup_sign()` in the database, mirrored by
  `signShown()` in `src/lib/sign.ts`):
  1. the traveller's **own text**, if they wrote one (`bookings.sign_text`);
  2. else, if they ticked **"Don't show my name" / "No mostrar mi nombre"**
     (`bookings.sign_hide_name`): the brand name, **"Costa Rica Private Transfers"**;
  3. else their **first name + last initial** ("Emily R."), or the brand name when the name they
     gave has no letters.
- **The text:** optional, at most 40 characters, one line, trimmed. Phone numbers, emails and
  links are **refused** (not hidden as in notes: "[hidden]" on a sign helps nobody), with the same
  check as the message for the driver (`hasContactDetails()` on the server and in the app,
  `no_contact_details()` in the database as a backstop; a website on any common domain such as
  .net, .travel or .tours counts as a link, migration 0067). Stored explicitly as two columns:
  `sign_text` NULL = nothing written, and the boolean for "no name"; the two are never set together.
- **Where the traveller sets it:** the ride builder on the website (summary step, under the flight
  number) and the app's "Your ride" screen: "Name on the sign" / "Nombre en el rótulo" with the hint
  "Your driver waits with a sign. Leave it empty and it will show your first name and last initial."
  and the "Don't show my name" tick. **After booking** they can change it on the private trip page
  and in the app's trip screen **until the driver taps "I'm on my way"**; after that it is
  read-only (`saveSign()` in `src/app/trip/[token]/actions.ts`, `POST /api/v1/client/sign`). Rides
  only: day tours have no sign field (their drivers see the short name).
- **What the driver sees:** one computed value, `my_trips().sign_text` (the last column, so
  older driver app builds keep working and keep showing the short name), shown large as
  **"Rótulo"** / "Sign" at the top of the travellers section in the driver app and on the driver
  portal's trip page. Drivers still never get the full name, phone or email and still read 0 rows
  from `bookings` and `trips` (`npm run test:db`). The job board does not show the sign.
- **Team:** the admin booking page shows the sign and which of the three cases it is.
- **Emails:** "request received" (when the request has a ride) and "ride confirmed" say the driver
  will wait with a name sign and that it can be changed on the trip page.
- Older customer app builds don't send the field: their bookings get the default (short name).

### 4.7 Automatic messages: day-before reminder, low-rating alert, return-ride suggestion (2026-11-12, migration 0045)
Three messages the system sends by itself. Rules in `src/lib/automationRules.ts` (cases in
`npm run test:automations`), texts in `src/lib/travellerMessages.ts` (traveller, EN/ES) and
`src/lib/automationMessages.ts` (driver and team). All "Costa Rica time" is UTC−6. "Quiet hours"
are 9 PM–7 AM Costa Rica time, as for the rating reminder. Each is marked in the database
**before** it is sent and only the call that marked it sends, so none can go out twice.
- **1. Day-before reminder** (`src/lib/dayBeforeReminders.ts`, `/api/cron/trip-reminders`): for
  every booking that is `confirmed` with a driver assigned, when the pickup is **20 to 28 hours
  away** and it is not quiet hours, ONE push + email to the traveller (in `trips.language`) and ONE
  push + email to the driver (Spanish, or English if `profiles.app_lang = 'en'`). A driver who is suspended or rejected but still assigned gets no reminder (2026-12-30); the traveller still does. If the whole
  20–28 h window falls in quiet hours (pickups between about 1 and 3 AM), it goes out at 7 AM,
  still before the pickup. Bookings **confirmed less than 20 hours before the pickup** get none
  (`bookings.confirmed_at`, stamped by trigger whenever the status becomes confirmed; the
  confirmation was just sent). Marked in `reminder_traveller_at` / `reminder_driver_at`; when the
  team assigns another driver, `reminder_driver_at` is cleared so the new driver gets theirs.
  - Traveller: date and time, pickup place, driver's first name, the car exactly as the trip page
    shows it (make/model + year, colour, plate), the name-sign text, at airports the arrivals
    promise (sign, flight tracking, 60 minutes), and the trip page (chat, "Call our team").
    Day tours: the pickup place they gave and the time our team confirmed (or, without a place,
    a request to write it in the trip chat). Never the driver's phone.
  - Driver: time, pickup and drop-off, travellers and bags, sign text, flight / hotel notes, notes
    for the driver, extras, the day-tour pickup place, and the ferry / Drake Bay boat / "collect cash" flags as the driver app
    shows them. Built only from what `my_trips()` already gives the driver: never the traveller's
    full name, phone, email or any price (the cash amount stays in the app).
- **2. Low-rating alert** (`src/lib/lowRatingAlert.ts`): when a rating of **1–3 stars** is saved
  (trip page and app both go through `rateDriver()`), our team is emailed at once at
  `ADMIN_NOTIFY_EMAIL`: booking ref, route, date, driver, stars, comment and a link to
  `/admin/bookings/<id>`. **In Spanish** with the admin pages' words ("Calificación baja", "Reserva",
  "Ruta", "Conductor", "Abrir la reserva"), or in English when the admin whose profile has the
  `ADMIN_NOTIFY_EMAIL` address uses English (`profiles.app_lang = 'en'`; Jorge, 2026-11-12). Once per
  rating (`driver_reviews.team_alerted_at`); the hourly job re-sends any from the last 2 days that
  didn't go out. Since 2026-11-12 also pushed to the team's phones (§4.8). The driver is never told.
- **3. "Book your return / a day tour"** (`src/lib/tripFollowup.ts`, `/api/cron/trip-followups`):
  ONE email (no push) after a completed **ride**, from **7 AM the next day** (Costa Rica calendar
  day; never the day of the rating request) and at the latest on the second day after; later than
  that it is skipped. It links to the ride builder with the way back filled in (`/?from=&to=`
  swapped, §4.1 shareable links; `/es` for Spanish) and, where the ride ended in a region with day
  tours, up to two tours with their live "from" price (the site's 4+ travellers rate in the default
  season). **Skipped** (and marked, never looked at again) for day tours, drop-offs at the SJO / LIR
  airport, a traveller who already has a later ride on the reversed route (same email, not
  cancelled), who unsubscribed, who rated the ride 3 stars or less, or has no email. Marked in
  `bookings.followup_sent_at`.
- **Promotional emails and unsubscribing** (`src/lib/promoEmail.ts`): the follow-up is the first
  **promotional** email; every promotional email must go through `sendPromotionalEmail()`, which
  skips addresses in **`email_optouts`** and adds a signed unsubscribe link (`/unsubscribe`, one
  button, with "I unsubscribed by mistake") plus `List-Unsubscribe` / `List-Unsubscribe-Post`
  headers (one-click in Gmail / Apple Mail, `POST /api/unsubscribe`). The link is signed with
  `UNSUBSCRIBE_SECRET` (Vercel), or `CRON_SECRET` when that isn't set; changing it breaks older
  links. Booking emails (confirmations, reminders, rating requests, chat) are never affected. The
  privacy pages (EN/ES) describe this.
- **"Don't send me suggestions after my trip" / "No me envíen sugerencias después de mi viaje"**
  (Jorge, 2026-11-12): a tickbox, **unticked by default**, with the hint "Emails about your bookings
  still arrive.", in the website checkout (`src/components/TripSummary.tsx`), the app's ride
  "Your ride" step and tour "Review and send" step, and the admin manual booking form ("El viajero
  no quiere sugerencias después del viaje"). Sent as `noSuggestions: true`; the server adds the
  email to `email_optouts` with source `booking`. Unticked or missing (older apps) changes nothing,
  and never takes anyone off the list.
- **When they run:** the hourly `reviews` job of the GitHub Action `.github/workflows/eta-check.yml`
  (minute 7), with Vercel Cron once a day as a backstop (`vercel.json`: 08:00 and 08:30 Costa Rica).
- **Day-tour pickup place** (Jorge, 2026-11-12, `bookings.pickup_place`): new tour bookings ask
  "Where should we pick you up?" / "¿Dónde lo recogemos?" with the hint "Your hotel or address in
  {region}. Our team confirms the pickup time." (website checkout, app tour review; required there;
  optional in the admin manual form). One line, up to 120 characters, phone numbers / emails / links
  **refused** (server message, and the database constraint `bookings_pickup_place_shape`). Older apps
  that don't send it still book. Shown on the traveller's trip page and app trip screen, in the
  assigned driver's trip (`my_trips().pickup_place`, last column; driver portal "Recogida", driver
  app route "Recogida"), in both day-before reminders, and on the admin booking page. The job board
  never shows it. Rides keep using `origin`. Since 2026-11-12 the team can change it on the booking
  page and every change is logged (`places`, migration 0056; §4.2).
- **Admin booking page** (read-only): "Lugar de recogida" on tours and "Mensajes automáticos" (when
  each reminder and the return suggestion went out or was checked). The pickup place is editable
  since 2026-11-12 (§4.2, migration 0056). **Still to build:** "Team alerted" on a review
  (`team_alerted_at`), "Confirmed at" (`confirmed_at`), and a list of unsubscribed addresses
  (`email_optouts`, admins can read it) with a way to add or remove one by hand.
- The new `bookings` columns (`confirmed_at`, `reminder_*_at`, `followup_sent_at`, `pickup_place`)
  are not in the change history's list (`log_booking_changes()`, migration 0044), so they never
  add history rows (`npm run test:db`).

### 4.8 Team alerts on the team's phones (CRM part 6, Jorge 2026-11-12, migration 0053)
Jorge will have a night team; urgent problems must reach their phones, not only email. Every team
member is a full admin (no limited roles) and admins have no mobile app, so the **admin site is
installable** ("CRPT Admin": `public/admin-app/manifest.webmanifest`, scope `/admin`, brand icons)
and receives **Web Push** through a plain service worker (`public/admin-sw.js`: shows the
notification, a tap opens the admin page it points to). No new dependency: the encryption
(RFC 8291, aes128gcm) and the VAPID signature (RFC 8292, ES256) use Node's `crypto`
(`src/lib/webPush.ts`, checked against both RFCs' examples in `npm run test:alerts`).
- **One sender:** `sendTeamAlert(kind, …)` (`src/lib/teamAlerts.ts`, core in
  `src/lib/teamAlertCore.ts`, rules and texts in `src/lib/teamAlertRules.ts`): the email to
  `ADMIN_NOTIFY_EMAIL` as before + a push to every admin phone that wants this kind and isn't in
  its quiet hours. **Once only:** each alert is claimed first in `team_alerts` (kind + key unique),
  and the scheduled ones also keep their own mark on the booking/review.
- **Alerts** (push text in Spanish: ref, route, Costa Rica time, the traveller's initial at most —
  never their phone, email or full name; the tap opens `/admin/bookings/<id>`):
  | Kind | When | Once per |
  |---|---|---|
  | Conductor atrasado (`late_driver`) | live traffic says 20+ min late (`src/lib/eta.ts`); never once the driver has been at the pickup (`bookings.arrived_at`) or while the car is within 300 m of it | booking (`late_alert_at`) |
  | Sin ubicación del conductor (`no_location`) | pickup within 60 min, no position from the driver; never once the driver has been at the pickup | booking (`late_alert_at`) |
  | Sin conductor (`no_driver`) | pickup within 12 h, no driver, booked 30+ min ago (5-minute run of `/api/cron/eta`) | booking (`no_driver_alert_at`) |
  | Reserva para hoy (`tonight`) | a website/app request with a pickup within 12 h (instead of the plain new-request push) | request |
  | Conductor retirado (`driver_removed`) | the team removes or replaces a driver (§4.2); not pushed to the admin who did it | removal |
  | Calificación baja (`low_rating`) | 1–3 stars (§4.7) | rating (`team_alerted_at`) |
  | Solicitud nueva (`new_request`) | any other website/app request | request |
  | Solicitud de conductor (`driver_lead`) | a new request on the "Conduzca con nosotros" form (§4.3); the driver's initial, area and vehicle; opens `/admin/drivers/requests` | request (not when the same email sends again) |
  | Problema con un pago con tarjeta (`payment_problem`) | a card hold expired before it was charged (§6.4): nothing was collected, the booking shows "to pay" again; booking refs, opens the booking (migration 0064). Also (2026-12-30) a refund made in Stripe on a booking still active here, or one that couldn't be recorded by itself (§6.4) | Stripe payment (refunds: charge + refunded total) |
  | Conductor suspendido con viajes (`driver_paused`) | the team suspends or rejects a driver who still has trips to do: the email lists each trip (ref, date, route) to reassign; the page shows the same list to the admin who decided, who gets no push; opens `/admin/dispatch` (migration 0072, `src/lib/driverPausedAlert.ts`) | decision |
  | Viaje sin terminar (`trip_overdue`) | a trip still "in progress" 4 h after its expected arrival: location sharing has stopped; confirm with the driver and complete it by hand (nothing is completed automatically). 5-minute run of `/api/cron/eta`, `claim_overdue_trips()` (migration 0072) | booking (`overdue_alert_at`) |
  | Chat reportado o bloqueado (`chat_report`) | a traveller or driver reports the trip chat (reason in Spanish; the email adds the note) or blocks it (contact both and coordinate the trip; "Desbloquear" lifts it). Never the traveller's name or contact details, never the note in the push. Opens `/admin/flagged` (migration 0073, `src/app/chat/actions.ts`) | report / block |
  Requests the team enters by hand send no alert. Without VAPID keys only the email goes.
- **Per admin** (`/admin/alerts`, link "Alertas en este teléfono" at the bottom of the side menu):
  switch on / off for this phone, "Enviar una prueba" (only to the phones of the admin who pressed
  it), which kinds they want and optional quiet hours (Costa Rica time). Default: everything on, no
  quiet hours. On an iPhone not yet added to the home screen the card shows the "Add to Home Screen"
  steps (Apple allows web push only from home-screen apps, iOS 16.4+).
- **Tables** (RLS §7.7): `admin_push_subscriptions` (admin, endpoint, keys, label, created_at,
  last_success_at, failures; admins add/remove their own via `register_admin_push()` /
  `unregister_admin_push()`, **nobody reads it through the API**; the server sends with the service
  role, deletes a phone on 404/410 or after 30 failures in a row, and skips anyone no longer admin),
  `admin_alert_prefs` (own row only), `team_alerts` (admins read, server writes).
- **Settings in Vercel:** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`
  (`mailto:` the team address); `NEXT_PUBLIC_VAPID_PUBLIC_KEY` is accepted but not needed (the page
  passes the public key to the browser).

---

## 5. Catalog data (USD)

All base prices are in **USD**. CRC is a display conversion only.

### 5.1 Transfer hubs
SJO Airport / San José · Liberia Airport (LIR) · La Fortuna / Arenal · Manuel Antonio ·
Monteverde Cloud Forest · Sierpe Boat Dock (Osa) · Drake Bay (via Sierpe boat) ·
Puerto Viejo (Caribbean) · Tamarindo / Guanacaste · **Puerto Jiménez (Osa)** (id `PuertoJimenez`,
Spanish "Puerto Jiménez (Osa)", region Osa / South Pacific; added 2026-11-12, migration 0055)

**Puerto Jiménez** (Jorge, 2026-11-12): the town on the road side of Corcovado, with the small
PJM airstrip. Priced and timed like every other town: road km and door-to-door minutes per town
pair in `src/lib/catalog.ts`, Osa area factor 1.15 (`hub_pricing`, same as Sierpe and Drake Bay),
season multipliers from the database. Drive times = the Sierpe road to Palmar Norte, then the
Inter-American Highway to Chacarita and Route 245 round the Golfo Dulce (about X ↔ Sierpe +
105 min). Drake Bay ↔ Puerto Jiménez is the drive to the Sierpe dock + the boat, like every
other town (no road into Drake Bay is sold). Drivers can choose it as their home base. Typed
places nearest to it (Matapalo, Carate road, Golfito) take its area factor and the Osa
suggestions. The Osa day tour starts and ends there. One route page pair: SJO ↔ Puerto Jiménez.
Numbers below are **for Jorge to review** (Standard class, green season, one way; Economy ×0.90,
Minivan ×1.20, 4x4 ×1.30, Van ×1.35; the pickup town's area factor applies, so leaving Puerto
Jiménez costs 15% more than arriving). **SJO ↔ Puerto Jiménez is the exception: since 2026-11-12
it has a pinned price** (§6.1 "Pinned route prices", migration 0058), the same in both
directions, shown in the SJO row and in the table under this one:

| Pair | Road km | Door to door | To Puerto Jiménez | From Puerto Jiménez |
| :--- | ---: | ---: | ---: | ---: |
| SJO | 370 | 6 h 00 | **$499 pinned** (formula $423) | **$499 pinned** (formula $486) |
| LIR | 475 | 8 h 20 | $595 | $622 |
| La Fortuna | 455 | 8 h 40 | $526 | $605 |
| Manuel Antonio | 220 | 4 h 05 | $269 | $309 |
| Monteverde | 410 | 7 h 30 | $474 | $545 |
| Sierpe dock | 135 | 2 h 00 | $197 | $197 |
| Drake Bay (road to Sierpe + 75 min boat) | 135 | 3 h 15 | $197 (+ boat with the 4x4 + boat option) | $197 |
| Puerto Viejo | 545 | 9 h 45 | $618 | $711 |
| Tamarindo | 470 | 8 h 50 | $595 | $623 |

Daytrip (COMPETITORS §2b, 2026-10-14): SJO → Puerto Jiménez Sedan $530, Sedan Lite $518, MPV
$582, Van $639, 5 h 35. Our formula gives $423 / Economy $381 / Minivan $508 / Van $571, i.e.
about 20% under Daytrip's Sedan: Daytrip charges Osa a scarcity premium on top of distance.
**Jorge, 2026-11-12: "a little under Daytrip".** So SJO ↔ Puerto Jiménez is pinned about 5% under
Daytrip's matching class, the same in both directions (green-season base; the season
multipliers, night premium and everything else apply on top as on any ride; edited at
`/admin/pricing` → "Precios fijos por ruta"):

| Our class | Daytrip's class | Daytrip | **Pinned (both ways)** | vs Daytrip | Formula SJO → PJ | Formula PJ → SJO |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: |
| Economy | Sedan Lite | $518 | **$489** | −5.6% | $381 | $438 |
| Standard | Sedan | $530 | **$499** | −5.8% | $423 | $486 |
| Minivan (MPV) | Compact MPV | $582 | **$549** | −5.7% | $508 | $584 |
| 4x4 | none (their SUV seats 1–2: $530) | — | **$585** | — | $550 | $632 |
| Van | Van | $639 | **$605** | −5.3% | $571 | $657 |

The 4x4 sits two thirds of the way from the Minivan to the Van, as its factor does (1.20 / 1.30 /
1.35). Note that for the three bigger classes the pinned price is **lower** than the formula was
for rides leaving Puerto Jiménez (the formula added the Osa area factor there and came out above
Daytrip's van); for Economy and Standard it is higher in both directions. The other Puerto
Jiménez pairs in the table above still use the formula. Not added: Puerto
Jiménez to the Tárcoles / Carara stop lists (the flat list would also offer them on Sierpe ↔
Puerto Jiménez and Manuel Antonio ↔ Puerto Jiménez); Jorge can add it at `/admin/pricing`.

### 5.2 Sightseeing stops
Since 2026-11-09 (pricing build step 5, migration 0021) a stop's price is **computed**, not typed.
Two parts (Jorge: "tours are not just a drive"):
- **Driver's part** = `minutes at the stop × waiting rate ($20/h) + detour km × per-km + detour minutes × per-hour`,
  rounded to whole dollars (`stopPriceCents()` in `src/lib/catalog.ts`).
- **Tour part, per person** (`tour_price_pp`): guide, entrance, activity, priced like the tours on
  costaricatravelplanner.com (internal reference only; never named on the site). 0 for a plain stop.
  Group price = `stopTotalCents(stop, pax)`. Rates and inputs at `/admin/pricing`. At today's rates:

| ID | Name | At the stop | Detour (there and back) | Driver part | Tour part / person |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `tarcoles` | Tárcoles Crocodile Bridge | 45 min | on the way | +$15 | — |
| `carara` | Carara National Park Scarlet Macaw Walk | 90 min | 2 km / 5 min | +$33 | $45 (to confirm) |
| `poas` | Poás Volcano Crater & Doka Coffee Estate | 120 min | 24 km / 40 min | +$68 | $55 (to confirm) |
| `rioceleste` | Río Celeste Waterfall Hike (Tenorio Volcano NP) | 120 min | 18 km / 35 min | +$62 | $35 (to confirm) |
| `sloth` | La Fortuna Sloth & Wildlife Sanctuary Trail | 75 min | in town | +$25 | $30 (to confirm) |

Notes:
- Stops are **optional paid extras** ("Add a stop (optional extra)", each card "+$X · adds N min",
  season-adjusted). Each stop lists the hubs it sits between (`sightseeing_stops.corridors`,
  edited at `/admin/pricing`). **Rule (built 2026-11-08, pending Jorge's confirmation, §9 #4):** a
  stop is offered only when **both** pickup and drop-off are on its list; a stop with a single hub
  is in that town and is offered on any ride to or from it; no stops on the Sierpe ↔ Drake Bay
  boat (`stopFitsRoute()` in `src/lib/catalog.ts`). Current lists (migration 0011): Tárcoles &
  Carara — SJO, Monteverde, Manuel Antonio, Sierpe, Drake Bay; Poás — SJO, Arenal; Río Celeste —
  Arenal, LIR; Sloth trail — Arenal. Known gap of a flat list: Tárcoles/Carara also show on
  Manuel Antonio ↔ Sierpe/Drake Bay and SJO ↔ Monteverde, which need a detour.
- Park entrance fees: chosen per stop in /admin/pricing as free (no ticket, e.g. Tárcoles),
  included in our stop price, or paid at the gate; the card says which.
- **Add your own stop (Jorge, 2026-11-12, migration 0057, `src/lib/customStops.ts`; `docs/PRICING.md` §5.1).**
  On a ride (not on day tours), next to the catalog stops: "Add your own stop" / "Agregue su propia
  parada". The traveller searches any place with the same place search as pickup and drop-off
  (Google, Costa Rica only; not our towns) and picks how long to stay: 30 min, 1 h, 1 h 30, 2 h or
  3 h. Website (step 3 of the ride builder) and customer app ("Stops along the way" panel).
  - **Price of each own stop = the driver's part of a catalog stop, with the same code**
    (`stopPriceCents()`): minutes there × the waiting rate (`pricing_settings.wait_per_hour`, $20/h
    today) + extra road km × per-km + extra driving minutes × per-hour (the ride formula's rates),
    rounded to whole dollars; then the season multiplier, like every stop. **Not** multiplied by
    the vehicle or area factor and **not** by the night premium (catalog stops aren't either). No
    tour part, no guide, no company-paid cost: the card says "Entrance tickets not included; paid
    at the place" / "Entradas no incluidas; se pagan en el lugar".
  - **Extra driving** = Google's road route pickup → stops in the traveller's order → drop-off,
    minus the direct route. Stop *n* is charged what it adds on top of the stops before it (the
    route through stops 1..n minus the route through 1..n−1; never negative), so each card shows
    its own price. Catalog stops keep their fixed detours and are not part of that route. One
    cached Google Routes request per own stop, plus the direct route (also asked between two of
    our towns, whose ride price still comes from our own tables).
  - **The server is the only source of the price.** A request carries only the Google place id,
    the name the traveller saw and the minutes (`customStops` on the ride's item); the server looks
    each place up again, measures the detours and prices everything (`resolveCustomStops()` in
    `src/lib/googleMaps.ts`, `priceItem()`); anything else sent about a stop is ignored.
  - **Limits** (`pricing_settings.custom_stop_max` / `custom_stop_max_wait_min` /
    `custom_stop_max_detour_min`, edited at `/admin/pricing` → "Paradas propias del cliente";
    assumed values, §9 #25): at most **3** own stops per ride; at most **4 hours at stops in
    total**, own and catalog stops together (a ride with catalog stops only is never refused by
    it); at most **90 minutes of extra driving** for all own stops. Also refused: the same place
    twice (or the pickup / drop-off as a stop), a stop around Drake Bay (boat only), a stop that
    adds a ferry crossing, and any own stop on Economy (a direct ride). A refusal is friendly and
    points to our team ("For a longer route, message us and we'll quote it." / "Para un recorrido
    más largo, escríbanos y le cotizamos.") with the WhatsApp link; the ride can't be added or
    sent until the stops are changed.
  - **Money:** the whole amount is shared with the driver by the usual commission (80% to the
    driver today), exactly like a catalog stop's driver part; a promo code discounts it like the
    ride (50/50); the cash booking fee is charged on the total as always.
  - **Time:** the extra driving is part of the ride's drive time (`bookings.drive_minutes`, the
    summary's "Driving"), the minutes there are stop time; the dispatch calendar, the driver's
    "Arrives approx." and driver matching count both (§6.5).
  - **Who sees what:** the trip summary, the request email, the trip page and the customer app list
    the stops by name with their time; the team's booking page lists each own stop with a map
    link, its time, detour and price before the season; drivers (job board, offers, trip screen,
    website and app) see the name, the time there, the order and Waze / Google Maps buttons,
    never a price (the database removes every stop's `price` before a driver sees the list).
  - **Team's trip edit (§4.2):** own stops are kept. When the pickup or drop-off changes, their
    detours are measured again on the new route (drive time and saved detours follow at once) and
    "Usar el precio nuevo" prices them there; if they no longer fit the limits, the price is kept
    with the usual warning and the stops stay as saved. The manual booking form has no own-stop
    field yet (the team adds catalog stops there as before).
  - **Cost and abuse:** routes and places are cached for 30 days, the page and the app wait 0.4 s
    before asking, a stop that is clearly too far even in a straight line is refused without
    asking Google, and a new combination costs at most 4 route requests (the direct route + one per stop); Google Cloud's daily caps
    (`docs/PRICING.md` §3.1) are the backstop. Share links don't carry own stops.
- **Poás + Doka at 120 min is tight.** Poás requires advance timed-entry tickets, and adding Doka
  makes it two separate visits. Consider splitting it into two stops or extending the time.

### 5.3 Vehicle classes
Priced by the ride formula (§6.1) × the class factor; flat base rates retired 2026-11-09.

| ID | Class | Example models (shown as "… or similar") | Factor | Pax | Luggage | Use case |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `economy` | Economy Sedan | Toyota Yaris | 0.90 | 1–3 | 3 suitcases | Spanish-speaking driver, direct ride (no stops) |
| `sedan` | Standard Sedan | Toyota Corolla | 1.00 | 1–3 | 3 suitcases | Best value; default choice |
| `suv` | Minivan (MPV) | Mitsubishi Xpander | 1.20 | 1–4 | 4 suitcases | Roomy for 4 + bags |
| `4x4` | Executive 4x4 | Toyota Prado | 1.30 | 1–4 | 4 suitcases | Osa / Monteverde roads |
| `van` | Private Van | Toyota HiAce | 1.35 | 1–10 | 10 suitcases | Families & groups |
| `sierpe_combo` | 4x4 transfer + Sierpe river boat | Toyota Prado | 1.30 + $75 boat | 1–4 | Wet/dry assist | Drake Bay / Corcovado |

**Example models, always "or similar" (Jorge, 2026-11-11, migration 0039).** Every category has
example models in `vehicle_classes.example_models`, edited in `/admin/pricing` ("Modelos de
ejemplo"). Travellers see them under the category name as **"Toyota Prado or similar"** /
**"Toyota Prado o similar"**: on the website's vehicle cards, in the client app's vehicle list and
on its "Your ride" screen. The words "or similar" are added by the code (`orSimilar()` in
`src/lib/catalog.ts` and `apps/client/src/format.ts`), never typed into the database, so a model
is never shown as a promise. The category **names stay short** and no longer carry model names
("Executive 4x4 (Prado / Fortuner)" → "Executive 4x4", "Private Toyota HiAce / Hyundai Staria" →
"Private Van"; Spanish "4x4 Ejecutivo", "Van privada"). The seeded examples above are a first
proposal; leaving the field empty hides the line for that category.

**The customer app's Rides home lists the vehicle types (Jorge, 2026-11-11, mockup "C").** Under a
dark green band (menu, Rides | Day tours switch, the headline in white; the same band on the Day
tours side) and the From / To card that overlaps its edge, "Choose your ride" shows every
category that an ordinary route offers: a small drawing, the name, "Toyota Prado or similar",
"Up to N travellers · N suitcases" and the badge. **No prices there** (nothing is priced until a
route is chosen); it says "Prices appear once you pick where to" and "The price is for the whole
vehicle, not per person". It replaced the "Popular rides" picture cards. The list is never typed
into the app: it is read from the server's price answer for one ordinary ride (SJO → La Fortuna,
one traveller, in the app's language; `vehicleClasses()` in `apps/client/src/prices.ts`) and kept
on the phone for 12 hours, so a change in `/admin/pricing` reaches the app without an update. The
4x4 + Sierpe boat combo is only offered on Sierpe / Drake Bay routes, so it is not in this list.
Tapping a type remembers it and opens "Plan your ride" (or, once a drop-off is chosen, the
vehicles with the date panel on top, below); "Choose your vehicle" then opens with it
selected when the route offers it for that group size, and with the first vehicle otherwise.

**Explore skips "Plan your ride" once the drop-off is known (Jorge, 2026-12-30).** Tapping "To"
("Where to?") with no drop-off opens the drop-off search directly; picking a place opens the
vehicles ("Choose your vehicle") with "Date, time and travellers" on top, so the traveller sets
the day first and sees the vehicles when they tap Done. With a drop-off already chosen, tapping
"To" or a vehicle type does the same. "Plan your ride" (pickup, drop-off, stops, "Popular from
SJO") opens only from the From field, the small "Change route" link under the card (shown once
a drop-off is chosen), or a vehicle type before any drop-off. The pickup keeps its default (SJO
Airport); with no pickup the app opens "Plan your ride" to set it. Back from the vehicles returns
to Explore. Prices, route, stops and the quote are unchanged (`apps/client/src/exploreFlow.ts`).

**The 4-traveller class is a minivan, not an SUV (Jorge, 2026-11-11).** A compact SUV (Aion V,
RAV4) has a sedan-size boot, so it cannot honestly carry 4 travellers + 4 suitcases; on Daytrip
such a car only qualifies for Sedan / Sedan Lite and the 4-person class is MPVs only
(`docs/COMPETITORS.md` §2b). So the class with id `suv` is sold as **"Minivan (MPV)"** (Spanish:
"Minivan (MPV)"). The id stays `suv` everywhere (bookings, quotes, share links, saved prices);
only the wording travellers see changed. Price factor, 4 travellers and 4 suitcases are unchanged.
Sedans stay at 3 travellers / 3 suitcases; the Executive 4x4 and the Van are unchanged.

#### Vehicle categories: which jobs each driver vehicle receives (built 2026-11-11, migrations 0038 and 0039)
Our team tags every driver vehicle with **one** category (`driver_vehicles.vehicle_class`) on the
driver's page in `/admin/drivers` ("Categoría del vehículo"). Bigger or more capable vehicles may
also take the jobs of the categories below them:

| Vehicle tagged | Receives jobs booked as |
| :--- | :--- |
| `economy` (economy sedan) | `economy` |
| `sedan` (sedans **and compact SUVs**) | `economy`, `sedan` |
| `suv` (minivan / MPV) | `economy`, `sedan`, `suv` |
| `4x4` (executive 4x4) | `economy`, `sedan`, `suv`, `4x4`, `sierpe_combo` |
| `van` | `economy`, `sedan`, `suv`, `van` — **not** `4x4` / `sierpe_combo` (those are about rough roads, not size) |
| `van_4x4` ("Van 4x4": a van that is also a 4x4; Jorge, 2026-11-11, migration 0039) | `economy`, `sedan`, `suv`, `van`, `4x4`, `sierpe_combo` — everything a van gets plus everything a 4x4 gets |

`van_4x4` is only a tag for driver vehicles; travellers cannot book it and it has no price.

- **Not tagged yet = not filtered by category**, exactly as before categories existed, so no
  driver was locked out when this shipped. The admin page shows "Sin categoría: recibe todos los
  trabajos" (still subject to the seat rule below).
- **Day tours are not filtered by category**: a tour booking has no vehicle class
  (`bookings.vehicle_class` is null). They do follow the seat rule.
- **Seat rule: jobs too big for the driver's vehicles are hidden (Jorge, 2026-11-11, migration
  0039).** A job is on a driver's board only if **one** of their approved vehicles has both the
  right category **and** at least as many passenger seats as travellers
  (`passenger_capacity >= passenger_count`). Both must be true on the same vehicle: a 4-seat 4x4
  plus an 8-seat van does not show a 6-traveller 4x4 job. A vehicle **without a seat number counts
  as 0 seats**, exactly as `offer_job()` has always treated it, so it shows no job that has
  travellers (the admin's driver page flags an approved vehicle without seats in red). A job
  without a traveller count is not filtered by seats. So the board never lists a job that
  `offer_job()` would refuse for seats or category with every one of the driver's vehicles.
- Where the rule is enforced: the job board (`driver_jobs()`), offers (`offer_job()` refuses a
  vehicle whose category can't serve the job or that has too few seats), and job alerts by push
  and email (`src/lib/jobAlerts.ts`, same category + seats rule, so nobody is alerted about a job
  they cannot see).
  **The team can still assign anyone**; the booking page shows a warning when the assigned
  vehicle's category doesn't cover the booked class, and on any offer in that situation.
- A driver sees their vehicle's category (read-only, with the list of jobs it receives) in the
  driver portal and the driver app, and can never change it (database trigger).
- The rule lives in one database function, `vehicle_can_serve(vehicle_class, job_class)`,
  mirrored by `src/lib/vehicleEligibility.ts` (website) and `apps/driver/src/vehicleCategory.ts`
  (driver app). `npm run test:eligibility` and `npm run test:db` check all three against the
  table above. A job class the rule doesn't know (one added later in /admin/pricing) is not
  restricted.

**Electric vehicles (Jorge, 2026-11-11, migration 0042).** Electric cars are **not** a vehicle
class and cost the **same price**: there are too few for a category, an electric car can be a
sedan, a minivan or a van, and long routes may need a charging stop. Instead:

- **A mark on the vehicle**, `driver_vehicles.is_electric` (default false), set by the team only on
  the driver's page in `/admin/drivers` (checkbox "Vehículo eléctrico", saved with the category).
  A driver's own attempt to set or clear it is ignored (database trigger `guard_vehicle_electric`,
  same idea as the category). The driver sees "Eléctrico" next to the category, read-only, in the
  driver portal and the driver app.
- **A free request at booking**: "Electric vehicle, if available" in the extras of the website
  ride builder and the app's "Your ride" step (`preferences.electric`, optional; older apps don't
  send it). It is a request, never a guarantee, and never changes the price, the category rule
  (`vehicle_can_serve`), the seats rule or the job board. When the traveller asked for one, offers made with an electric
  vehicle are listed first on the booking page (`offerRank`, Jorge 2026-11-11); the team can still assign anyone.
- **Team side**: the request appears with the other preferences on the booking; the driver and
  vehicle list marks electric vehicles ("⚡ eléctrico") and warns "no es eléctrico" when the
  traveller asked and the vehicle isn't; each offer shows the same. Information only.
- **Driver side**: the request appears in "Pidió" on the job board and the trip (portal and app).
- **Traveller side**: once a driver is confirmed, an "Electric vehicle" badge next to the car on
  the private trip page and in the app, when the assigned vehicle is marked electric.
- **Wording**: always "if available"; no environmental claims with numbers and no "zero
  emissions" promises. One FAQ entry (`src/lib/faq.ts`, `electric`).

### 5.4 1-day private tours
Since 2026-11-09 (migration 0022; Jorge: "tours are not just a drive") tours are priced **per
person, tiered by group size** like his tours on costaricatravelplanner.com (internal reference
only): private vehicle, guide, entrances and lunch included; 7+ travellers pay the 4+ rate.
Starting amounts (guesses to confirm; edited at `/admin/pricing`):

| ID | Region | Tour | Length | 1 traveller | 2–3 each | 4+ each |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `dt1` | Arenal | Arenal Volcano 1968 Lava Trails, La Fortuna Waterfall & Hot Springs | 8 h | $350 | $295 | $275 |
| `dt2` | Manuel Antonio | Manuel Antonio NP private wildlife walk + catamaran snorkel | 7.5 h | $330 | $280 | $260 |
| `dt3` | Osa | Sierpe mangrove boat safari & Caño Island snorkeling | 7 h | $375 | $300 | $275 |
| `dt4` | Monteverde | Hanging bridges, zipline & night walk | 7 h | $280 | $230 | $210 |

Driver payout on a tour = 80% of the net: `cost_pp × pax` (entrances, lunch, activities the
company pays; migration 0023) comes off first (`splitPayout()` in `src/lib/payout.ts`).
`day tour = per-person tier(pax) × pax (+ en-route upgrade) × season` (`dayTourCents()` in
`src/lib/catalog.ts`, `quoteDayTour()`). Upgrade: **Smart En-Route Transfer** (+$65 per group) —
picked up in one town, dropped at the next hotel.

### 5.5 Multi-day expeditions — retired 2026-11-11
Jorge (2026-11-11): "Get rid of the multi day tours, just keep it for transfers and single day
tours." The two packages (`md1` Corcovado 3D/2N, `md2` Classic Trifecta 7D/6N) and the three
lodging tiers are no longer sold. Migration 0043 sets every `expeditions` and `lodging_tiers` row
inactive and readable by admins only (nothing is deleted: earlier bookings and payments keep what
they point to). `/admin/pricing` shows them folded under "Retirado", read-only. Their names stay
in code only for earlier bookings (`RETIRED_EXPEDITIONS` in `src/lib/catalog.ts`).

---

## 6. Pricing logic

### 6.1 Fixed-price transfers (built 2026-11-09, `docs/PRICING.md` §4)
```
standard   = max(minimum fare, base + per km × road km + per hour × driving hours)
ride       = round_to_dollar(standard × vehicle factor × area factor)
             + vehicle extra fee
stop       = round_to_dollar(minutes at stop × wait rate/60 + detour km × per km + detour min × per hour/60)
             + tour price per person × travellers
own stop   = round_to_dollar(minutes there × wait rate/60 + extra km × per km + extra min × per hour/60)
             (a traveller's own stop, §5.2: extra = route through the stops − route before it; no tour part)
night      = round_to_cent(round_to_dollar(standard × vehicle factor × area factor) × season multiplier × night %)
             only when the pickup time is in the night window (§6.6), else 0
transfer   = (ride + Σ selected stop prices + Σ own stop prices) × season multiplier
             (season multiplier = the season's × the pickup date's busy-day factor, §6.2; 1.00 × 1.00 today)
             + night
             + ferries × (car-and-driver fare + passengers × passenger fare)
```
**Order of operations: base formula → vehicle factor (× area factor) → season → night premium →
pass-through costs.** The night premium is charged on the ride itself only (§6.6).
Area factor = the pickup town's, or an extra area's when the pickup OR drop-off is in it and
the route takes the ferry (Southern Nicoya), whichever is higher. Ferry fares (Gulf of Nicoya, per crossing on Google's
route) are added after the season multiplier and never season-adjusted.
Numbers (Jorge, 2026-11-09, on par with Daytrip's lowest prices): base $30, $0.90/km, $10/hour,
minimum $60 (Jorge, 2026-12-30; was $120, which made short airport rides about double the market,
where Daytrip starts at $60–70); season multipliers all 1.00 since 2026-12-30 (no high-season or
peak-holiday surcharge); area factors Guanacaste (LIR, Tamarindo) 1.10, Osa (Sierpe, Drake Bay, Puerto Jiménez) 1.15,
Southern Nicoya 1.35, elsewhere 1.00; ferry ₡15,000 car + driver and ₡1,500 per passenger per
crossing, converted at `crc_per_usd` (₡452; checked weekly). All edited at `/admin/pricing`. Road km and drive times per town pair are in `src/lib/catalog.ts`
(`ROUTE_KM`, `ROUTE_MINUTES`); the Drake Bay boat (75 min) is excluded from driving hours.
`rideCents()` in `src/lib/pricing.ts` is the one implementation used by the ride builder,
route pages, the app's quotes and the server re-check.

**Pinned route prices (Jorge, 2026-11-12, migration 0058, `docs/PRICING.md` §4.5).** For a pair
of our towns Jorge can set the price of each vehicle class himself. A pinned price **replaces**
`round_to_dollar(standard × vehicle factor × area factor)` in the formulas above for that town
pair and class, and nothing else: the vehicle's extra fee, stops, the season multiplier (from the
database), the night premium, ferries, the cash fee, promo codes, the commission and the driver's
payout are worked out from it exactly as from a formula price.
- Table `pinned_route_prices` (§7.6): one row per town pair and class; `both_ways` (default yes)
  makes it count in both directions, otherwise only origin → destination. A row written in the
  ride's own direction wins over a both-ways row written the other way. A class without a row
  keeps the formula. The "4x4 + Sierpe boat" class always uses the 4x4's row plus its boat fee.
- One place applies it: `rideDriveCents()` in `src/lib/pricing.ts` (rule in
  `src/lib/pinnedPrices.ts`), so the website's ride builder, route pages and "Popular routes"
  ("from $X"), the guides, the app's quote API, the server re-check when a request is sent, the
  team's manual booking and "change pickup / drop-off" all show it without their own code.
- **Typed hotels and addresses.** A typed place counts as the town when it is inside the town's
  **zone**: within 12 km in a straight line of the town's map point (20 km for "SJO Airport / San
  José", which covers Alajuela, Heredia, Escazú and San José city; 15 km for Drake Bay, its boat
  area). With both ends inside their zones the ride costs exactly the pinned price, as Daytrip
  charges Arenas del Mar the same as Manuel Antonio town (the server marks such a route
  `zones`). A place linked to the town but outside its zone is priced by the formula with
  Google's road km, as before, with one guard: when that ride is at least as long as the
  town-to-town road, it never costs less than the pinned price (a lodge at Matapalo or Carate is
  never cheaper than Puerto Jiménez town). A shorter ride (Golfito, Cartago) is the plain formula.
- **Pinned today:** SJO ↔ Puerto Jiménez (2026-11-12, §5.1) and **La Fortuna ↔
  Monteverde** (Jorge, 2026-12-30): Economy $187, Standard $192, Minivan $230, 4x4 $250, Van $259,
  both ways, about 4–5% under Daytrip's $197 low / $200 sedan (the formula was about 25% under).
  The second one was added by hand at `/admin/pricing`; migration 0077 seeds the same prices in a
  database built from the migrations (it skips a class that already has a pin on that pair). The
  built-in copy is `PINNED_PRICES_DEFAULT` in `src/lib/pinnedPrices.ts`.
- **Admin:** `/admin/pricing` → "Precios fijos por ruta": the list of pinned routes with a price
  box per vehicle and today's formula price under each box (and the way-back formula when it
  differs), "Mismo precio en los dos sentidos", "Quitar precio fijo" (back to the formula, with
  confirmation) and "Agregar una ruta con precio fijo". Saving refreshes the cached price list at
  once, like every other save there. Pricing edits are not logged anywhere today (no change
  history for `/admin/pricing`), so these aren't either; each row keeps `updated_at`.
- **Seeded:** SJO ↔ Puerto Jiménez (§5.1): Economy $489, Standard $499, Minivan $549, 4x4 $585,
  Van $605. The same numbers are the built-in fallback when the database can't be read.
- A pinned route no longer follows the formula or the area factors: when those change, Jorge
  changes the pinned prices by hand (the formula's price stays visible next to each box).
- Tests: `npm run test:pinned` (replaces the base, season / night / stops / ferry / boat on top,
  payout, promo cap, direction, typed places and zones, other routes unchanged, removing a pin)
  and `npm run test:db` (who can read and write, the seed, prices with the pins read from the
  database, removing a pin returns to the formula, the migration is harmless if run twice).

### 6.2 Season multipliers and busy-day pricing
| Season | Multiplier |
| :--- | :--- |
| Green season | 1.00× |
| High season (Dec–Apr) | 1.00× (was 1.15× until 2026-12-30) |
| Peak holiday (Christmas / New Year / Easter weeks) | 1.00× (was 1.25× until 2026-12-30) |

Multipliers live in the database and are edited from the admin pricing manager. Since
2026-12-30 every season is ×1.00 (live by hand; migration 0077 for databases built from the
migrations).

**Busy-day pricing (Jorge, 2026-12-30, migration 0077, `docs/PRICING.md` §4.6; OFF by default).**
Instead of calendar seasons, a pickup date costs more when many rides are already booked on it.
- Settings in `pricing_settings` (§7.6), edited at `/admin/pricing` → "Precios por demanda (días
  llenos)": on / off, daily capacity (rides a day the team can handle, default 10), step 1 (from
  70% full → +10%), step 2 (from 90% full → +20%), quiet-day discount (below X% full → −Y%, off).
  Never above +30% or below −15%.
- How full = bookings with a pickup on that Costa Rica calendar day ÷ daily capacity. Counted:
  `pending_bids`, `confirmed`, `in_progress`, `completed`, and `pending_payment` with something
  paid. Not counted: `cancelled`, unpaid `pending_payment`, test bookings (a `payments` row with
  provider `test`). Rides and day tours both count. Function `busy_day_counts(from, to)`.
- The factor multiplies the season multiplier (`priceSeasonForYmd()` in
  `src/lib/catalogModel.ts`), so it sits exactly where the season does in §6.1: ride + stops and
  day tours, pinned routes included; the night premium is charged on the result; ferries, cash
  fee, promo codes and the commission are unchanged; the driver's payout rises with the price.
- The server counts the rides and puts only the resulting multipliers per date (next 365 days,
  only the dates that differ) in the catalog as `catalog.demand`; counts and capacity never
  reach a browser or an app. `demandMultiplierBps(date, catalog)` in `src/lib/demandPricing.ts`
  is the one function the website, the app's quote API and the server re-check use.
- Counts are re-read every 5 minutes and at once after a booking is made, paid, posted,
  cancelled or moved (`refreshDemand()`, `src/lib/demandRefresh.ts`). A page loaded before a
  step change gets the existing "prices changed, check the new totals" answer.
- No label for travellers (no busy-day badge; the app quote's `season` stays the season's own).
  `/admin/pricing` shows the team the next days with rides: date, rides, % full, price change.
- A booking's price is fixed when it is made; nothing re-prices it later.
- Tests: `npm run test:busy-day`, `npm run test:db`.
- **Later (option 3, not built):** full dynamic pricing from searches, lead time and route
  popularity. `quote_search_counts` (§7.6) collects the first data for it.

### 6.3 Fixed prices for travellers; drivers' offers on the job board
> **Decided (Jorge, 2026-11-11): "Let's do fixed prices only for now."** Travellers always book
> at the fixed price (§6.1). The "Driver offers" / "name your price" mode (travellers could offer
> any amount from $50) was removed from the website and the customer app. The driver side is
> unchanged. A "request a custom quote" option for groups and charters stays deferred
> (`docs/PRICING.md` §6, step 7b).

1. The traveller chooses route, date, time, passengers and stops and books at the **fixed price**
   (§6.1, with the season and, at night, the night premium, §6.6). Every new booking is saved
   with `pricing_mode = 'fixed'` and status `pending_payment`.
2. The team confirms and posts the ride to the drivers' **job board** (`/driver/jobs`, the driver
   app's Offers screen). Drivers see only their payout, never the client's price.
3. **No bidding (Jorge, 2026-12-19, migration 0071).** Approved drivers tap **"Lo quiero · $payout"**
   (web job board and driver app) to say they want the job **at the listed payout**; they can no
   longer propose another amount. `offer_job()` keeps its inputs so older app versions still work,
   but ignores any amount sent and always records the booking's current `driver_payout` (it never
   refuses because of an amount, and no message to a driver can contain the client's price; the
   old "Offers must be between $X and $Y" error is gone). Until then drivers could offer 70–120%
   of the payout (migration 0069; 130% until 2026-12-17).
4. The team picks the driver on the booking page ("Conductores que lo quieren") with the ranking
   (return trip / home base, rating, fewer trips, electric when asked; `src/lib/matching.ts`) and
   accepts that offer; `accept_offer()` pays the booking's **current** payout (if the team changed
   the payout after the driver said yes, the new one; an offer sent with its own amount before
   0071 is paid the payout too) and records it on the accepted offer. The
   others are declined automatically. The same happens when the team assigns a driver by hand
   (other drivers' open offers are declined) or cancels the booking (all its open offers are
   declined), migration 0066. A driver who withdrew may offer again while the job is open.
   **Swapping the driver** after an accepted offer (driver A → driver B directly, booking stays
   confirmed): B is paid the payout the job was listed at (`listed_payout`), not A's amount, and
   `claimed_at` is cleared; a save that sets a new payout at the same time keeps the team's figure
   (trigger `restore_listed_payout()`, migrations 0068 + 0071).
   **Removing a vehicle**: a driver can remove a vehicle whose offers are all decided or
   withdrawn (the old offers keep the car's description, `vehicle_snapshot`); a vehicle on a
   confirmed / on-the-road trip or an open offer still can't be removed (migrations 0070, 0071).
5. Costa Rica Private Transfers keeps its **platform commission** (§9 #2) from the fixed price.

**Posting window (Jorge, 2026-11-12, migration 0054, `src/lib/postingWindow.ts`).**
- A posting is **open for 1 hour** (`bookings.posted_at` / `posting_closes_at`, set by a database
  trigger every time a booking becomes `pending_bids`: the team choosing "Open for drivers", or a
  driver removed from a confirmed booking). After the hour the job leaves the board (website
  `/driver/jobs`, the driver app's Offers screen, `driver_jobs()`) and `offer_job()` refuses new
  offers with "This job is no longer open." / "Este trabajo ya no está disponible." (checked in the
  database, not just hidden). The new-job alerts and the job board page say offers are open for 1 hour.
- The status **stays `pending_bids`**, so the admin still treats it as needing a driver everywhere
  (counters, lists, dispatch calendar, "Necesita atención", the 12-hour "Sin conductor" alert, which is
  unchanged and still includes unpaid bookings). The admin shows **"Publicación cerrada · N ofertas"**
  (status chip "Publicación cerrada", orange). Offers received during the hour stay and **can still be
  accepted** after it closes (`accept_offer()` unchanged).
- **"Volver a publicar" / "Repost"** (booking page card "Publicación en la bolsa de trabajos", and the
  dispatch calendar's side panel), on a closed posting without a driver: `repost_job()` (admins only)
  opens a new hour, keeps the offers, writes `booking_events` `reposted`; then the drivers get the
  new-job alerts again (`notifyDriversOfJobs`, same eligibility: approved, vehicle category and seats
  fit, not unavailable that day).
- **Automatic repost 48 hours before pickup**, once per booking: the 5-minute check
  (`/api/cron/eta`) calls `auto_repost_jobs()` (service role), which claims `bookings.auto_reposted_at`
  and opens a new hour for every booking still on the board without a driver whose pickup is within
  48 hours, if it was **created and last posted more than 48 hours before pickup** and its window is
  closed; then the drivers are alerted and `booking_events` gets `auto_reposted` (system). Not between
  9 PM and 7 AM Costa Rica time (the hour would fall while drivers sleep): it waits for the first check
  after 7 AM. Bookings never posted (`pending_payment`) are not posted automatically.

**Older pages and app builds.** A ride sent as a traveller's offer (`pricing: "bid"` or an
`offerCents` field) is refused before anything is looked up, with "Please book at the fixed price
shown; offers are no longer available." / "Por favor, reserve al precio fijo indicado; las ofertas
ya no están disponibles." (`retiredItemError()` in `src/lib/tripRequest.ts`; the app endpoint
translates it). A ride saved as an offer in a browser's trip before the change comes back at the
fixed price ("prices have changed", new total shown). The app quote still returns `minOfferCents`
($50) only because app builds from before 2026-11-11 read it; nothing new uses it.
**Earlier bookings** made as a traveller's offer keep `pricing_mode = 'bid'` and their price; they
show as "client's offer" in admin and like any other booking on the trip page, in driver views
(payout only) and in emails.

### 6.4 Payments
Decided by Jorge 2026-11-08 (replaces the 100% / 20% deposit rule):
- `full_100` — **pay online in full, by card (Stripe), charged at booking (Jorge, 2026-12-19;
  from 2026-11-22 until then the card was only held).**
  The last step says "Continue to secure payment" and opens Stripe's page (Stripe Checkout, **cards only**,
  which includes Apple Pay / Google Pay; Jorge, 2026-11-22; **US dollars only**, Stripe's Adaptive Pricing off in the
  dashboard and per session, Jorge, 2026-12-29). The card is **charged in full at once**
  and the booking shows as paid as soon as Stripe confirms it (return page or webhook):
  - **Change or cancel before paying** (Jorge, 2026-12-29): on the app's "Request sent" screen the
    traveller can tap **Change trip** (the unpaid request is cancelled and the booking steps reopen
    with the same choices) or **Cancel request**. Only while nothing is paid or held
    (`unpaidRequestCancellable`, `POST /api/v1/client/cancel-request`); a Stripe page paid after that
    is refunded at once and the team alerted (recordCheckout). Cash bookings and anything paid go
    through the team.
  - **Refund minus the card fee** (Jorge, 2026-12-19): Stripe keeps its fee (~2.9% + $0.30, plus
    ~1.5% on foreign cards) when we refund. A traveller who cancels 24 h or more before pickup
    gets back what they paid **minus that fee**; when we or the driver cancel, the refund is full
    and we absorb the fee; weather and closures: the calculator proposes the full amount and the
    team may lower it. The fee Stripe actually charged is saved on the payment rows
    (`payments.raw_payload.fee_cents`, shared between the bookings of one payment) and the
    cancel form shows it and takes it off. If the fee could not be read (for example the Stripe
    key may not read balance transactions), the form says so and the team looks it up in Stripe.
    Said to the traveller on `/cancellation`, in the Terms, the FAQ and right above the payment
    button. **The site and the app no longer say "free cancellation"**: they say "Cancel up to
    24 h before for a refund". The fee is described as "usually about 3% to 6%" ("por lo general
    entre el 3% y el 6%"; 2026-12-19: a small payment on a foreign card can pass 5%).
    `npm run test:traveller-app` keeps "free cancellation" and the old 3%–5% out of customer text.
  - **Refunds are made by hand in Stripe's dashboard and recorded by themselves** (2026-12-30):
    Stripe's `charge.refunded` webhook event sets "refund paid" on each cancelled booking of that
    payment (its share of Stripe's refunded total; today's Costa Rica date; method card). **The
    cancelled bookings come first** (2026-12-30 audit fix, `shareRefundCents` in
    `src/lib/cardHold.ts`): the refund goes to the bookings cancelled here up to what each is owed
    ("refund due", less what its other card payments already refunded; a refund smaller than that
    is shared in proportion to what each is owed), then up to what each paid on that payment, and
    only what is still left is shared by price between the bookings **not** cancelled here. So
    when one checkout paid two rides and only one is cancelled and refunded, the whole refund is
    recorded on that ride and the ride still on raises no alert. The webhook keeps the refunded cents
    on the payment row (`raw_payload.refunded_cents`; status `refunded` once the whole payment is refunded, still
    `succeeded` while partly refunded). The same event twice, or a second partial refund, ends
    with Stripe's total, never double. A refund the team already recorded by hand with another
    amount, or one larger than the booking received, is left alone and the team gets a
    "Reembolso de Stripe sin anotar" alert; a refund on a booking that is **not cancelled** here
    does not cancel it, the team gets a "Reembolso en Stripe, reserva activa" alert (both
    `payment_problem`, once per charge and refunded total). A database error answers 500 so
    Stripe sends it again. "Mark refund as paid" stays for SINPE, bank transfer and cash (and to
    correct a card refund). The card fee of a refunded payment still counts on the cancel form
    (Stripe keeps it). Needs the `charge.refunded` event switched on for the live webhook
    endpoint in Stripe (Developers → Webhooks). Tested by `npm run test:stripe-record`.
    Each refund recorded this way emails the traveller "Your refund has been sent" for the amount
    that event added (2026-12-31, §4.2 "Cancel booking"); never twice for the same event.
  - **Cards held before 2026-12-19** keep the old rules until they are settled:
  - charged automatically once **every ride on that payment has a driver** (assigning in the admin
    or accepting an offer), or **6 days after booking at the latest** even without a driver (Stripe
    keeps a hold for 7 days); an hourly job (`/api/cron/card-holds`) checks the deadline;
  - a booking cancelled before the charge is left out of it; all cancelled = the hold is
    **released**, nothing is charged and Stripe takes no fee.
  - Known limit: cancelling while the card is still held releases the whole held amount, even if
    the cancellation policy would keep some.
  - **Safety rules (2026-12-15):** a second payment for a trip already held or paid (a traveller
    who paid from two pages) is released straight away, never saved; a hold is never charged above
    what the booking owes at that moment (a price the team lowers after the hold is what gets
    charged; a higher price leaves the rest "to pay" on the trip page, and the price edit warns);
    saving the admin booking form changes "amount received" only if the team edited that box, so
    a card charged while the page was open is kept; a hold that expires before it is charged sends
    the team a "Problema con un pago con tarjeta" alert (§ team alerts).
  - **A payment that can't be saved (2026-12-19):** if Stripe or the database fails while a
    finished payment is being saved, nothing is refunded and nothing is marked paid by mistake:
    the webhook answers with an error so Stripe sends it again (for up to 3 days), the team gets
    one "Pago cobrado que no se guardó" alert per payment, and the trip page tells the traveller
    "we're still confirming your payment, please don't pay again" (the Pay button is hidden on
    that visit). A retry adds each booking's amount exactly once. A payment refunded in Stripe is
    never saved as paid, and a refunded second payment shows the traveller "We refunded this
    payment in full" on the trip page. Tested by `npm run test:stripe-record`.
  - **Messages wait for the card** (Jorge, 2026-11-22): the team's "new trip request" email + push
    and the traveller's "we got your request" email go out once the card is paid. Not paid within
    30 minutes: the team gets one "Solicitud sin pagar" alert (follow up on WhatsApp) and the
    traveller their request email, which points to "Pay" on the trip page. Paying later still
    sends the team's normal alert. Kept in `trip_request_notices` (server only, migration 0062;
    `src/lib/requestNotices.ts`); checked every 5 minutes with the card holds.
  - Not finished or closed the page: the trip page (and the app's trip screen) shows "Pay $X by
    card". The admin shows "Solicitud nueva · tarjeta retenida" and the chip "Tarjeta retenida".
  - Code: `src/lib/stripePayments.ts` (Stripe calls), `src/lib/cardHold.ts` (rules, tested by
    `npm run test:card-holds`), webhook `/api/stripe/webhook`. Env: `STRIPE_SECRET_KEY`,
    `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET` (live only). Where they aren't
    set (production until the LLC is ready), the old behaviour stays: the team sends a link, and
    the app's pre-launch test checkout works.
  - Stripe **test mode** payments are saved with provider `test` (no real money, "PRUEBA" chip,
    left out of the money report).
- `cash_driver` — **pay the driver in cash + a cash booking fee** of 10% of the ride / day-tour
  price (after the season multiplier, rounded to the cent). Rides and 1-day tours.
  The fee is `pricing_settings.cash_fee_bps` (1000 = 10%, allowed 0–50%), edited at
  `/admin/pricing` → Payment; built-in fallback 10% (`CASH_FEE_BPS_DEFAULT`).
- The server re-prices every item and the fee from the live catalog before saving; each booking
  stores its own `payment_mode` and `cash_fee`. Owed = `total_price` + `cash_fee`; `amount_paid`
  records what was received.
- `deposit_20` is retired; old bookings keep it, and old carts / open tabs sending it are
  treated as `full_100`.
- Stripe calls and webhook verification happen **only on the server** (Next.js route handlers).
  Card data never touches our servers or database.

### 6.5 Driving-time realism
Durations must reflect real Costa Rican conditions (mountain roads, single-lane highways,
rainy-season delays). Route durations are stored per corridor, not computed as straight-line
distance: `ROUTE_MINUTES` in `src/lib/catalog.ts` has door-to-door times for all 45 hub pairs
(a type check fails the build if one is missing; Drake Bay = road to Sierpe + 75 min boat).
Pending Jorge's confirmation.
**Driver's arrival estimate (2026-11-10, migration 0035):** each ride stores the drive time it was
priced with (`bookings.drive_minutes`: Google's route for typed places, `ROUTE_MINUTES` between two of
our towns). `my_trips()` returns `arrive_at` = pickup (or the actual pickup once the trip started) +
drive time + each stop's time there and its detour (`sightseeing_stops.duration_min + detour_min`).
A traveller's own stop (§5.2, migration 0057): its extra driving is already inside
`bookings.drive_minutes`, and `my_trips()` adds the minutes there.
The driver app shows it on the drop-off ("Llegada aprox. 3:45 p. m." / "Arrives approx. 3:45 PM"),
the driver portal as "Llegada aprox.". No drive time → nothing shown, never a straight-line guess.

### 6.6 Pickups at any hour, with a night premium (Jorge, 2026-11-11, migration 0041)
Jorge: "24/7 arrivals. Trips that start from 10pm/4am should charge a 20% premium."
- **Pickups at any hour.** The website offers every quarter hour of the day and the app every
  half hour (it was 04:00–22:00). The time is Costa Rica time and belongs to the day the traveller
  picked: a 01:00 pickup on the 15th is stored as the 15th at 01:00 UTC−6.
- **At least 6 hours' notice online (Jorge, 2026-12-19).** A pickup booked on the website or in
  the app must be at least 6 hours away in Costa Rica time (exactly 6 h is fine; a day tour counts
  from its 7:00 start). The pickers hide days and times that are too soon (a choice that became too
  soon moves to the first one still open) and say "Online bookings need 6 hours' notice. Sooner?
  Message us on WhatsApp."; the server refuses anything sooner in `submitTripRequest()` (website and
  `/api/v1/client/trip-request`) with "Online bookings need at least 6 hours' notice. For pickups
  within 6 hours, message us on WhatsApp and we'll try to arrange it." (EN/ES). The team's own
  "Nueva reserva" (`/admin/bookings/new`) is not limited. One rule in `src/lib/bookingNotice.ts`
  (`MIN_NOTICE_HOURS`); the app keeps an exact copy in `apps/client/src/notice.ts`, which
  `npm run test:notice` checks. The app's calendar still starts tomorrow, as before.
- **Night window:** a ride whose pickup time is **from 22:00 up to, but not including, 04:00**
  (22:00, 23:30 and 03:45 are night; 04:00 and 21:45 are not) costs **20% more**.
- **The three numbers live in the database**, next to the other pricing settings, and are edited
  at `/admin/pricing` → "Recogidas nocturnas": `pricing_settings.night_premium_bps` (2000 = 20%,
  0–100%; 0 = off), `night_start_hour` (22) and `night_end_hour` (4; the window ends just before
  it and may cross midnight; the same hour in both = off). Loaded by `getCatalog()` as
  `catalog.nightPremium`; the rule is `src/lib/nightPremium.ts`. The values in the code are only
  the built-in fallback for when the database isn't connected, like the other settings.
- **What is marked up:** the ride itself (the formula × vehicle × area), after the season.
  **Not marked up:** sightseeing stops (the driver's waiting time and the guided visit /
  entrance part), ferry fares, the Drake Bay river boat fee (the vehicle's extra fee), the cash
  booking fee's rate (it stays a % of the final price) and day tours.
- **One place computes it:** `quoteTransfer()` in `src/lib/pricing.ts` (`nightCents`), used by the
  website's ride builder, the app's quote API (`POST /api/v1/client/quote` now takes `time`), the
  server re-check when a request is sent (`priceItem()`) and the saved booking
  (`bookings.total_price` includes it; `bookings.night_premium` keeps the amount). An app build
  from before this sends no time to the quote API and gets the daytime price, as before (it
  cannot choose a night hour).
- **Driver payout rises with it automatically:** the payout is the commission share of
  `total_price` after pass-throughs (§9 #2), so with today's 20% commission the driver gets 80%
  of the premium. Example (SJO → Manuel Antonio, Standard Sedan, green season): $202.00 by day,
  $242.40 at night; payout $161.60 → $193.92.
- **Drivers' offers:** the payout drivers' offers are measured against includes the premium.
  (Travellers' own offers, never marked up, were removed on 2026-11-11, §6.3.)
- **Shown before the traveller commits,** like the season: "Night pickup +20%" / "Recogida
  nocturna +20%" on the vehicle cards and as a line with the amount in the summary (website), a
  chip on the vehicle step and on "Your ride" (app), "+20%" beside each night hour in the time
  lists, and "Includes $X night pickup premium" on the trip page. The admin booking page shows
  "Recargo nocturno".
- **"From" prices** (popular routes, route pages, guides) stay daytime
  prices. The airport guides, the FAQ and `llms.txt` carry one sentence built from the database
  values (`nightSentence()`, token `{night}`): "Pickups are available at any hour. Rides that
  start between 10:00 PM and 4:00 AM cost 20% more."
- **Wording rule:** Jorge confirmed pickups at any hour only. Never write "24/7 support",
  "24/7 concierge" or that the team answers at all hours; say "pickups at any hour" /
  "recogidas a cualquier hora".
- **Checked for the old 04:00–22:00 assumption:** pickup-time validation (`isValidPickupTime`),
  shared ride links, the driver's steps ("on my way" from 6 h before, start from 3 h before),
  location sharing, the ETA and late alerts, the chat window and the review reminder all work
  from the stored timestamp, not from a time of day; the driver calendar's "unavailable that day"
  rule and the app's Today / Upcoming lists use the Costa Rica date of the pickup. Known edges,
  for Jorge to decide (§9 #17): a 23:30 ride ends on the next day, and a 01:00 pickup means the
  driver leaves home the evening before, while the calendar only looks at the pickup's own date;
  late-driver and no-location alerts for night pickups are emailed to the team at night.
- Tests: `npm run test:fixed` (fixed prices only: offers refused in EN/ES, fixed requests and old
  carts still work), `npm run test:night` (window, order of operations, pass-throughs, payout, old-style
  request) and `npm run test:db` (the same prices with the values read from the database).

### 6.7 Promo codes (Jorge, 2026-11-12, migration 0052)
**The discount is split 50/50** between our share and the driver's payout; drivers still see only
their payout, never the client's price or the code. Full rules in `docs/PRICING.md` §9; in short:
- Applied **last**, after season, night premium and ferries; the cash booking fee is on what is left.
- Discounts only the part we share with the driver (never ferries, the Drake Bay boat fee, park
  entrances, lunch or activities the company pays); our half is never more than our commission
  (so at most 40% of the shared part with the 20% commission); a total never goes below zero.
- Driver's half = half the discount **rounded down to the cent**; we take the odd cent.
  `driver_payout` / `platform_fee` are saved already reduced.
- Conditions: active, valid dates (Costa Rica, inclusive), rides / tours / both, minimum order, most
  uses in total and per email (uses = trips; cancelled bookings don't count). One code per trip.
- Website trip panel and both app booking screens ("Your ride", the tour review) have an optional
  "Promo code" field with Apply; the server checks it (`checkTripPromo` in `src/app/trip/actions.ts`,
  `POST /api/v1/client/promo` for the app) and checks it again when the trip is sent, with the real
  email and the discount the traveller saw (a different one is refused so they can look again).
  Any refusal reads "This code isn't valid." / "Este código no es válido." (never why); 10 wrong
  codes an hour per network blocks checks for an hour (`promo_code_checks`). The traveller sees
  "Promo CODE −$X" in the trip panel / app, in the request email and on the trip page. Older apps
  that send no code book as before. The `generate_lead` analytics event carries the code as `coupon`.
- Tests: `npm run test:money` (rules, odd cents, the website / app / server totals agree) and
  `npm run test:db` (admin-only tables, usage counts, the failed-check limit, drivers see nothing new).

---

## 7. Database (Supabase / PostgreSQL)

Conventions: `uuid` primary keys, `timestamptz` for times, `numeric(10,2)` for money, text
check-constraints (or Postgres enums) for status fields. **RLS is enabled on every table.**

### 7.1 `profiles` (extends `auth.users`)
`id` uuid PK → `auth.users.id` · `role` (`client` | `driver` | `admin`) · `full_name` · `phone` ·
`email` · `created_at`

### 7.2 `drivers` (the person) and `driver_vehicles` (KYC & fleet vault)
**`drivers`:** `id` uuid PK → `profiles.id` · `home_hub` (town / area the driver is based in, migration 0018) · `rating_avg` numeric(3,2) / `rating_count` (weighted, kept by trigger from `driver_reviews`, migration 0019) · `cedula_number` · `ict_permit_number` · `ict_verified` (the team checked the permit; set by the review, cleared when the driver changes the number; travellers see the ICT badge only when true, migration 0065) ·
`license_number` · `license_expiry` date · `criminal_record_date` date · `kyc_status` (`pending` |
`approved` | `rejected` | `suspended`) · `kyc_note` · `needs_review` · `submitted_at` ·
`reviewed_at` · `reviewed_by` · `documents` jsonb (`driver_photo`, `id_front`, `id_back`,
`license`, `criminal_record`, optional `ict_permit`; Storage paths in bucket `driver-kyc-docs`) ·
`is_on_duty` bool · `last_lat` · `last_lng` · `last_seen_at` · `created_at` · `bio` (≤ 600 chars,
no phone/email/links; shown to travellers) · `english_level` (`fluent` | `basic`)

**`driver_vehicles`** (a driver can register several; each approved separately): `id` uuid PK ·
`driver_id` → `drivers.id` · `plate` · `make_model` · `year` · `color` · `passenger_capacity` ·
`vehicle_class` (`economy` | `sedan` | `suv` | `4x4` | `van`, null = not tagged yet; set by the team only,
decides which jobs the driver receives, §5.3, migration 0038) ·
`is_electric` boolean, default false (set by the team only; a badge and a match for the free
"electric vehicle, if available" request, not a category and no price change, §5.3, migration 0042) ·
`ins_policy_number` · `ins_insurance_expiry` date · `dekra_inspection_expiry` date ·
`marchamo_year` int · `has_wifi` · `child_seats` · `stroller_space` · `pet_friendly` · `documents` jsonb (`insurance`, `dekra`, `marchamo`,
`vehicle_registration`, `plate_photo`; since 2026-12-30 "Aprobar vehículo" refuses a vehicle with any required document, photo or detail missing, like the driver approval) · `photos` jsonb array (ordered, first = main photo; at least 2 on an approved vehicle; at most 8 from the app and website, 12 in the database) · `status` · `note` ·
`needs_review` · `reviewed_at` · `reviewed_by` · `created_at`

**Driver and vehicle photos (2026-11-12, Jorge: "upload several pictures, selfie plus car pics, shown
to a client once the driver is confirmed"):** the profile photo (`documents.driver_photo`, "Su foto")
stays single, with the hint "a clear, friendly photo of your face, no sunglasses; travellers see it
once you're confirmed". Vehicle `photos` are ordered: the first is the **main photo** travellers see
first. Drivers add up to **8** per vehicle (`MAX_VEHICLE_PHOTOS`, `src/lib/vehiclePhotos.ts`; the app
keeps a copy and `npm run test:photos` checks they match; the database still allows 12 for older
vehicles), several at once from the phone's gallery (camera one at a time), "outside, inside and the
luggage space; hide the plate if you prefer". On the vehicle card they tap a thumbnail to "Use as main
photo" or "Remove" (with a confirmation); the website portal has the same two buttons. Both go through
`deleteVehiclePhoto` / `makeMainVehiclePhoto` (`src/app/driver/actions.ts`, app route
`/api/v1/driver/photos`): the vehicle is read and written as the signed-in driver (row-level
security), the file must be in that driver's folder for that vehicle, and the removed file is then
deleted from Storage with the server key (drivers have no delete right on the bucket). An approved
vehicle never drops below **2** photos (server message, and the database refuses it too, migration
0048). **Review rule unchanged:** photo changes (add, remove, reorder) only mark the vehicle
"changed since last review" (`needs_review`); they do not pause jobs (`review_hold` is only for key
documents, dates and the plate, migration 0031). Travellers see the profile photo and all car photos
(main first, up to 8) only once the booking is confirmed / in progress / completed with that driver:
the trip page as a sideways-scrolling row with a full-screen viewer, the customer app as a swipeable
row with a full-screen viewer (React Native Modal, no new native library). Only those files are ever
signed for travellers (`travellerPhotoPaths`), never documents.
**Licence plate photo (Jorge, 2026-11-12, option b):** each vehicle also needs one photo where the
plate is easy to read, "for our team only" (`documents.plate_photo`, a required vehicle document,
picture only, no PDF). Being a document, only the team and the owning driver can open it; it is never
signed for travellers. Vehicles approved before this rule show it as missing to the team but stay
approved and keep working; adding it the first time pauses nothing, replacing it later pauses new jobs
for that vehicle like the other vehicle documents (`review_hold`, migration 0048).

The criminal record certificate must be issued ≤ 30 days before first approval (checked by the
approve button). Expiry warnings cover the licence, insurance, Dekra and Marchamo.

### 7.3 `bookings`
`id` uuid PK · `booking_ref` text unique (e.g. `CRPT-10492`) · `client_id` → `profiles.id` ·
`service_type` (`transfer` | `day_tour` | `expedition`) · `catalog_item_id` (nullable; day tour, or a
retired multi-day trip on bookings made before 2026-11-11; `expedition` and `lodging_tier` are kept
only for those) · `origin` text (place name + address) · `origin_coords` jsonb (`lat`, `lng`,
`place_id`, `town`, and `route` = the Google road km / minutes the price was made from, null
between two of our towns) · `destination` text · `destination_coords` jsonb (same, without route) · `sightseeing_stops` jsonb (array of stop IDs + snapshot prices; a traveller's own stop, §5.2, is one more entry after them, in order: `{ id: "custom-1", custom: true, name, address, place_id, lat, lng, minutes, detour_km, detour_min, price }`, where `price` is USD before the season and the only money in it; no new table and no RLS change) · `vehicle_class` ·
`lodging_tier` · `scheduled_at` timestamptz · `passenger_count` int · `flight_or_hotel_notes` ·
`luggage_count` smallint (**large suitcases**, 0–20, null = not given; migration 0035) ·
`carry_on_count` smallint (carry-ons, 0–20, null = not given: older bookings and older app builds, which
send one number that is kept as the large suitcases; migration 0037; drivers get both through `my_trips()`
and see "4 + 4" / "4 grandes + 4 de mano") · `drive_minutes` smallint
(door-to-door drive time the ride was priced with: the Google route, or `ROUTE_MINUTES` between two
of our towns; null = unknown; 0035) ·
`sign_text` text (the traveller's own text for the driver's name sign, ≤ 40 characters, no contact
details; null = none) and `sign_hide_name` bool ("Don't show my name": the sign shows the brand
name; never together with a text); §4.6, migration 0040 ·
`pricing_mode` (`fixed` | `bid`; always `fixed` for new bookings since 2026-11-11, `bid` only on
earlier bookings made as a traveller's offer, §6.3) · `total_price` numeric · `night_premium` numeric(10,2) (the part
of `total_price` that is the night-pickup premium, 0 by day; §6.6, migration 0041) · `driver_payout` / `platform_fee` numeric
(migration 0017; null on retired multi-day bookings) · `company_costs` (entrances / lunch / activities the company pays, deducted before the driver's share; part of `platform_fee`; 0023) · `claimed_at` (set when the team accepted an offer from the job board) · `listed_payout` (the payout the job was listed at before an offer was accepted; when the team removes that driver and the job reopens, or swaps that driver for another directly, `driver_payout` goes back to it and `claimed_at` is cleared, migrations 0068 and 0071; a trip edit saved with the new price moves it to the new usual-split payout, 2026-12-19) · `posted_at` / `posting_closes_at`
(the job board posting's 1-hour window; drivers see and offer only before `posting_closes_at`) and
`auto_reposted_at` (the automatic repost 48 h before pickup, once); §6.3, migration 0054 · `currency` (`USD` | `CRC`) ·
`amount_paid` numeric · `payment_mode` (`full_100` | `cash_driver`; `deposit_20` on old rows
only) · `cash_fee` numeric(10,2) (cash booking fee snapshot, 0 unless `cash_driver`) · `assigned_driver_id` →
`drivers.id` (nullable) · `status` (`pending_payment` | `pending_bids` | `confirmed` |
`in_progress` | `completed` | `cancelled`) · `created_at` ·
`confirmed_at` (when the status last became confirmed, by trigger; null on bookings confirmed before
2026-11-12) · `arrived_at` (when the driver's position first came within 300 m of the pickup point
before the trip started; written only by `report_location()`, cleared by trigger when the driver, pickup
time or pickup place changes) and `pickup_nudge_at` (the driver's one "tap Cliente recogido" reminder);
migration 0075 · `reminder_traveller_at` / `reminder_driver_at` (day-before reminders sent) ·
`followup_sent_at` (return-ride suggestion sent or skipped) · `pickup_place` (day tours: hotel or
address, ≤ 120 characters, no contact details); §4.7, migration 0045 ·
`promo_code` (upper-case, null = none) and `promo_discount` numeric(10,2) (USD taken off; `total_price`
is already after it) and `pass_through` numeric(10,2) (ferry tickets inside the price, paid to the
driver in full; null before 2026-11-12); §6.7, migration 0052

**`promo_codes`** (migration 0052, admins only): `id` · `code` (3–30 of A–Z 0–9 - _, stored
upper-case, unique whatever the case) · `description` · `discount_type` (`percent` | `fixed`) ·
`value` (percent 1–100 or USD) · `applies_to` (`rides` | `tours` | `both`) · `min_order` ·
`valid_from` / `valid_to` (dates, inclusive) · `max_uses` / `max_uses_per_email` (null = no limit) ·
`active` · `created_by` (from the session) · `created_at` / `updated_at`.
**`promo_redemptions`** (admins read, the server writes): `booking_id` (unique) · `trip_id` ·
`promo_code_id` · `code` · `email` · `discount` = `platform_part` + `driver_part`.
**`promo_code_checks`**: failed code checks per network (server only, kept a day).
Functions (server only): `promo_check_allowed()`, `promo_check_failed()`, `promo_usage()`.

**`email_optouts`** (migration 0045): `email` text PK (lower-case) · `scope` (`promotional`) ·
`source` (`link` | `one_click` | `team` | `booking`) · `created_at`. Addresses that unsubscribed from
promotional emails (§4.7). **`driver_reviews.team_alerted_at`**: low-rating email sent.

**`booking_events`** (change history, migration 0044): `id` · `booking_id` → `bookings.id` · `at` ·
`actor_id` → `profiles.id` (who did it; empty for the website's server and scheduled jobs) · `action`
(`status` | `assignment` | `amount_paid` | `price` | `payout` | `payment_mode` | `schedule` |
`settled` | `sign` | `notes` | `created_by_team` | `trip_link_emailed`; since migration 0049 also
`cancellation` | `refund` | `refund_paid` (trigger on `booking_refunds`) and `driver_removed` |
`whatsapp_opened` | `notified` (written by the server); since migration 0054 `reposted` (the team's
"Volver a publicar") | `auto_reposted` (the automatic repost 48 h before pickup); since migration 0056
`places` (pickup / drop-off name and Google place id, a day tour's pickup place, flight / hotel notes,
message for the driver, drive time; its own trigger `log_booking_place_changes()`), and `notified`
with `kind: booking_edit` for the team's "trip changed" messages) · `before` / `after` jsonb
(only the changed fields). Written by triggers on `bookings` and `booking_admin_notes` (so every path
is covered: admin pages, accepting an offer, the driver app, the traveller's sign) and by the server
for bookings entered by the team. Never card data, never chat messages.

**`booking_refunds`** (migration 0049, admins only; one row per cancelled booking): `booking_id` ·
`cancelled_by` (`traveller` | `team` | `driver` | `weather`) · `cancelled_at` · `asked_at` (when the
traveller's message arrived) · `hours_before` · `amount_received` · `refund_policy` · `refund_rule`
(`free_24h` | `late_or_no_show` | `we_cancelled` | `weather`) · `refund_due` (≤ received) ·
`refund_reason` (required when `refund_due` ≠ `refund_policy`) · `refund_paid_amount` /
`refund_paid_on` / `refund_method` (`card` | `sinpe` | `transfer` | `cash`, all three or none) ·
`created_by` · `updated_at`. Its own table, not booking columns: travellers can read their own booking
rows, and the team's reason must stay internal. Written with `cancel_booking()` (status + refund row in
one step, admins only).

**Customers** (migration 0049): no table of their own. `customer_key(email, phone, trip)` = the
email lower-cased and trimmed, else `tel:<digits>`, else `trip:<id>`; `admin_customers()` and
`admin_customer_trips()` compute the list from `trips` + `bookings` + `driver_reviews` and return
nothing to non-admins. **`customer_notes`**: `customer_key` PK · `tags` text[] (≤ 12; "VIP" = the VIP
chip) · `note` (≤ 4000) · `updated_by` / `updated_at` (set by the database). Every change is kept in
**`customer_note_events`** (who, when, before/after).

### 7.4 `bids`
`id` uuid PK · `booking_id` → `bookings.id` · `driver_id` → `drivers.id` · `bid_amount` numeric ·
`vehicle_snapshot` jsonb · `status` (`submitted` | `accepted` | `declined` | `withdrawn`) ·
`created_at` · unique (`booking_id`, `driver_id`)

### 7.5 `trip_chats`
`id` uuid PK · `booking_id` → `bookings.id` · `sender_id` → `profiles.id` (empty for a traveller
without an account and for a traveller or driver who deleted their account, migration 0078; a team
message always has it) · `sender_role`
(`client` | `driver` | `admin`) · `message` text (contact details from travellers and drivers
already hidden) · `flagged` bool (something was hidden; migration 0034) · `sent_at`

**`contact_flags`** (migration 0034, admins only): `id` · `booking_id` · `chat_id` (null for
booking notes) · `source` (`chat` | `booking_notes`) · `field` (`client_notes` |
`flight_or_hotel_notes` | `driver_notes`) · `sender_role` · `sender_id` · `original` text · `shown`
text · `kinds` text[] (`phone`, `email`, `link`, `handle`) · `created_at` · `reviewed_at` ·
`reviewed_by`. `profiles.app_lang` (`es` | `en`, migration 0034): the language a driver last used,
for their pushes.

**`chat_reports`** (migration 0073, admins only): `id` · `booking_id` · `reporter_role` (`client` |
`driver`) · `reporter_id` (the driver's account; null for a traveller) · `driver_id` (the booking's
driver at the time) · `reason` (`harassment` | `threats` | `inappropriate` | `off_platform` |
`other`) · `note` (≤ 500) · `created_at` · `handled_at` · `handled_by`.

**`chat_blocks`** (migration 0073, admins only): `id` · `booking_id` · `driver_id` (the driver on the
other side; the block applies only while they are the booking's driver) · `blocked_by_role`
(`client` | `driver`) · `blocked_by` · `created_at` · `lifted_at` · `lifted_by`. One active block per
booking and driver.

**`chat_rules_acceptances`** (migration 0073, admins only): `id` · `party` (`client` | `driver`) ·
`user_id` (drivers) · `trip_id` (travellers) · `version` · `accepted_at`. Unique per driver and
version, and per trip and version.

### 7.6 Catalog & pricing tables (new — needed for the admin pricing manager)
Implemented in `supabase/migrations/`. Catalog ids are short text slugs (`suv`, `tarcoles`)
matching `src/lib/catalog.ts`; seasons use `season_ranges` (start/end dates) plus a `priority`,
and `season_for_date(date)` returns the season for a travel date.
- `sightseeing_stops` — id, name, description, duration_min, detour_km, detour_min, tour_price_pp (migration 0021; `price` is retired, the stop price is computed from these), entrance (free | included | gate; replaces park_fee_included, which is kept in step), corridors, active
- `vehicle_classes` — id, name, example_models (shown as "… or similar", migration 0039), price_factor, extra_fee, allows_stops, spanish_speaking_driver,
  max_pax, luggage, badge, only_for_hubs, active (`base_rate` retired 2026-11-09, kept for old data)
- `day_tours` — id, region, name, description, duration_hours, price_pp_solo / price_pp_small / price_pp_group (per person by group size, migration 0022; `price` retired), cost_pp (company-paid costs per person, 0023), en_route_upgrade_price, active
- `expeditions` — id, name, days, nights, base_price, itinerary jsonb, active. **Retired
  2026-11-11** (migration 0043): all rows inactive, readable by admins only; kept for earlier bookings.
- `lodging_tiers` — id, expedition_id (nullable = applies to all), name, surcharge. Retired with
  the expeditions (same migration).
- `seasons` — id, name, multiplier, date ranges
- `pricing_settings` (own-stop limits, migration 0057): `custom_stop_max` smallint (default 3, 0–5; 0 = off), `custom_stop_max_wait_min` smallint (default 240, 30–720), `custom_stop_max_detour_min` smallint (default 90, 0–480).
- `pricing_settings` — a single row (`id` = true): `cash_fee_bps` int (default 1000 = 10%, 0–5000),
  ride formula `ride_base_fare`, `ride_per_km`, `ride_per_hour`, `ride_minimum_fare` (USD),
  ferry fares `ferry_vehicle_fare_crc`, `ferry_passenger_fare_crc` (colones per crossing) and
  `crc_per_usd` (migration 0015), `driver_commission_bps` (0017), `wait_per_hour` (USD/h at a stop, 0021), night pickups
  `night_premium_bps`, `night_start_hour`, `night_end_hour` (§6.6, migration 0041), `updated_at`. Public read, admin write. Loaded by `getCatalog()`
  as `cashFeeBps` / `rideFormula` / `ferryFares` / `crcPerUsd` / `nightPremium`.
- `driver_reviews` — id, booking_id (unique), driver_id, trip_id, stars 1–5, comment (no contact details),
  weight (generated: 2 with a comment, 1 without), created_at. Written by the server from the traveller's
  private trip page or the app once the booking is completed; driver reads own, admin all.
  **Stars are required, words are optional** (`parseRating()` in `src/lib/reviewReminder.ts`); the form says
  "Tap the stars to rate. That's all we need." and "Add a few words (optional)". The double weight of a written
  comment is internal and is never told to the traveller.
  **Asking for the rating (Jorge, 2026-11-11):**
  1. *As soon as the trip ends* (`src/lib/reviewRequest.ts`, `bookings.review_requested_at`): a push to the
     app and an email. In the app, the next time it is opened, comes back to the front or refreshes the trips,
     the rating panel opens by itself, **once per booking** (remembered on the phone; only over the home screen,
     My trips or a trip, never during a booking; only for trips of the last 7 days; at most one panel each time
     the app comes to the front; `apps/client/src/ratePrompt.tsx`). The "Rate your ride" button stays on the
     trip. On the private trip page the rating form of a completed, unrated trip is the first thing on the page.
  2. *One reminder 24 hours later* if there is still no rating (`bookings.review_reminded_at`): a push
     (tapping it opens the trip with the rating panel) **and** an email, exactly once, never a second one.
     **Quiet hours:** nothing is sent between 9 PM and 7 AM Costa Rica time; a reminder that comes due at night
     goes out with the first check after 7 AM. The job is `/api/cron/review-reminders` (protected by
     `CRON_SECRET`), called **about once an hour** by the GitHub Action `.github/workflows/eta-check.yml`
     (its `reviews` job, minute 7) and once a day by Vercel Cron as a backstop (`vercel.json`, 09:00 Costa Rica).
     So the reminder arrives 24–25 hours after the trip ended (GitHub's schedule can run some minutes late), or
     at about 7 AM when that falls at night. Each booking is marked before anything is sent and only the call
     that marked it sends, so calling the job more often can never send twice. Rules and their checks:
     `src/lib/reviewReminder.ts`, `npm run test:reviews`.
- `hub_pricing` — hub_id (one of the 10 hubs, or an extra pricing area: `SouthNicoya`; `PuertoJimenez` since migration 0055), area_factor
  (0.50–2.00), updated_at. Public read, admin write. Loaded as `areaFactorBps`.
- `pricing_settings` (busy-day pricing, migration 0077, §6.2): `demand_enabled` bool (default
  false), `demand_daily_capacity` int (default 10, 0–1000), `demand_step1_fill_pct` int (70,
  1–200) / `demand_step1_bps` int (1000, 0–3000), `demand_step2_fill_pct` (90) /
  `demand_step2_bps` (2000, 0–3000; step 2 never below step 1), `demand_quiet_fill_pct` int (0,
  0–100, never above step 1's %) / `demand_quiet_bps` int (0, 0–1500). Public read like the rest
  of the row (so the capacity and the steps are readable by anyone who asks the database for
  them, as the commission already is); admin write.
- `busy_day_counts(p_from date, p_to date)` (migration 0077) → `day`, `rides`: booked rides per
  Costa Rica calendar day (§6.2). Runs with the caller's rights, so RLS decides: the server and
  admins count everything, a traveller or driver only their own bookings, a visitor nothing.
- `quote_search_counts` (migration 0077) — `searched_on` (Costa Rica date), `origin_hub`,
  `destination_hub`, `travel_date`, `searches`; one row per combination. How many price quotes
  were asked, for demand-based pricing later. No personal data, no IP, no place names. Admins
  read; only the server writes, through `log_quote_search(origin, destination, travel_date)`
  (after the customer app's quote is answered, `src/lib/quoteSearchLog.ts`; the website's own
  price display is not counted yet).
- `pinned_route_prices` (migration 0058, §6.1) — id, origin_hub, destination_hub (two different
  hubs), vehicle_class_id (→ `vehicle_classes`, deleted with it), price (USD, 1–5000, green-season
  base for the whole vehicle), both_ways (default true), updated_at; one row per pair and class.
  Public read, admin write. Loaded by `getCatalog()` as `pinnedPrices`. A new town must be added to
  its two town checks, as for `hub_pricing`.
- `payments` — id, booking_id, provider (`stripe` | `test`; `greenpay` never used), provider_ref (Stripe: the PaymentIntent id `pi_…`, one row per booking per payment), amount, type (`deposit` | `balance` | `full`), status (`authorized` = card held · `succeeded` · `released` · `pending` | `failed` | `refunded`), raw_payload jsonb, created_at. `bookings.amount_held` = what is held on the card now (migration 0061)

### 7.7 Row Level Security
- **profiles:** users read their own row and update their name and phone (not role or email);
  admins read/write all.
- **drivers:** any signed-in user can apply (create their own record, always `pending`); drivers
  read/update their own KYC fields and upload to their own folder in `driver-kyc-docs` (images/PDF,
  10 MB). Uploads always go to a new file name; a driver can't overwrite or rename a file already
  stored (no update policy since migration 0070), so a swapped document always goes through the
  team's re-check. Only admins change `kyc_status`, `kyc_note` and the review fields. A driver's change to
  an approved record sets `needs_review` (they stay approved until the admin acts — flagged as an
  open choice in §9). Document links must point into the driver's own folder. Only approved
  drivers with current documents can be on duty; anyone not approved is forced off duty.
  A driver's rating (`rating_avg`, `rating_count`) comes only from reviews: a driver's own
  attempt to write it is ignored, and a new record starts with none (migration 0060).
- **Document validity (Jorge, 2026-10-14):** an approved driver receives trips only while the
  driver's licence is unexpired (no grace) and at least one **approved vehicle** has INS insurance
  expired ≤ 15 days ago (15-day grace), a Marchamo for the current year (no grace) and an
  unexpired Dekra / RTV (no grace). `is_approved_driver()` checks this, so expired documents stop
  bids automatically. After the first review, these dates change only together with an upload
  of the renewed document.
- **driver_vehicles:** the driver and admins only; drivers add, edit and remove their own; new
  vehicles always start `pending`; only admins change `status`, `note`, review fields and the
  category `vehicle_class` and the electric mark `is_electric` (a driver's own attempt is
  ignored, migrations 0038 and 0042); a driver's change to the seats (`passenger_capacity`) of
  an approved vehicle pauses new offers for that vehicle (`review_hold`) until the team checks
  it (migration 0060); file
  links must be in the driver's own folder. A vehicle can't be removed while it is on a
  `confirmed` or `in_progress` booking or on a `submitted` offer (migration 0070): the driver is
  told to ask our team to move it first. Clients never see Cédula,
  license or insurance numbers.
- **bookings:** clients see their own; admins see all. **Drivers never read booking rows**
  (since migration 0017, restated in 0036): the row holds the client's price (`total_price`,
  `platform_fee`, `amount_paid`, `company_costs`) and, on rides booked as a traveller's offer
  before 2026-11-11, `client_notes` with the fixed price. Drivers read only through `driver_jobs()` (open jobs, town to town; a typed place's real town since 0059, never its address) and `my_trips()`
  (their own trips; a driver who isn't approved — suspended, rejected — gets only completed and
  cancelled trips, migration 0072), which return their payout and never the client's price (`driver_jobs()` lists
  only rides one of the driver's approved vehicles can serve by category, §5.3); stop snapshots come
  without their price (`stops_for_driver()`, 0036); the name sign comes as one computed text
  (`pickup_sign()`, 0040), never the full name. The one exception is `my_trips().cash_to_collect`
  on cash trips. `npm run test:db` checks all of this. Traveller contact details and
  the private trip-page code live in **`trips`**, readable only by admins and the server.
  `trips.language` (`en` | `es`, default `en`) is the language the request was sent in; the
  traveller's emails, push notifications and trip page follow it.
- **trip_chats:** per booking; readable only by the booking's client, its currently assigned
  driver (only while approved, and only messages sent since their assignment,
  `bookings.driver_assigned_at`, migration 0072) and admins. **Nobody writes directly** (travellers, drivers and admins alike, migration
  0034): the server posts every message through `post_chat_message()` after hiding contact details.
  **driver_leads** (migration 0063): admins read, add and update; nobody else. The public form
  writes through the server (service role).
  **contact_flags:** admins read and mark reviewed; only the server writes.
  **chat_reports**, **chat_blocks** (migration 0073): admins read, mark reports handled and lift
  blocks; only the server writes, after `authorize()` has confirmed the person is the booking's
  traveller (trip code) or its approved, assigned driver. **chat_rules_acceptances:** admins read;
  only the server writes. `post_chat_message()` refuses a traveller's or driver's message while a
  block is active. **Drivers never get the
  traveller's phone or email** (§4.5). `chat_reads`,
  `request_log` and the rate-limit functions are server-only. Approved drivers see **open** jobs
  (`pending_bids`) only through `driver_jobs()` (the earlier `open_trip_requests()` was dropped in
  migration 0017). Since migration 0054 the job board
  (`driver_jobs()`) and `offer_job()` only take postings inside their 1-hour window (§6.3);
  `repost_job()` is admins only and `auto_repost_jobs()` runs only for the service role.
- **bids:** drivers create and manage their own; the amount can change only while the request is
  open and the driver is still approved (withdrawing is always allowed; offering again after a
  withdrawal goes through `offer_job()` with all its checks, migration 0066); drivers read only
  their own offers and admins see all (travellers never read offers, since migration 0017).
  `accept_offer()` (admins only) refuses an offer whose vehicle is gone, no longer approved or on
  hold for a document check (migration 0070).
- **catalog tables:** public read for active items; admin write. **pricing_settings** (cash fee, ride formula), **hub_pricing** (area factors) and **pinned_route_prices** (fixed price per route and class, migration 0058): public read, admin write. The busy-day settings (migration 0077) are columns of **pricing_settings** and follow it. **quote_search_counts** (migration 0077): admins read, only the server writes (no write policy).
- **payments:** written only by the server (service role); clients read their own; admins read all.
- **auth_code_requests** (sign-in code rate limits, migration 0050): RLS on with **no policies**;
  browsers and apps can't read or write it. Only the server (service role) uses it, through
  `allow_auth_code()` and `auth_email_status()`, which anon and signed-in users can't call.
  Public sign-ups are off in Supabase: only the server creates accounts (§3, "Sign-in codes").
- **email_optouts:** written only by the server (the unsubscribe page and one-click route); admins
  read; logged-out visitors, travellers and drivers can't read or write it (`npm run test:db`).
- **booking_events:** admins read; nobody writes from a browser or app (no insert/update/delete
  policies) — only the triggers and the server (service role). Travellers, drivers and visitors read
  nothing. `npm run test:db` checks this.
- **CRM part 3 (migration 0049):** `customer_notes`, `customer_note_events` and `booking_refunds`
  are admins only (read and write; history read-only); `admin_customers()` /
  `admin_customer_trips()` return nothing to anyone else; `cancel_booking()` refuses non-admins.
  Travellers, drivers and visitors read none of it. The cancellation email to a driver never holds
  the traveller's name, phone, email, the price or the refund. `npm run test:db` checks this.
  The customers CSV (`/admin/customers/export`) follows the same privacy rule as the bookings export.
- **Team alerts (migration 0053, §4.8):** `admin_push_subscriptions`: an admin inserts / deletes only
  their own rows (`register_admin_push()` refuses non-admins and hands a shared phone over;
  `unregister_admin_push()` deletes only the caller's row); **no select policy, so nobody reads it
  through the API**, not even admins (`my_admin_push_count()` gives an admin their own count); no
  updates. `admin_alert_prefs`: own row only, admins only. `team_alerts`: admins read, only the
  server writes. Travellers, drivers and visitors get nothing. `npm run test:db` checks this.
- **Promo codes (migration 0052):** `promo_codes` admins only (read and write); `promo_redemptions`
  admins read, only the server writes; `promo_code_checks` and the promo functions server only.
  Visitors, travellers and drivers read none of it; codes are checked on the server. Travellers see
  the discount on their own booking row (`promo_code`, `promo_discount`); drivers still read no
  booking rows and `my_trips()` returns no price, code or discount. `npm run test:db` checks this.
  The money report and its CSV (`/admin/reports`) are admins only and hold no traveller contact data.
- **Admin CSV export (privacy):** `/admin/bookings/export` is admins only and reads with the admin's
  own session (RLS applies). It holds travellers' names, emails and phones because it is the team's
  own working copy: keep downloaded files private, don't share them outside the team, and delete them
  when no longer needed. It never contains card data (bookings hold none) or chat messages.

---

## 8. Roadmap

**Scope change (Jorge, 2026-11-11):** the product is private transfers and 1-day tours only;
multi-day trips were retired (§1, §5.5) and are not on the roadmap.

| Phase | Scope | Status |
| :--- | :--- | :--- |
| **1. Prototype** | Static `index.html` design for storefront + admin tab | Done as a design mock, but the JS is truncated and non-functional |
| **2a. Next.js foundation** | Next.js + TS + Tailwind scaffold; rebuild storefront from the prototype design with catalog data from §5; working cart and WhatsApp buttons | **Done (PR #2)** |
| **2b. Supabase core** | Schema + RLS from §7, Auth with roles, catalog served from DB, `/admin` behind login, inventory & season pricing manager | **Live** (PRs #7–#9; Supabase connected). All migrations through 0016 applied; since 2026-11-09 new ones run automatically after a merge (`.github/workflows/db-migrations.yml`) |
| **2c. Driver KYC vault** | Driver sign-up, document upload, admin approval, 30-day expiry alerts | **Built (PRs #12–#14): `/driver` portal with several vehicles, `/admin/drivers` vault** |
| **2d. Checkout** | Part 1: trip requests saved online (server re-prices every item, guest name/email/WhatsApp, booking refs) + `/admin/bookings` dispatch (status, driver + vehicle, amount received, internal notes). Part 2: card payment (Stripe, held then charged, 2026-11-22; cash to the driver + 10% fee is built, 2026-11-08), webhooks, confirmation emails | **Part 1 built (PR #15)**; payment options built; Stripe built in test mode, live keys need the LLC |
| **3. Job board & GPS** | Driver job board with fixed payouts (replaces public bidding); driver on-duty GPS broadcast to admin Leaflet map | **Job board built 2026-11-09** (`/driver/jobs`, migration 0017): the team posts a booking as "Open for drivers", drivers say "Lo quiero" at the listed payout (no bidding since 2026-12-19, migration 0071; before that offers of 70–120% of the payout), the team accepts one on the booking page, where offers are ranked (same-day return trip first, then the driver's rating — travellers are emailed to rate 1–5 stars from their trip page when a trip is marked completed, a comment counts double, `driver_reviews` + `drivers.rating_avg/rating_count`, migration 0019 — then drivers based near the pickup — `drivers.home_hub`, migration 0018 — then fewer trips; `src/lib/matching.ts`) and refresh live; drivers never see the client's price. Drivers see "Return trip" / "Starts in your area" badges on the job board. Rides sent in "Driver bids" mode with an offer of 70%+ of the fixed price go to the board automatically; approved drivers are emailed each new job (`src/lib/jobAlerts.ts`) and the traveller is emailed when an offer is accepted. Drivers mark their own trips **Start trip** / **Complete trip** on the trip page (`driver_set_trip_status()`, migration 0024; start from 3 h before pickup; since migration 0070 "complete" only from 30 minutes before the pickup time and at least 10 minutes after the start), and completing one asks the traveller for a rating at once (`src/lib/reviewRequest.ts`). Settlements (migration 0025): `/admin/payouts` lists completed, unsettled trips per driver (online: pay the payout; cash: the driver collected price + fee and owes the difference) with "Mark settled" (`bookings.driver_settled_at`); drivers see `/driver/earnings` and, on cash trips, how much to collect (`my_trips().cash_to_collect`, the one case where a driver sees the client's price). Push notifications come with the driver app (Phase 5); email today. GPS planned |
| **4. Chat & CRM** | Tri-party trip chat (traveller via private trip link, assigned driver, team) with Resend email notifications; HubSpot sync; SMS / WhatsApp Business API | **Chat built (PR #17)**, polling every 8 s; **privacy round 2026-11-10** (§4.5): traveller ↔ driver with the team reading, contact details hidden and flagged, pushes, batched unread email, read-only 48 h after the trip; HubSpot and SMS planned |
| **5. Mobile apps** | Driver app (GPS, push notifications, camera) first, then Client app, for App Store / Google Play; plan in §11 | **Required before launch (Jorge, 2026-11-09).** Groundwork started: `device_tokens` + Expo push sender (migration 0026, `src/lib/push.ts`), pushes for new jobs and accepted offers. Driver flows already exist as database functions the app can call directly (`driver_jobs`, `my_trips`, `offer_job`, `driver_set_trip_status`, `register_device`). `/api/v1` (2026-11-09) covers what the server must do for the apps: driver offers, withdraw, trip start/complete and trip chat, each calling the same server action as the website; the apps send their Supabase session as a bearer token (`bearerToken()` in `src/lib/supabase/server.ts`). **Driver app first version built 2026-11-09 in `apps/driver/`** (Expo SDK 58, its own project, ignored by Vercel; see its README): email-code sign-in, jobs and offers, trips with start/complete, navigation and chat, earnings, profile, push. **Location sharing built 2026-11-09 (migration 0028):** with the driver's consent in the app (`drivers.location_consent_at`), the phone reports its position from 3 h before a pickup until the trip is completed, in the background too; `report_location()` refuses anything outside that window, only the latest position is kept (`driver_locations`), the team follows trips at `/admin/live`, and the travellers on that booking see it on their trip page and in their app (Jorge, 2026-11-09; the driver's consent text says so). **Driver steps and lateness (migration 0029):** "I'm on my way" (`bookings.en_route_at`, from 6 h before pickup; opens the tracking window and emails the traveller) → "Client picked up" → "Trip ended" (erases the position, closes the window). Before the pickup the app asks `/api/v1/driver/eta` every 5 minutes; the server estimates arrival from its stored position with Google live traffic (`src/lib/eta.ts`, every 5 min in the last hour, 10 before), shows it on `/admin/live`, and emails the team once if the driver would be more than 20 minutes late (`bookings.late_alert_at`). A GitHub Action (`eta-check.yml`, every 5 minutes, `CRON_SECRET`) runs the same check for every upcoming pickup via `/api/cron/eta`, so a driver who is parked, offline or never opened the app is still caught; with no position at all 60 minutes before pickup the team gets a "no driver location" alert. **Since migration 0072 (Jorge, 2026-12-19):** only drivers with `kyc_status = 'approved'` have a tracking window (suspended/rejected drivers' positions are refused and erased); a trip left "in progress" is tracked only until its expected arrival (actual pickup or pickup time + drive time and stops, or the tour's length) + 4 hours, then the position is erased and the team gets one "Viaje sin terminar" alert (no auto-complete); among confirmed trips the one marked "on my way" comes first, then the pickup nearest to now; and a driver whose phone is sharing for another trip doesn't trigger "no driver location". **Arrival at the pickup (migration 0075, Jorge 2026-12-30 after the first live test, where a driver drove off with his travellers without tapping any step and the team was told he was 40 minutes late):** `report_location()` stamps `bookings.arrived_at` once, the first time the assigned driver's position for a confirmed (not started) trip is within 300 m of the pickup point (`origin_coords`), from one hour before the pickup time; positions with a stated accuracy worse than 200 m and trips without a pickup point don't count; a trigger clears it when the driver, the pickup time or the pickup place changes. Once arrived the driver is **not late**: no arrival estimate, no "X min tarde", no late-driver or no-location alert; `/admin/live` and Inicio show "Llegó a la recogida 8:41 a. m.", the traveller's trip page and app say "Your driver has arrived at the pickup point." A late alert is also never sent while the car is within 300 m of the pickup. If the car is then more than 1 km from the pickup with the trip still not started, the **driver** (never the team) gets one push, "¿Ya recogió a su cliente? Toque «Cliente recogido» para iniciar el viaje." (English with `profiles.app_lang = 'en'`; `bookings.pickup_nudge_at`; the 5-minute check keeps watching such a trip until 3 h after the pickup time), and `/admin/live` shows the neutral hint "Parece que ya va en camino con el cliente: falta tocar «Cliente recogido»." when the car is also moving. Rules in `src/lib/pickupArrival.ts` (cases in `npm run test:alerts`), database cases in `supabase/tests/rls.test.mjs`. Not automatic: the trip is never started for the driver. **Documents in the app (2026-11-09):** details, document photos by camera, vehicles, vehicle documents and photos, renewals (`apps/driver/src/screens/Documents.tsx`; routes `/api/v1/driver/details|profile|vehicles|vehicles/save|documents`). A new driver can do everything from the phone: the first sign-in creates the account, `/api/v1/driver/apply` starts the application, and documents can be photos or PDFs. **Calendar and help (migration 0032):** drivers block days in a calendar (`driver_unavailable`, `set_unavailable()`): no jobs shown, no offers, no job alerts that day, and the team sees "unavailable that day" when assigning; a Help screen has driver FAQs and support by WhatsApp and email (`/api/v1/support`). **Driver app layout (2026-11-10, Jorge approved the mockup):** the bottom tabs became a side menu (☰, `apps/driver/src/nav.tsx`, plain React Native Modal + Animated, no navigation library): profile card (name, "Independent driver" or the application status, ★ rating), Upcoming trips (the home screen), Offers (gold count of open jobs), Availability (the calendar), Earnings, Documents, My account, then Help, the language switch and Sign out. Trips are cards with a big date block, vehicle class, small icons (airport, stops, child seat; gold = needs attention: Drake Bay boat, Gulf of Nicoya ferry, cash to collect), the route, a countdown and the driver's payout; Upcoming / Today / Past views. The trip screen shows the route with each stop's time there, the travellers' requests, "You receive", Waze and a WhatsApp button to our team (never to the client), and the next step. First build installed on Jorge's Android phone 2026-11-09 (sign-in screen reached). During development the apps are private test builds under La Familia Mágica's store accounts; they are published publicly only under the new Costa Rica Private Transfers company. **Traveller app first version built 2026-11-09 in `apps/client/`** ("CR Transfers", `com.costaricaprivatetransfers.app`): no account needed (Jorge, 2026-11-09): the app opens on "Plan a trip" with prices for anyone; sending a request asks for name, WhatsApp and email and confirms the email with a 6-digit code (Supabase email OTP, which signs them in), and "Already booked?" in My trips / Account uses the same code to see trips on another phone; trips found by the booking email (`GET /api/v1/client/trips`, `src/lib/travellerTrips.ts`), driver and car, chat and rating with the trip's private code, "Plan a trip" opens the website, pushes for confirmed / on the way / rate (`sendPushToEmail`). Booking in the app (2026-11-09): rides (place search, vehicle, stops) and day tours priced by the server (`src/lib/appQuote.ts`, `/api/v1/client/quote|tours`), sent through `/api/v1/client/trip-request`; the app offers the same ride options as the website (fixed price only since 2026-11-11, driver's language, child seats, Wi-Fi, stroller, pet, message for the driver, "from $X per person", the ride promises, and the tours' region filter and Smart En-Route Transfer), with a **test checkout** (`/api/v1/client/pay-test`, `payments.provider = 'test'`, migration 0030) that switches itself off when the site is made indexable for launch. Travellers see the driver's position and arrival estimate for their own booking while the driver is sharing it (app and trip page). **Traveller app v2 (2026-11-10, Jorge approved an Airbnb-style look and a proper navigation rebuild):** React Navigation native stacks with bottom tabs Explore / My trips / Account (native slide transitions, iPhone swipe-back, slide-up panels for place search, pickup time, tour date, the email code and the rating); a new Explore home ("Where to?", popular rides with "from $X" priced by the same quote API and cached on the phone for 12 h, day tours, the four true promises, "Your next trip"); booking as five steps (Where → When & who → Your ride → Make it yours → Review & send) sharing one booking store so going back keeps every choice and the price is only re-asked when route, date, travellers or stops change (since 2026-12-19 an answer is also forgotten after 10 minutes, and all of them at once when a request is refused because a price changed, so the new price shows and the request can be sent again); Plus Jakarta Sans throughout; the "CR route" logo and new app icons; an image system (`apps/client/src/images.ts`) with designed placeholders until our own photos are added. Same API calls and payloads as v1. **Rides rebuilt map-first (2026-11-11, Jorge approved the mockup):** the Explore tab has a "Rides \| Day tours" switch (the phone remembers the side); booking a ride is places → vehicle → "Your ride" (travellers and bags, flight number, stops, driver and extras, payment, contact details, "Request ride"), with the date, stops and extras as slide-up panels; a ride can't be sent until the traveller has opened the date panel once. Still book-ahead: our team confirms the driver. **No map while booking (Jorge, 2026-11-11: "it doesn't really provide value to the customer"):** Rides is a scrolling booking start (headline, the "From / To" card with a "Date" button, popular rides as picture cards with drive time and "from" price, the short "Every ride includes" list of the four promises, "Your next trip" when signed in); "Choose your vehicle" opens with a route summary card (pickup → drop-off, the drive time, date/time and travellers) instead of the map; the "Set on map" picker is gone (the place search covers it). The map appears only on the trip page: once a driver is assigned and the ride is close, the trip page leads with the map (driver's position, minutes to arrival, "Message driver", "Call our team"; the driver's phone is never shown), like Uber. One map component (`apps/client/src/MapView.tsx`, used only there): Apple Maps on iPhone, Google Maps on Android **only when the build has a key** (EAS variable `EXPO_PUBLIC_GOOGLE_MAPS_KEY`, read in `apps/client/app.config.ts`; Jorge still has to create it), otherwise the app's own drawn map. The line on the map is straight between the two ends (no directions API); no server, pricing or database change. Day tours screens unchanged. Not yet: real card payments. In-app account deletion for travellers built 2026-12-19 (§9 #15). Store accounts (§11.6) are the long pole |

---

## 9. Open decisions

1. **Transfer pricing model.** Research done (COMPETITORS.md §2b–2d): Daytrip Sedan SJO→La
   Fortuna $161, GetTransfer Comfort $106; both price by routed distance to the exact point.
   Recommendation: zone-to-zone price table per vehicle class + per-km surcharge outside zones. The original Route-Pricing doc describes *base fee + distance/time
   × vehicle multiplier* (1.0× / 1.4× / 1.8×). The prototype uses *flat rates per vehicle class*
   ($175–$290) regardless of route, which would make SJO→Manuel Antonio cost the same as
   SJO→Tamarindo. Recommended: a **route × vehicle price table** (each corridor has its own price
   per vehicle class), which matches how Costa Rica transfers are actually quoted.
   **Analysis 2026-11-08: `docs/PRICING.md`.** Recommended: exact place search + real road
   distance/time (Google Places + Routes) priced by a formula (base + per km + per hour, minimum
   fare) × vehicle factor × area factor × season, with optional fixed zone prices for the busiest
   pairs. **Decided (Jorge, 2026-11-09):** this model, priced on par with or a few dollars under
   Daytrip's lowest prices (revised from 10–20% below the same day, so drivers earn a proper
   rate; numbers in `docs/PRICING.md` §8), using Google Maps Platform. Build order in
   `docs/PRICING.md` §7.
2. **Platform commission %.** Benchmarks: Daytrip keeps ~30% (Jorge sees ~40% of the gross on
   his own Daytrip rides), GetTransfer 13–25% (see COMPETITORS.md §1b). **Decided (Jorge,
   2026-11-09): 20%** of the price after pass-through costs (ferry tickets go to the driver in
   full); drivers see only their payout. Built in migration 0017; editable at `/admin/pricing`.
3. **Bid floor/ceiling** relative to the reference price (e.g. 70%–130%). **Decided (Jorge,
   2026-12-19): no bidding.** Drivers only say they want a job at the listed payout ("Lo quiero");
   the team still picks among them; a driver swapped in after an accepted offer gets the listed
   payout (migration 0071). Before: offers 70%–120% of the suggested payout (2026-12-17, migration
   0069), 130% before that.
   **Recommendation 2026-11-08 (`docs/PRICING.md` §6):** travellers always get a fixed price;
   drivers claim jobs at a fixed payout behind the scenes; "name your price" becomes "request a
   custom quote" for groups, charters and unusual routes. **Decided (Jorge, 2026-11-09).**
   **Decided: fixed prices only for travellers (Jorge, 2026-11-11).** The traveller "Driver offers" / "name your price" mode is removed from the website
   and the customer app (§6.3). Drivers take jobs at the listed payout since 2026-12-19
   (`offer_job()`, migration 0071). "Request a custom quote" (`docs/PRICING.md` step 7b) stays deferred.
4. **Stop ↔ corridor mapping** (which stops are offered on which routes). Built 2026-11-08 as
   the "both ends" rule with reviewed lists (§5.2), **pending Jorge's confirmation**. If the
   detour cases in §5.2 matter, the next step is listing exact route pairs per stop. With exact
   routing (`docs/PRICING.md` §5) the detour decides it instead of a list.
5. **Lodging tier pricing**: **closed — not applicable: multi-day trips removed 2026-11-11.**
   Day tours: decided (Jorge, 2026-11-09): per person, see §5.4.
6. **Passenger-based pricing**: **day tours yes, per person with 1 / 2–3 / 4+ tiers (built,
   migration 0022)**. Expeditions: **closed — not applicable: multi-day trips removed 2026-11-11.**
7. **Cancellation & refund policy:** decided (Jorge, 2026-11-08), published at `/cancellation`.
   Rides (transfers) and 1-day tours: cancel up to 24 h before pickup for a refund of what was paid,
   minus the card processing fee on card payments (Jorge, 2026-12-19, §6.4; before that: full refund);
   within 24 h or no-show, no refund. (The multi-day section was removed from `/cancellation`
   with the multi-day trips on 2026-11-11; no multi-day booking existed in the database.)
   Date/time changes free if asked 24 h+ ahead, subject to
   availability. If we or the driver cancel: full refund. Weather / road / park closures: rebook
   or refund of the affected service. The cash-booking fee is non-refundable within 24 h.
8. **Custom domain:** done. `www.costaricaprivatetransfers.com` is connected (2026-11-09) and the
   apps and defaults use it since 2026-11-11; still hidden from search engines until launch.
9. **Driver edits after approval: decided (Jorge, 2026-11-09), built in migration 0031.**
   Replacing a licence, ID, criminal-record or vehicle document, or changing their dates or a
   plate, pauses NEW jobs for that driver / vehicle (`review_hold`) until the team checks it;
   trips already assigned are unaffected; small edits only raise the flag. Original note:
   **Driver edits after approval.** (Expired licence / insurance / Dekra / Marchamo already block trips
   automatically, see §7.7; this is about other edits.) Built as: the driver stays approved and the record is flagged
   "changed since last review" for the admin. Stricter alternative: any change sends them back to
   *pending* (off the job board) until re-approved. Decide before drivers can receive trips (Phase 3).
10. **Ride extras pricing.** Travellers can ask for an English-speaking driver (vs Spanish / basic
    English), Wi-Fi, stroller, child seats, booster seats, pets and (2026-11-11) an electric vehicle
    "if available" (§5.3). Built as **free requests matched by the
    team**. Decide whether any cost extra (e.g. child seats) or whether "Spanish / basic English"
    is cheaper.
    **Jorge 2026-11-08:** no blanket "English-speaking" promise; add a cheaper **Economy** class
    with a Spanish-speaking driver (like Daytrip's Sedan Lite), see `docs/PRICING.md` §4.3.
    **Decided 2026-11-09: Economy is 10% cheaper than Standard.**
    Child seats stay free on request.
11. **In-app chat vs WhatsApp:** decided (Jorge, 2026-10-14): in-app trip chat with email
    notifications through Resend is the main channel; WhatsApp stays as an option. SMS later.
12. **Mobile framework:** decided (Jorge, 2026-10-14): **Expo (React Native)** for both apps
    (§11.2). Capacitor was rejected (weak background GPS, App Store risk as "just a website").
13. **One app or two:** decided (Jorge, 2026-10-14): **two store listings**, "Costa Rica Private Transfers" for
    travellers and "Costa Rica Private Transfers Partner" for drivers, built from one codebase (§11.1).
14. **Store publisher:** plan (Jorge, 2026-10-14): a **new Costa Rican S.A.** for Costa Rica Private Transfers
    (legal name to confirm, ideally "Costa Rica Private Transfers S.A."). The same company should hold the D-U-N-S
    number, Apple and Google accounts, Stripe account, bank account and domain. **Update (Jorge, 2026-11-19/20):** a **US LLC formed through Doola** instead of the S.A.: **Costa Rica Private Transfers LLC**, **Wyoming**, filed 2026-11-20 (registered-agent address in Sheridan, WY). EIN received 2026-12-08 (IRS letter dated 2026-12-03); next are activating Stripe and the bank account. D-U-N-S next (name + address only). It must
    not be Jorge personally or Costa Rica Travel Planner, or the store would show that name as the
    seller (brand separation, §10). Check ICT / tax registration needs with the notary.
15. **Account deletion and data retention.** Both stores require users to be able to delete their
    account. **Drivers (2026-12-30), built:** driver app → My account → "Delete my account" (two
    taps, it explains first), `POST /api/v1/driver/delete-account`. Refused while a trip is still
    assigned (not completed or cancelled: the team reassigns it first) or a completed trip isn't
    settled (`driverDeletionRefusal`, `src/lib/accountDeletion.ts`, `npm run test:account-deletion`);
    team accounts refused. Otherwise it writes who drove each of their bookings into the booking's
    history (`booking_events`, action `assignment`, because `bookings.assigned_driver_id` is emptied),
    unlinks their chat messages (kept on the bookings; migration 0078 lets a driver's message lose
    its sender), empties the vehicle on their finished trips (the database refuses a trip with a
    vehicle but no driver, which used to block the deletion of any driver who had ever had a trip),
    deletes their push tokens and the sign-in, which removes the profile, driver record, vehicles,
    offers, reviews, location and calendar (on delete cascade), and last erases every file in their
    folder of `driver-kyc-docs` at any depth (vehicle files are in
    `<driver>/vehicles/<vehicle>/`; `listFilesDeep`). Order (launch rehearsal, 2026-12-31): the
    files are listed first and erased only once the sign-in is gone, so a failure never leaves an
    account without its documents; if erasing fails after that, the server log names the folder
    for the team to empty by hand. Database side in `rls.test.mjs` (last block). Public page for both
    stores: `/delete-account` (ES `/es/eliminar-cuenta`), linked from the Privacy Policy; by email or
    WhatsApp without the app, done within 30 days. **Decided for travellers (Jorge, 2026-12-19), built:** traveller app → Account →
    "Delete my account" (two taps on the same screen; it explains first) removes the sign-in, its
    profile (name, phone, email saved with the account) and every push token, at once. Bookings,
    past and upcoming, stay for accounting with `client_id` emptied; rides still happen; trips stay
    reachable by the trip link in the booking email (and signing in again with the same email
    later finds them, as a new account). Not blocked by upcoming trips: the screen says that
    deleting doesn't cancel a ride and to contact our team first. The traveller's chat messages
    keep their text on the booking (only the link to the account is cleared). Server:
    `POST /api/v1/client/delete-account` (signed in; always the session's own account, never an
    id from the app; refuses drivers, driver applicants and the team with "contact our team";
    rules in `src/lib/accountDeletion.ts`, `npm run test:account-deletion`, database side in
    `rls.test.mjs`). The Privacy Policy (§8 "Your rights", EN/ES) describes it. Still open: a web
    page or link to ask for deletion (Google Play asks for one), the driver rule below, and the
    retention period with the accountant. Earlier recommendation (pending Jorge and his accountant):
    - **Blocked** while the person has an upcoming trip, an unpaid balance or an open dispute
      (they are told why and how to cancel first).
    - **Erased:** login, profile, phone, email, saved preferences, push tokens; chat messages
      are replaced by "deleted user".
    - **Kept, anonymised:** bookings and payments, as accounting records for as long as Costa Rican
      tax rules require (period to confirm with the accountant).
    - **Drivers:** KYC document files are deleted; a minimal record (name, permit number, dates
      checked and approved) is kept for the same period in case of an insurance or legal claim.
    - Done within 30 days; a confirmation email is sent. Available in the apps and on the website.
16. **Airport meeting points and guide facts (partly open, from the guides of 2026-11-11).**
    **Decided (Jorge, 2026-11-11): drivers meet travellers at arrivals holding a sign (a
    whiteboard) with the traveller's name, and the traveller may choose what it says; with "no
    name" it shows the brand name. Built, §4.6.** **Decided (Jorge, 2026-11-11): pickups at any hour, and rides that start between 10 PM
    and 4 AM cost 20% more. Built, §6.6.** Still to confirm with Jorge: the exact meeting
    spot at SJO and at LIR (which exit, inside or outside). Also to confirm from his own experience:
    the Sierpe boat times, the three Drake Bay / Sierpe stay areas, and each "where to stay"
    description. Until then the guides stay general on those points.

17. **Night pickups: operations (open, from §6.6 of 2026-11-11).** (a) The driver calendar's
    "unavailable that day" looks only at the pickup's own date: should a blocked day also hide a
    ride that starts at 23:30 the evening before and ends on it, or a 01:00 pickup the driver
    must leave home for the evening before? (b) Who watches the late-driver and "no driver
    location" alerts for night pickups? They are emailed to the team at any hour, and the site
    makes no promise about support hours. (c) The premium is on the ride only, not on stops:
    confirm. (d) Should the Drake Bay boat be offered at night at all (the river-mouth crossing
    is done in daylight only)? Today the builder does not block it.

18. **Electric vehicles: follow-ups (from §5.3 of 2026-11-11).** (a) Decided: not a
    category, same price, a free "if available" request. **All decided (Jorge, 2026-11-11):** (b) no alert for
    long routes; the warning on the booking is enough. (c) Yes: offers made with an electric vehicle
    rank first when the traveller asked for one (built). (d) No message when the request could
    not be met: the option says "if available", so the traveller only sees the badge when the
    assigned vehicle is electric.
19. **Measurement and cookies: follow-ups (open, from the build of 2026-11-11, `docs/SEO.md`
    §7).** (a) The cookie paragraphs of the Privacy Policy (English and Spanish) and the banner
    wording need the same lawyer review as the rest of the legal pages. (b) Three privacy
    settings live in Google Analytics' own screens and cannot be forced from the code (no
    automatic page views on address changes, no outbound-click tracking, query redaction): Jorge
    sets them when he creates the property (SEO.md §7.2). (c) Microsoft Clarity and the Meta
    pixel read the full page address, which holds the name of a typed hotel while a ride is
    being built; decide before switching either on whether typed place names should leave the
    address (shared ride links would then carry only the place id). (d) `purchase` is not sent
    until real payments exist; decide then whether the paid amount or the lead is the main
    conversion for ads. (e) **Decided (Jorge, 2026-11-11):** the banner is shown only in the
    EEA, the UK and Switzerland; elsewhere analytics is on by default with an opt-out in the
    footer. For the lawyer: whether this is enough under Costa Rica's Ley 8968 (it asks for
    informed consent) and other non-European laws, and the "legitimate interest" basis now
    stated for visitors outside Europe in the Privacy Policy's section 4.
20. **Dispatch calendar (decided, Jorge, 2026-11-12, §4.2).** (a) Margin between two jobs: 2 hours
    (`CLASH_BUFFER_MINUTES = 120`). (b) A manual assignment tells the traveller and the driver, with
    the same messages as an accepted offer, once per assignment. (c) The Osa tour starts and ends in
    Puerto Jiménez. **Resolved 2026-11-12:** Puerto Jiménez is now one of our towns (§5.1,
    migration 0055), so the calendar times travel to and from it like any other town instead of
    "Revisar traslado". Smart En-Route tours still end in a town the calendar doesn't know. (d) Times in a. m. / p. m.
21. **Cancellations and drop-outs (decided, Jorge, 2026-11-12, §4.2 CRM part 3).** (a) When the team
    cancels, the traveller and the assigned driver are told **by email** (checkbox ticked by
    default). (b) Weather, road or park closures default to a **full refund**; the team can lower it
    with a reason (e.g. only part of the trip was affected, or they rebook). (c) When a driver drops
    out or is removed, the traveller is not told; the booking goes back to "Open for drivers", the
    team is alerted, and the traveller hears only when a new driver is assigned. (d) A driver removed
    by a team decision gets a short neutral "reassigned" email; one who cancelled gets nothing.
22. **Promo codes: assumptions to confirm (open, built 2026-11-12, §6.7).** Decided by Jorge: the 50/50
    split. Assumed until Jorge says otherwise: (a) our half is capped at our commission, so a booking
    gets at most 40% off its shared part (a "50%" code gives 40%) and we never pay to run a trip; (b) a
    percent code is a percent of the shared part (price minus ferries, boat, entrances and other
    company-paid costs), so "10% off" a tour with entrances is a little less than 10% of its price;
    (c) a fixed code is once per trip, not per booking; (d) the driver's half is rounded down to the
    cent (drivers never lose the odd cent); (e) an accepted driver offer replaces the reduced payout,
    as for any booking; (f) the per-email limit can only be checked once the email is known (always
    when the trip is sent); two trips sent at the very same moment could both use the last allowed
    use; (g) checking a code with a typed hotel asks Google for the route again (one more Routes call).
23. **Job board posting window (decided, Jorge, 2026-11-12, §6.3, migration 0054).** (a) A posting is
    open for offers for 1 hour; after it, drivers no longer see it or can offer; the offers received
    stay and the team can still accept one. (b) "Volver a publicar" opens a new hour and alerts the
    drivers again. (c) A booking still without a driver 48 hours before pickup is posted again
    automatically, once; bookings created less than 48 hours before pickup are skipped. (d) The
    "Sin conductor" alert (pickup within 12 h, unpaid included) is unchanged. Assumed until Jorge says
    otherwise: (e) the automatic repost waits until 7 AM when it comes due between 9 PM and 7 AM
    Costa Rica time; (f) it only covers bookings the team already posted (not unpaid requests still
    "waiting for payment"), and is skipped when the team (re)posted it less than 48 hours before
    pickup; (g) "Volver a publicar" is offered only once the hour is over (not to extend an open one);
    (h) postings already open when the change goes live get one more hour from then.
24. **Team edits pickup / drop-off / time: assumptions to confirm (open, built 2026-11-12, §4.2,
    migration 0056).** Decided by Jorge: the price never changes silently (keep or use the new price),
    every change in the history with who did it, the traveller and driver notified (box ticked by
    default), never on cancelled / completed bookings. Assumed until Jorge says otherwise: (a) the
    traveller gets an email only (no app push); the driver gets push + email; (b) changing only the
    date or time also offers the new price (season or night premium can change); a notes-only change
    never touches the price; (c) "Usar el precio nuevo" with money already received does not charge or
    refund anything by itself: the page warns and the team settles the difference by hand; (d) with a
    promo code, the code's own rule is applied to the new price (a deleted code keeps the old
    discount, capped); (e) an accepted offer stays the payout even when the new route is longer,
    unless the team ticks "update the payout"; if the price would fall below the kept payout, saving
    is refused; (f) a booking posted to the job board stays posted; offers made for the old trip stay
    (the page suggests reposting); (g) a new pickup more than 28 h away re-arms the day-before
    reminders; closer than that, nothing is re-sent; (h) a ride's stored `route` follows the new
    places even when the price is kept (it is the route the driver will drive); (i) the flight / hotel
    notes field is also where the team writes "lobby / gate / room" details (no new column).
25. **Travellers' own stops: limits and assumptions to confirm (open, built 2026-11-12, §5.2,
    migration 0057).** Decided by Jorge: build it with an automatic price by the existing stop rule
    (waiting time × the wait rate + detour). Assumed until Jorge says otherwise, all editable at
    `/admin/pricing` where noted: (a) at most **3** own stops per ride (editable); (b) at most
    **4 hours at stops in total**, own + catalog stops together, only on rides that have an own
    stop (editable); (c) at most **90 minutes of extra driving** for all own stops (editable);
    past any of these the page says "For a longer route, message us and we'll quote it" with the
    WhatsApp link; (d) times offered: 30 min, 1 h, 1 h 30, 2 h, 3 h; (e) the detour is charged for
    **km and for driving minutes** (per-km $0.90 and per-hour $10 today), because that is what the
    catalog stops' code does; `docs/PRICING.md` §5 words it as "detour km × per-km rate" only, so
    say if the minutes should not be charged; (f) stops are driven in the order they were added;
    each is charged what it adds on top of the earlier ones; (g) like catalog stops: season
    applies, vehicle / area factor and night premium don't, so a van pays the same for a stop as a
    sedan; (h) not offered on Economy, around Drake Bay, or when the stop adds a ferry crossing;
    (i) drivers on the job board see the stops' names and times before they are assigned (the
    pickup and drop-off stay town-level there); (j) the stop's name is what the traveller picked
    in the search; if it carries a phone number, email or link it is replaced by Google's address;
    (k) the manual booking form (/admin/bookings/new) has no own-stop field yet; (l) share links
    and route pages don't carry own stops; (m) no rate limit of our own on price checks with own
    stops beyond the cache, the 0.4 s pause and Google Cloud's daily caps.
26. **Pinned route prices: assumptions to confirm (open, built 2026-11-12, §6.1, migration 0058).**
    Decided by Jorge: SJO ↔ Puerto Jiménez "a little under Daytrip", the same both ways. Assumed
    until Jorge says otherwise: (a) the numbers: Economy $489, Standard $499, Minivan $549, Van
    $605 as proposed, and **4x4 $585** (no Daytrip equivalent; placed between Minivan and Van);
    (b) "the same both ways" makes Minivan, 4x4 and Van **cheaper** than before for rides leaving
    Puerto Jiménez ($584 / $632 / $657 → $549 / $585 / $605); (c) the town zones for typed places:
    12 km, SJO 20 km, Drake Bay 15 km (set in `src/lib/pinnedPrices.ts`, not editable in the
    admin); (d) a typed place beyond the zone on a ride at least as long as the town-to-town road
    never costs less than the pinned price; (e) the other Puerto Jiménez pairs (Manuel Antonio,
    Sierpe…) stay on the formula, about 20% under Daytrip where Daytrip sells them; (f) Daytrip's
    prices are from 2026-10-14 and for SJO → Puerto Jiménez only; re-check before relying on
    "under Daytrip", and nothing customer-facing names Daytrip.
27. **Busy-day pricing: assumptions to confirm (open, built 2026-12-30, §6.2, migration 0077).**
    Decided by Jorge: option 1 now (one daily capacity + steps), full dynamic pricing later; no
    label for travellers; off until he switches it on. Assumed until Jorge says otherwise: (a) a
    day's rides = `pending_bids`, `confirmed`, `in_progress`, `completed` and paid
    `pending_payment`; unpaid requests (including cash requests the team has not posted yet),
    cancelled and test bookings don't count; (b) day tours count as a ride of that day; (c) the
    factor also applies on top of pinned route prices and to day tours, exactly like a season;
    (d) one capacity for the whole country, not per region or vehicle class; (e) the capacity and
    steps are stored in `pricing_settings`, which anyone can read from the database (like the
    commission), although no page shows them; (f) the quiet-day discount, when switched on,
    discounts almost every far-off date, because those are still empty; (g) when the team edits
    the date or place of an existing booking, the form proposes today's price for the new date
    (busy-day factor included) and keeps the old price unless the team picks the new one;
    (h) quotes are counted for later (`quote_search_counts`) from the customer app only.

---

## 10. AI collaboration workflow

| AI | Role |
| :--- | :--- |
| **Claude** | Primary builder: writes code, migrations and docs. Works on branches and opens pull requests. |
| **Gemini** | Reviewer: Gemini Code Assist reviews every pull request on GitHub (rules in `.gemini/styleguide.md`). Gemini does not push code. |
| **Grok** | Research and second opinions; reads `docs/PROJECT.md`, `docs/changelog/` and `docs/CHANGELOG.md` for context. |

Rules for every AI:
- Read `docs/PROJECT.md`, the notes in `docs/changelog/` and the latest entries in `docs/CHANGELOG.md`
  before starting.
- Never push directly to `main`. Branch → pull request → Vercel preview → review → Jorge merges.
- When a change affects anything in this spec, update the spec in the same PR.
- Add a dated changelog note for every change as its own file in `docs/changelog/`
  (`YYYY-MM-DD — <AI> — <what changed>`); they are folded into `docs/CHANGELOG.md` in a separate
  PR (see `docs/changelog/README.md`).
- Address the founder as **Jorge Li**.
- **Brand separation (decided 2026-10-14):** Costa Rica Private Transfers is a separate public brand. Nothing a
  customer or driver can see (UI copy, page metadata, WhatsApp messages, emails, legal pages)
  may name the owner, Costa Rica Travel Planner, La Familia Mágica or Jorge's Daytrip profile.
  Use "Costa Rica Private Transfers" or "our team".
- **Driver wording:** describe partner drivers as hand-picked, independent local partners who are
  interviewed, background-checked (criminal and driving records) and submit vehicle information
  and proof of insurance. Show the ICT permit as a per-driver badge, never as a blanket claim.
  The badge shows only after the team checked the permit (`drivers.ict_verified`, 2026-12-15),
  never just because a driver typed a number.
- Reflect real Costa Rican operations: ICT permits, SINAC park permits and timed entries, Sierpe
  boat logistics, Marchamo / Dekra / INS compliance, realistic drive times, WhatsApp-first sales.
- Never commit secrets. Supabase service-role keys, the Google Maps key and the Stripe keys
  live only in Vercel environment variables.

---

## 11. Mobile apps (Phase 5) — plan

> Drafted 2026-10-14. Decided by Jorge the same day: **Expo** and **two apps** (§9 #12–#13).
> Planned: a new S.A. as publisher (§9 #14). Account deletion rule recommended, pending Jorge (§9 #15). Nothing here changes the website.

### 11.1 Two apps, two jobs

| | **Costa Rica Private Transfers Partner** (driver app) | **Costa Rica Private Transfers** (client app) |
| :--- | :--- | :--- |
| Users | Approved partner drivers (`driver` role) | Travellers (`client` role and guests with a trip link) |
| Why an app at all | Things the website can't do reliably: **background GPS** while on duty (§4.2 #5), **push notifications** for new requests, bids and chat, **camera** for KYC documents and vehicle photos | **Push notifications** (driver assigned, pickup reminder, new chat message) and being findable in the stores |
| Priority | **First.** The bidding and GPS features of Phase 3 need it | **Second.** Booking already works well on the mobile website |
| First version | Email-code login · KYC documents and vehicles · open requests and bids (Phase 3) · assigned trips with exact pin and Waze / Google Maps link · on-duty toggle · trip chat | Email-code login · my trips, driver and vehicle · balance due (opens web checkout) · trip chat · WhatsApp button |

Booking a new trip stays on the website at first; the client app links to it. Rebuilding the
full trip builder natively comes later, only if store traffic justifies it.

Two listings rather than one: travellers and drivers are different audiences, and a driver
login screen inside the traveller app confuses both users and App Store reviewers. Both apps
come from one codebase.

### 11.2 Framework: Expo (decided 2026-10-14)

**Expo** (React Native + TypeScript, the same language as the website):
- Background location, push notifications and camera are standard, well-supported modules.
- **EAS Build** compiles the iOS app in the cloud, so no Mac is needed.
- **EAS Update** ships small fixes to installed apps without waiting for store review. Set up 2026-11-11 in both apps (channel `main`, runtime version = the app's `version`; publish with `scripts/app-update.sh`). A native change needs a new build and a higher `version`. Since 2026-12-31 the same update can be sent without a computer: GitHub → Actions → "Send app update" (`.github/workflows/app-update.yml`, started by hand only, always from `main`, needs the `EXPO_TOKEN` repository secret).

Not chosen:
- **Capacitor wrapping the website.** The website is rendered on the server for each request,
  so a wrapper would just load the live site. Apple regularly rejects apps that are mostly a
  website (guideline 4.2), and background GPS is weaker. Kept as a fallback for the client
  app only.
- **Lovable or other no-code builders.** They produce web apps, not store apps, and they work
  outside the branch → PR → Gemini review → Jorge merges workflow (§10).

### 11.3 Code layout

**As built (2026-11-09):** `apps/driver/` is a standalone Expo project (own `package.json`, no
npm workspaces), so the website's install, build and Vercel deploy are untouched. It shares no
code with `src/` yet: it reads through database functions and acts through `/api/v1`, so prices
and rules stay on the server. The `packages/core/` move below is deferred until an app needs
to price something itself.

Original plan: this repo becomes a small monorepo (npm workspaces):
- `src/` — the website, unchanged, still deployed by Vercel.
- `packages/core/` — the plain-TypeScript business logic moved out of `src/lib/`
  (`pricing.ts`, `catalogModel.ts`, `tripRequest.ts`, `dates.ts`, `preferences.ts`, cart math).
  Website and apps import the same code, so a quote is identical everywhere.
- `apps/driver/` and `apps/client/` — the two Expo apps.

The move to `packages/core/` is its own PR with **no behaviour change**, checked on the Vercel
preview before any app code is written. Vercel must keep building only the website.

### 11.4 How the apps talk to the backend

- **Supabase directly** for reading and writing the user's own data, with the public (anon) key
  and the user's session. The row-level security rules in §7.7 already protect every table.
  The service-role key never goes into an app.
- **New API routes for the rest.** Today the website uses Next.js server actions
  (`src/app/*/actions.ts`), which apps cannot call. Anything the server must do (re-price a
  trip request, write a booking, send and read trip chat, bid rules, card payment) gets a versioned route handler under
  `/api/v1/…`, sharing its logic with the server action. The server always re-prices; a price
  shown in an app is display only.
- **Login:** the same email + 6-digit code as the website. If Google sign-in is ever added to
  the apps, Apple requires Sign in with Apple as well.
- **Push notifications:** new table `device_tokens` (`user_id`, `token`, `platform`
  `ios|android`, `app` `driver|client`, `updated_at`; RLS: own rows only). The server sends
  through the Expo push service on new request, bid accepted, driver assigned, new chat
  message and pickup reminder. Email via Resend stays as the backup channel.
- **Chat:** chat goes through the server today (travellers use a private trip link, not an
  account). Push notifications replace most of the 8-second polling in the apps; moving signed-in
  users to Supabase Realtime is optional and needs its own security review.
- **GPS:** only while the driver is **on duty**; updates `last_lat`, `last_lng`,
  `last_seen_at` every 30–60 s or ~200 m, and stops when off duty. The app explains why it
  needs location before asking; Google Play also requires a background-location declaration
  with a short video.

### 11.5 Payments inside the apps

Transfers and tours are real-world services used outside the app, so Apple and Google do
**not** require their in-app purchase systems (no 15–30% store fee). The apps open the same
Stripe checkout as the website in an in-app browser (`/api/v1/client/pay-start`). Card data never touches the app, our
server or the database (§6.4).

### 11.6 Store accounts and requirements (Jorge's to-do)

These take weeks, so they can start before any app code:
1. **Legal entity and D-U-N-S number** for the publisher (§9 #14). Apple needs D-U-N-S for an
   organization account; it is free but can take a couple of weeks.
2. **Apple Developer Program**, organization account — US$99/year.
3. **Google Play Console**, organization account — US$25 once. (New personal accounts must run
   a two-week closed test with outside testers before publishing; verify the current rule.)
4. **Public privacy policy and terms pages** on the website — both stores require the link.
5. **Account deletion** inside the apps, plus a web link (§9 #15). Traveller app: built
   2026-12-19. Driver app and the public page `/delete-account` (ES `/es/eliminar-cuenta`, the link
   for both stores' forms): built 2026-12-30.
6. **Privacy forms**: Apple's privacy labels and Google's Data safety form (contact details,
   location for drivers, photos/documents for KYC).
7. **Reviewer test logins**: a demo traveller and a demo approved driver with sample trips, so
   store reviewers can get past the login screen.
8. Store names, icons and screenshots say **Costa Rica Private Transfers** only (brand separation, §10).

### 11.7 Order of work

1. This plan (docs only).
2. Jorge: decide §9 #14–#15 and start the accounts in §11.6.
3. PR: move shared logic to `packages/core/` (no behaviour change).
4. PR: `/api/v1` routes (including chat), `device_tokens` table + push sender.
5. PR: driver app MVP → TestFlight and Google Play internal testing with Jorge and 1–2 partner
   drivers.
6. Phase 3 (live bidding, GPS fleet map) ships through the driver app.
7. Client app, then store submission of both.
