import assert from "node:assert/strict";
import test from "node:test";
import { setup, student, login, owner, origin } from "./local-app.mjs";

test("syllabus errors offer the right recovery on a phone", { timeout: 180000 }, async t => {
  const { db, api, browser } = await setup(t);
  const page = await student(browser, db, api, owner, 390);
  const scans = [];
  const statuses = [409, 500, 422, 200, "offline", 402];
  await page.route(api + "/v1/syllabus/parse", route => {
    const request = route.request();
    scans.push(request.postDataBuffer().toString());
    const status = statuses.shift();
    if (status === "offline") return route.abort("internetdisconnected");
    const syllabus = {
      course: { name: "Sample Biology", credits: 3 },
      categories: [{ name: "Tests", weight_percent: 100 }],
      assignments: [], notes: [], grading_scale: [],
    };
    return route.fulfill({
      status: status ?? 500, headers: { "access-control-allow-origin": origin },
      json: status === 200 ? { ok: true, syllabus } : { error: "fixture" },
    });
  });

  await page.goto(origin + "/login");
  await login(page, "owner@example.invalid");
  await page.goto(origin + "/courses");
  const open = page.getByRole("button", { name: "Import Syllabus" }).first();
  const dialog = page.getByRole("dialog");
  const retry = dialog.getByRole("button", { name: /Retry upload/ });
  const choose = name => dialog.locator('input[type="file"]').setInputFiles({
    name, mimeType: "application/pdf", buffer: Buffer.from("fictional-" + name),
  });
  await open.click();
  await choose("first.pdf");
  await dialog.getByRole("alert").filter({ hasText: /already underway/ }).waitFor();
  await retry.click();
  await dialog.getByRole("alert").filter({ hasText: /process this syllabus/ }).waitFor();
  await retry.click();
  await dialog.getByRole("alert").filter({ hasText: /clearer copy/ }).waitFor();
  assert.equal(await retry.count(), 0);
  assert.equal(scans.length, 3);
  for (const body of scans) assert.match(body, /fictional-first\.pdf/);

  await choose("clear.pdf");
  await dialog.getByRole("heading", { name: "Review syllabus" }).waitFor();
  assert.match(scans[3], /fictional-clear\.pdf/);
  assert.equal(await dialog.getByRole("alert").count(), 0);
  await dialog.getByRole("button", { name: "Close import" }).click();
  await open.click();
  await choose("offline.pdf");
  await dialog.getByRole("alert").filter({ hasText: /connection/ }).waitFor();
  await retry.waitFor();
  await dialog.getByRole("button", { name: "Close import" }).click();
  await open.click();
  await dialog.waitFor();
  assert.equal(await retry.count(), 0);
  assert.equal(await dialog.getByRole("alert").count(), 0);
  await choose("next.pdf");
  await dialog.getByText(/used your free syllabus scan/).waitFor();
  assert.equal(await retry.count(), 0);
  assert.equal(await dialog.locator('input[type="file"]').count(), 0);
  assert.equal(await dialog.getByRole("link", { name: "Upgrade to Pro" }).getAttribute("href"), "/upgrade");
  assert.equal(scans.length, 6);
  assert.equal(await dialog.evaluate(el => el.scrollWidth - el.clientWidth), 0);
});
