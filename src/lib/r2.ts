import { HttpRequest, buildQueryString } from "@smithy/core/protocols";
import { Hash } from "@smithy/core/serde";
import { SignatureV4 } from "@smithy/signature-v4";

export class StorageConfigurationError extends Error {}

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new StorageConfigurationError("Missing " + name);
  return value;
}

export function medicalStorageKey(familyId: string, userId: string, id: string) {
  return `medical/${familyId}/${userId}/r2/${id}`;
}

async function signedUrl(
  key: string,
  method: "GET" | "PUT" | "HEAD" | "DELETE",
  headers: Record<string, string> = {},
  query: Record<string, string> = {},
) {
  // Never redirect a legacy deletion job or record to a different store.
  if (!/^medical\/[\w-]+\/[\w-]+\/r2\/[\w-]+$/.test(key)) {
    throw new Error("Record requires migration to R2");
  }
  const account = required("R2_ACCOUNT_ID");
  const bucket = required("R2_BUCKET_NAME");
  if (!/^[a-f0-9]{32}$/i.test(account) || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) {
    throw new StorageConfigurationError("Invalid R2 account ID or bucket");
  }
  const hostname = `${bucket}.${account}.r2.cloudflarestorage.com`;
  const signer = new SignatureV4({
    credentials: {
      accessKeyId: required("R2_ACCESS_KEY_ID"),
      secretAccessKey: required("R2_SECRET_ACCESS_KEY"),
    },
    region: "auto",
    service: "s3", // R2 requires this protocol identifier in the signing scope.
    sha256: Hash.bind(null, "sha256"),
  });
  const request = new HttpRequest({
    hostname, method, path: "/" + key, query,
    headers: { host: hostname, "x-amz-content-sha256": "UNSIGNED-PAYLOAD", ...headers },
  });
  const signed = await signer.presign(request, {
    expiresIn: 300,
    signableHeaders: new Set(Object.keys(headers)),
  });
  return `https://${hostname}${signed.path}?${buildQueryString(signed.query ?? {})}`;
}

export function createUploadUrl(key: string, contentType: string, contentLength: number) {
  return signedUrl(key, "PUT", {
    "content-type": contentType,
    "content-length": String(contentLength),
    "if-none-match": "*",
  });
}

export function createDownloadUrl(key: string) {
  return signedUrl(key, "GET", {}, { "response-cache-control": "private, no-store, max-age=0" });
}

async function requestObject(key: string, method: "HEAD" | "DELETE" | "GET") {
  const headers: Record<string, string> = method === "GET" ? { range: "bytes=0-1023" } : {};
  const response = await fetch(await signedUrl(key, method, headers), {
    method, headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000),
  });
  if (!response.ok && !(method === "HEAD" && response.status === 404)) {
    await response.body?.cancel();
    throw new Error(`R2 ${method} failed (HTTP ${response.status})`);
  }
  return response;
}

export async function deleteStoredFile(key: string) {
  await requestObject(key, "DELETE");
}

export async function getObjectMetadata(key: string) {
  const response = await requestObject(key, "HEAD");
  if (response.status === 404) return null;
  const size = response.headers.get("content-length");
  return {
    contentLength: size === null ? null : Number(size),
    contentType: response.headers.get("content-type"),
  };
}

export async function verifyObjectContentSignature(key: string, contentType: string) {
  const response = await requestObject(key, "GET");
  if (response.status !== 206) {
    await response.body?.cancel();
    return false;
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (contentType === "image/jpeg") {
    return (
      bytes.length >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff
    );
  }

  if (contentType === "image/png") {
    const pngSignature = [
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ];

    return pngSignature.every((value, index) => bytes[index] === value);
  }

  if (contentType === "application/pdf") {
    const pdfSignature = [0x25, 0x50, 0x44, 0x46, 0x2d];

    // ISO 32000 readers commonly permit the header within the first 1024
    // bytes, so search that bounded prefix without downloading the document.
    return bytes.some((_, start) =>
      pdfSignature.every(
        (value, offset) => bytes[start + offset] === value,
      ),
    );
  }

  return false;
}
