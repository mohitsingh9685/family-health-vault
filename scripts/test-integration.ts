import { existsSync, readFileSync, readdirSync } from "node:fs";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { parse } from "dotenv";
import pg from "pg";

// Always create a fresh database on local PostgreSQL. Never consume DATABASE_URL.
const local = existsSync(".env") ? parse(readFileSync(".env")) : process.env;
const user = local.POSTGRES_USER;
const password = local.POSTGRES_PASSWORD;
if (!user || !password) throw new Error("Set POSTGRES_USER and POSTGRES_PASSWORD for local PostgreSQL in .env");
const database = `fhv_test_${randomBytes(8).toString("hex")}`;
const adminSuite = process.argv.includes("--admin");
const firebaseSuite = process.argv.includes("--firebase");
if (adminSuite && !firebaseSuite) throw new Error("Admin tests require the Firebase emulator");
if (firebaseSuite && process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099") throw new Error("Firebase tests require the local Auth emulator on 127.0.0.1:9099");
const url = `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@127.0.0.1:5432/${database}`;
const admin = new pg.Client({ host: "127.0.0.1", port: 5432, user, password, database: "postgres" });
await admin.connect();
await admin.query(`CREATE DATABASE "${database}"`);
const emailKey = randomBytes(32).toString("hex");
const messages: Record<string, unknown>[] = [];
let deliveryFailures = 0;
const emailServer = createServer(async (request, response) => {
  const supplied = Buffer.from(request.headers["x-fhv-test-email-key"]?.toString() ?? "");
  const expected = Buffer.from(emailKey);
  response.setHeader("Content-Type", "application/json");
  response.setHeader("Cache-Control", "no-store");
  const respond = (status: number, body: unknown) => {
    response.writeHead(status);
    response.end(JSON.stringify(body));
  };
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    respond(401, { error: "Unauthorized" });
    return;
  }
  if (request.method === "GET" && request.url === "/messages") {
    respond(200, { messages });
    return;
  }
  if (request.method !== "POST" || !["/emails", "/delivery-failures"].includes(request.url ?? "")) {
    respond(404, { error: "Not found" });
    return;
  }
  try {
    const chunks: Buffer[] = [];
    let bytes = 0;
    for await (const chunk of request) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += buffer.length;
      if (bytes > 65536) {
        respond(413, { error: "Request too large" });
        return;
      }
      chunks.push(buffer);
    }
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      respond(400, { error: "Invalid request" });
      return;
    }
    if (request.url === "/delivery-failures") {
      const count = "count" in body ? body.count : undefined;
      if (typeof count !== "number" || !Number.isInteger(count) || count < 0 || count > 10) {
        respond(400, { error: "Invalid failure count" });
        return;
      }
      deliveryFailures = count;
      respond(200, { configured: true });
      return;
    }
    if (deliveryFailures > 0) {
      deliveryFailures--;
      respond(503, { name: "service_unavailable", message: "Test delivery failure" });
      return;
    }
    const id = randomUUID();
    messages.push({ ...body, id });
    respond(200, { id });
  } catch {
    respond(400, { error: "Invalid request" });
  }
});
const port = adminSuite ? "3102" : "3101";
const base = `http://127.0.0.1:${port}`;
const env = {
  ...process.env, ADMIN_ORIGIN: base, ADMIN_FIREBASE_UIDS: "test-platform-admin,test-unverified-admin",
  DATABASE_URL: url, AUTH_SECRET: randomBytes(32).toString("hex"),
  AUTH_PROVIDER: firebaseSuite ? "firebase" : "legacy",
  FIREBASE_PROJECT_ID: "demo-family-health-vault", FIREBASE_WEB_API_KEY: "demo-api-key",
  FIREBASE_CLIENT_EMAIL: "", FIREBASE_PRIVATE_KEY: "",
  FIREBASE_AUTH_EMULATOR_HOST: firebaseSuite ? "127.0.0.1:9099" : "",
  AUTH_URL: "http://127.0.0.1:3101", AUTH_TRUST_HOST: "true", APP_URL: "http://127.0.0.1:3101",
  AWS_REGION: "us-east-1", AWS_ACCESS_KEY_ID: "test-only", AWS_SECRET_ACCESS_KEY: "test-only",
  AWS_S3_BUCKET_NAME: "test-only", CRON_SECRET: "test-only",
  UPLOADS_PER_HOUR: "5", UPLOAD_STORAGE_LIMIT_MB: "1", UPLOAD_RECORD_LIMIT: "3",
  RESEND_API_KEY: "re_fhv_test_key", RESEND_FROM_EMAIL: "Vault <onboarding@resend.dev>",
  EMAIL_DAILY_LIMIT: "1000", EMAIL_PER_SECOND_LIMIT: "1000",
  FHV_TEST_BASE_URL: base, FHV_TEST_EMAIL_KEY: emailKey, FHV_TEST_EMAIL_SERVER: "",
};
let server: ReturnType<typeof spawn> | undefined;
let output = "";
try {
  await new Promise<void>((resolve, reject) => {
    emailServer.once("error", reject);
    emailServer.listen(0, "127.0.0.1", resolve);
  });
  const emailAddress = emailServer.address();
  if (!emailAddress || typeof emailAddress === "string") throw new Error("Test email server failed to start");
  env.FHV_TEST_EMAIL_SERVER = `http://127.0.0.1:${emailAddress.port}`;
  const migrated = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { env, stdio: "inherit" });
  if (migrated.status !== 0) throw new Error("Test database migration failed");
  const preload = adminSuite ? [] : ["--import", "./tests/helpers/mock-email-transport.mjs"];
  server = spawn(process.execPath, [
    ...preload, "node_modules/next/dist/bin/next", "dev", ...(adminSuite ? ["admin"] : []),
    "--hostname", "127.0.0.1", "--port", port,
  ], { env, stdio: ["ignore", "pipe", "pipe"] });
  server.stdout!.on("data", (chunk) => { output = (output + chunk.toString()).slice(-20000); });
  server.stderr!.on("data", (chunk) => { output = (output + chunk.toString()).slice(-20000); });
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    if (server.exitCode !== null) break;
    try { ready = (await fetch(base + (adminSuite ? "/signin" : "/api/auth/csrf"))).ok; } catch { /* server still starting */ }
    if (ready) break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  if (!ready) throw new Error("Test server did not start");
  const testFiles = adminSuite ? ["tests/admin/session.test.ts"] : readdirSync("tests/integration").filter((name) => name.endsWith(".test.ts") && (firebaseSuite ? name === "firebase-auth.test.ts" : name !== "firebase-auth.test.ts")).sort().map((name) => `tests/integration/${name}`);
  const tests = spawn(process.execPath, ["--import", "tsx", "--test", "--test-concurrency=1", ...testFiles], { env, stdio: "inherit" });
  const code = await new Promise<number | null>((resolve) => tests.on("exit", resolve));
  if (code !== 0) throw new Error("Integration tests failed");
} catch (error) {
  console.error(output);
  throw error;
} finally {
  if (server && server.exitCode === null) {
    server.kill("SIGTERM");
    await new Promise((resolve) => server!.once("exit", resolve));
  }
  messages.length = 0;
  emailServer.closeAllConnections();
  await new Promise<void>((resolve) => emailServer.close(() => resolve()));
  await admin.query(`DROP DATABASE "${database}" WITH (FORCE)`);
  await admin.end();
}
