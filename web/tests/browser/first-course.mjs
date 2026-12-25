import test from "node:test";
import assert from "node:assert/strict";
import { stagingDatabase } from "../../../scripts/staging/local-db.mjs";
import { setup, student, login, owner, origin } from "./local-app.mjs";

test("new phone signup can retry a lost save and record a first grade", { timeout: 180000 }, async t => {
  const db = await stagingDatabase(t);
  const { api, browser } = await setup(t, db);
  const page = await student(browser, db, api, owner, 390, "America/Los_Angeles");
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
    grade_categories: ["id","course_id","name","weight"],
    assignments: ["id","course_id","user_id","category_id","name","grade","max_grade","completed","due_date","is_exam"],
  };
  const attempts = [];
  const gradeAttempts = [];
  const calendarAttempts = [];
  const categoryAttempts = [];
  let dropAverage = true;
  let scoreAttempts = 0;
  const failures = [];
  await page.route(api + "/rest/v1/**", async route => {
    const req = route.request();
    const url = new URL(req.url());
    const table = url.pathname.split("/").pop();
    if (req.method() === "GET" && table !== "profiles") return route.fallback();
    if (table === "achievements") return route.fallback();
    const body = req.method() === "GET" ? null : req.postDataJSON();
    if (table === "courses" && req.method() === "PATCH" && body.current_grade === 95 && dropAverage) {
      dropAverage = false;
      return route.abort("connectionreset");
    }
    const scoring = table === "assignments" && req.method() === "PATCH";
    if (scoring && ++scoreAttempts === 1) return route.abort("connectionreset");
    const savingCategory = table === "grade_categories" && req.method() === "POST";
    if (savingCategory) categoryAttempts.push(body.id);
    const calendarAdd = table === "assignments" && body?.name === "Calendar exam";
    if (calendarAdd) calendarAttempts.push(body.id);
    const savingGrade = table === "assignments" && req.method() === "POST" && !calendarAdd;
    if (savingGrade) {
      gradeAttempts.push(body.id);
      if (gradeAttempts.length === 1) return route.abort("connectionreset");
    }
    const single = req.headers().accept?.includes("vnd.pgrst.object");
    try {
      const { rows } = await db.transaction(async tx => {
        await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [owner]);
        await tx.exec("set local role authenticated");
        if (!body) return tx.query("select * from profiles");
        if (scoring) {
          assert.equal(url.searchParams.get("user_id"), "eq." + owner);
          assert.equal(url.searchParams.get("course_id"), "eq." + attempts[0]);
          assert.equal(url.searchParams.get("completed"), "eq.false");
          assert.equal(body.completed, true);
          return tx.query(`update assignments set grade=$1,max_grade=$2,completed=true
            where id=$3 and user_id=$4 and course_id=$5 and not completed returning *`,
            [body.grade,body.max_grade,url.searchParams.get("id").slice(3),owner,attempts[0]]);
        }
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
        let conflict = "";
        if (savingGrade || savingCategory) {
          assert.equal(url.searchParams.get("on_conflict"), "id");
          assert.match(req.headers().prefer, /resolution=merge-duplicates/);
          conflict = "on conflict (id) do update set " +
            keys.slice(1).map(key => key + "=excluded." + key).join(",");
        }
        return tx.query(`insert into ${table} (${keys}) values (${params}) ${conflict} returning *`, keys.map(k => body[k]));
      });
      if (table === "courses" && req.method() === "POST" && attempts.length === 1) return route.abort("connectionreset");
      if (calendarAdd && calendarAttempts.length === 1) return route.abort("connectionreset");
      if (scoring && scoreAttempts === 2) return route.abort("connectionreset");
      if (scoring && !rows.length) return route.fulfill({ headers, status: 406, json: { code: "PGRST116" } });
      if (savingCategory && categoryAttempts.length === 1) return route.abort("connectionreset");
      if (savingGrade && gradeAttempts.length === 2) return route.abort("connectionreset");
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
  await page.getByRole("alert").filter({ hasText: "category save" }).waitFor();
  assert.equal(await page.getByPlaceholder("e.g. 30").inputValue(), "100");
  await button("Add").click();
  await text("Quizzes").waitFor();
  assert.equal(categoryAttempts.length, 2);
  assert.equal(new Set(categoryAttempts).size, 1);
  assert.deepEqual((await db.query("select id,weight::int as weight from grade_categories")).rows,
    [{ id: categoryAttempts[0], weight: 100 }]);
  await button("+ Add").last().click();
  await page.getByPlaceholder("e.g. Homework 1, Midterm").fill("Quiz 1");
  await page.locator("form select").selectOption({ label: "Quizzes" });
  const score = page.getByPlaceholder("Blank");
  await score.fill("8");
  await page.getByPlaceholder("100", { exact: true }).fill("10");
  for (const count of [0, 1]) {
    await button("Add grade").click();
    await page.getByRole("alert").filter({ hasText: "retry here" }).waitFor();
    assert.equal((await one("select count(*)::int as n from assignments")).n, count);
    assert.equal(await score.inputValue(), "8");
    assert.equal(await page.getByPlaceholder("100", { exact: true }).inputValue(), "10");
    assert.equal(await page.getByPlaceholder("e.g. Homework 1, Midterm").inputValue(), "Quiz 1");
    assert.equal(await page.locator("form select option:checked").textContent(), "Quizzes");
    await fits();
  }
  await score.fill("9.5");
  await button("Add grade").click();
  await button("Retry average").waitFor();
  assert.equal((await one("select count(*)::int as n from assignments")).n, 1);
  const saved = page.waitForResponse(r => r.url().startsWith(api + "/rest/v1/courses?") &&
    r.request().method() === "PATCH" && r.request().postDataJSON().current_grade === 95);
  await button("Retry average").click();
  assert.equal((await saved).ok(), true);
  await button("Retry average").waitFor({ state: "hidden" });
  assert.equal(gradeAttempts.length, 3);
  assert.equal(new Set(gradeAttempts).size, 1);
  assert.deepEqual(await one("select id,grade::float as score from assignments"), { id: gradeAttempts[0], score: 9.5 });
  await page.reload();
  await text("95%").waitFor();
  assert.equal(await page.getByText(/Grade weights add up/).count(), 0);
  await fits();
  assert.deepEqual(await one("select current_grade::int as grade from courses"), { grade: 95 });
  const courseUrl = page.url();
  await page.goto(origin + "/dashboard");
  await text("4.00").waitFor();
  await fits();
  assert.deepEqual(failures, []);
  assert.equal((await one("select week_streak from profiles")).week_streak, 1);
  assert.equal((await one("select count(*)::int as n from assignments")).n, 1);

  await page.goto(courseUrl);
  await button("+ Add").last().click();
  await page.getByPlaceholder("e.g. Homework 1, Midterm").fill("Exam 1");
  await page.locator("form select").selectOption({ label: "Quizzes" });
  await page.getByPlaceholder("100", { exact: true }).fill("10");
  await page.locator('input[type="date"]').fill("2027-05-12");
  await page.getByLabel("This is an exam").check();
  await button("Add grade").click();
  await button("Add score").waitFor();
  await page.reload();
  await text("Exam 1 · Exam").waitFor();
  await text("95%").waitFor();
  const exam = await one("select id,completed,due_date from assignments where is_exam");
  assert.equal(exam.completed, false);
  assert.ok(exam.due_date);
  await page.goto(origin + "/dashboard");
  await text("4.00").waitFor();
  await page.goto(courseUrl);
  await button("Add score").click();
  const points = page.locator('input[name="score"]');
  await points.fill("0");
  await button("Save score").click();
  await page.getByRole("alert").filter({ hasText: "confirm the score" }).waitFor();
  assert.equal(await points.inputValue(), "0");
  assert.equal((await one("select completed from assignments where is_exam")).completed, false);
  const updated = page.waitForResponse(r => r.url().startsWith(api + "/rest/v1/courses?") &&
    r.request().method() === "PATCH" && r.request().postDataJSON().current_grade === 47.5);
  await button("Save score").click();
  assert.equal((await updated).ok(), true);
  await page.reload();
  await text("47.5%").waitFor();
  await text("0/10").waitFor();
  await fits();
  assert.equal(scoreAttempts, 2);
  assert.deepEqual(await one("select id,completed,grade::int from assignments where is_exam"),
    { id: exam.id, completed: true, grade: 0 });
  assert.equal((await one("select count(*)::int as n from assignments")).n, 2);
  await page.goto(origin + "/dashboard");
  await text("0.00").waitFor();
  await fits();

  // Another tab completes the assignment while this tab has the form open.
  const other = await one(`insert into assignments (user_id,course_id,category_id,name,completed,max_grade)
    select user_id,course_id,category_id,'Quiz 2',false,10 from assignments where is_exam returning id`);
  await page.goto(courseUrl);
  await button("Add score").click();
  await points.fill("7");
  await db.query("update assignments set grade=10,completed=true where id=$1", [other.id]);
  await button("Save score").click();
  await page.getByRole("alert").filter({ hasText: "different score" }).waitFor();
  await text("10/10").waitFor();
  await text("65%").waitFor();
  assert.equal((await one("select grade::int from assignments where name='Quiz 2'")).grade, 10);
  assert.equal(scoreAttempts, 3);
  assert.deepEqual(failures, []);

  const date = await page.evaluate(() => {
    const d = new Date();
    const month = d.getMonth();
    d.setDate(d.getDate() + 1);
    d.setHours(23, 59, 0, 0);
    return { next: d.getMonth() !== month, instant: d.toISOString(),
      key: [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-"),
      label: d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) };
  });
  const calendar = async () => {
    await page.goto(origin + "/calendar");
    if (date.next) await button("Next month").click();
    return page.locator('[data-date="' + date.key + '"]');
  };
  const day = await calendar();
  await day.click();
  await page.getByPlaceholder("e.g. Essay 2, Midterm").fill("Calendar exam");
  assert.equal(await button("Add").isDisabled(), true);
  await page.getByLabel("Category", {exact:true}).selectOption({label:"Quizzes"});
  await page.locator('form input[type="number"]').fill("10");
  await page.getByLabel("This is an exam").check();
  await button("Add").click();
  await page.getByRole("alert").filter({hasText:"retry here"}).waitFor();
  await button("Add").click();
  await day.getByText("Exam: Calendar exam", {exact:true}).waitFor();
  assert.equal(calendarAttempts.length, 2);
  assert.equal(new Set(calendarAttempts).size, 1);
  const items = (await db.query("select due_date from assignments where name='Calendar exam'")).rows;
  assert.equal(items.length, 1);
  assert.equal(items[0].due_date.toISOString(), date.instant);
  await page.goto(courseUrl);
  await text("Quizzes · due " + date.label).waitFor();
  await page.goto(origin + "/dashboard");
  const reminder = page.getByRole("link").filter({hasText:"Calendar exam"});
  await reminder.getByText("Due tomorrow").waitFor();
  const target = (await calendar()).getByText("Exam: Calendar exam", {exact:true});
  await target.click();
  await text("College Algebra · due " + date.label).waitFor();
  await page.locator('form input[type="number"]').fill("10");
  const persisted = page.waitForResponse(r => r.url().startsWith(api + "/rest/v1/courses?") &&
    r.request().method() === "PATCH" && r.request().postDataJSON().current_grade === 73.8);
  await button("Save grade").click();
  assert.equal((await persisted).ok(), true);
  await fits();
  await page.goto(origin + "/dashboard");
  await text("Nothing scheduled yet").waitFor();
  assert.equal(await reminder.count(), 0);
  await page.goto(courseUrl);
  await text("73.8%").waitFor();
  assert.deepEqual(failures, []);
});
