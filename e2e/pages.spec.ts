import { expect, test } from "@playwright/test";
import { watchErrors } from "./helpers";

/** Every main public page opens, has a heading, and reports no errors in the browser. */
const PAGES = ["/", "/es", "/transfers", "/tours", "/how-it-works", "/our-drivers", "/faq", "/contact", "/cancellation", "/terms", "/privacy", "/delete-account", "/es/eliminar-cuenta", "/login"];

for (const path of PAGES) {
  test(`${path} opens without errors`, async ({ page }) => {
    const errors = watchErrors(page);
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test("the customer-facing site never names the owner or the sister brands", async ({ page }) => {
  for (const path of ["/", "/es", "/how-it-works", "/our-drivers", "/faq", "/contact", "/terms", "/privacy"]) {
    await page.goto(path);
    const text = (await page.locator("body").innerText()).toLowerCase();
    for (const banned of ["jorge", "travel planner", "familia mágica", "familia magica"]) {
      expect(text, `${path} mentions "${banned}"`).not.toContain(banned);
    }
  }
});

test("the Spanish delete-account page is Spanish all over and switches to English and back", async ({ page }) => {
  await page.goto("/es/eliminar-cuenta");
  // Header menu and footer used to stay English (launch rehearsal, 2026-12-31).
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Eliminar");
  const body = await page.locator("body").innerText();
  expect(body).not.toContain("Day tours");
  expect(body).not.toContain("All prices in USD");
  const toEnglish = page.locator('a[data-analytics="language"]').first();
  await expect(toEnglish).toHaveAttribute("href", "/delete-account");
  await page.goto("/delete-account");
  await expect(page.locator('a[data-analytics="language"]').first()).toHaveAttribute("href", "/es/eliminar-cuenta");
});

test("the legal pages launch without a 'draft' notice (Jorge, 2026-12-31)", async ({ page }) => {
  for (const path of ["/terms", "/privacy", "/cancellation", "/delete-account", "/es/terminos", "/es/privacidad", "/es/cancelacion", "/es/eliminar-cuenta"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }), path).toBeVisible();
    const body = await page.locator("main").innerText();
    for (const word of ["Draft", "pending legal review", "Borrador", "pendiente de revisión legal"]) {
      expect(body, `${path} says "${word}"`).not.toContain(word);
    }
  }
});

test("'Drive with us': WhatsApp with +506 preselected; one mistake keeps every answer", async ({ page }) => {
  await page.goto("/es/conduzca-con-nosotros");
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Enviar solicitud" }) });
  const code = form.getByLabel("Código de país");
  await expect(code).toHaveValue("+506");
  await form.getByLabel("Nombre completo").fill("Carlos Mora");
  await form.getByRole("textbox", { name: "WhatsApp" }).fill("8812 4410");
  await form.getByRole("textbox", { name: /Correo electrónico/ }).fill("carlos@example.com");
  await form.getByLabel(/¿Dónde vive\?/).selectOption({ index: 1 });
  await form.getByLabel("Tipo de vehículo").selectOption({ index: 1 });
  await form.getByLabel("Asientos para pasajeros").fill("4");
  await form.locator('input[name="ict"]').first().check();
  await form.locator('input[name="phone_os"]').first().check();
  await form.locator('input[name="agree"]').check();
  // "Other" without a "+": the number has no country code, so it is refused (launch rehearsal 2026-12-31).
  await code.selectOption("other");
  await form.getByRole("button", { name: "Enviar solicitud" }).click();
  await expect(form.getByText(/código de país, como \+506 8888 8888/)).toBeVisible();
  // Nothing typed is lost (it used to empty the whole form).
  await expect(form.getByLabel("Nombre completo")).toHaveValue("Carlos Mora");
  await expect(form.getByRole("textbox", { name: "WhatsApp" })).toHaveValue("8812 4410");
  await expect(form.getByRole("textbox", { name: /Correo electrónico/ })).toHaveValue("carlos@example.com");
  await expect(form.getByLabel("Asientos para pasajeros")).toHaveValue("4");
  await expect(form.locator('input[name="agree"]')).toBeChecked();
  await expect(form.locator('input[name="phone_os"]').first()).toBeChecked();
  await expect(code).toHaveValue("other");
});

test("a wrong address under /es says 'page not found' in Spanish; other addresses stay English", async ({ page }) => {
  for (const path of ["/es/esta-pagina-no-existe", "/es/traslados/no-existe", "/es/a/b/c"]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
    await expect(page.getByRole("heading", { level: 1 }), path).toHaveText("Este camino no lleva a ninguna parte");
    await expect(page.getByRole("link", { name: "Volver a planear su viaje" }), path).toHaveAttribute("href", "/es");
  }
  const response = await page.goto("/this-page-does-not-exist");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This road doesn't go anywhere");
  await expect(page.getByRole("link", { name: "Back to the trip builder" })).toHaveAttribute("href", "/");
});
