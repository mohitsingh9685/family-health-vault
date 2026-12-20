import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createDownloadUrl, createUploadUrl, deleteStoredFile, getObjectMetadata, medicalStorageKey,
} from "../src/lib/r2";

Object.assign(process.env, {
  R2_ACCOUNT_ID: "a".repeat(32), R2_BUCKET_NAME: "private-test",
  R2_ACCESS_KEY_ID: "test", R2_SECRET_ACCESS_KEY: "test",
});
const key = medicalStorageKey("family", "owner", "report");

test("R2 uploads bind length, type and overwrite protection to the family key", async () => {
  const url = new URL(await createUploadUrl(key, "application/pdf", 1234));
  assert.equal(url.hostname, "private-test." + "a".repeat(32) + ".r2.cloudflarestorage.com");
  assert.equal(url.pathname, "/medical/family/owner/r2/report");
  const signed = url.searchParams.get("X-Amz-SignedHeaders")!.split(";");
  for (const header of ["content-length", "content-type", "if-none-match"]) assert.ok(signed.includes(header));
  assert.equal(url.searchParams.get("X-Amz-Expires"), "300");
});

test("medical-file downloads require a non-cacheable response", async () => {
  const url = new URL(await createDownloadUrl(key));
  assert.equal(url.searchParams.get("response-cache-control"), "private, no-store, max-age=0");
  assert.equal(url.searchParams.get("X-Amz-Expires"), "300");
});

test("only a missing object produces null metadata", async t => {
  const statuses = [404, 403];
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: statuses.shift() }));
  assert.equal(await getObjectMetadata(key), null);
  await assert.rejects(getObjectMetadata(key), /403/);
});

test("deletion targets only R2 keys and reports errors to the retry queue", async t => {
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    calls.push(options.method + " " + new URL(url).pathname);
    return new Response(null, { status: 503 });
  });
  await assert.rejects(deleteStoredFile("medical/family/owner/report"), /migration/);
  await assert.rejects(deleteStoredFile(key), /503/);
  assert.deepEqual(calls, ["DELETE /" + key]);
});
