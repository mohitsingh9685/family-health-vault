export class RequestError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = "RequestError";
  }
}

// API requests contain metadata; uploaded files go directly to object storage.
export async function readJson(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new RequestError("Content-Type must be application/json", 415);
  }
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError("A JSON object is required");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 16 * 1024) {
        await reader.cancel();
        throw new RequestError("Request body is too large", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    return body as Record<string, unknown>;
  } catch {
    throw new RequestError("A valid JSON object is required");
  }
}

export function requestErrorResponse(error: unknown) {
  if (error && typeof error === "object" && "code" in error &&
      ["P2002", "P2003", "P2025", "P2034"].includes(String(error.code))) {
    return Response.json({ error: "The record or its access changed. Refresh and try again." }, { status: 409 });
  }
  return error instanceof RequestError
    ? Response.json({ error: error.message }, { status: error.status })
    : null;
}

// Database and storage error messages can contain query values or object keys.
// Keep health data and signed URLs out of production logs.
export function logServerError(event: string, error: unknown) {
  console.error(event, { name: error instanceof Error ? error.name : "UnknownError" });
}
