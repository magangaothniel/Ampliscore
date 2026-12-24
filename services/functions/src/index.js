import {app} from "@azure/functions";
import {ServiceBusClient} from "@azure/service-bus";
import {BlobServiceClient} from "@azure/storage-blob";
import {cleanupSyllabi} from "./cleanup.js";
import {registerJobs} from "./handlers.js";

registerJobs({app, ServiceBusClient, BlobServiceClient, env: process.env, fetch});

app.timer("cleanupClosedSyllabi", {
  schedule:"0 */15 * * * *",
  handler:async () => cleanupSyllabi({env:process.env, BlobServiceClient, fetch}),
});
