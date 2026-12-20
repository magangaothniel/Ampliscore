import { randomUUID } from "node:crypto";
import type { ContainerClient } from "@azure/storage-blob";

// Keep the account prefix for retention reviews. Student filenames can
// contain names, IDs or course details and are never needed for parsing.
export async function archiveSyllabus(
  container: Pick<ContainerClient, "getBlockBlobClient">,
  userId: string,
  bytes: Buffer,
  contentType: string,
): Promise<void> {
  const blob = container.getBlockBlobClient(userId + "/" + randomUUID());
  await blob.uploadData(bytes, { blobHTTPHeaders: { blobContentType: contentType } });
}
