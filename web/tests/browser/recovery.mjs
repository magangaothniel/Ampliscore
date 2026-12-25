import assert from "node:assert/strict";
import test from "node:test";
import { setup, student, owner, origin } from "./local-app.mjs";

test("phone password recovery handles expired links, retry, update and fresh login", {timeout: 150000}, async t => {
  const { browser, db, api } = await setup(t);
  const page = await student(browser, db, api, owner, 390);
  page.setDefaultTimeout(20000);
  page.setDefaultNavigationTimeout(40000);
  const email = "owner@example.invalid";
  const user = {id: owner, email, aud: "authenticated", role: "authenticated", app_metadata:{}, user_metadata:{}};
  const headers = {"access-control-allow-origin": origin};
  const requests = [];
  let updates = 0, delivered = false, signedIn = false;
  const button = name => page.getByRole("button", {name, exact: true});
  const alert = pattern => page.getByRole("alert").filter({hasText: pattern}).waitFor();
  const changed = "fictional-new-password";
  await page.route(api + "/auth/v1/**", async route => {
    const req = route.request();
    const url = new URL(req.url());
    const reply = (json, status = 200) => route.fulfill({headers, json, status});
    if (url.pathname.endsWith("/recover")) {
      requests.push({redirect: url.searchParams.get("redirect_to"), email: req.postDataJSON().email});
      if (requests.length === 1) return reply({message: "Please wait"}, 429);
      return reply({});
    }
    if (url.pathname.endsWith("/token")) {
      const grant = url.searchParams.get("grant_type");
      if (grant === "pkce") {
        if (!delivered) return reply({message: "Expired link"}, 400);
      } else if (grant === "password") {
        signedIn = updates === 2 && req.postDataJSON().password === changed;
        if (!signedIn) return reply({message: "Incorrect login"}, 400);
      } else return route.abort();
      return reply({user, access_token: "fixture-only", refresh_token: "fixture-only", token_type: "bearer", expires_in: 3600});
    }
    if (url.pathname.endsWith("/user") && req.method() === "PUT") {
      updates++;
      if (updates === 1) return reply({message: "Please try again"}, 422);
      if (req.postDataJSON().password !== changed) return reply({message: "Unexpected input"}, 400);
      return reply(user);
    }
    return route.fallback();
  });
  const request = async () => {
    await page.waitForURL(origin + "/reset-password");
    await page.locator('input[type=email]').fill(email);
    await button("Send reset link").click();
  };
  await page.goto(origin + "/login");
  await page.getByRole("link", {name: "Forgot password?"}).click();
  await request();
  await alert(/wait|again/i);
  await request();
  await page.getByText("Check your email", {exact: true}).waitFor();
  assert.equal(await page.getByText(email).count(), 0);
  await page.goto(origin + "/update-password?code=expired-example");
  await alert(/expired/i);
  assert.equal(await page.locator('input[type=password]').count(), 0);
  await page.getByRole("link", {name: "Request another link"}).click();
  await request();
  await page.getByText("Check your email", {exact: true}).waitFor();
  assert.deepEqual(requests, Array(3).fill({email, redirect: origin + "/update-password"}));
  delivered = true;
  await page.goto(origin + "/update-password?code=local-example");
  const password = page.locator('input[name=password]');
  await password.fill(changed);
  const confirm = page.locator('input[name=confirm]');
  await confirm.fill("different-example");
  await button("Update password").click();
  await alert(/match/i);
  assert.equal(updates, 0);
  await confirm.fill(changed);
  await button("Update password").click();
  await alert(/try again/i);
  await button("Update password").click();
  await page.getByText("Password updated", {exact: true}).waitFor();
  assert.equal(updates, 2);
  await page.getByRole("link", {name: "Continue to dashboard"}).click();
  await page.waitForURL(origin + "/dashboard");
  await page.goto(origin + "/update-password");
  await alert(/expired/i);
  assert.equal(await page.locator('input[type=password]').count(), 0);
  await page.context().clearCookies();
  await page.goto(origin + "/login");
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[type=password]').fill(changed);
  await page.locator('button[type=submit]').click();
  await page.waitForURL(origin + "/dashboard");
  assert.ok(signedIn);
  await page.goto(origin + "/auth/confirm");
  await page.waitForURL(origin + "/onboarding");
});
