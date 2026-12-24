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
      assignments: [{ title: "Exam 1", category: "Tests", points_possible: 50, due_date: null }],
      notes: [], grading_scale: [],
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
  await verifySaveRetry(page, api, dialog);
  assert.equal(scans.length, 4);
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

// Fail the first assignment insert after the course and category are written.
// All mutations, including cleanup, terminate in the browser.
async function verifySaveRetry(page, api, dialog) {
  const writes = [];
  let fail = true;
  await page.route(api + "/rest/v1/**", route => {
    const req = route.request();
    const url = new URL(req.url());
    const table = url.pathname.split("/").pop();
    const headers = { "access-control-allow-origin": origin };
    if (req.method() === "HEAD" && table === "courses") {
      return route.fulfill({ headers: {
        ...headers, "access-control-expose-headers": "Content-Range", "content-range": "0-0/1",
      } });
    }
    if (req.method() === "DELETE") {
      writes.push({ table, filters: Object.fromEntries(url.searchParams) });
      return route.fulfill({ headers, json: [{ id: writes[0].data.id }] });
    }
    if (req.method() !== "POST") return route.fallback();
    writes.push({ table, data: req.postDataJSON() });
    if (table === "assignments" && fail) {
      fail = false;
      return route.fulfill({ headers, status: 400, json: { message: "Simulated save failure" } });
    }
    return route.fulfill({ headers, status: 201, body: "" });
  });
  const name = dialog.getByLabel("Course name");
  await name.fill("Biology lab");
  const save = dialog.getByRole("button", { name: "Import course" });
  await save.click();
  await dialog.getByRole("alert").filter({ hasText: /incomplete course was removed/ }).waitFor();
  assert.equal(await name.inputValue(), "Biology lab");
  assert.deepEqual(writes[3], {
    table: "courses", filters: { user_id: "eq." + owner, id: "eq." + writes[0].data.id, select: "id" },
  });
  await save.click();
  await dialog.getByText("Biology lab is ready!").waitFor();
  assert.deepEqual(writes.map(w => w.table), [
    "courses", "grade_categories", "assignments", "courses", "courses", "grade_categories", "assignments",
  ]);
  const saved = writes[4].data;
  assert.notEqual(saved.id, writes[0].data.id);
  assert.equal(saved.name, "Biology lab");
  assert.equal(writes[5].data[0].course_id, saved.id);
  const assignment = writes[6].data[0];
  assert.equal(assignment.course_id, saved.id);
  assert.equal(assignment.category_id, writes[5].data[0].id);
  assert.equal(assignment.grade, null);
  assert.equal(await dialog.getByRole("link", { name: "View course" }).getAttribute("href"), "/courses/" + saved.id);
  await dialog.getByRole("link", { name: /invite link/ }).waitFor();
}
