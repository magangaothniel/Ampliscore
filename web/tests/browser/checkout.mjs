import assert from "node:assert/strict";
import test from "node:test";
import { setup, student, login, owner, origin } from "./local-app.mjs";

test("checkout recovers from an outage and delayed access without another purchase", { timeout: 180000 }, async t => {
  const { db, api, browser } = await setup(t, undefined, true);
  const page = await student(browser, db, api, owner, 390);
  const attempts = [];
  await page.route(origin + "/api/stripe/checkout", route => {
    attempts.push(route.request().postDataJSON().plan);
    if (attempts.length === 1) return route.abort();
    return route.fulfill({ json: { url: origin + "/upgrade/success?session_id=fictional" } });
  });
  await page.goto(origin + "/login");
  await login(page, "owner@example.invalid");
  await page.goto(origin + "/upgrade");
  const semester = page.getByRole("button", { name: /Semester Pass.*12\.99/ });
  await page.getByRole("button", { name: /Annual Pass.*24\.99/ }).waitFor();
  await page.getByRole("button", { name: /Upgrade to Pro.*4\.99/ }).waitFor();
  await semester.click();
  await page.getByText("Failed to connect to payment system").waitFor();
  await semester.click();
  await page.getByText("Pro access is still unconfirmed").waitFor({ timeout: 60000 });
  await page.route(api + "/rest/v1/profiles**", route => route.fulfill({
    headers: { "access-control-allow-origin": origin }, json: { id: owner, is_pro: true },
  }));
  await page.getByRole("button", { name: "Check again" }).click();
  await page.getByText("You are on Pro").waitFor();
  assert.deepEqual(attempts, ["semester", "semester"]);
});
