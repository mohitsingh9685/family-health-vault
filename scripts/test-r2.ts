import { randomUUID } from "node:crypto";
import {
  createDownloadUrl, createUploadUrl, deleteStoredFile, getObjectMetadata,
  medicalStorageKey, StorageConfigurationError, verifyObjectContentSignature,
} from "../src/lib/r2";

// Use the same signing and verification path as the application. No patient data.
const data = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
const type = "image/png";
let stage = "configuration";
async function testUpload() {
  const key = medicalStorageKey("diagnostics", "smoke", randomUUID());
  const url = await createUploadUrl(key, type, data.length);
  const origin = new URL(process.argv[2] ?? "http://localhost:3000").origin;
  stage = "CORS preflight";
  const preflight = await fetch(url, {
    method: "OPTIONS", redirect: "error",
    headers: {
      Origin: origin, "Access-Control-Request-Method": "PUT",
      "Access-Control-Request-Headers": "content-type,if-none-match",
    },
  });
  const allowed = (name: string, value: string) =>
    preflight.headers.get("access-control-allow-" + name)?.toLowerCase()
      .split(/,\s*/).some(item => item === value || item === "*");
  if (!preflight.ok || !allowed("origin", origin) || !allowed("methods", "put")
    || !allowed("headers", "content-type") || !allowed("headers", "if-none-match")) {
    throw new Error("CORS rejected");
  }
  console.log("CORS preflight passed");
  stage = "signed upload";
  const put = () => fetch(url, {
    method: "PUT", redirect: "error",
    headers: { Origin: origin, "Content-Type": type, "If-None-Match": "*" },
    body: data,
  });
  const result = await put();
  if (!result.ok) throw new Error("PUT rejected with HTTP " + result.status);
  try {
    if (![origin, "*"].includes(result.headers.get("access-control-allow-origin") ?? "")) {
      throw new Error("Missing CORS response");
    }
    stage = "overwrite protection";
    if ((await put()).status !== 412) throw new Error("Expected HTTP 412");
    stage = "file verification";
    const meta = await getObjectMetadata(key);
    if (meta?.contentLength !== data.length || meta.contentType !== type ||
        !await verifyObjectContentSignature(key, type)) throw new Error("File mismatch");
    stage = "private download";
    const download = await fetch(await createDownloadUrl(key), { redirect: "error" });
    if (!download.ok || !data.equals(Buffer.from(await download.arrayBuffer()))) throw new Error("Download mismatch");
    console.log("Upload, overwrite protection, metadata, signature and download passed");
  } finally {
    const previous = stage;
    stage = "test object cleanup";
    await deleteStoredFile(key);
    if (await getObjectMetadata(key)) throw new Error("File remains");
    console.log("Test object removed");
    stage = previous;
  }
}

testUpload().catch(error => {
  // Never log signed URLs, request headers or credential values.
  console.error("R2 check failed at " + stage, error instanceof StorageConfigurationError ||
    error?.message?.startsWith("PUT rejected with HTTP ") ? error.message : error.name);
  process.exitCode = 1;
});
