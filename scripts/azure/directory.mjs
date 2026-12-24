// Owner-run after Search provisioning. Only public names and schools belong in this index.
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const endpoint = "https://search-ampliscore-prod.search.windows.net/indexes/ampliscore-directory";

async function write(path, method, data) {
  const result = await fetch(endpoint + path + "?api-version=2024-07-01", {
    method, redirect:"error", signal:AbortSignal.timeout(30000), headers: { "api-key":key, "Content-Type":"application/json" }, body:JSON.stringify(data)
  });
  if (!result.ok) throw new Error("Directory write failed");
  if (method === "POST") {
    const { value } = await result.json();
    if (!Array.isArray(value) || value.length !== data.value.length || value.some(item => item.status !== true)) {
      throw new Error("Not all directory entries were indexed");
    }
  }
}
const rows = JSON.parse(await readFile(process.argv[2],"utf8"));
if (!Array.isArray(rows) || !rows.length) throw new Error("Expected a nonempty directory");
const docs = rows.map(row => {
  if (Object.keys(row).sort().join(",") !== "name,school") throw new Error("Expected only name and school");
  let {name,school} = row;
  if (typeof name !== "string" || typeof school !== "string" || !name.trim() || !school.trim()) throw new Error("Invalid directory entry");
  name = name.trim();
  school = school.trim();
  const id=createHash("sha256").update(JSON.stringify([name,school])).digest("hex");
  return { "@search.action":"mergeOrUpload",id,name,school };
});
if (new Set(docs.map(d => d.id)).size !== docs.length) throw new Error("Duplicate directory entry");
if (process.argv[3] === "--check") {
  console.log("Validated %d public entries offline", docs.length);
  process.exit(0);
}
const key = process.env.AZURE_SEARCH_ADMIN_KEY;
if (process.argv.length !== 3 || !key) throw new Error("Configure the index administrator environment first");
await write("","PUT",{
  name:"ampliscore-directory",
  fields:[{name:"id",type:"Edm.String",key:true}, ...["name","school"].map(name=>({name,type:"Edm.String",searchable:true}))],
  suggesters:[{name:"names",searchMode:"analyzingInfixMatching",sourceFields:["name","school"]}]
});
for(let i=0;i<docs.length;i+=500) await write("/docs/index","POST",{value:docs.slice(i,i+500)});
