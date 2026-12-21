import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { parse } from "dotenv";
import { firebaseAuth } from "../src/lib/auth/firebase";

// Only ever seed the loopback Auth emulator, using local PostgreSQL for sessions.
const database = parse(readFileSync(".env")).DATABASE_URL;
if (process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099" ||
    !["localhost", "127.0.0.1"].includes(new URL(database).hostname)) {
  throw new Error("The admin demo needs local PostgreSQL and the Firebase Auth emulator.");
}
const uid = "demo-platform-admin";
const email = "admin@example.test";
const password = randomBytes(12).toString("base64url");
process.env.FIREBASE_PROJECT_ID = "demo-fhv-admin";
process.env.FIREBASE_WEB_API_KEY = "demo-api-key";
await firebaseAuth().createUser({ uid, email, password, emailVerified: true });
console.log(`Local demo only • ${email} • password ${password}`);
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "admin",
  "--hostname", "127.0.0.1", "--port", "3001"], {
  env: {
    ...process.env,
    DATABASE_URL: database,
    ADMIN_ORIGIN: "",
    ADMIN_FIREBASE_UIDS: uid,
    FIREBASE_CLIENT_EMAIL: "",
    FIREBASE_PRIVATE_KEY: "",
  },
  stdio: "inherit",
});
server.on("exit", (code) => { process.exitCode = code ?? 1; });
