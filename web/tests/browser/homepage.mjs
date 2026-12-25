import assert from "node:assert/strict";
import test from "node:test";
import { setup, student, owner, origin } from "./local-app.mjs";

test("public homepage offers registration and calculators without beta recruitment", { timeout: 150000 }, async t => {
  const { browser, api, db } = await setup(t);
  for (const width of [390, 1280]) {
    const page = await student(browser, db, api, owner, width);
    await page.goto(origin + "/");
    await page.locator("footer").waitFor();
    assert.doesNotMatch(await page.locator("main").innerText(), /beta|testers/i);
    assert.equal(await page.locator('a[href*="beta"]').count(), 0);
    for (const path of ["/register", "/login", "/gpa-calculator", "/final-grade-calculator"]) {
      assert.ok(await page.locator(`a[href="${path}"]`).first().isVisible(), path);
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
});
