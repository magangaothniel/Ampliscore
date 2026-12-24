import assert from "node:assert/strict";
import test from "node:test";
import { setup, student, login, owner, origin } from "./local-app.mjs";

test("first grade survives unavailable history and syncs once after recovery", { timeout: 180000 }, async t => {
  const { db, api, browser } = await setup(t);
  // Legacy undated course counts in the current term. The cached course value is stale.
  await db.exec("update courses set semester=null, year=null, current_grade=0; update assignments set grade=95");
  const page = await student(browser, db, api, owner, 390);
  let available = false;
  const saved = [];
  let writes = 0;
  await page.route(api + "/rest/v1/achievements**", async route => {
    const headers = { "access-control-allow-origin": origin };
    if (!available) return route.fulfill({ headers, status: 404, json: { message: "Unavailable" } });
    if (route.request().method() === "POST") {
      writes++;
      const rows = route.request().postDataJSON();
      saved.push(...rows);
      return route.fulfill({ headers, status: 201, json: rows });
    }
    return route.fulfill({ headers, json: saved });
  });
  await page.goto(origin + "/login");
  await login(page, "owner@example.invalid");
  const count = page.getByText("2 of 6", { exact: true });
  await count.waitFor();
  await page.getByText(/Badge history couldn/).waitFor();
  assert.equal(writes, 0);
  available = true;
  await page.reload();
  await page.getByText("Badge earned: First Grade In").waitFor();
  assert.deepEqual(saved, ["first_blood", "deans_list"].map(code => ({ user_id: owner, code })));
  await page.reload();
  await count.waitFor();
  assert.equal(writes, 1);
  assert.equal(await page.getByText(/Badge earned:/).count(), 0);
});
