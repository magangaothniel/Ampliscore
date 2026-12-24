// Local validation only. Never print the source data.
import { readFile, stat } from "node:fs/promises";
import { kStateRows } from "../../services/functions/src/jobs.js";

const path = process.argv[2];
if (!path || process.argv.length !== 3) throw new Error("Provide one local JSON file");
const metadata = await stat(path);
if (!metadata.isFile() || metadata.size > 5_000_000) throw new Error("Expected a file up to 5 MB");
let feed;
try {
  feed = JSON.parse(await readFile(path, "utf8"));
} catch {
  throw new Error("Could not read catalog JSON");
}
const rows = kStateRows(feed);
console.log("Validated %d courses, %d with aggregate counts", rows.length, rows.filter(row => row.counts).length);
