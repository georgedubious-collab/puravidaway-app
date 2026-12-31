# Competitors — who Costa Rica Private Transfers is built to beat

> Jorge's standing instruction: **every product, pricing and UX decision is benchmarked
> against Daytrip, GetTransfer and Welcome Pickups.** Read this before designing a feature.
> Researched 2026-10-13; prices and policies change — re-verify before quoting them.

## 1. Side by side

| | **Daytrip** | **GetTransfer** | **Welcome Pickups** | **Costa Rica Private Transfers (target)** |
| :--- | :--- | :--- | :--- | :--- |
| Core product | Door-to-door intercity private transfers with curated sightseeing stops | Marketplace: traveler posts a trip, carriers bid | Airport pickups with meet-and-greet, plus in-destination add-ons | All three combined, Costa Rica only, plus 1-day tours (multi-day trips retired 2026-11-11) |
| Pricing model | Fixed price per car, shown "from $X per person"; stops priced on driver distance + wait time; entrance fees extra | Set by competing carriers; traveler can name a price; claims no hidden markup | Fixed per ride, premium vs ride-share; includes meet-and-greet and flight tracking | Fixed route × vehicle price table **and** bid mode with the fixed price as reference |
| Revenue | Sets retail price and keeps **~30%** of the fare (driver gets ~70%); 5% to US/CA travel agents; local partner drivers are independent contractors | Commission from carriers: **13–25%** by monthly volume and rating, minus tenure and prepaid-credit discounts (effective floor ~8%). The 2022 "5%" claim is not current | Commission per transaction; shares it with referring hotels / Airbnb hosts (B2B2C) | Margin on own rides; **commission on accepted partner-driver bids** (% still to be set, §9 of PROJECT.md) |
| Payment | Card online or **cash to driver after the trip** | Card in advance on offer acceptance | Card online | Online in full by card (Stripe: held at booking, charged once the driver is assigned), or **cash to the driver + 10% cash booking fee** on rides and day tours (decided 2026-11-08) |
| Cancellation | **Free up to 24 h before pickup** | Varies by carrier; refunds reported slow | Not prominent | **Refund up to 24 h before pickup, minus the card processing fee on card payments** (Jorge, 2026-12-19; was "free, full refund" since 2026-11-08). Weaker than Daytrip here: we no longer say "free cancellation". Policy at `/cancellation` |
| Trust signals | 10,000+ drivers, 130+ countries; Tripadvisor 5.0 (5k+ reviews), Trustpilot 4.6; flight tracking; driver waits if delayed | Carrier ratings, vehicle photos, reviews; AI checks on photos and unresponsive drivers | Vetted English-speaking "Welcomers", meet-and-greet with name sign, flight tracking | **Owner-operated, no-handoff**: Jorge personally drives or vouches for every partner; ICT / INS / Dekra / Marchamo compliance visible per driver |
| Scale | Global | 150–180 countries, ~1M passengers in 2025 | 374+ destinations; not in the US; **operates at SJO** (confirmed 2026-11-08) | One country, deep: Costa Rica-specific logistics (Sierpe boats, SINAC permits, 4x4 roads) |
| Distribution | Direct + travel agents | Direct | Direct + **hotels and short-term-rental hosts** via referral links/widgets | Direct + WhatsApp; hotel/Airbnb host referral program is an open opportunity |

## 1a. Local alternatives travellers also compare (added 2026-11-08)

The three platforms above aren't the only option a traveller sees. In Costa Rica they also weigh:

| Option | What it is | Price signal | Where we win |
| :--- | :--- | :--- | :--- |
| **Shared shuttles** (Interbus and similar) | Fixed departure times, door-to-door hotel pickups, shared van | SJO → La Fortuna ≈ **$64 per person** one way (aggregators, 2026 — re-check on interbusonline.com) | For 3+ people our private car costs about the same per person (§2b: a $146 car ÷ 3 = ~$49 each), leaves when they want, makes stops and doesn't do 5 hotel pickups. **Show the per-person price** to make this obvious (checklist #1) |
| **Local private shuttle companies** | Small operators selling private vans by email / WhatsApp | e.g. La Fortuna → San José private van **$225 + 13% tax**, 1–8 pax (twoweeksincostarica.com, 2026) | Instant online price, vetted drivers with documents checked, one cart for rides + tours + expeditions |
| **Uber / DiDi** | Ride-hailing, legal grey area; a dedicated orange-taxi option at SJO appeared in June 2026 (Tico Times) | Cheapest in the Central Valley; unreliable or unavailable outside it | Intercity, luggage, rural roads, guaranteed pickup. Don't compete on short city rides |
| **Rental car** | Most common choice for independent travellers | ~$40–90 a day + insurance, plus parking and stress on mountain roads | Sell the "no driving on Route 32 in the rain" message and the stops a local driver knows |

## 1b. Driver economics (what drivers actually keep)

| | Daytrip | GetTransfer |
| :--- | :--- | :--- |
| Platform cut | ~29% of the client price (19–34% across 9 Costa Rica rides, Aug 2026; most 29–33%) | 25% → 13% by rides/month and rating (≤10 rides at 4–5★ = 20%); −1 to −5 points for tenure; −3 points if paid from prepaid Commission Credit |
| Prepaid credit | — | Buy $100 → $150 credit, or swap $100 of payouts → $130 credit; non-withdrawable, never expires |
| Driver keeps on a $150 ride | ~$105 | $120 (20%) to ~$135 (10%) |
| Payout | Weekly statement, paid ~3 days after the week closes | Card rides paid out later; Cash Direct paid same day by the passenger |
| Driver tools | Driver app | 24/7 AI support, free dispatcher software, AI pricing tips |

Implication: a simple, flat Costa Rica Private Transfers partner commission in the **12–15%** range, paid
weekly, beats Daytrip outright and matches or beats most GetTransfer drivers without their
tier maze. Final % is Jorge's call (PROJECT.md §9 #2).

## 2. Daytrip in Costa Rica (observed Oct 2026)

- SJO → La Fortuna: **from US$29 per person**, 116 km, ~2 h 30. Stops offered: Britt Coffee
  Tour (1 h 30), Juan Santamaría Museum (2 h), Else Kientzler Garden (2 h), Proyecto Asis (1 h 30),
  La Fortuna Waterfall (2 h).
- SJO → Puerto Viejo: **from US$52 per person**, 232 km, ~4 h. Stops: La Paz Waterfall Gardens
  (2 h), Cartago (1 h 30), Frogs Heaven (1 h 30), Sloth Sanctuary (3 h), Finca La Isla (1 h).
- Included everywhere: door-to-door, flight tracking + driver waits, English-speaking licensed
  and insured driver, A/C vehicle, 1 suitcase + 1 carry-on per pax, child seats on request,
  pet-friendly, free cancellation up to 24 h.
- "From $X per person" is the **cheapest per-seat price: the 7-seat Van divided by 7** (SJO→La
  Fortuna: Van $212 ÷ 7 ≈ $30 → "from $29"; Puerto Viejo $384 ÷ 7 ≈ $55 → "from $52"; Tamarindo
  $457 ÷ 7 ≈ $65 → "from $63"). It is a marketing number; a couple actually pays the Sedan price
  ($161 for SJO→La Fortuna). (Corrected 2026-10-14 — an earlier version wrongly derived it from a
  4-seat sedan.)
- Observed real client prices (Jorge's rides, Aug 2026): SJO→La Fortuna $150, Tabacón→SJO $185,
  SJO→Tamarindo $320, Monteverde→Manuel Antonio $251, Puerto Viejo→SJO $280, San José→Limón
  $150 — all within a few dollars of today's Sedan / Sedan Lite grid prices.

## 2b. Daytrip price grid, Costa Rica (checked 2026-10-14 via daytrip.com)

Quote for **Wed 18 Nov 2026, 9:00, 2 passengers, 2 bags** (green season). Per car, one way,
VAT included, free cancellation up to 24 h, driver waits up to 60 min after the flight lands.

| Route | km / time | Sedan Lite | Sedan | Compact MPV | Van | SUV |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: |
| LIR → Tamarindo | 69 km / 1 h 30 | — | $136 | $142 | $142 | $176 |
| MA → Uvita | 68 km / 1 h 10 | $316 | $317 | $345 | $383 | $318 |
| La Fortuna → Monteverde | 111 km / 2 h 50 | $197 | $200 | $217 | $238 | $266 |
| SJO → La Fortuna | 116 km / 2 h 30 | $150 | $161 | $212 | $212 | $202 |
| SJO → Monteverde | 132 km / 2 h 30 | $169 | $182 | $241 | $241 | $225 |
| LIR → La Fortuna | 144 km / 2 h 40 | — | $242 | $244 | $244 | $236 |
| SJO → Manuel Antonio | 159 km / 2 h 50 | $189 | $205 | $273 | $273 | $252 |
| Monteverde → Manuel Antonio | 193 km / 3 h 40 | $227 | $251 | $330 | $330 | $323 |
| SJO → Uvita | 211 km / 3 h 20 | $309 | $316 | $347 | $380 | $316 |
| SJO → Puerto Viejo | 232 km / 4 h | $260 | $281 | $384 | $384 | $352 |
| La Fortuna → Manuel Antonio | 235 km / 4 h 50 | $291 | $322 | $417 | $417 | $407 |
| SJO → Tamarindo | 273 km / 4 h 40 | $313 | $338 | $457 | $457 | $421 |
| SJO → Puerto Jiménez (Corcovado) | ~5 h 35 | $518 | $530 | $582 | $639 | $530 |
| SJO → Sierpe (town / dock) | ~4 h 15 | $284 | $307 | $425 | $425 | $390 |
| SJO → Drake Bay (by road) | ~6 h 10 | $398 | $431 | $588 | $588 | $540 |

**Osa coverage (corrected 2026-10-14):** Daytrip **does** sell Drake Bay and Puerto Jiménez.
Drake Bay has no landing page (so it doesn't show up in route URLs or Google), but it is bookable
from the search box as a door-to-door road transfer. Puerto Jiménez has landing pages from SJO,
Manuel Antonio, Uvita and Quepos. Sierpe town is also bookable by road (SJO → Sierpe Sedan
$307). **Not sold:** the Sierpe → Drake **boat**, SINAC permits or Corcovado logistics — Daytrip
only drives you.

Vehicle classes (Daytrip's definitions):
- **Sedan Lite** — budget, direct ride only (no stops), driver may not speak English; 1–3 pax, 3
  bags. Not offered from Liberia.
- **Sedan** — default "best for you"; 1–3 pax, 3 bags.
- **Compact MPV** — 4 pax, 4 bags. **Van** — 5–7 pax, 7 bags.
- **SUV** — "built for any road", elevated seating; only **1–2 pax, 2 bags** (premium, not family).

How the prices behave:
- **SJO-origin routes follow distance:** Sedan ≈ $30 + $1.13/km (within ~4% on 5 routes); Lite ≈
  0.93×, SUV ≈ 1.24×, MPV = Van ≈ 1.33× Sedan.
- **Everywhere else, supply drives price, not distance.** MA → Uvita (68 km) costs the same as
  SJO → Uvita (211 km): Daytrip charges for bringing a driver in. Liberia is ~50% dearer per km
  than SJO, and its vehicle classes are nearly flat. Town-to-town routes run $1.4–2.0/km.
- **Your own Aug bookings match these classes:** Monteverde → Manuel Antonio paid exactly the
  Sedan price ($251).
- Driver payout ≈ 68–71% of these prices (see §1b).

### Sightseeing stops (SJO → La Fortuna, Sedan)
| Stop | Time | Price |
| :--- | :--- | ---: |
| Else Kientzler Garden | 2 h | $48 |
| Juan Santamaría Museum | 2 h | $47 |
| La Fortuna Waterfall | 2 h | $47 |
| Britt Coffee Tour | 1 h 30 | $43 |
| Proyecto Asis | 1 h 30 | $38 |

Stops cost **~$20–29 per hour** of driver waiting, entrance fees **not** included. Ours (Tárcoles
$25/45 min, Carara $55/90 min, Poás $68/2 h) are in the same range or richer because they are
guided — keep that difference visible.

### Implications for Costa Rica Private Transfers
**Price check, 2026-12-30 (Jorge; Daytrip, Viator, GetTransfer, Welcome Pickups, local
companies).** Long routes were already 3–8% under Daytrip and stay as they are. Three things were
out of line and were changed that day (details in `docs/PRICING.md` §4.2 "Revised 2026-12-30"):
short airport rides were about double the market because of the $120 minimum (Daytrip from
$60–70), so the **minimum fare is $60**; **La Fortuna ↔ Monteverde** was about 25% under Daytrip
($197 low / $200 sedan), so it is pinned at $187 / $192 / $230 / $250 / $259 (4–5% under); and
the **season surcharges are gone** (high +15% and peak +25% are both 0%), so every date costs the
same.

1. Transfer prices must be **per route × vehicle class**, never flat. Our flat $175 is ~$27 high
   on SJO→La Fortuna and ~$160 low on SJO→Tamarindo (vs Sedan).
2. **Underserved corridors are where Daytrip is expensive:** Southern Pacific (MA→Uvita $317),
   Osa (SJO→Puerto Jiménez $530, SJO→Drake by road $431–588), Liberia. Jorge can undercut there,
   and win Osa with what Daytrip doesn't offer: the **Sierpe dock + boat to Drake** combo
   (faster than the ~6 h road), SINAC permits and guided Corcovado.
3. Match Daytrip's class names and capacities so travellers compare like with like; our "SUV
   1–4 pax" is not their SUV. **[Done 2026-11-11: the 4-traveller class is sold as "Minivan
   (MPV)" like Daytrip's Compact MPV, and compact SUVs only drive the sedan classes; PROJECT.md §5.3.]**

## 2c. GetTransfer price grid, Costa Rica (checked 2026-10-14 via gettransfer.com)

GetTransfer shows a **"from" price per class** as soon as A and B are entered (before any request
is posted). These are indicative floors; real driver bids can be higher. Origin for SJO rows resolved to
the SIXT in-terminal desk at SJO (same building as arrivals); destinations resolved to the first
Google suggestion in each town (e.g. a surf camp in Tamarindo, a lodge in Monteverde), which is
inside the town zone in every case.

| Route | Economy | Comfort | Business | Premium | VIP | SUV | Van | Minibus |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| LIR → Tamarindo | $105 | $119 | $152 | $157 | $313 | $127 | $117 | $246 |
| SJO → La Fortuna | $92 | $106 | $134 | $138 | $277 | $113 | $103 | $257 |
| SJO → Monteverde | $101 | $115 | $146 | $151 | $302 | $123 | $113 | $305 |
| SJO → Manuel Antonio (Arenas del Mar) | $99 | $113 | $143 | $147 | $296 | $120 | $111 | $258 |
| SJO → Puerto Viejo | $142 | $163 | $206 | $213 | $426 | $173 | $156 | $327 |
| SJO → Tamarindo | $164 | $187 | $237 | $243 | $488 | $198 | $182 | $395 |
| SJO → Sierpe | $169 | $192 | $243 | $251 | $504 | $204 | $181 | $381 |
| SJO → Drake Bay (road) | $222 | $253 | $321 | $331 | $663 | $270 | $243 | $510 |
| SJO → Puerto Jiménez | $223 | $255 | $323 | $333 | $668 | $272 | $244 | $514 |

**Daytrip Sedan vs GetTransfer Comfort (closest like-for-like):**

| Route | Daytrip Sedan | GetTransfer Comfort | GT as % of Daytrip |
| :--- | ---: | ---: | ---: |
| LIR → Tamarindo | $136 | $119 | 88% |
| SJO → La Fortuna | $161 | $106 | 66% |
| SJO → Monteverde | $182 | $115 | 63% |
| SJO → Manuel Antonio | $205 | $113 | 55% |
| SJO → Puerto Viejo | $281 | $163 | 58% |
| SJO → Tamarindo | $338 | $187 | 55% |
| SJO → Sierpe | $307 | $192 | 63% |
| SJO → Drake Bay | $431 | $253 | 59% |
| SJO → Puerto Jiménez | $530 | $255 | 48% |

Takeaways:
- GetTransfer's floors are **~55–65% of Daytrip** on long routes and close to Daytrip on short
  ones. They also follow distance smoothly (≈ $0.65–0.70/km for Comfort), with **no scarcity
  premium** — Puerto Jiménez ≈ Drake Bay, unlike Daytrip.
- Their floor is roughly what a Daytrip driver *receives* (~70% of Daytrip retail). Costa Rica Private Transfers's
  retail should sit **between the two**: above GetTransfer's floor (they're a bidding lottery
  with cancellation risk), below Daytrip's retail.
- Booking extras GetTransfer asks up front: flight number, **name on the sign**, children and
  child seats, return trip, English-speaking driver, Wi-Fi, comment, promo code; plus a
  **price-match guarantee** and up to 60 min free waiting.

## 2d. Exact pick-up / drop-off points (both competitors)

Neither app limits travellers to a list of towns. Both use **map place search** (GetTransfer's
dropdown carries the Google Maps logo; Daytrip's is a similar autocomplete, provider not
confirmed): travellers type a hotel, Airbnb, restaurant,
tour operator, ferry/boat dock, surf camp, car-rental desk, or street address, and the exact
point is stored. Searches are global (typing "Sierpe" also offers places in Poland and Spain;
"Tabacón" also offers a business in Côte d'Ivoire), so a country bias matters.

What the exact point does to price (Daytrip, Sedan, from SJO):
- **Arenas del Mar resort = Manuel Antonio town** ($205 = $205): points inside a destination
  area share its price.
- **Tabacón Thermal Resort ($185) > La Fortuna town ($161):** 13 km further = +$24. Price follows
  the real routed distance/time to the exact point. (Jorge's Aug Tabacón ride paid exactly $185.)
- GetTransfer draws the **routed path on a map** and prices from it (SJO → Arenas del Mar shown
  as 162 km / 2 h 52).

**Requirement for Costa Rica Private Transfers (replaces the 9-hub dropdown):**
1. Pick-up and drop-off are **place search fields** (Google Places or Mapbox) restricted/biased to
   Costa Rica, with suggestions for hotels, docks, restaurants, operators and addresses; store
   name, address, lat/lng and place ID on the booking (schema: `origin_coords` /
   `destination_coords` already planned).
2. Price = **zone price** (route table between named zones, e.g. "Manuel Antonio area") **plus a
   per-km surcharge** when the exact point is outside the zone radius — matching the Daytrip
   behaviour above. Distance/time come from a routing API, never straight-line.
3. Show the **route on a map** and the drive time, like GetTransfer.
4. Recognise special points: SJO/LIR terminals (flight number, name sign, 60-min wait), the
   **Sierpe boat dock** (offer the boat-to-Drake combo), Drake Bay lodges (boat drop-off only).
5. Driver gets the exact pin and a Waze / Google Maps link.

## 3. What each one does well — copy it

**Daytrip**
- Stops as an upsell inside the transfer flow, with realistic durations. Our stop cards do this;
  keep the duration added to the route summary.
- "From $X per person" framing makes private transfers look cheap. Show per-car **and**
  per-person prices.
- Flight tracking + "driver waits" as an explicit promise.
- Cash-to-driver option reduces booking friction for hesitant travelers.

**GetTransfer**
- Transparent bidding with vehicle photos and ratings builds trust in unknown drivers.
- They compete hard for **driver supply**: volume-based commission tiers, tenure discounts,
  prepaid "Commission Credit", a **Cash Direct** option (passenger pays the driver on ride day,
  price locked at booking), opt-in long-distance and corporate rides, and a free dispatcher
  web app for drivers' own bookings. Our commission must be clearly better than theirs **and
  simpler**, and we must pay drivers **on time** (their biggest complaint).

**Welcome Pickups**
- Meet-and-greet ritual: name sign, local tips, a named "Welcomer" assigned ahead of time.
- Referral program for hotels and Airbnb hosts, with a booking widget. Costa Rica hosts are a
  natural channel for us.
- Post-transfer upsell: the driver becomes the gateway to tours and extras. Our tabs 2 and 3 are
  exactly this; surface them after a transfer is added to the cart.

## 4. Where they fail — our openings

- **GetTransfer: driver cancellations, no-shows, slow refunds, late driver payments.** Our
  answer: Jorge or a vetted partner is accountable for every ride; KYC vault; instant WhatsApp
  line; clear refund rule; and since 2026-11-11 one fixed price, never a traveller's bid (PROJECT.md §6.3).
- **Daytrip / Welcome: generic drivers, not guides.** Our drivers are naturalist-level guides;
  stops are guided, not just a drop-off.
- **Welcome Pickups is airport-only.** It does operate at SJO (flat airport-taxi prices, English-speaking drivers, ~45 min free waiting, mostly San José / Jacó), but doesn't do long intercity routes, stops or tours.
- **None of them handle Costa Rica's hard logistics**: Sierpe boat connections to Drake Bay,
  SINAC Corcovado permits, 4x4-only roads to Monteverde, Poás timed entry. That is our moat.
- **Multi-day trips: retired 2026-11-11** (Jorge). Like the three benchmarks, we now sell
  transfers and 1-day tours only.

## 5. Product requirements that follow (checklist for every PR)

Status as of 2026-11-08 in brackets.

1. Price display: per car **and** "from $X per person". **[Done: vehicle cards and route pages,
   "from $X per person (N travellers)" = car ÷ max passengers (at most 7, like Daytrip's van), rounded up.
   Since 2026-11-11 pickups are offered at any hour and a night pickup shows "Night pickup +20%" on
   the cards and in the summary before the traveller commits (PROJECT.md §6.6); both figures include it.]**
1b. Pick-up/drop-off by **map search of any exact place** (hotel, dock, restaurant), with the
    route drawn on a map — not a town dropdown (§2d). **[Open: still hub dropdowns.]**
2. Every transfer card states: flight tracking, driver waits, luggage allowance, free
   cancellation window (ICT permit shown as a per-driver badge, never a blanket claim; see
   PROJECT.md §10). **[Done: `RIDE_PROMISES` in `src/lib/trust.ts` — flight tracking on airport
   pickups, the name sign at arrivals on airport pickups (the traveller chooses the text, 2026-11-11;
   Welcome Pickups-style meet and greet), free waiting (60 min after landing on airport pickups, 15 min elsewhere since 2026-12-30), child seats free on request, refund if
   cancelled up to 24 h before; luggage on each vehicle card.]** The driver's language is a per-ride request, **not** a
   blanket promise: a cheaper Spanish-speaking Economy class is planned.
3. Sightseeing stops show duration and whether entrance fees are included. **[Done: free /
   included / paid at the gate (`entrance`), edited in /admin/pricing. Since 2026-11-12 travellers
   can also add their own stop (any place, 30 min to 3 h); its card shows the time there, what it
   adds to the drive and "Entrance tickets not included; paid at the place" (PROJECT.md §5.2).
   The price follows Daytrip's stop logic (driver distance + wait time, §1); whether the three
   benchmarks let travellers add a free-form stop online was not checked.]**
4. ~~Bid mode shows the fixed price as reference and warns on unrealistic offers.~~ **[Retired
   2026-11-11 (Jorge): fixed prices only.]** Travellers always book at the fixed price, like
   Daytrip and Welcome Pickups; there is no traveller bid mode any more (GetTransfer's model,
   whose worst reviews are about low bids followed by cancellations, §4). Drivers still compete
   on their payout on the job board, which travellers never see (PROJECT.md §6.3).
5. Cancellation and refund policy visible before payment. **[Done: `/cancellation` page live,
   linked from the footer, under "Send trip request" and in the trip panel's guarantees; the
   24 h refundable-cancellation window (minus the card fee, stated above the payment button) is in each ride's "Every ride includes" list.]**
6. Driver profile (photo, vehicle, rating, compliance badges) visible before the trip.
   **[Partly: photo, car photos and ICT badge on the trip page once confirmed; no ratings yet.
   Since 2026-11-11 an "Electric vehicle" badge shows when the assigned vehicle is electric, and
   travellers can ask for one for free, "if available", at the same price (PROJECT.md §5.3). It is
   a per-vehicle badge, never a site-wide promise; whether the three benchmarks offer an electric
   option on these routes was not checked.]**
7. After adding a transfer, suggest a 1-day tour (Welcome-style upsell). **[Done:
   inline, dismissible, by drop-off region; tours only since multi-day trips were retired on
   2026-11-11.]**
8. Host/hotel referral links are a planned feature (Phase 4) — keep booking URLs shareable.
   **[Shareable ride links done; referral tracking still planned.]**

## Sources

- Interbus itineraries: https://book.interbusonline.com/apps/book/interbus-itineraries.php
- Interbus one-way seat via aggregator: https://www.geckoroutes.com/costa-rica/san-jose-to-la-fortuna/
- Local private van price list: https://www.twoweeksincostarica.com/costa-rica-shuttle-price-list/
- Welcome Pickups at SJO: https://www.welcomepickups.com/?p=254422 ; test review: https://www.travelarbitrage.net/en/blog/costa-rica-airport-transfer-couple-off-season-2026
- Uber taxi option at SJO (June 2026): https://ticotimes.net/2026/06/18/costa-rica-airport-travelers-now-have-a-new-uber-taxi-option

- Daytrip agent FAQ: https://agents.daytrip.com/daytrip-for-travel-agents-frequently-asked-questions
- Daytrip SJO→La Fortuna: https://daytrip.com/en/transfers/san-jose-international-airport-cr/la-fortuna-cr
- Daytrip SJO→Puerto Viejo: https://daytrip.com/en/transfers/san-jose-international-airport-cr/puerto-viejo-cr
- GetTransfer driver earnings & commission tiers: carrier-facing offer shared by Jorge (Oct 2026)
- Daytrip driver payout share: Jorge's own Daytrip driver statements (Aug 2026), summarized only
- GetTransfer 5% commission, outdated (PR Newswire, Apr 2022): https://www.prnewswire.co.uk/news-releases/gettransfer-com-offers-record-low-commissions-for-drivers-872351810.html
- GetTransfer marketplace model (Cyprus Mail, May 2026): https://cyprus-mail.com/2026/05/12/the-economics-of-transparency-in-a-mobility-marketplace
- GetTransfer traveler review: https://www.thetraveler.org/is-gettransfer-com-worth-using-for-airport-transfers/
- Welcome Pickups funding and model: https://trendingtopics.eu/greek-transfer-and-travel-service-welcome-pickups-raises-e3-3m-for-expand-in-cee-and-the-middle-east
- Welcome Pickups STR review: https://strspecialist.com/reviews/welcome-pickups-airport-transfer-review
