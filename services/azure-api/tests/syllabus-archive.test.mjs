import test from "node:test";
import assert from "node:assert/strict";
import archive from "../dist/syllabusArchive.js";

test("syllabus objects use unique opaque names under the owner prefix", async () => {
  const writes = new Map();
  const container = {
    getBlockBlobClient(path) {
      return { async uploadData(bytes, options) { writes.set(path, { bytes, options }); } };
    },
  };
  const input = Buffer.from("fictional syllabus");
  for (let i = 0; i < 2; i++) {
    assert.equal(await archive.archiveSyllabus(container, "student", input, "application/pdf"), undefined);
  }
  assert.equal(writes.size, 2);
  for (const [path, { bytes, options }] of writes) {
    assert.match(path, /^student\/[a-f0-9-]{36}$/);
    assert.deepEqual(bytes, input);
    assert.equal(options.blobHTTPHeaders.blobContentType, "application/pdf");
  }
});

test("archive failure still stops a scan", async () => {
  const container = { getBlockBlobClient: () => ({
    async uploadData() { throw new Error("storage unavailable"); },
  }) };
  await assert.rejects(archive.archiveSyllabus(container, "student", Buffer.alloc(1), "image/png"), /storage unavailable/);
});
