const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const containerName = "syllabi";

async function clearUploads(container, owner) {
  const prefix = owner + "/";
  // Scoped SAS clients append the query after each resource's own path.
  const base = new URL(container.url);
  const options = {prefix, includeDeleted:true, includeSnapshots:true, includeVersions:true};
  // Never purge recovery data or override holds. A remaining copy keeps the job open.
  for await (const blob of container.listBlobsFlat(options)) {
    const file = blob.name.slice(prefix.length);
    const archived = uuid.test(file) || /^\d{13}-[a-f0-9]{8}-[a-zA-Z0-9._-]*$/.test(file);
    if (!blob.name.startsWith(prefix) || !archived ||
        !blob.properties.etag || blob.properties.blobType !== "BlockBlob" ||
        blob.deleted || blob.snapshot || blob.versionId) {
      throw new Error("Archive needs review");
    }
    const client = container.getBlobClient(blob.name);
    const target = new URL(client.url);
    if (target.origin !== base.origin || target.pathname !== base.pathname + "/" + blob.name) {
      throw new Error("Invalid path");
    }
    await client.deleteIfExists({conditions:{ifMatch:blob.properties.etag}});
  }
  for await (const _ of container.listBlobsFlat(options)) throw new Error("Archive still present");
}

export async function cleanupSyllabi({env, BlobServiceClient, fetch}) {
  if (env.SYLLABUS_CLEANUP_ENABLED !== "true") return;
  try {
    const url = new URL(env.SUPABASE_URL);
    if (url.protocol !== "https:" || !env.SUPABASE_SERVICE_ROLE_KEY ||
        !env.SyllabusStorage || !env.SYLLABUS_CLEANUP_ACCOUNT) throw new Error();
    const storage = BlobServiceClient.fromConnectionString(env.SyllabusStorage);
    if (storage.accountName !== env.SYLLABUS_CLEANUP_ACCOUNT) throw new Error();
    // Prevent mixing staging closures with production storage in either direction.
    const production = storage.accountName === "stampliscoreprod01";
    if (production !== (url.origin === "https://zykldxurxazvcatvfxkd.supabase.co")) throw new Error();
    const container = storage.getContainerClient(containerName);
    const rpc = async (name, body) => {
      const response = await fetch(url.origin + "/rest/v1/rpc/" + name, {
        method:"POST", redirect:"error", signal:AbortSignal.timeout(15000),
        headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY, Authorization:"Bearer " + env.SUPABASE_SERVICE_ROLE_KEY,
          "Content-Type":"application/json"},
        body:JSON.stringify(body),
      });
      if (!response.ok) throw new Error();
      return response.json();
    };
    const jobs = await rpc("claim_syllabus_cleanup", {});
    if (!Array.isArray(jobs) || jobs.length > 20) throw new Error();
    let failed = false;
    for (const {owner_id, lease} of jobs) {
      try {
        if (typeof owner_id !== "string" || !uuid.test(owner_id) ||
            typeof lease !== "string" || !uuid.test(lease)) throw new Error();
        await clearUploads(container, owner_id);
        if (await rpc("confirm_syllabus_cleanup",{ticket:lease}) !== true) throw new Error();
      } catch {
        failed = true; // Leave the lease to expire and continue the remaining batch.
      }
    }
    if (failed) throw new Error();
  } catch {
    // SDK errors can include file names and identifiers.
    throw new Error("Syllabus cleanup incomplete. Check the pending queue and recovery settings.");
  }
}
