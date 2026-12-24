import assert from "node:assert/strict";
import test from "node:test";
import { setup, student, login, owner, origin } from "./local-app.mjs";

test("syllabus errors offer the right recovery on a phone", { timeout: 180000 }, async t => {
  const { db, api, browser } = await setup(t);
  const page = await student(browser, db, api, owner, 390);
  const scans = [];
  const statuses = [409, 500, 422, 200, "offline", 402, 401, 200];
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
  for (const [mimeType, size, message] of [
    ["text/plain", 1, /Choose a PDF/], ["application/pdf", 0, /nonempty/],
    ["application/pdf", 15 * 1024 * 1024 + 1, /nonempty/],
  ]) {
    await dialog.locator('input[type="file"]').setInputFiles({
      name: "invalid", mimeType, buffer: Buffer.alloc(size),
    });
    await dialog.getByRole("alert").filter({ hasText: message }).waitFor();
  }
  assert.equal(scans.length, 0);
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
  await dialog.getByRole("button", { name: "Close import" }).click();
  await open.click();
  await choose("expired.pdf");
  await dialog.getByRole("alert").filter({ hasText: /session expired/ }).waitFor();
  assert.equal(await retry.count(), 0);
  await choose("uncertain.pdf");
  await dialog.getByRole("heading", { name: "Review syllabus" }).waitFor();
  const mutations = [];
  await page.route(api + "/rest/v1/**", route => {
    const req = route.request();
    if (!["POST", "DELETE"].includes(req.method())) return route.fallback();
    const table = new URL(req.url()).pathname.split("/").pop();
    mutations.push(req.method() + " " + table);
    return route.fulfill({
      headers: { "access-control-allow-origin": origin },
      status: table === "grade_categories" ? 400 : 200, json: [],
    });
  });
  await dialog.getByRole("button", { name: "Import course" }).click();
  await dialog.getByRole("alert").filter({ hasText: /Check My courses/ }).waitFor();
  assert.deepEqual(mutations, ["POST courses", "POST grade_categories", "DELETE courses"]);
  assert.equal(await dialog.getByRole("button", { name: "Import course" }).count(), 0);
  assert.equal(scans.length, 8);
  await dialog.getByRole("button", { name: "Close import" }).click();
  await open.click();
  await page.route(api + "/v1/syllabus/parse", route => route.fulfill({
    json: { ok: true }, headers: { "access-control-allow-origin": origin },
  }));
  await choose("missing.pdf");
  await dialog.getByRole("alert").filter({ hasText: /No syllabus found/ }).waitFor();

  // Keep the fake parser pending until cancellation or the two-minute deadline.
  await page.route(api + "/v1/syllabus/parse", () => {});
  await choose("cancel.pdf");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.waitFor({ state: "hidden" });
  await open.click();
  await page.clock.install();
  await choose("timeout.pdf");
  await dialog.getByRole("button", { name: "Cancel" }).waitFor();
  await page.clock.fastForward(121000);
  await dialog.getByRole("alert").filter({ hasText: /timed out/ }).waitFor();
  assert.equal(await retry.count(), 0);
});

// Fail the first assignment insert after the course and category are written.
// All mutations, including cleanup, terminate in the browser.
async function verifySaveRetry(page, api, dialog) {
  const writes = [];
  let fail = true;
  let countChecks = 0;
  let rejectCourse = true;
  await page.route(api + "/rest/v1/**", route => {
    const req = route.request();
    const url = new URL(req.url());
    const table = url.pathname.split("/").pop();
    const headers = { "access-control-allow-origin": origin };
    if (req.method() === "HEAD" && table === "courses") {
      countChecks++;
      if (countChecks === 1) return route.fulfill({ headers, status: 200 });
      return route.fulfill({ headers: {
        ...headers, "access-control-expose-headers": "Content-Range", "content-range": countChecks === 2 ? "0-3/4" : "0-0/1",
      } });
    }
    if (req.method() === "DELETE") {
      writes.push({ table, filters: Object.fromEntries(url.searchParams) });
      return route.fulfill({ headers, json: [{ id: writes[0].data.id }] });
    }
    if (req.method() !== "POST") return route.fallback();
    if (table === "courses" && rejectCourse) {
      rejectCourse = false;
      return route.fulfill({ headers, status: 400, json: { message: "Course rejected" } });
    }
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
  await dialog.getByRole("alert").filter({ hasText: /verify course slots/ }).waitFor();
  await save.click();
  await dialog.getByRole("alert").filter({ hasText: /free course slots/ }).waitFor();
  assert.equal(await dialog.getByRole("link", { name: /Upgrade to Pro/ }).getAttribute("target"), "_blank");
  assert.equal(await name.inputValue(), "Biology lab");
  assert.equal(rejectCourse, true);
  await save.click();
  await dialog.getByRole("alert").filter({ hasText: /save your course/ }).waitFor();
  assert.equal(writes.length, 0);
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
