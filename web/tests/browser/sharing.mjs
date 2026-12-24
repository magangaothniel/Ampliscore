import assert from "node:assert/strict";
import test from "node:test";
import { setup, student, login, owner, recipient, course, origin } from "./local-app.mjs";

test("classmates can preview and copy a setup privately, then revoke the link", { timeout: 180000 }, async t => {
  const { db, api, browser } = await setup(t);
  // The fixture already has a manually marked assessment with a neutral name.
  // A syllabus midterm should also transfer, but ordinary homework stays private.
  await db.query(`insert into assignments(course_id,category_id,user_id,name,grade,completed,due_date,is_exam)
    select $1,g.id,$2,a.title,a.score,a.score is not null,a.due,false
    from grade_categories g cross join (values
      ('Private midterm',null,'2027-04-14 14:00Z'::timestamptz),
      ('Private homework',73,'2027-04-21 14:00Z'::timestamptz)
    ) a(title,score,due) where g.course_id=$1`, [course, owner]);
  const publisher = await student(browser, db, api, owner, 1440);
  const visitor = await student(browser, db, api, recipient, 390);
  await publisher.goto(origin + "/login");
  await login(publisher, "owner@example.invalid");
  await publisher.goto(origin + "/courses/" + course);
  await publisher.getByText("MATH 100 · Dr Example · Spring 2027", { exact: true }).waitFor();
  await db.query("update courses set professor=null where id=$1", [course]);
  await publisher.getByText("Share this syllabus setup").click();
  async function publish() {
    await publisher.getByText("Publish and copy link").click();
    const message = publisher.locator("details [role=status]").filter({ hasText: "/join/" });
    const link = (await message.innerText()).match(/http.*$/)[0];
    assert.equal(new URL(link).origin, origin);
    return link;
  }
  const link = await publish();
  await visitor.goto(link);
  await visitor.getByRole("link", { name: "Register free" }).waitFor();
  const preview = await visitor.locator("main").innerText();
  assert.match(preview, /Sample Algebra/);
  assert.match(preview, /4\/7\/2027/);
  assert.match(preview, /4\/14\/2027/);
  assert.doesNotMatch(preview, /Private assessment|Private midterm|Private homework|4\/21\/2027|92%|73%/);
  assert.equal(await visitor.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  const add = visitor.getByRole("button", { name: "Add to my courses" });
  assert.equal(await add.count(), 0);
  const [popup] = await Promise.all([
    visitor.waitForEvent("popup"),
    visitor.getByRole("link", { name: "Sign in", exact: true }).click(),
  ]);
  await login(popup, "recipient@example.invalid");
  await visitor.bringToFront();
  await add.waitFor();
  await popup.close();

  async function copy() {
    await add.click();
    await visitor.waitForURL(origin + "/courses/*");
    await visitor.getByText("No grades yet").first().waitFor();
    await visitor.getByText("MATH 100 · Spring 2027", { exact: true }).waitFor();
    await visitor.getByText("Exam 1 · Exam").waitFor();
    await visitor.getByText("Exam 2 · Exam").waitFor();
    const { rows } = await db.query(`select name, grade, completed, is_exam,
      to_char(due_date at time zone 'UTC','YYYY-MM-DD HH24:MI') as due
      from assignments where user_id=$1 order by due_date`, [recipient]);
    assert.deepEqual(rows, [
      { name: "Exam 1", grade: null, completed: false, is_exam: true, due: "2027-04-07 14:00" },
      { name: "Exam 2", grade: null, completed: false, is_exam: true, due: "2027-04-14 14:00" },
    ]);
    return visitor.url();
  }
  const copied = await copy();
  await db.query("insert into courses(user_id,name) select $1,'Other '||n from generate_series(1,3)n", [recipient]);
  await visitor.goto(link);
  assert.equal(await copy(), copied);
  await visitor.goto(link);
  await add.waitFor();
  await publisher.bringToFront();
  await publisher.reload();
  await publisher.getByText("Share this syllabus setup").click();
  await publisher.getByText("Revoke link").click();
  await publisher.getByText("Link revoked.").waitFor();
  await visitor.bringToFront();
  await add.click();
  await visitor.getByText(/This link is no longer available/).waitFor();
  await visitor.goto(link);
  await visitor.getByText(/This shared setup is unavailable/).waitFor();
  await visitor.goto(copied);
  await visitor.getByText("Exam 1 · Exam").waitFor();
  const fresh = await publish();
  assert.notEqual(link, fresh);
  await visitor.goto(fresh);
  await add.click();
  await visitor.getByText("Upgrade for more courses").waitFor();
});
