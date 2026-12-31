import { expect, test, type Page } from "@playwright/test";
import { watchErrors } from "./helpers";

/**
 * The traveller's path on the public site: pick a ride, see a fixed price, add it to the trip,
 * fill in details and send the request. Runs without a database (playwright.config.ts), so the
 * last step expects the site's own "not switched on" message rather than a saved booking.
 */

/** "$1,234.50" → 1234.5 */
const dollars = (text: string | null): number => {
  const m = (text ?? "").match(/\$([\d,]+(?:\.\d{2})?)/);
  if (!m) throw new Error(`No price in "${text}"`);
  return Number(m[1].replace(/,/g, ""));
};

/**
 * A price as the site writes it (formatUSD): "$182" for whole dollars, "$218.40" otherwise.
 * Until 2026-12-30 these tests ran with a season surcharge and every price had cents; with no
 * surcharge a daytime ride is a whole-dollar amount, which the site shows without ".00".
 */
const shown = (amount: number): string =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 }).format(amount);

/** The total at the bottom of the ride builder ("Total private ride $202"), in either language. */
const rideTotal = async (page: Page) =>
  dollars(await page.getByText(/^(Total private ride|Total del traslado privado)$/).first().locator("..").textContent());

/**
 * A route the traveller chose: the same SJO → Manuel Antonio as the home page's example, but from
 * a link (route pages link like this). Since 2026-12-30 the bare home page shows the example
 * without prices, so tests that need a price start here.
 */
const ROUTE = "/?from=SJO&to=ManuelAntonio";

/** The "Continue · $X" button right under the vehicle cards. */
const continueButton = (page: Page) => page.getByTestId("ride-continue");
/** The checkout form, in the trip drawer. */
const checkoutForm = (page: Page) => page.locator("form").filter({ has: page.getByRole("button", { name: "Send trip request" }) });
/** The pinned bar at the bottom of the phone screen. */
const bottomBar = (page: Page) => page.locator('[data-bottom-bar="xl"]');
/** "$124.20 per car" on a vehicle card. */
const cardPrice = async (page: Page, name: RegExp) =>
  dollars((await page.getByRole("button", { name }).textContent())!.match(/\$[\d,.]+ per car/)![0]);

test("the home page shows its example route without prices until the traveller chooses a route", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Private transfers");
  await expect(page.getByLabel("From")).toBeVisible();
  await expect(page.getByLabel("To", { exact: true })).toBeVisible();
  // The example is labelled, and nothing on the page is priced for it (no example price next to a trip).
  await expect(page.getByText("Example route — enter your own to see your price.").first()).toBeVisible();
  const economy = page.getByRole("button", { name: /Economy Sedan/ });
  await expect(economy).toContainText("Enter your route to see the price");
  await expect(economy).not.toContainText("$");
  await expect(continueButton(page)).toHaveCount(0);
  await expect(bottomBar(page)).toContainText("Example route");
  await expect(bottomBar(page)).not.toContainText("$");
  // Changing only the travellers keeps it an example (the address is updated 400 ms after a change).
  await page.getByLabel("Travellers").selectOption("3");
  await page.waitForTimeout(800);
  expect(page.url()).not.toContain("from=");
  await expect(bottomBar(page)).not.toContainText("$");
  // "Enter your route" takes the traveller to the From field.
  await bottomBar(page).getByRole("button", { name: "Enter your route" }).click();
  await expect(page.getByRole("combobox", { name: "From" })).toBeFocused();
  await page.keyboard.press("Escape"); // close the list of places
  // "See prices for this route" is how a traveller says the example is their route.
  await page.getByRole("button", { name: "See prices for this route" }).click();
  expect(await rideTotal(page)).toBeGreaterThan(0);
  await expect(continueButton(page)).toContainText("$");
  expect(errors).toEqual([]);
});

test("the button under the form says what 'from $X' means", async ({ page }) => {
  await page.goto(ROUTE);
  const from = dollars(await page.getByRole("button", { name: /^See prices · from \$/ }).textContent());
  // The cheapest vehicle that fits 2 travellers, with its real capacity, per car.
  expect(await cardPrice(page, /Economy Sedan/)).toBe(from);
  await expect(page.getByText(`From ${shown(from)} · Economy Sedan, up to 3 travellers, per car`)).toBeVisible();
  // The short cancellation promise says the card fee is kept.
  await expect(page.getByText("Cancel up to 24 h before for a refund (minus card fee).").first()).toBeVisible();
});

test("choosing a vehicle sets the total to that vehicle's price", async ({ page }) => {
  await page.goto(ROUTE);
  for (const name of [/Economy Sedan/, /Private Van/]) {
    const card = page.getByRole("button", { name });
    await card.click();
    await expect(card).toHaveAttribute("aria-pressed", "true");
    const price = await cardPrice(page, name);
    await expect.poll(() => rideTotal(page)).toBe(price);
    // The same total right under the cards, on the Continue button and in the pinned bar.
    await expect(continueButton(page)).toHaveText(`Continue · ${shown(price)}`);
    await expect(bottomBar(page)).toContainText(shown(price));
  }
});

test("Continue puts the ride in the trip once and opens the checkout", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(ROUTE);
  const card = page.getByRole("button", { name: /Economy Sedan/ });
  await card.click();
  await expect(card).toHaveAttribute("aria-pressed", "true");
  await expect(card).toContainText("Selected");
  const price = await cardPrice(page, /Economy Sedan/);
  await expect(continueButton(page)).toHaveText(`Continue · ${shown(price)}`);

  await continueButton(page).click();
  // One tap: the ride is in the trip and the checkout is open, at the price on the card.
  const form = checkoutForm(page);
  await expect(form).toBeVisible();
  expect(dollars(await form.getByText("Trip price").locator("..").textContent())).toBe(price);
  await expect(page.getByRole("button", { name: /Open your trip, 1 item/ })).toBeVisible();

  // Back on the page, the bar says the ride is in the trip and offers the checkout again.
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();
  await expect(bottomBar(page)).toContainText("In your trip · 1 item");
  await bottomBar(page).getByRole("button", { name: "Checkout" }).click();
  await expect(form).toBeVisible();
  await page.keyboard.press("Escape");

  // Continue again with nothing changed: still one ride.
  await continueButton(page).click();
  await expect(form).toBeVisible();
  await expect(page.getByRole("button", { name: /Open your trip, 1 item/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test("a stop added after Continue updates the ride in the trip, never a second ride or the old price", async ({ page }) => {
  await page.goto(`${ROUTE}&vehicle=sedan`);
  await continueButton(page).click();
  const form = checkoutForm(page);
  await expect(form).toBeVisible();
  const before = dollars(await form.getByText("Trip price").locator("..").textContent());
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: /Tárcoles Crocodile Bridge/ }).click();
  await expect.poll(() => rideTotal(page)).toBeGreaterThan(before);
  const after = await rideTotal(page);
  // The ride in the trip is now out of date, so the bar asks to continue again (not "Checkout").
  const barContinue = bottomBar(page).getByRole("button", { name: "Continue" });
  await expect(barContinue).toBeVisible();
  await barContinue.click();
  await expect(form).toBeVisible();
  await expect(page.getByText("Your trip is updated")).toBeVisible();
  await expect(page.getByRole("button", { name: /Open your trip, 1 item/ })).toBeVisible();
  expect(dollars(await form.getByText("Trip price").locator("..").textContent())).toBe(after);
});

test("a ride with another pickup and drop-off is a second ride", async ({ page }) => {
  await page.goto(ROUTE);
  await continueButton(page).click();
  await expect(checkoutForm(page)).toBeVisible();
  // The trip is kept in the browser; the return ride joins it.
  await page.goto("/?from=ManuelAntonio&to=SJO");
  await expect(page.getByRole("button", { name: /Open your trip, 1 item/ })).toBeVisible();
  await continueButton(page).click();
  await expect(checkoutForm(page)).toBeVisible();
  await expect(page.getByRole("button", { name: /Open your trip, 2 items/ })).toBeVisible();
});

test("a night pickup costs 20% more, and the page says so before booking", async ({ page }) => {
  await page.goto(ROUTE);
  await page.getByLabel("Pickup time").selectOption({ label: "9:00 AM" });
  const day = await rideTotal(page);
  await page.getByLabel("Pickup time").selectOption({ label: "11:00 PM · +20%" });
  await expect.poll(() => rideTotal(page)).toBeCloseTo(day * 1.2, 1);
});

test("a shared link opens the same ride", async ({ page }) => {
  await page.goto("/?from=LIR&to=Tamarindo&pax=4&vehicle=van");
  await expect(page.getByLabel("From")).toHaveValue(/LIR/);
  await expect(page.getByLabel("To", { exact: true })).toHaveValue(/Tamarindo/);
  await expect(page.getByLabel("Travellers")).toHaveValue("4");
  await expect(page.getByRole("button", { name: /Private Van/ })).toHaveAttribute("aria-pressed", "true");
});

test("a traveller adds a ride, reviews the trip and sends the request", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(ROUTE);
  const price = await rideTotal(page);

  await continueButton(page).click();
  const cart = page.getByRole("button", { name: /Open your trip, 1 item/ });
  await expect(cart).toBeVisible();
  expect(dollars(await cart.textContent())).toBe(price);

  const form = checkoutForm(page);
  await expect(form).toBeVisible();
  // What the traveller is asked to agree to is exactly the price they were shown.
  expect(dollars(await form.getByText("Trip price").locator("..").textContent())).toBe(price);
  expect(dollars(await form.getByText("Total", { exact: true }).locator("..").textContent())).toBe(price);
  await expect(form).toContainText("Nothing is charged now");

  await form.getByLabel("Full name").fill("Test Traveller");
  await form.getByRole("textbox", { name: "Email" }).fill("traveller@example.com");
  await form.getByLabel(/Mobile number/).fill("+1 555 123 4567");
  await form.getByRole("button", { name: "Send trip request" }).click();

  // No database in this test run: the site must answer with its own message, not break.
  await expect(form.getByRole("alert")).toContainText(/WhatsApp/);
  await expect(cart).toBeVisible(); // the trip is still there to send another way
  expect(errors).toEqual([]);
});

test("the request cannot be sent without contact details", async ({ page }) => {
  await page.goto(ROUTE);
  await continueButton(page).click();
  const form = checkoutForm(page);
  await form.getByRole("button", { name: "Send trip request" }).click();
  // The form points at the missing field and nothing is sent to the server.
  await expect(form.getByLabel("Full name")).toHaveAttribute("aria-invalid", "true");
  await expect(form.locator("#trip-name-error")).toBeVisible();
  await expect(form.getByRole("alert").filter({ hasText: "WhatsApp" })).toHaveCount(0);
});

test("the mobile number is optional and has a country code picker; a number too short is refused", async ({ page }) => {
  await page.goto(ROUTE);
  await continueButton(page).click();
  const form = checkoutForm(page);
  // The picker: no code chosen by default (travellers needn't pick one), Costa Rica first.
  const code = form.getByLabel("Country code");
  await expect(code).toHaveValue("");
  await expect(code.locator("option").nth(1)).toHaveText(/\+506 Costa Rica/);
  await form.getByLabel("Full name").fill("Test Traveller");
  await form.getByRole("textbox", { name: "Email" }).fill("traveller@example.com");
  // Too short: the form points at the phone field and sends nothing.
  await form.getByLabel(/Mobile number/).fill("12345");
  await form.getByRole("button", { name: "Send trip request" }).click();
  await expect(form.getByLabel(/Mobile number/)).toHaveAttribute("aria-invalid", "true");
  await expect(form.getByRole("alert").filter({ hasText: "WhatsApp" })).toHaveCount(0);
  // Empty is fine (Jorge, 2026-12-31: email or phone): the request goes to the server, which in
  // this run has no database and answers with its own message.
  await form.getByLabel(/Mobile number/).fill("");
  await code.selectOption("+506");
  await form.getByRole("button", { name: "Send trip request" }).click();
  await expect(form.getByRole("alert").filter({ hasText: "WhatsApp" })).toBeVisible();
  await expect(form.locator("#trip-phone-error")).toHaveCount(0);
});

/** A moment as its Costa Rica date (UTC−6 all year). */
const crDay = (ms: number) => new Date(ms - 6 * 3_600_000).toISOString().slice(0, 10);

test("pickups need 6 hours' notice: a ride for tonight moves to the first time still open", async ({ page }) => {
  // The traveller's clock reads 8:00 PM in Costa Rica on the server's "today".
  const today = crDay(Date.now());
  const tomorrow = crDay(Date.parse(`${today}T12:00:00-06:00`) + 86_400_000);
  await page.clock.setFixedTime(new Date(`${today}T20:00:00-06:00`));
  await page.goto(`/?from=SJO&to=Arenal&date=${today}&time=01:00`);
  // Nothing is left tonight, so the day moves to tomorrow and the earliest pickup is 2:00 AM.
  const date = page.getByLabel("Date", { exact: true });
  await expect(date).toHaveValue(tomorrow);
  await expect(date).toHaveAttribute("min", tomorrow);
  const times = page.getByLabel("Pickup time");
  await expect(times.locator("option").first()).toHaveText(/^2:00 AM/);
  await expect(times).toHaveValue("02:00");
  await expect(page.getByText("Online bookings need 6 hours' notice. Sooner? Message us on WhatsApp.")).toBeVisible();
});

test("the server refuses a pickup less than 6 hours away, even if the page offered it", async ({ page }) => {
  // The traveller's clock is 3 hours slow, so the page offers pickups only 3 hours away.
  const now = Date.now();
  await page.clock.setFixedTime(new Date(now - 3 * 3_600_000));
  const quarter = 15 * 60_000;
  const firstOpen = Math.ceil((now + 3 * 3_600_000) / quarter) * quarter;
  const day = crDay(firstOpen);
  const time = new Date(firstOpen - 6 * 3_600_000).toISOString().slice(11, 16);
  await page.goto(`/?from=SJO&to=Arenal&date=${day}&time=${time}`);
  // The slow page offers that pickup as the first one open.
  await expect(page.getByLabel("Date", { exact: true })).toHaveAttribute("min", day);
  await expect(page.getByLabel("Pickup time").locator("option").first()).toHaveAttribute("value", time);
  await expect(page.getByLabel("Pickup time")).toHaveValue(time);
  await continueButton(page).click();
  const form = checkoutForm(page);
  await form.getByLabel("Full name").fill("Test Traveller");
  await form.getByRole("textbox", { name: "Email" }).fill("traveller@example.com");
  await form.getByLabel(/Mobile number/).fill("+1 555 123 4567");
  await form.getByRole("button", { name: "Send trip request" }).click();
  await expect(form.getByRole("alert")).toContainText("Online bookings need at least 6 hours' notice");
});

test("the Spanish site shows the same ride at the same price", async ({ page }) => {
  await page.goto(ROUTE);
  const english = await rideTotal(page);
  await page.goto(`/es${ROUTE}`);
  await expect(page.locator("html")).toHaveAttribute("lang", /^es/);
  await expect(continueButton(page)).toHaveText(`Continuar · ${shown(english)}`);
  await expect(page.getByText("Reembolso si cancela hasta 24 h antes (menos la comisión de la tarjeta).").first()).toBeVisible();
  expect(await rideTotal(page)).toBe(english);
});

test("the Spanish example route is labelled too", async ({ page }) => {
  await page.goto("/es");
  await expect(page.getByText("Ruta de ejemplo: ingrese la suya para ver su precio.").first()).toBeVisible();
  await page.getByRole("button", { name: "Ver precios de esta ruta" }).click();
  await expect(continueButton(page)).toContainText("Continuar · $");
});

test("on the Day tours tab the trip bar still shows the trip and opens it", async ({ page }) => {
  await page.goto(ROUTE);
  await continueButton(page).click();
  await expect(checkoutForm(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Day tours", exact: true }).click();
  // One bar only: the ride builder's bar is gone with the ride builder.
  await expect(page.locator("[data-bottom-bar]")).toHaveCount(1);
  await page.getByRole("button", { name: "Review & book" }).click();
  await expect(checkoutForm(page)).toBeVisible();
});
