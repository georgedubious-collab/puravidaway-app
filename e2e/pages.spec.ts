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
  // Header menu, draft notice and footer used to stay English (launch rehearsal, 2026-12-31).
  await expect(page.getByRole("note")).toContainText("Borrador");
  const body = await page.locator("body").innerText();
  expect(body).not.toContain("Day tours");
  expect(body).not.toContain("All prices in USD");
  const toEnglish = page.locator('a[data-analytics="language"]').first();
  await expect(toEnglish).toHaveAttribute("href", "/delete-account");
  await page.goto("/delete-account");
  await expect(page.locator('a[data-analytics="language"]').first()).toHaveAttribute("href", "/es/eliminar-cuenta");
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
