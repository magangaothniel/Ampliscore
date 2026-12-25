// Public, signed-out checks only. Never submit forms or contact provider APIs.
import assert from "node:assert/strict";
import test from "node:test";
import { publicBrowser, signedOutPage, site, staging } from "./public-page.mjs";

async function visit(page, origin, path) {
  const response = await page.goto(origin + path, { waitUntil: "domcontentloaded" });
  assert.equal(response.status(), 200, path);
  assert.equal(page.url(), origin + path);
  if (origin === staging) {
    assert.match(response.headers()["x-robots-tag"] ?? "", /\bnoindex\b/i);
  }
}

test("public launch links and disabled staging billing at phone and desktop widths", { timeout: 180000 }, async t => {
  const browser = await publicBrowser(t);
  for (const width of [390, 1440]) {
    const page = await signedOutPage(browser, width, [site, staging]);
    for (const path of ["/register", "/login", "/gpa-calculator", "/final-grade-calculator"]) {
      await visit(page, site, "/");
      const main = page.locator("main");
      assert.doesNotMatch(await main.innerText(), /beta|testers/i);
      assert.equal(await main.locator('a[href*="beta"]').count(), 0);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await main.locator(`a[href="${path}"]`).first().click();
      await page.waitForURL(site + path);
      if (path.endsWith("-calculator")) {
        await main.locator('a[href="/register"]').first().waitFor();
      } else {
        await page.locator('form input[type="email"]').waitFor();
        await page.locator('form input[type="password"]').first().waitFor();
      }
    }
    await visit(page, staging, "/upgrade");
    await page.getByText("Checkout is disabled on staging.", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: /Upgrade to Pro.*4\.99/ }).isDisabled(), true);
    await visit(page, staging, "/login");
    await page.locator('a[href="/reset-password"]').click();
    await page.waitForURL(staging + "/reset-password");
    await page.locator('form input[type="email"]').waitFor();
    await page.close();
  }
});
