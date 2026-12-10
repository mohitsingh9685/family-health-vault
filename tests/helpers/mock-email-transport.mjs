// Loaded only by scripts/test-integration.ts, never by application code.
// Intercept the real send endpoint before Next wraps fetch for its server runtime.
const database = new URL(process.env.DATABASE_URL ?? "invalid:");
const server = new URL(process.env.FHV_TEST_EMAIL_SERVER ?? "invalid:");
const key = process.env.FHV_TEST_EMAIL_KEY;
if (
  process.env.FHV_TEST_BASE_URL !== "http://127.0.0.1:3101" ||
  process.env.APP_URL !== "http://127.0.0.1:3101" ||
  process.env.RESEND_API_KEY !== "re_fhv_test_key" ||
  database.hostname !== "127.0.0.1" || !database.pathname.startsWith("/fhv_test_") ||
  server.protocol !== "http:" || server.hostname !== "127.0.0.1" || !server.port ||
  server.pathname !== "/" || server.search || server.hash ||
  !key || !/^[a-f0-9]{64}$/.test(key)
) {
  throw new Error("The email transport mock requires the isolated local integration environment");
}

const originalFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.href !== "https://api.resend.com/emails") {
    if (url.hostname === "api.resend.com") {
      throw new Error("Unexpected email-provider endpoint in an isolated test");
    }
    return originalFetch(input, init);
  }
  const request = new Request(input, init);
  if (request.method !== "POST" || request.headers.get("authorization") !== "Bearer re_fhv_test_key") {
    throw new Error("Unexpected email-provider request in an isolated test");
  }
  return originalFetch(new URL("/emails", server), {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-FHV-Test-Email-Key": key },
    body: await request.arrayBuffer(),
    signal: request.signal,
  });
};
