import {app} from "@azure/functions";
import {ServiceBusClient} from "@azure/service-bus";
import {BlobServiceClient} from "@azure/storage-blob";
import {registerJobs} from "./handlers.js";

registerJobs({app, ServiceBusClient, BlobServiceClient, env: process.env, fetch});
