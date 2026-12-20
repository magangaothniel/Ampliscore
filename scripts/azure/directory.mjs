// Owner-run after Search provisioning. Only public names and schools belong in this index.
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const endpoint = "https://search-ampliscore-prod.search.windows.net/indexes/ampliscore-directory";
const key = process.env.AZURE_SEARCH_ADMIN_KEY;
if (!key) throw new Error("Configure the index administrator environment first");
async function write(path, method, data) {
  const result = await fetch(endpoint + path + "?api-version=2024-07-01", {
    method, headers: { "api-key":key, "Content-Type":"application/json" }, body:JSON.stringify(data)
  });
  if (!result.ok || (await result.json()).value?.some(item=>!item.status)) throw new Error("Directory write failed");
}
const rows = JSON.parse(await readFile(process.argv[2],"utf8"));
const docs = rows.map(({name,school}) => {
  if (typeof name !== "string" || typeof school !== "string" || !name.trim() || !school.trim()) throw new Error("Invalid directory entry");
  const id=createHash("sha256").update(JSON.stringify([name,school])).digest("hex");
  return { "@search.action":"mergeOrUpload",id,name,school };
});
await write("","PUT",{
  name:"ampliscore-directory",
  fields:[{name:"id",type:"Edm.String",key:true}, ...["name","school"].map(name=>({name,type:"Edm.String",searchable:true}))],
  suggesters:[{name:"names",searchMode:"analyzingInfixMatching",sourceFields:["name","school"]}]
});
for(let i=0;i<docs.length;i+=500) await write("/docs/index","POST",{value:docs.slice(i,i+500)});
