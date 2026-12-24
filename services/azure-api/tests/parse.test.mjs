import assert from "node:assert/strict";
import test from "node:test";
import { compileFunction } from "node:vm";
import { readFileSync } from "node:fs";
import schema from "../dist/schema.js";

const syllabus = {
  course: { code: null, name: "Statistics", instructor: null, term: null, credits: 3 },
  categories: [], assignments: [], grading_scale: [], notes: [],
};

// Capture the compiled route before it starts a listener. Use the production
// validation schema and a closed set of local substitutes for external services.
async function parse({ reserve = "ok", commit = "ok", failure, enabled = true }) {
  const calls = [];
  let handler;
  const app = {
    use() {}, get() {}, listen() {},
    post(path, upload, fn) {
      assert.equal(path, "/v1/syllabus/parse");
      handler = fn;
    },
  };
  const modules = {
    "./schema": schema,
    "./telemetry": {},
    "./features": { mountFeatures() {} },
    express: Object.assign(() => app, { json() {} }),
    cors: () => {},
    multer: Object.assign(() => ({ single() {} }), { memoryStorage() {} }),
    "./quota": {
      syllabusSlot: () => async action => {
        calls.push(action);
        return { reserve, commit, release: "ok" }[action];
      },
    },
    "@supabase/supabase-js": {
      createClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: "student" } } }) } }),
    },
    "@azure/storage-blob": {
      BlobServiceClient: { fromConnectionString: () => ({ getContainerClient() {} }) },
    },
    "./syllabusArchive": {
      archiveSyllabus: async () => {
        calls.push("archive");
        if (failure === "archive") throw new Error("offline");
      },
    },
    "@azure-rest/ai-document-intelligence": {
      __esModule: true,
      default: () => ({ path: () => ({ post: async () => calls.push("extract") }) }),
      isUnexpected: () => failure === "extract",
      getLongRunningPoller: () => ({
        pollUntilDone: async () => ({
          body: { analyzeResult: { content: failure === "empty" ? " " : "Statistics" } },
        }),
      }),
    },
    openai: class {
      chat = { completions: { create: async ({ model }) => {
        calls.push(model);
        const content = JSON.stringify(failure === "schema" ? {} : syllabus);
        return { choices: [{ message: { content } }] };
      } } };
    },
  };
  const source = readFileSync(new URL("../dist/index.js", import.meta.url), "utf8");
  compileFunction(source, ["require", "exports", "process"])(name => {
    assert.ok(Object.hasOwn(modules, name), name);
    return modules[name];
  }, {}, { env: { NODE_ENV: "production", SYLLABUS_QUOTA: String(enabled) } });
  const response = {
    code: 200,
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; },
  };
  await handler({
    headers: { authorization: "Bearer fixture" },
    file: { size: 1, mimetype: "application/pdf", buffer: Buffer.from("x") },
  }, response);
  return { calls, code: response.code, body: response.body };
}

const pipeline = ["archive", "extract", "gpt-5-4-mini"];

test("a failed scan releases the reservation and never returns a preview", async () => {
  for (const [failure, code, steps] of [
    ["archive", 500, 1], ["extract", 500, 2], ["empty", 422, 2], ["schema", 500, 3],
  ]) {
    const result = await parse({ failure });
    assert.equal(result.code, code);
    assert.equal(result.body.syllabus, undefined);
    assert.deepEqual(result.calls, ["reserve", ...pipeline.slice(0, steps), "release"]);
  }
  const expired = await parse({ commit: "busy" });
  assert.equal(expired.code, 500);
  assert.equal(expired.body.syllabus, undefined);
  assert.deepEqual(expired.calls, ["reserve", ...pipeline, "commit", "release"]);
});

test("busy and exhausted accounts stop before storage or extraction", async () => {
  for (const [reserve, code] of [["busy", 409], ["upgrade", 402]]) {
    const result = await parse({ reserve });
    assert.equal(result.code, code);
    assert.deepEqual(result.calls, ["reserve"]);
  }
});

test("only a successful reserved scan spends the free allowance", async () => {
  for (const [options, calls] of [
    [{}, ["reserve", ...pipeline, "commit"]],
    [{ reserve: "pro" }, ["reserve", ...pipeline]],
    [{ enabled: false }, pipeline],
  ]) {
    const result = await parse(options);
    assert.equal(result.code, 200);
    assert.deepEqual(result.body.syllabus, syllabus);
    assert.deepEqual(result.calls, calls);
  }
});
