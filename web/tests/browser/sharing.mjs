import assert from "node:assert/strict";
import test from "node:test";
import { setup, student, login, owner, recipient, course, origin } from "./local-app.mjs";

test("classmates can preview and copy a setup privately, then revoke the link", { timeout: 180000 }, async t => {
  const { db, api, browser } = await setup(t);
  const publisher = await student(browser, db, api, owner, 1440);
  const visitor = await student(browser, db, api, recipient, 390);
  await publisher.goto(origin + "/login");
  await login(publisher, "owner@example.invalid");
  await publisher.goto(origin + "/courses/" + course);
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
  assert.doesNotMatch(preview, /Private assessment|92%/);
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
    await visitor.getByText("Exam 1 · Exam").waitFor();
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
