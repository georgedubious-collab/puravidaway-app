# Ride pricing — analysis and recommendation

> Written 2026-11-08 for Jorge. Answers PROJECT.md §9 #1 (transfer pricing model) and the
> question "should we offer both bidding and flat rates?". Competitor numbers come from
> `docs/COMPETITORS.md` §2b–2d (checked 2026-10-14); re-check them before quoting publicly.
> Nothing here is built yet. Decisions for Jorge are in §8.

## 1. The problem today

Every ride costs the vehicle's flat rate (SUV $175, 4x4 $215, Van $245) plus stops, whatever the
distance. Compared with Daytrip's Sedan:

| Route | Daytrip Sedan | Our SUV today | Difference |
| :--- | ---: | ---: | :--- |
| LIR → Tamarindo (69 km, 1 h 30) | $136 | $175 | **$39 too expensive**, also above GetTransfer ($119) |
| SJO → La Fortuna (116 km, 2 h 30) | $161 | $175 | $14 too expensive |
| SJO → Tamarindo (273 km, 4 h 40) | $338 | $175 | **$163 too cheap**: the driver loses a whole day for less than a short ride pays |

Short rides lose customers, long rides lose money or drivers. The bid "reference price" was
built from the same number, so it was wrong too (traveller bids were removed on 2026-11-11, §6).

## 2. What travellers should experience

Like Daytrip and GetTransfer (COMPETITORS §2d):

1. **Type any place**: airport, town, hotel, Airbnb, restaurant, boat dock, tour operator or
   street address. Suggestions are limited to Costa Rica.
2. **See the route on a map** with the real drive time and distance.
3. **Get a price instantly** for each vehicle class, per car and "from $X per person".
4. Special places are recognised automatically:
   - **SJO / LIR terminals** ask for a flight number and offer the name sign and 60 min free waiting.
   - The **Sierpe dock** offers the boat-to-Drake combo.
   - **Drake Bay lodges** are boat drop-off only.
   - Places that **need a 4x4** (Monteverde back roads, rural Osa, some Nosara / Santa Teresa
     roads in rainy season) only show 4x4-capable vehicles.
   - **Nicoya Peninsula** routes (Montezuma, Santa Teresa) can include the Puntarenas–Paquera
     ferry, priced in.

## 3. How the automatic price works

Three building blocks, all **on the server** (the API keys and the formula never reach the browser):

| Step | What it does | Recommended service |
| :--- | :--- | :--- |
| Place search | Turns "Hotel Arenas del Mar" into a name, address, map pin and place ID | **Google Places Autocomplete**, restricted to Costa Rica. It has the best coverage of hotels, lodges and businesses in Costa Rica, and gives drivers Google Maps / Waze links |
| Route | Real road distance and drive time between the two pins | **Google Routes API** (same account). Mountain roads and ferries come out realistic, never straight-line |
| Price | Turns km + hours + vehicle + date into dollars | Our own formula (§4), with all numbers stored in the database and edited at `/admin/pricing` |

Cost: Google charges per search session and per route. At launch volumes this costs a few
dollars a month, and Google's free monthly allowance probably covers it at first. Check current
Google Maps Platform pricing before signing up. Searches are cached, so each new keystroke isn't
billed. Mapbox is cheaper, but its business listings in rural Costa Rica are weaker; it's the
fallback if Google gets expensive.

Every quote saved on a booking keeps a snapshot: both pins, km, drive time and the formula
version. A later price change never alters a booked trip, and the admin can see exactly how a
price was made.

### 3.1 How it's built (step 3) and the Google setup

- The pickup / drop-off boxes list our 10 towns at once (Puerto Jiménez added 2026-11-12); typing 3+ letters adds Google
  suggestions in Costa Rica. Our server calls Google (`/api/places/suggest`, `/lookup`, `/route`);
  the key never reaches the browser.
- A typed place is linked to its **nearest town** (straight line) for the area factor, stops and
  suggestions. Places within 15 km of Drake Bay count as Drake Bay: the car drives to the Sierpe
  dock and the boat time is added.
- Between two of our towns the price still comes from the built-in km / time tables (no Google
  cost, same prices as the route pages). As soon as one end is a typed place, the price uses
  Google's road km and driving time.
- When a trip is sent, the server looks each place up again by its Google id (never trusting
  coordinates from the browser), gets the route and re-prices. Place lookups and routes are
  cached for 30 days, so the re-check and repeat searches cost nothing.
- Each booking keeps the place name, address, map point and the route used for the price
  (`bookings.origin_coords.route`).
- Costs: only "Essentials" fields are requested; about 1.5 US cents per quote after Google's free
  monthly allowance (~5,000 quotes / month free, checked 2026-11-09).

Google Cloud setup (done by Jorge 2026-11-09, project "Costa Rica Private Transfers"): enable **Places API (New)**
and **Routes API**; one API key restricted to those two APIs (no application restriction, it is
only used by our server); daily quota caps (~2,000 Places, ~1,000 Routes requests); a $10/month
budget alert; the key in Vercel as `GOOGLE_MAPS_API_KEY` (Production + Preview) and in `.env.local`.

## 4. The price formula (recommended)

### 4.1 Base formula

```
ride price = max( minimum fare,  base + per-km × road km + per-hour × drive hours )
             × vehicle factor
             × area factor (where drivers are scarce)
             × season multiplier (already in the database)
             × busy-day factor for the pickup date (§4.6; 1.00 while it is switched off)
             × night-pickup premium (only when the pickup is at night; built 2026-11-11,
               `docs/PROJECT.md` §6.6: +20% from 10 PM to 4 AM, values in the database)
             + stops (as extras, §5) + ferry / boat costs
```

Paying for **hours as well as km** matters in Costa Rica: 100 km of mountain road (Monteverde,
Route 32) costs the driver far more time than 100 km of highway. Daytrip and GetTransfer both
follow this. Their Monteverde and Osa prices are high for the distance.

### 4.2 Starting numbers, to tune in `/admin/pricing`

Standard class (Sedan / Comfort, 1–3 passengers): **base $35 + $0.70 per km + $12 per hour,
minimum $110.**

What that gives on real routes:

| Route | km / time | Daytrip Sedan | GetTransfer Comfort | **Costa Rica Private Transfers** | vs Daytrip | Driver keeps at 85% | Daytrip driver gets ~70% |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| LIR → Tamarindo | 69 km / 1 h 30 | $136 | $119 | **$110** | 81% | $94 | $95 |
| SJO → La Fortuna | 116 km / 2 h 30 | $161 | $106 | **$146** | 91% | $124 | $113 |
| SJO → Monteverde | 132 km / 2 h 30 | $182 | $115 | **$157** | 86% | $133 | $127 |
| SJO → Manuel Antonio | 159 km / 2 h 50 | $205 | $113 | **$180** | 88% | $153 | $144 |
| SJO → Puerto Viejo | 232 km / 4 h | $281 | $163 | **$245** | 87% | $208 | $197 |
| SJO → Tamarindo | 273 km / 4 h 40 | $338 | $187 | **$282** | 83% | $240 | $237 |
| La Fortuna → Monteverde | 111 km / 2 h 50 | $200 | — | **$147** | 74% | $125 | $140 |
| Monteverde → Manuel Antonio | 193 km / 3 h 40 | $251 | — | **$214** | 85% | $182 | $176 |
| La Fortuna → Manuel Antonio | 235 km / 4 h 50 | $322 | — | **$257** | 80% | $218 | $225 |

Result of the table above: **10–20% cheaper than Daytrip** and above GetTransfer's "from" price
(theirs is a floor, and drivers can still bid higher or cancel).

**Revised 2026-11-09 (Jorge):** Daytrip already charges some of the lowest fares in the market,
so undercutting them by 10–20% only cut what our drivers earn. The target is now **on par with,
or a few dollars under, Daytrip's lowest published price**: base **$30 + $0.90/km + $10/hour,
minimum $120** (migration 0016). SJO → La Fortuna $162 (Daytrip $161), Manuel Antonio $202
($205), Tamarindo $324 ($338), LIR → Tamarindo $132 ($136), SJO → Santa Teresa $346 with the
ferry for 2 ($356). Daytrip's seasonal swing (e.g. La Fortuna $161 → $185) is matched by our
season multipliers (high season +15%, peak +25%). *(The minimum and the season surcharges were
changed on 2026-12-30, see the next paragraph.)*

**Revised 2026-12-30 (Jorge), after a price check against Daytrip, Viator, GetTransfer, Welcome
Pickups and local companies.** Three changes, all made by hand in the live database at
`/admin/pricing` (no migration; the built-in catalog in `src/lib/catalog.ts` and
`src/lib/pinnedPrices.ts` was updated to match):

1. **Minimum fare $60** (was $120). Short airport rides (SJO airport to San José and nearby)
   were about double the market: Daytrip starts at $60–70 there. The rest of the formula is
   unchanged (base $30 + $0.90/km + $10/hour); long routes were already 3–8% under Daytrip.
2. **No season surcharge.** High season (Dec–Apr) went from ×1.15 to ×1.00 and peak holidays
   (Christmas / New Year / Easter week) from ×1.25 to ×1.00, so every date costs the same. The
   seasons, their dates and the multiplier boxes stay at `/admin/pricing`, and the code still
   applies whatever multiplier is set there; with every season at 1.00 the website and the app
   show one price and say nothing about seasons (`seasonsVary()` in `src/lib/catalogModel.ts`).
   Day tours use the same multipliers, so they also cost the same all year.
3. **La Fortuna ↔ Monteverde pinned** (§4.5): the formula ($148 Economy, $165 Standard) was about 25% under
   Daytrip, which only lowered what the driver earns. Pinned about 4–5% under Daytrip's $197
   low / $200 sedan, the same both ways:

   | Economy | Standard Sedan | Minivan | 4x4 | Van |
   | ---: | ---: | ---: | ---: | ---: |
   | $187 | $192 | $230 | $250 | $259 |

Since migration 0074 (2026-12-30) a database built only from the migrations (the test database
of `npm run test:db` and `npm run e2e:full`, or a rebuild) has the same values: minimum $60,
every season ×1.00 and the La Fortuna ↔ Monteverde pin. The migration only changes a value that
is still the old seeded one, so on the live database, already changed by hand, it does nothing.
The tests that expected the old numbers were updated in the same pull request.

**Puerto Jiménez (added 2026-11-12, for Jorge to review):** same formula, no special case. SJO →
Puerto Jiménez 370 km / 6 h → Standard **$423** (Daytrip Sedan $530, Lite $518), back $486 with
the Osa area factor; Manuel Antonio → $269; Sierpe ↔ $197. That is about 20% under Daytrip,
because Daytrip adds a scarcity premium in Osa. **Jorge, 2026-11-12: "a little under Daytrip"**,
so SJO ↔ Puerto Jiménez now has a pinned price (§4.5, built): Standard **$499** both ways
(Economy $489, Minivan $549, 4x4 $585, Van $605), about 5% under Daytrip's matching class. The
other Puerto Jiménez pairs keep the formula. Every pair: `docs/PROJECT.md` §5.1.

### 4.3 Vehicle classes

Match Daytrip's names and capacities so travellers compare like with like (COMPETITORS §2b #3):

| Class | Seats / bags | Factor | Notes |
| :--- | :--- | ---: | :--- |
| **Economy** *(new, Jorge 2026-11-08)* | 1–3 / 3 | **0.90** | Spanish-speaking driver (basic English at most), direct ride. Like Daytrip's Sedan Lite. Says so clearly on the card |
| **Standard** (Sedan) | 1–3 / 3 | 1.00 | English-speaking driver requested and matched by the team |
| **Minivan (MPV)** *(id `suv`; was "Comfort SUV" until 2026-11-11)* | 1–4 / 4 | 1.20 | Like Daytrip's Compact MPV. Compact SUVs drive the sedan classes (PROJECT.md §5.3) |
| **4x4** (Prado / Fortuner) | 1–4 / 4 | 1.30 | Forced for 4x4-only destinations |
| **Van** (HiAce / Staria) | 5–10 / 10 | 1.35 | Same as Daytrip's van factor |
| **Sierpe combo** | 1–4 | 4x4 price + boat fare | Boat priced per person, set by the operator |

### 4.4 Area factor (driver scarcity)

Daytrip charges Manuel Antonio → Uvita (68 km) the same as SJO → Uvita (211 km). Most drivers
live in the Central Valley, so a driver has to come from far away. Rather than copy that, set
an **area factor per zone** (e.g. Southern Pacific / Osa 1.15, Liberia 1.10, Central Valley 1.00)
and lower it as local partner drivers join. It is one number per zone in the admin.

### 4.5 Pinned (fixed) price for a route — built 2026-11-12 (migration 0058)

For the 20 or so busiest pairs (SJO ↔ La Fortuna, Manuel Antonio, Monteverde, Tamarindo…), Jorge
can **pin a fixed price** that overrides the formula. Any point inside a zone gets the zone price,
and Arenas del Mar costs the same as Manuel Antonio town, exactly as Daytrip does. Points
outside the zones use the formula. This mixes the two models the spec mentioned (§9 #1): the
formula covers everything, and fixed prices exist where marketing needs a round number.

**How it works (first use: SJO ↔ Puerto Jiménez, where the formula was about 20% under Daytrip).**

- **What a pin is.** One price per town pair and vehicle class, in USD, at the green-season base,
  for the whole vehicle. By default it counts in both directions; untick "Mismo precio en los
  dos sentidos" to pin only one direction (the other can get its own price, or keep the formula).
- **What it replaces.** Only the formula's ride price for that pair and class, i.e. the amount
  after the vehicle factor and the area factor. So with a pin the area factor no longer makes
  "leaving" dearer than "arriving".
- **What still applies on top, unchanged:** the season multiplier from the database (every
  season is ×1.00 since 2026-12-30; with a ×1.15 season set, Standard $499 → $573.85), the night premium (+20% → $598.80), stops,
  ferries and the Drake Bay boat fee, the cash booking fee, promo codes (same 50/50 split and cap)
  and the driver's payout (80% of the shared part: $399.20 on $499).
- **Classes.** A class left empty on a pinned route keeps the formula. The "4x4 + Sierpe boat"
  class has no box of its own: it is always the 4x4's price + the boat fee, pinned or not.
- **Hotels and addresses.** A typed place inside the town's zone (12 km around the town's map
  point; 20 km around SJO airport, which takes in San José city; 15 km around Drake Bay) costs
  the pinned price. Outside the zone the formula prices it from Google's road km as before, but a
  ride at least as long as the town-to-town road never costs less than the pinned price, so a
  Corcovado lodge beyond Puerto Jiménez is never cheaper than the town itself. A place that is a
  shorter drive (Golfito, Cartago) keeps the plain formula.
- **Where Jorge edits it.** `/admin/pricing` → "Precios fijos por ruta": each pinned route shows
  a box per vehicle with the formula's price under it for comparison; "Quitar precio fijo" sends
  the route back to the formula; "Agregar una ruta con precio fijo" pins another pair. Changes
  show on the website and in the app at once. Bookings already made keep their price.
- **Where it shows.** Everywhere a ride is priced, because they all share one function: the
  website's ride builder, the route pages and "Popular routes" ("from $489"), the guides, the
  customer app, the team's manual booking and the "change pickup / drop-off" price check.
- **Keeping it honest.** A pinned route does not move when the formula or an area factor is
  changed, and Daytrip's prices move too. Check pinned routes whenever the formula is retuned.

**Seeded prices, SJO ↔ Puerto Jiménez (both directions the same):**

| Our class | Daytrip (2026-10-14) | **Pinned** | Formula before (to PJ / from PJ) |
| :--- | ---: | ---: | ---: |
| Economy | Sedan Lite $518 | **$489** | $381 / $438 |
| Standard | Sedan $530 | **$499** | $423 / $486 |
| Minivan (MPV) | Compact MPV $582 | **$549** | $508 / $584 |
| 4x4 | no equivalent | **$585** | $550 / $632 |
| Van | Van $639 | **$605** | $571 / $657 |

Code: `src/lib/pinnedPrices.ts` (the rule), `rideDriveCents()` in `src/lib/pricing.ts` (the one
place it is applied), table `pinned_route_prices` (public read, admin write). Tests:
`npm run test:pinned`, `npm run test:db`. Assumptions for Jorge: `docs/PROJECT.md` §9 #26.

### 4.6 Busy-day pricing — built 2026-12-30 (migration 0074), switched OFF until Jorge turns it on

Jorge, 2026-12-30: "can we use some sort of system where the prices go higher or lower based
off demand instead of just doing it by periods". Three options were put to him; he chose
**option 1 now** (this section) and **option 3 later**, once there is data (full dynamic
pricing from searches, how far ahead people book and how popular a route is).

**The rule.** Jorge sets one number, how many rides a day the team can handle (the *daily
capacity*), and the steps. All of it is at `/admin/pricing` → "Precios por demanda (días llenos)":

| Setting | Default | Limits |
| :--- | :--- | :--- |
| On / off | **off** | |
| Rides a day we can handle | 10 | 0–1000 (0 = no busy-day pricing) |
| Step 1: from this % full → this much more | 70% → +10% | surcharge 0–30% |
| Step 2: from this % full → this much more | 90% → +20% | surcharge 0–30%, never below step 1 |
| Quiet day: below this % full → this much less | 0% → 0% (off) | discount 0–15% |

- **How full a day is** = bookings with a pickup on that **Costa Rica calendar day** ÷ the daily
  capacity. Rides and day tours both count (each needs a driver and a vehicle). A pickup at
  11:30 PM belongs to that day, not to the next one (the database stores UTC).
- **Which bookings count:** posted and waiting for a driver (`pending_bids`), `confirmed`,
  `in_progress`, `completed`, and `pending_payment` once something has been paid (a card payment
  waiting for the team). **Not counted:** cancelled bookings, requests nobody has paid for yet
  (including a cash request the team has not accepted) and test bookings (a payment marked `test`).
- With capacity 10: 7 or 8 rides → +10%; 9 or more → +20%. The comparison is done in whole
  numbers (rides × 100 against % × capacity), so 7 of 10 is exactly 70%. A day never costs more
  than +30% or less than −15% because of demand, whatever is stored: the form, the database and
  the code each refuse or cap it.
- **Where the factor goes in the price:** exactly where the season multiplier goes, and the two
  multiply (`priceSeasonForYmd()` in `src/lib/catalogModel.ts`). So it applies to the ride and
  its stops, to day tours, and **on top of a pinned route price**, as the season does (§4.5: a
  pin replaces the formula, not what comes after it). The night premium is worked out on the
  busy-day price. Ferries, the cash fee, promo codes and the commission keep their formulas;
  the driver's payout (80% after pass-throughs) rises with the price.
- **A booking keeps its price.** The factor is only used when a price is made. Nothing
  re-prices a booking when its day fills up or empties later. (When the team moves a booking to
  another date or place, the edit form shows today's price for the new date next to the old one
  and keeps the old price unless the team chooses the new one, as before.)
- **Travellers see no label.** No "+10% busy day" badge on the website or in the app: they see
  the price for their date. The app's quote still has its `season` field, which stays the
  season's own name and percentage (0 today). The Terms and the cancellation page now say
  "Prices can vary by date; the price shown before you book is the price you pay", and the
  site no longer says "no surge" (it keeps "no fuel surcharge" and "price confirmed before
  you pay").
- **The team sees it.** Under the settings, `/admin/pricing` lists the next days that have
  rides: date, rides, % full and the price change.
- **Quiet-day discount, a warning.** A date far in the future is almost always empty, so with
  the discount on, nearly every far-off date is discounted, not just slow days next week. That
  is why it is off by default; a discount that only applies close to the date belongs to
  option 3.

**How it is built.**

- The rule is one small file of whole-number arithmetic, `src/lib/demandPricing.ts`
  (`demandFactorBps`, `buildDemandCalendar`, `demandMultiplierBps`).
- The server counts the rides per day (`busy_day_counts()`, migration 0074) and turns them into
  a multiplier per date for the next 365 days. **Only the multipliers, and only for the dates
  that differ, travel inside the catalog** the website and the apps already receive
  (`catalog.demand`); ride counts and the capacity never leave the server.
- The website (which prices in the browser), the app's quote API and the server's re-check when
  a request is sent all call the same function with that catalog, so they agree to the cent.
- The counts are read again every 5 minutes, and at once when a booking is made, paid, posted,
  cancelled or moved, or a price setting is saved (`refreshDemand()`). A visitor whose page was
  loaded before a date crossed a step is told "Some prices have changed since you added them.
  Please check the new totals and send again", with the new totals, by the check that already
  existed (`priceTripItems` in `src/app/trip/actions.ts`); nobody is charged a price they did
  not see.
- If the counts cannot be read, prices are the plain ones (never a guess).
- Tests: `npm run test:busy-day` (the steps and their edges, the cap, the discount, off,
  capacity 0, season × demand, pinned routes, night, ferries, tours, payout, website = server,
  the "prices changed" case, the team's table) and `npm run test:db` (who may change the
  settings, the limits, Costa Rica day boundaries, which bookings count, what a visitor or a
  traveller can count, the migration run twice).

**For option 3 (data, from 2026-12-30).** Table `quote_search_counts`: per day, town pair and
travel date, how many price quotes were asked. Numbers only: no person, no IP address, no hotel
name (a typed place counts as its nearest town). Only the team can read it. **Today it is
filled by the customer app's quotes only**; the website works prices out in the browser without
asking the server, so its searches are not counted yet (that needs a small extra request from
the page, left for the option 3 work).

## 5. Stops as paid extras (Jorge 2026-11-08)

A stop is an **extra with its own cost**, the way Daytrip prices them:

```
stop price = waiting time × hourly wait rate ($22–28 / h, Daytrip's range)
           + detour km × per-km rate (0 if the stop is on the road)
           + guide fee where the stop is guided (Carara, Poás)
           + entrance fee, if we include it (otherwise shown as "pay at the gate, ~$X")
```

**Built 2026-11-09 (step 5, migration 0021):** exactly this, with the waiting rate at **$20/hour**
(Jorge; the market gives ~1 h free then $10–20/h), detour km and minutes per stop (there and back,
estimates to refine), rounded to whole dollars, **plus a tour part per person** for stops that are
really tours (Jorge, 2026-11-09: "tours are not just a drive"; priced like his tours on
costaricatravelplanner.com, which are per person with the vehicle, guide and entrances included).
Today, driver part + tour part per person: Tárcoles $15 + 0 (was $25 flat), Carara $33 + $45,
Poás $68 + $55, Río Celeste $62 + $35, sloth trail $25 + $30. The per-person amounts are starting
guesses to confirm at `/admin/pricing`. Park-fee amounts aren't shown yet.

With exact routing, "is this stop on my way?" is answered by the detour. A stop that adds
more than about 45 min of detour isn't offered. That replaces the hand-made stop ↔ corridor
list (§9 #4).

Entrance fees (the item you weren't sure about): Carara, Poás and Río Celeste (Tenorio) charge
foreigners a national-park entrance fee of very roughly $12–18. Travellers need to know
whether our stop price **includes** it or whether they **pay at the gate**. The admin already has a
"park fee included" switch per stop; the storefront just doesn't show it yet. Recommendation:
don't include it (prices stay comparable with Daytrip's) and show "Park entrance ~$X, paid at the
gate" on the card.

### 5.1 Travellers' own stops (built 2026-11-12, migration 0057)

Jorge's example: La Fortuna → La Fortuna Waterfall → Proyecto Asis → Else Kientzler Garden →
Quepos. Until now only the five catalog stops could be added. Now, next to them, "Add your own
stop" / "Agregue su propia parada": the traveller searches any place (the same Google search as
pickup and drop-off) and picks how long to stay (30 min, 1 h, 1 h 30, 2 h, 3 h). Website and
customer app. Code: `src/lib/customStops.ts`; tests: `npm run test:stops`, `npm run test:db`.

```
own stop = waiting time × hourly wait rate            (pricing_settings.wait_per_hour, $20/h today)
         + extra road km × per-km rate                (the ride formula's, $0.90 today)
         + extra driving minutes × per-hour rate      (the ride formula's, $10/h today)
         rounded to whole dollars, then × the season multiplier
```

- It is **the same sum, in the same code, as the driver's part of a catalog stop** (§5). What the
  code does today, and so what own stops do: the season multiplier applies; the vehicle factor,
  the area factor and the night premium do **not** (a van pays the same for a stop as a sedan);
  each stop is rounded to whole dollars before the season. Note: §5 above describes the detour as
  "detour km × per-km rate", but the code has always charged the detour's **driving minutes** at
  the per-hour rate too; own stops follow the code (PROJECT.md §9 #25e).
- **Extra km / minutes** come from Google Routes: the route pickup → stops in the traveller's
  order → drop-off, minus the direct route. Stop *n* pays what it adds on top of the stops before
  it, so each card shows its own price and the order matters.
- **No tour part, no guide, no entrance.** The card says "Entrance tickets not included; paid at
  the place" / "Entradas no incluidas; se pagan en el lugar".
- **Driver's share:** the whole amount is split by the usual commission (80% to the driver today),
  like a catalog stop's driver part. Promo codes (§9) discount it like the ride; the cash fee is
  charged on the total.
- **Limits** (assumed, editable at `/admin/pricing`): 3 own stops per ride; 4 hours at stops in
  total (own + catalog); 90 minutes of extra driving. Past them: "For a longer route, message us
  and we'll quote it." / "Para un recorrido más largo, escríbanos y le cotizamos." with the
  WhatsApp link.
- **The server prices it.** The page and the app send only the place, its name and the minutes;
  the server looks the place up, measures the detour and prices it again when the trip is sent.
- **Google cost:** one cached route request per own stop (30 days) plus the direct route, at most
  4 per new combination; nothing when the same combination is asked again.

Worked example (Standard Sedan, 2 travellers, green season; the two detours are road estimates
used in the tests, the live site asks Google):

| Part | How | Amount |
| :--- | :--- | ---: |
| Ride La Fortuna → Manuel Antonio / Quepos | town table, formula §4 | $290 |
| La Fortuna Waterfall, 1 h 30 | $30.00 waiting + 11 km × $0.90 = $9.90 + 24 min × $10/h = $4.00 → $43.90 | $44 |
| Proyecto Asis, 2 h | $40.00 waiting + 24 km × $0.90 = $21.60 + 38 min × $10/h = $6.33 → $67.93 | $68 |
| **Total** | every season ×1.00 since 2026-12-30 (a ×1.15 season would make it $462.30) | **$402** |
| Driver's payout | 80% | $321.60 |
| Our share | 20% | $80.40 |

Door to door: 4 h 50 direct + 62 min of extra driving + 3 h 30 at the stops.

## 6. Bidding vs flat rates — my recommendation

> **Decided (Jorge, 2026-11-11): "Let's do fixed prices only for now."** Travellers always book
> at the fixed price; the storefront's and the app's "Driver offers" / "name your price" mode
> (offers from $50) is removed. Drivers still send offers on their payout on the job board (7a)
> and the team picks the driver. "Request a custom quote" (7b) stays deferred.

**Fixed prices for travellers. Let drivers compete behind the scenes. Keep "name your price"
only as a custom quote.**

Why not lead with open bidding (GetTransfer style):
- **Bidding needs many drivers.** With a small, hand-picked network, many requests would get
  zero or one bid. The traveller waits hours and books Daytrip instead.
- **Travellers want certainty.** Daytrip grew on "this is the price, booked in a minute".
  GetTransfer's worst reviews are exactly about bidding: drivers who bid low then cancel,
  no-shows and slow refunds (COMPETITORS §4).
- **It confuses the trip cart.** A bid price isn't known when the traveller pays, so a combined
  cart with tours can't be paid in one go.
- **It makes prices race to the bottom**, which hurts the driver quality we sell.

What to do instead:
1. **Travellers always see one fixed price** from the formula and book instantly.
2. **Drivers claim jobs at a fixed payout.** Approved drivers see open jobs with their payout
   (e.g. 85% of the price) and the first suitable driver accepts. This is how Daytrip
   dispatches. Optionally, drivers can offer to take a job for a little less, and our margin
   grows. The traveller never sees that auction. The `bids` table already built can carry these
   offers.
3. **"Request a custom quote"** replaces "name your price" for things the formula doesn't
   cover well: groups of 11+, unusual routes or very late hours (multi-day trips were retired
   on 2026-11-11 and are not quoted). The
   team or drivers send an offer, and the traveller accepts it on the trip page.

This changes PROJECT.md §6.3 (bidding) and §9 #2–#3. The bidding work already done isn't wasted;
it moves to the driver side.

## 7. Build order (each one a small PR)

| # | What | Needs from Jorge |
| :--- | :--- | :--- |
| 1 ✅ | **Built 2026-11-09** (migration 0013). **Formula in the database** with the current town list: per-km, per-hour, minimum, vehicle factors, area factors, editable at `/admin/pricing`. Each town pair gets its km and hours from a table we fill once. This fixes the flat price **without any map service** | Approve the starting numbers in §4.2 |
| 2 ✅ | **Built 2026-11-09 with step 1.** **Economy class** (Spanish-speaking driver, 0.90×) | Confirm the factor |
| 3 ✅ | **Built 2026-11-09.** **Place search + route** (Google): type any place, see drive time + km and a Google Maps link, price from real km/hours. Prices are re-checked on the server when the trip is sent, as today. See §3.1 | Google Cloud account with billing + API key ✅ |
| 4a ✅ | **Built 2026-11-09** (migrations 0015–0016). **Southern Nicoya + ferries**: places on the peninsula tip (Santa Teresa, Montezuma, Paquera…) get a 1.35 area factor at either end when the route takes the ferry (not from Liberia by road); Puntarenas ferry crossings on Google's route add the car + driver fare and a per-passenger fare (in colones, converted at the admin's exchange rate), shown as their own line. Also the new price level (§8 #1). SJO → Santa Teresa (2 pax) Standard ≈ $349 vs Daytrip $356; LIR → Santa Teresa $276 vs $300–350 elsewhere | Ferry fares ✅, exchange rate ✅ |
| 4b (part) ✅ | **Built 2026-11-09.** Typed airports: a typed pickup that Google itself lists as an airport at SJO or LIR gets the same flight-tracking / free-waiting promises and flight-number prompt as the listed airport (`isAirportPickup()`); hotels and car-rental offices next to the terminals do not | — |
| 4b | **Special places** still to do: Sierpe dock / Drake boat fares, 4x4-only areas | List of 4x4-only areas; Drake boat fares (private boat and per seat) |
| 5 ✅ | **Built 2026-11-09** (migration 0021). **Stops priced as wait + detour** (driver's part) **+ a per-person tour part** for guided stops, see §5. Park-fee amounts on cards still to do | Wait rate ✅ ($20/h); confirm the per-person tour amounts |
| 5c ✅ | **Built 2026-11-12** (migration 0057). **Travellers' own stops**: any place from the place search with the time there, priced by the stop rule from Google's detour, with limits; see §5.1 | Confirm the limits (3 stops, 4 h, 90 min) and whether detour minutes are charged |
| 5b ✅ | **Built 2026-11-09** (migration 0022). **Day tours priced per person, tiered by group size** (1 / 2–3 / 4+), like costaricatravelplanner.com (e.g. Arenal full day $350 / $295 / $275 pp); the tour builder has a travellers selector and shows the total and the per-person rate. Replaces the flat per-group tour prices | Confirm the per-person tiers for our 4 tours (PROJECT.md §5.4) |
| 6 | **Zone prices** for the busiest pairs (optional) | Prices for those pairs |
| 7a ✅ | **Built 2026-11-09** (migration 0017). **Driver job board with offers**: the team posts a booking ("Open for drivers"); approved drivers see it at `/driver/jobs` with a **suggested payout only** (never the client's price; route town to town until assigned) and send an offer at that amount or their own (70–130%), with a note. The team compares offers on the booking page, ranked for it (a driver with a same-day **return trip** ending where this job starts first, then the **better-rated** driver (travellers rate after every completed trip; a rating with a comment counts double; new drivers count as 4.0), then drivers **based near the pickup**, then the lower offer, then fewer trips with us; new offers appear live) and accepts one: driver + vehicle assigned, booking confirmed, the offer becomes the payout, other offers declined. Suggested payout = (price − pass-through costs such as ferry tickets) × (1 − commission) + pass-through; commission 20% at `/admin/pricing` → Drivers' payout | Commission ✅ (20%) |
| 7a+ ✅ | **Built 2026-11-09; traveller side removed 2026-11-11.** Still running: approved drivers are emailed each new job when the team opens a booking for drivers (town-level route, time, suggested payout; never the client's price), and accepting an offer emails the traveller that the ride is confirmed with that driver. **Removed (Jorge, 2026-11-11, fixed prices only):** the traveller's "Driver bids" / "Driver offers" mode, where an offer of 70%+ of the fixed price was posted to the job board at once and lower offers waited for the team. Requests from older pages or app builds that still carry an offer are refused with a clear message (EN/ES) | — |
| 7b | *Deferred by Jorge.* **"Request a custom quote"** for groups, charters and unusual routes (the storefront's "Driver bids" mode it was meant to replace is already gone, 2026-11-11) | — |

## 8. Decisions

**Decided by Jorge, 2026-11-09:**
1. **Price level: on par with, or a few dollars under, Daytrip's lowest published prices**
   (revised the same day from "10–20% below": Daytrip is already among the cheapest, and the
   gap only lowered drivers' earnings). Numbers: base $30 + $0.90/km + $10/hour, minimum $120
   (migration 0016), editable at `/admin/pricing`. See the §4.2 note.
2. **Economy class: 10% cheaper** than Standard (factor 0.90).
3. **Google Maps Platform** (Places + Routes) for place search and road distance/time.
4. **Fixed prices for travellers; drivers claim jobs** at a fixed payout behind the scenes;
   "name your price" becomes "request a custom quote" (§6). **2026-11-11: fixed prices only** —
   the traveller "name your price" mode is removed; drivers still offer on payouts.

**Starting defaults, not yet confirmed (editable in the admin, change any time):**
5. Park entrance fees are shown as "paid at the gate, ~$X" unless a stop is marked as included
   or free (no ticket, e.g. Tárcoles; migration 0014).
6. Area factors: Southern Pacific / Osa 1.15 (Sierpe, Drake Bay and, since 2026-11-12, Puerto Jiménez), Liberia 1.10, Southern Nicoya 1.35 (applies at
   either end, but only when the route takes the Puntarenas ferry; it pays for the queue and
   the driver's crossing back, so rides around the gulf by road from Liberia don't get it),
   everywhere else 1.00.
7. Ferry fares (Jorge, 2026-11-09): Puntarenas ↔ Paquera / Playa Naranjo about ₡15,000 per
   crossing for the car with its driver and ₡1,500 per passenger, kept in colones and converted
   at `crc_per_usd` (₡452 on 2026-11-09; **Jorge checks the rate about once a week** and updates
   it at `/admin/pricing`). Charged per crossing on Google's route, on top of the ride, rounded
   to whole dollars, not season-adjusted. Drake Bay boat fares still unknown (today's combo adds
   a flat $75).

8a. **Tours: the driver gets 80% of the net** (Jorge, 2026-11-09). The company pays the lunch,
   park tickets and activities, so they come off first: payout = (price − ferries − company-paid
   costs) × 80% + ferries. Day tours have "Our costs per person" (`day_tours.cost_pp`, migration
   0023; starting guesses Arenal $95, Manuel Antonio $110, Sierpe & Caño $140, Monteverde $125,
   to confirm). On ride stops the per-person tour part is treated as company-paid in full, so
   the driver earns on driving and waiting. Each booking records `company_costs`.
8. **Platform commission: 20%** of a ride or day tour, after pass-through costs (ferry tickets,
   later boats and park fees, which go to the driver in full). Jorge, 2026-11-09: drivers should
   keep about 80% of the net; Daytrip keeps roughly 40% of the gross on his own rides. Drivers
   never see what the client paid, only the suggested payout. Editable at `/admin/pricing`; each
   booking keeps the payout it was created with, or the offer the team accepted. Example:
   SJO → La Fortuna $162 suggests $130 to the driver. Jorge wants several drivers to be able to
   offer so he can see what each would do the trip for and spread the work (2026-11-09); offers
   are limited to 70–130% of the suggestion.
9. **Waiting time: $20/hour** (Jorge, 2026-11-09; he first suggested $30, the market check
   showed ~1 h free then $10–20/h). The driver gets their usual share (80%). Built in step 5.

10. **Price level check, 2026-12-30 (Jorge):** minimum fare $60 (was $120), no high-season or
    peak-holiday surcharge (both ×1.00), La Fortuna ↔ Monteverde pinned at $187 / $192 / $230 /
    $250 / $259. Reasons and details in the §4.2 note "Revised 2026-12-30".

**Still open:** none for the job board. Drake Bay boat fares and 4x4-only areas (step 4b) are
deferred by Jorge.

## 9. Promo codes (built 2026-11-12, migration 0052)

**Jorge's rule: the discount is split 50/50** between our share and the driver's payout ($20 off →
we keep $10 less, the driver is paid $10 less). Drivers still see only their own payout, never the
client's price or the code. The team creates codes at `/admin/promos` (link from Prices & catalog);
travellers type them at checkout (website trip panel, app "Your ride" and the tour review).
Rules (code: `src/lib/promo.ts`; tests: `npm run test:money`):

1. **Order:** base → vehicle and area → season → night premium → ferries (§4, §6.6) → **then the
   discount**. The cash booking fee is charged on what is left after the discount.
2. **What is discounted:** only the part we and the driver share = price − ferries − costs the
   company pays (park entrances, lunch, activities on tours and guided stops) − the Drake Bay boat
   fee. Ferry tickets, the boat and those costs are **never** discounted. Percent codes: that percent of the shared part of each
   eligible booking, half-up to the cent. Fixed codes: the amount once per trip, taken from the
   eligible bookings in trip order.
3. **Limit:** our half never exceeds our commission on the booking, so a code never makes us pay
   to run a trip. With the 20% commission a booking can get at most **40% off its shared part**
   (a "50%" code gives 40%). A total never goes below zero.
4. **Split and rounding:** the driver's part is **half the discount rounded DOWN to the cent**; we
   take the odd cent ($10.01 off → driver $5.00 less, us $5.01 less). `driver_payout` and
   `platform_fee` are stored already reduced; `bookings.promo_code` / `promo_discount` and one
   `promo_redemptions` row per booking keep the details. If the team later accepts a driver's offer
   on the job board, the offer becomes the payout as before.
5. **Conditions:** active, between "valid from" and "valid until" (Costa Rica dates, inclusive),
   rides / tours / both, minimum order (the eligible bookings before the discount), most uses in total
   and per email (uses = trips, cancelled bookings don't count). One code per trip.
6. **Checks:** always on the server, again when the trip is sent (with the real email). A wrong or
   unusable code always gets the same answer, "This code isn't valid." / "Este código no es
   válido.", never why. After **10 wrong codes in an hour from one network** the checks stop for
   an hour. Older app builds that send no code book exactly as before.
