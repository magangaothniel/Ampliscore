import {app} from "@azure/functions";
import {ServiceBusClient} from "@azure/service-bus";
import {BlobServiceClient} from "@azure/storage-blob";
import {digestDay,digestMessage,kStateRows} from "./jobs.js";

const env=process.env;
const queueName="weekly-digests";
async function digest(body) {
  if (!env.DIGEST_SECRET) throw new Error("Missing digest configuration");
  const response=await fetch("https://ampliscore.app/api/digest",{
    method:"POST",headers:{"Content-Type":"application/json"},redirect:"error",
    body:JSON.stringify({...body,secret:env.DIGEST_SECRET}),signal:AbortSignal.timeout(30000)
  });
  if (!response.ok) throw new Error("Digest request failed");
  return response.json();
}

app.timer("weeklyFanOut",{
  schedule:"0 0 13,14 * * 1",
  retry:{strategy:"fixedDelay",maxRetryCount:3,delayInterval:{seconds:60}},
  handler:async ()=>{
    const day=digestDay(new Date());
    if (!day || env.DIGEST_ENABLED!=="true") return;
    const bus=new ServiceBusClient(env.DigestBus);
    const sender=bus.createSender(queueName);
    try {
      let cursor=null;
      do {
        const page=await digest({action:"page",cursor});
        if (!Array.isArray(page.ids)) throw new Error("Invalid profile page");
        if (page.ids.length) await sender.sendMessages(page.ids.map(id=>digestMessage(id,day)));
        cursor=page.next;
      } while(cursor);
    } finally { await sender.close(); await bus.close(); }
  }
});

app.serviceBusQueue("deliverDigest",{
  connection:"DigestBus",queueName,
  handler:async message=>{
    if (env.DIGEST_ENABLED!=="true") throw new Error("Delivery disabled");
    const {userId,day}=message;
    digestMessage(userId,day);
    const result=await digest({action:"deliver",userId,day});
    if (!result.success) throw new Error("Retry digest");
  }
});

app.timer("importKState",{
  schedule:"0 0 10 * * 0",
  handler:async ()=>{
    if (env.KSTATE_IMPORT_ENABLED!=="true") return;
    const blob=BlobServiceClient.fromConnectionString(env.CatalogStorage)
      .getContainerClient("approved-catalog").getBlobClient("k-state.json");
    if ((await blob.getProperties()).contentLength>5_000_000) throw new Error("Catalog too large");
    const rows=kStateRows(JSON.parse((await blob.downloadToBuffer()).toString("utf8")));
    const response=await fetch(env.SUPABASE_URL+"/rest/v1/public_catalog?on_conflict=school,code,term",{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(45000),
      headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,
        "Content-Type":"application/json",Prefer:"resolution=merge-duplicates,return=minimal"},
      body:JSON.stringify(rows)
    });
    if (!response.ok) throw new Error("Public catalog write failed");
  }
});
