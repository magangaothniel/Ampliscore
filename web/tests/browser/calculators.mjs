// Public smoke test. Only edit the example inputs, never submit a signup.
import assert from "node:assert/strict";
import { publicBrowser, signedOutPage, site } from "./public-page.mjs";
import test from "node:test";

test("public calculators work without login at phone and desktop widths", async t => {
  const browser = await publicBrowser(t);
  const page = await signedOutPage(browser, 390);
  const result = page.locator('main [aria-live="polite"]');
  async function checkLayout() {
    assert.equal(await page.locator('main a[href="/register"]').count(), 1);
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    }
    await page.setViewportSize({ width: 390, height: 844 });
  }
  await page.goto(site + "/gpa-calculator");
  await page.getByLabel("Prior GPA (optional)").fill("3");
  await page.getByLabel("Prior credits").fill("6");
  await result.filter({ hasText: "Semester GPA 3.50 · Cumulative GPA 3.25" }).waitFor();
  await page.getByRole("button", { name: "Remove course 2" }).click();
  await result.filter({ hasText: "Semester GPA 4.00 · Cumulative GPA 3.33" }).waitFor();
  await checkLayout();
  await page.locator('main a[href="/final-grade-calculator"]').click();
  await page.getByLabel("Current grade before the final (%)").fill("80");
  await page.getByLabel("Target course grade (%)").fill("85");
  await page.getByLabel("Final exam weight (%)").fill("25");
  await result.filter({ hasText: "at least 100%" }).waitFor();
  await page.getByLabel("Target course grade (%)").fill("90");
  await result.filter({ hasText: "120% on the final. This requires extra credit." }).waitFor();
  await checkLayout();
});
