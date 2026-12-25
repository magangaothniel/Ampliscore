import assert from "node:assert/strict";
import test from "node:test";
import { setup, student, login, owner, origin } from "./local-app.mjs";

test("checkout recovers from an outage and delayed access without another purchase", { timeout: 180000 }, async t => {
  const { db, api, browser } = await setup(t, undefined, true);
  const page = await student(browser, db, api, owner, 390);
  const attempts = [];
  await page.route(origin + "/api/stripe/checkout", route => {
    attempts.push(route.request().postDataJSON());
    if (attempts.length === 1) return route.abort();
    return route.fulfill({ json: { url: origin + "/upgrade/success?session_id=fictional" } });
  });
  await page.goto(origin + "/");
  await page.getByText("Semester Pass · $12.99 once for 4 months").waitFor();
  await page.getByText("Annual Pass · $24.99/year").waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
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
  let source = "timed";
  await page.route(api + "/rest/v1/profiles**", route => route.fulfill({
    headers: { "access-control-allow-origin": origin }, json: { id: owner, is_pro: true, pro_source: source, terms_accepted: true, has_taken_tour: true },
  }));
  await page.getByRole("button", { name: "Check again" }).click();
  await page.getByText("You are on Pro").waitFor();
  assert.deepEqual(attempts.map(a => a.plan), ["semester", "semester"]);
  assert.match(attempts[0].attempt, /^[a-f0-9-]{36}$/);
  assert.equal(attempts[0].attempt, attempts[1].attempt);

  await page.goto(origin + "/settings");
  await page.getByText("Limited-time Pro").waitFor();
  const manage = page.getByRole("button", { name: /Manage or cancel/ });
  assert.equal(await manage.count(), 0);
  source = "apple";
  await page.reload();
  await page.getByText("Pro through Apple").waitFor();
  assert.equal(await manage.count(), 0);
  source = "stripe";
  await page.reload();
  await page.getByText("Pro subscription", { exact: true }).waitFor();
  let visits = 0;
  await page.route(origin + "/api/stripe/portal", route => {
    if (++visits === 1) return route.abort();
    return route.fulfill({ json: { url: origin + "/settings?portal=fixture" } });
  });
  await manage.click();
  await page.getByText(/Could not open billing/).waitFor();
  await manage.click();
  await page.waitForURL(origin + "/settings?portal=fixture");
  assert.equal(visits, 2);
});
