import assert from "node:assert/strict";
import { mock, test } from "node:test";

Object.assign(process.env, { AWS_REGION: "us-east-1", AWS_ACCESS_KEY_ID: "test", AWS_SECRET_ACCESS_KEY: "test", AWS_S3_BUCKET_NAME: "test" });
const { createUploadUrl, createDownloadUrl, deleteStoredFile, s3Client } = await import("../src/lib/s3");

test("upload signature requires exact length, type and create-only condition", async () => {
  const url = new URL(await createUploadUrl("medical/test", "application/pdf", 1234));
  const signed = url.searchParams.get("X-Amz-SignedHeaders")!.split(";");
  for (const header of ["content-length", "content-type", "if-none-match"]) assert.ok(signed.includes(header));
  assert.equal(url.searchParams.get("X-Amz-Expires"), "300");
  assert.equal(url.searchParams.has("x-amz-checksum-crc32"), false);
});

test("medical-file downloads require a non-cacheable S3 response", async () => {
  const url = new URL(await createDownloadUrl("medical/test"));
  assert.equal(url.searchParams.get("response-cache-control"), "private, no-store, max-age=0");
  assert.equal(url.searchParams.get("X-Amz-Expires"), "300");
});

test("storage deletion purges versions and markers only for the exact key", async () => {
  const deletions: unknown[] = [];
  const send = mock.method(s3Client, "send", async (command: { constructor: { name: string }; input: Record<string, unknown> }) => {
    if (command.constructor.name === "ListObjectVersionsCommand") return {
      Versions: [{ Key: "medical/test", VersionId: "version-1" }, { Key: "medical/test-other", VersionId: "keep" }],
      DeleteMarkers: [{ Key: "medical/test", VersionId: "marker-1" }],
    };
    deletions.push(command.input);
    return {};
  });
  try {
    await deleteStoredFile("medical/test");
    assert.deepEqual(deletions, [{ Bucket: "test", Key: "medical/test", VersionId: "version-1" }, { Bucket: "test", Key: "medical/test", VersionId: "marker-1" }]);
  } finally { send.mock.restore(); }
});
