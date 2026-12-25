import test from "node:test";
import assert from "node:assert/strict";
import { stagingDatabase } from "../../../scripts/staging/local-db.mjs";
import { setup, student, login, owner, origin } from "./local-app.mjs";

test("new phone signup can retry a lost save and record a first grade", { timeout: 180000 }, async t => {
  const db = await stagingDatabase(t);
  const { api, browser } = await setup(t, db);
  const page = await student(browser, db, api, owner, 390);
  page.setDefaultTimeout(20000);
  page.setDefaultNavigationTimeout(35000);
  const email = "owner@example.invalid";
  const headers = { "access-control-allow-origin": origin };
  const button = name => page.getByRole("button", { name, exact: true });
  const text = value => page.getByText(value, { exact: true }).first();
  const fits = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  const one = async query => (await db.query(query)).rows[0];

  await page.route(api + "/auth/v1/signup**", async route => {
    const req = route.request();
    assert.equal(new URL(req.url()).searchParams.get("redirect_to"), origin + "/auth/confirm");
    const { data, email: submitted } = req.postDataJSON();
    assert.equal(submitted, email);
    await db.query("insert into auth.users values ($1,$2,$3)", [owner, email, JSON.stringify(data)]);
    await route.fulfill({ headers, json: { id: owner, email } });
  });

  // Simulate only the HTTP transport. Execute writes under the student's role
  // so the same signup trigger, constraints and grants as staging are used.
  const insertFields = {
    courses: ["id","user_id","name","code","professor","credits","semester","year","color","current_grade"],
    grade_categories: ["course_id","name","weight"],
    assignments: ["course_id","user_id","category_id","name","grade","max_grade","completed","due_date","is_exam"],
  };
  const attempts = [];
  const failures = [];
  await page.route(api + "/rest/v1/**", async route => {
    const req = route.request();
    const url = new URL(req.url());
    const table = url.pathname.split("/").pop();
    if (req.method() === "GET" && table !== "profiles") return route.fallback();
    if (table === "achievements") return route.fallback();
    const body = req.method() === "GET" ? null : req.postDataJSON();
    const single = req.headers().accept?.includes("vnd.pgrst.object");
    try {
      const { rows } = await db.transaction(async tx => {
        await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [owner]);
        await tx.exec("set local role authenticated");
        if (!body) return tx.query("select * from profiles");
        if (req.method() === "PATCH") {
          const fields = table === "profiles" ? ["terms_accepted","terms_accepted_at","gpa_prompt_seen","has_taken_tour","last_active_week","week_streak"]
            : ["current_grade","lowest_grade"];
          assert.ok(["profiles", "courses"].includes(table));
          const keys = Object.keys(body);
          assert.ok(keys.every(k => fields.includes(k)));
          const id = url.searchParams.get("id").slice(3);
          const changes = keys.map((key,i) => key+"=$"+(i+2)).join(",");
          return tx.query(`update ${table} set ${changes} where id=$1 returning id`, [id, ...keys.map(k => body[k])]);
        }
        assert.equal(req.method(), "POST");
        const keys = insertFields[table];
        assert.ok(keys);
        if (table === "courses") attempts.push(body.id);
        const params = keys.map((_,i) => "$"+(i+1));
        return tx.query(`insert into ${table} (${keys}) values (${params}) returning *`, keys.map(k => body[k]));
      });
      if (table === "courses" && req.method() === "POST" && attempts.length === 1) return route.abort("connectionreset");
      return route.fulfill({ headers, json: single ? rows[0] : rows });
    } catch (err) {
      if (err.code !== "23505") failures.push(err.message);
      return route.fulfill({ headers, status: 409, json: { code: err.code, message: "Fixture write failed" } });
    }
  });

  await page.goto(origin + "/");
  await page.getByRole("link", { name: "Track my GPA for free" }).first().click();
  await page.getByPlaceholder("Your name").fill("Demo Student");
  await page.getByPlaceholder("e.g. University of Michigan").fill("Example University");
  await page.locator("input[type=email]").fill(email);
  await page.locator("input[type=password]").fill("fictional-example");
  await page.locator("button[type=submit]").click();
  await text("Check your email").waitFor();
  await fits();
  assert.deepEqual(await one("select full_name,university,terms_accepted,is_pro from profiles"),
    { full_name: "Demo Student", university: "Example University", terms_accepted: false, is_pro: false });
  await page.getByRole("link", { name: "Already confirmed? Log in" }).click();
  await page.waitForURL(origin + "/login");
  await login(page, email);
  await button("I agree — let's go").click();
  await page.getByRole("link", { name: "Add a course manually" }).click();
  assert.equal((await one("select terms_accepted from profiles")).terms_accepted, true);
  const name = page.getByLabel("Course name");
  await name.fill("College Algebra");
  await page.getByPlaceholder("e.g. MATH 201").fill("MATH 100");
  await button("Add course").click();
  await page.getByText(/Couldn’t confirm the save/).waitFor();
  assert.equal(await name.inputValue(), "College Algebra");
  await button("Add course").click();
  await page.waitForURL(origin + "/courses/*");
  assert.deepEqual(attempts, [attempts[0], attempts[0]]);
  assert.deepEqual((await db.query("select id from courses")).rows, [{ id: attempts[0] }]);
  await button("+ Add").first().click();
  await page.getByPlaceholder("e.g. Homework, Midterm, Final").fill("Quizzes");
  await page.getByPlaceholder("e.g. 30").fill("100");
  await button("Add").click();
  await text("Quizzes").waitFor();
  await button("+ Add").last().click();
  await page.getByPlaceholder("e.g. Homework 1, Midterm").fill("Quiz 1");
  await page.locator("form select").selectOption({ label: "Quizzes" });
  await page.getByPlaceholder("Blank").fill("9.5");
  await page.getByPlaceholder("100", { exact: true }).fill("10");
  const saved = page.waitForResponse(r => r.url().startsWith(api + "/rest/v1/courses?") &&
    r.request().method() === "PATCH" && r.request().postDataJSON().current_grade === 95);
  await button("Add grade").click();
  assert.equal((await saved).ok(), true);
  await page.reload();
  await text("95%").waitFor();
  assert.equal(await page.getByText(/Grade weights add up/).count(), 0);
  await fits();
  assert.deepEqual(await one("select current_grade::int as grade from courses"), { grade: 95 });
  await page.goto(origin + "/dashboard");
  await text("4.00").waitFor();
  await fits();
  assert.deepEqual(failures, []);
  assert.equal((await one("select week_streak from profiles")).week_streak, 1);
  assert.equal((await one("select count(*)::int as n from assignments")).n, 1);
});
