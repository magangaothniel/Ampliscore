// Run from the repository root. See web/tests/browser/README.md.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import test from "node:test";
import { createSharingDatabase } from "../sql/sharing-db.cjs";

const { chromium } = createRequire(import.meta.url)("playwright-core");
const origin = "http://127.0.0.1:3198";
const owner = randomUUID();
const recipient = randomUUID();
const course = randomUUID();

async function seed(db) {
  const category = randomUUID();
  await db.query(`insert into profiles (id,email) values
    ($1,'owner@example.invalid'),($2,'recipient@example.invalid')`, [owner, recipient]);
  await db.query(`insert into courses(id,user_id,name,code,professor,semester,year,current_grade)
    values ($1,$2,'Sample Algebra','MATH 100','Dr Example','Spring',2027,92)`, [course, owner]);
  await db.query(`insert into grade_categories(id,course_id,name,weight)
    values ($1,$2,'Tests',100)`, [category, course]);
  await db.query(`insert into assignments(course_id,category_id,user_id,name,grade,completed,due_date,is_exam)
    values ($1,$2,$3,'Private assessment',92,true,'2027-04-07 14:00Z',true)`, [course, category, owner]);
}

// Only the server-rendered preview needs an HTTP endpoint. Exercise the
// migration's anonymous reader without granting access to the source tables.
async function previewServer(t, db) {
  const server = createServer(async (req, res) => {
    if (req.url !== "/rest/v1/rpc/view_setup" || req.method !== "POST") {
      res.writeHead(404).end();
      return;
    }
    try {
      let body = "";
      for await (const chunk of req) body += chunk;
      const result = await db.transaction(async tx => {
        await tx.exec("set local role anon");
        return tx.query("select view_setup($1) as data", [JSON.parse(body).link]);
      });
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(result.rows[0].data));
    } catch {
      res.writeHead(500).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  return "http://127.0.0.1:" + server.address().port;
}

async function startApp(t, api) {
  const child = spawn(process.execPath, [
    "node_modules/next/dist/bin/next", "dev", "--webpack", "--hostname", "127.0.0.1", "--port", "3198",
  ], {
    cwd: "web",
    env: {
      PATH: process.env.PATH, HOME: process.env.HOME, NEXT_TELEMETRY_DISABLED: "1",
      NEXT_PUBLIC_SHARE_SETUPS: "true", NEXT_PUBLIC_SUPABASE_URL: api,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture-only", NEXT_PUBLIC_AZURE_API_URL: api,
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => child.kill("SIGINT"));
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("Local Next startup timed out")), 45000);
    child.once("error", reject);
    child.once("exit", () => {
      clearTimeout(timer);
      reject(Error("Local Next stopped before startup"));
    });
    child.stdout.on("data", chunk => {
      if (chunk.toString().includes("Ready")) {
        clearTimeout(timer);
        resolve();
      }
    });
  });
}

async function student(browser, db, api, id, width) {
  const page = await browser.newPage({ viewport: { width, height: 840 }, serviceWorkers: "block" });
  const email = id === owner ? "owner@example.invalid" : "recipient@example.invalid";
  const user = { id, email, aud: "authenticated", role: "authenticated", user_metadata: {}, app_metadata: {} };
  await page.context().route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (url.origin === origin && req.method() === "GET" && !path.startsWith("/api/")) return route.continue();
    if (url.origin !== api) return route.abort();
    const send = (json, status = 200) => route.fulfill({
      status, json, headers: { "access-control-allow-origin": origin },
    });
    if (path === "/auth/v1/token") return send({
      user, access_token: "fixture-only", refresh_token: "fixture-only", expires_in: 3600, token_type: "bearer",
    });
    if (path === "/auth/v1/user") return send(user);
    if (path.startsWith("/rest/v1/rpc/")) {
      const input = req.postDataJSON();
      try {
        const result = await db.transaction(async tx => {
          await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [id]);
          await tx.exec("set local role authenticated");
          if (path.endsWith("/publish_setup")) {
            return tx.query("select publish_setup($1,$2) as data", [input.course, input.remove_link]);
          }
          if (path.endsWith("/copy_setup")) {
            return tx.query("select copy_setup($1) as data", [input.link_id]);
          }
          throw Error("Unexpected RPC");
        });
        return send(result.rows[0].data);
      } catch (error) {
        return send({ message: error.message }, 400);
      }
    }
    if (req.method() !== "GET") return send([]);
    const table = path.split("/").pop();
    const queries = {
      courses: "select * from courses where user_id=$1",
      assignments: "select * from assignments where user_id=$1",
      grade_categories: "select * from grade_categories where course_id in(select id from courses where user_id=$1)",
    };
    let rows = [];
    if (table === "profiles") rows = [{ ...user, terms_accepted: true, has_taken_tour: true, gpa_prompt_seen: true, is_pro: false }];
    if (Object.hasOwn(queries, table)) rows = (await db.query(queries[table], [id])).rows;
    rows = rows.filter(row => [...url.searchParams].every(([k, v]) => !v.startsWith("eq.") || String(row[k]) === v.slice(3)));
    return send(req.headers().accept?.includes("vnd.pgrst.object") ? rows[0] ?? null : rows);
  });
  return page;
}

async function login(page, email) {
  await page.waitForLoadState("load");
  await page.locator("input[type=email]").fill(email);
  await page.locator("input[type=password]").fill("fictional-example");
  await page.locator("button[type=submit]").click();
  await page.waitForURL(origin + "/dashboard");
}

test("classmates can preview and copy a setup privately, then revoke the link", { timeout: 180000 }, async t => {
  const db = await createSharingDatabase();
  t.after(() => db.close());
  await seed(db);
  const api = await previewServer(t, db);
  await startApp(t, api);
  const browser = await chromium.launch({
    channel: "chrome", headless: true, args: ["--disable-background-networking", "--disable-gpu"],
  });
  t.after(() => browser.close());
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
