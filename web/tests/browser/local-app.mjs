// Run from the repository root. See web/tests/browser/README.md.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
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

async function startApp(t, api, passes) {
  const child = spawn(process.execPath, [
    "node_modules/next/dist/bin/next", "dev", "--webpack", "--hostname", "127.0.0.1", "--port", "3198",
  ], {
    cwd: "web",
    env: {
      PATH: process.env.PATH, HOME: process.env.HOME, NEXT_TELEMETRY_DISABLED: "1",
      NEXT_PUBLIC_PASSES: String(passes), NEXT_PUBLIC_SHARE_SETUPS: "true", NEXT_PUBLIC_SUPABASE_URL: api,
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

async function student(browser, db, api, id, width, timezoneId) {
  const page = await browser.newPage({ viewport: { width, height: 840 }, timezoneId, serviceWorkers: "block" });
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
    if (Object.hasOwn(queries, table)) {
      // PostgREST returns JSON numbers while PGlite returns numeric columns as strings.
      rows = (await db.query(queries[table], [id])).rows;
      for (const row of rows) {
        for (const key of ["weight", "grade", "max_grade", "current_grade", "lowest_grade"]) {
          if (row[key] != null) row[key] = Number(row[key]);
        }
      }
    }
    rows = rows.filter(row => [...url.searchParams].every(([k, v]) => !v.startsWith("eq.") || String(row[k]) === v.slice(3)));
    return send(req.headers().accept?.includes("vnd.pgrst.object") ? rows[0] ?? null : rows);
  });
  return page;
}

async function login(page, email) {
  await page.waitForLoadState("load");
  // A cold dev build can show the form before React handles input events.
  // Wait for the controlled field to reflect an edit before submitting.
  const address = page.locator("input[type=email]");
  const deadline = Date.now() + 15000;
  do {
    await address.clear();
    await address.fill(email);
    if (await address.getAttribute("value") === email) break;
    if (Date.now() >= deadline) throw Error("Login form did not become interactive");
    await page.waitForTimeout(200);
  } while (true);
  await page.locator("input[type=password]").fill("fictional-example");
  await page.locator("button[type=submit]").click();
  await page.waitForURL(origin + "/dashboard");
}

async function setup(t, emptyDb, passes = false) {
  const db = emptyDb ?? await createSharingDatabase();
  let browser;
  t.after(async () => {
    try {
      for (const context of browser?.contexts() ?? []) {
        await context.unrouteAll({ behavior: "wait" });
      }
      await browser?.close();
    } finally {
      if (!emptyDb) await db.close();
    }
  });
  if (!emptyDb) await seed(db);
  const api = await previewServer(t, db);
  await startApp(t, api, passes);
  browser = await chromium.launch({
    channel: "chrome", headless: true, args: ["--disable-background-networking", "--disable-gpu"],
  });
  return { db, api, browser };
}

export { setup, student, login, owner, recipient, course, origin };
