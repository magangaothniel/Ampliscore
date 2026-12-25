import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { cleanupSyllabi } from "./cleanup.js";

test("a mismatched blob target leaves the job pending without deleting anything", async () => {
  const owner = randomUUID();
  const name = owner + "/" + randomUUID();
  const base = "https://fixture.blob.core.windows.net/syllabi";
  for (const url of [base + "/" + name + "-other", base + "/" + randomUUID() + "/" + randomUUID(),
    "https://other.blob.core.windows.net/syllabi/" + name]) {
    const actions = [];
    const container = {
      url: base + "?sv=fixture",
      async *listBlobsFlat() {
        yield {name, properties:{blobType:"BlockBlob",etag:"fixture"}};
      },
      getBlobClient() {
        actions.push("target");
        return {url, deleteIfExists: async () => actions.push("delete")};
      },
    };
    await assert.rejects(cleanupSyllabi({
      env: {SYLLABUS_CLEANUP_ENABLED:"true", SUPABASE_URL:"https://example.invalid",
        SUPABASE_SERVICE_ROLE_KEY:"fixture", SyllabusStorage:"fixture", SYLLABUS_CLEANUP_ACCOUNT:"fixture"},
      BlobServiceClient: {fromConnectionString: () => ({
        accountName:"fixture", getContainerClient: () => container,
      })},
      fetch: async endpoint => {
        actions.push(endpoint.split("/").pop());
        return Response.json([{owner_id:owner, lease:randomUUID()}]);
      },
    }), /cleanup incomplete/);
    assert.deepEqual(actions, ["claim_syllabus_cleanup", "target"]);
  }
});

test("an archive on hold stays pending while the next closure completes", async () => {
  const jobs = [0, 1].map(() => ({owner_id: randomUUID(), lease: randomUUID()}));
  const confirmed = [];
  const container = {
    url: "https://fixture.blob.core.windows.net/syllabi",
    async *listBlobsFlat({prefix}) {
      if (prefix === jobs[0].owner_id + "/") {
        yield { name: prefix + randomUUID(), versionId: "retained", properties: {blobType:"BlockBlob", etag:"fixture"} };
      }
    },
  };
  await assert.rejects(cleanupSyllabi({
    env: {SYLLABUS_CLEANUP_ENABLED:"true", SUPABASE_URL:"https://example.invalid",
      SUPABASE_SERVICE_ROLE_KEY:"fixture", SyllabusStorage:"fixture", SYLLABUS_CLEANUP_ACCOUNT:"fixture"},
    BlobServiceClient: {fromConnectionString: () => ({
      accountName:"fixture", getContainerClient: () => container,
    })},
    fetch: async (endpoint, init) => {
      if (endpoint.endsWith("/claim_syllabus_cleanup")) return Response.json(jobs);
      confirmed.push(JSON.parse(init.body).ticket);
      return Response.json(true);
    },
  }), /cleanup incomplete/);
  assert.deepEqual(confirmed, [jobs[1].lease]);
});
